//! O PDFium, só o que a oficina usa dele. Tudo o que é `unsafe` da oficina mora aqui.
//!
//! O PDFium não aceita dois pedidos ao mesmo tempo, por isso [`motor`] empresta-o a um de cada vez.

use crate::falha::{Falha, Motivo};
use crate::Quadro;
use pdfium_render::prelude::{PdfiumLibraryBindings, Pdfium};
use std::os::raw::{c_int, c_ulong, c_void};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};

const ACRESCENTAR_NAO: c_ulong = 2; // FPDF_NO_INCREMENTAL
const SEM_CIFRA: c_ulong = 4; // FPDF_REMOVE_SECURITY
const ERRO_DE_SENHA: c_ulong = 4; // FPDF_ERR_PASSWORD
/// O sexto bit das permissões do PDF: criar e mudar anotações.
const DEIXA_ANOTAR: c_ulong = 1 << 5;
/// O nono bit: preencher os campos de formulário, mesmo sem poder anotar.
const DEIXA_PREENCHER: c_ulong = 1 << 8;
/// O terceiro bit: imprimir. O décimo segundo: imprimir nítido, e não só em baixa qualidade.
const DEIXA_IMPRIMIR: c_ulong = 1 << 2;
const DEIXA_IMPRIMIR_NITIDO: c_ulong = 1 << 11;
/// O quarto bit: mudar o PDF. O décimo primeiro: só pôr, tirar e girar páginas.
const DEIXA_MONTAR: c_ulong = 1 << 3 | 1 << 10;
/// Imprimir, mudar, copiar e anotar. As travas novas (revisão 3 em diante) têm mais três: preencher, montar e imprimir nítido.
const DEIXA_TUDO: c_ulong = 0b1111 << 2;
const DEIXA_TUDO_NOVO: c_ulong = DEIXA_TUDO | 1 << 8 | 1 << 10 | 1 << 11;

pub struct Motor(Box<dyn PdfiumLibraryBindings>);

/// Onde procurar a peça do PDFium: ao lado do programa instalado, ou, nos testes, onde scripts/pdfium.mjs a deixou.
/// Só por caminho inteiro: assim ninguém põe outra peça com o mesmo nome no caminho do sistema.
fn peca() -> Result<PathBuf, Falha> {
    let nome = Pdfium::pdfium_platform_library_name();
    let ao_lado = std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.join(&nome)));
    let dos_testes = Path::new(env!("CARGO_MANIFEST_DIR")).join("pdfium").join(std::env::consts::OS).join(&nome);
    // A pasta do código só existe na máquina de quem programa. No programa entregue, procurar lá seria aceitar a peça
    // que alguém deixasse num caminho desses.
    [ao_lado, cfg!(debug_assertions).then_some(dos_testes)]
        .into_iter()
        .flatten()
        .find(|c| c.is_file())
        .ok_or_else(|| Falha::nova(Motivo::Outro, "falta a peça do PDFium: rode `node scripts/pdfium.mjs`"))
}

pub fn motor() -> Result<MutexGuard<'static, Motor>, Falha> {
    static MOTOR: OnceLock<Result<Mutex<Motor>, Falha>> = OnceLock::new();
    let motor = MOTOR.get_or_init(|| {
        let ligado = Pdfium::bind_to_library(peca()?).map_err(|e| Falha::nova(Motivo::Outro, format!("o PDFium não ligou: {e:?}")))?;
        // SAFETY: chamado uma vez só, antes de qualquer outra função.
        unsafe { ligado.FPDF_InitLibrary() };
        Ok(Mutex::new(Motor(ligado)))
    });
    match motor {
        Ok(m) => Ok(m.lock().unwrap_or_else(|e| e.into_inner())),
        Err(falha) => Err(falha.clone()),
    }
}

/// Um PDF aberto. `bytes` tem de viver enquanto ele estiver aberto: o PDFium lê direto de lá.
pub struct Pdf<'a> {
    motor: &'a Motor,
    pub bytes: &'a [u8],
    documento: *mut c_void,
}

impl Motor {
    pub fn abrir<'a>(&'a self, bytes: &'a [u8], senha: Option<&str>) -> Result<Pdf<'a>, Falha> {
        // SAFETY: `bytes` vive tanto quanto o `Pdf` devolvido, que fecha o documento no Drop.
        let documento = unsafe { self.0.FPDF_LoadMemDocument64(bytes, senha) };
        if !documento.is_null() {
            return Ok(Pdf { motor: self, bytes, documento: documento.cast() });
        }
        // SAFETY: só lê o último erro.
        let motivo = match unsafe { self.0.FPDF_GetLastError() } as c_ulong {
            ERRO_DE_SENHA if senha.is_none_or(str::is_empty) => Motivo::PedeSenha,
            ERRO_DE_SENHA => Motivo::SenhaErrada,
            _ => Motivo::Estragado,
        };
        Err(Falha::nova(motivo, "o PDFium não abriu o arquivo"))
    }
}

impl Drop for Pdf<'_> {
    fn drop(&mut self) {
        // SAFETY: aberto em `abrir`, e as páginas já se fecharam (cada `Pagina` empresta o `Pdf`).
        unsafe { self.motor.0.FPDF_CloseDocument(self.documento.cast()) };
    }
}

impl Pdf<'_> {
    pub fn paginas(&self) -> usize {
        // SAFETY: o documento está aberto. O mesmo vale para as funções abaixo.
        unsafe { self.motor.0.FPDF_GetPageCount(self.documento.cast()) }.max(0) as usize
    }

    /// O índice do arquivo está certo, e o PDFium não precisou refazê-lo.
    pub fn indice_certo(&self) -> bool {
        (unsafe { self.motor.0.FPDF_DocumentHasValidCrossReferenceTable(self.documento.cast()) }) != 0
    }

    pub fn deixa_anotar(&self) -> bool {
        self.permissoes() & DEIXA_ANOTAR != 0
    }

    /// O que quem fez o PDF deixa fazer, um bit para cada coisa (ISO 32000, tabela 22).
    pub fn permissoes(&self) -> c_ulong {
        (unsafe { self.motor.0.FPDF_GetDocPermissions(self.documento.cast()) }) as c_ulong
    }

    /// Tem senha para abrir ou proibições de quem o fez.
    pub fn cifrado(&self) -> bool {
        (unsafe { self.motor.0.FPDF_GetSecurityHandlerRevision(self.documento.cast()) }) != -1
    }

    /// Quem fez o PDF deixa mudar as páginas dele de lugar.
    pub fn deixa_montar(&self) -> bool {
        self.permissoes() & DEIXA_MONTAR != 0
    }

    /// `None` quando a página está estragada.
    pub fn pagina(&self, indice: usize) -> Option<Pagina<'_>> {
        let pagina = unsafe { self.motor.0.FPDF_LoadPage(self.documento.cast(), indice as c_int) };
        (!pagina.is_null()).then(|| Pagina { motor: self.motor, pagina: pagina.cast(), _pdf: std::marker::PhantomData })
    }

    /// Escreve o PDF inteiro de novo, sem o que estava estragado ou sobrando. A senha continua a mesma.
    pub fn refazer(&self) -> Result<Vec<u8>, Falha> {
        self.escrever(ACRESCENTAR_NAO)
    }

    /// O mesmo, aberto: sem senha e sem proibições. Quem chama o fecha de novo (`copia.rs`).
    pub fn refazer_sem_cifra(&self) -> Result<Vec<u8>, Falha> {
        self.escrever(ACRESCENTAR_NAO | SEM_CIFRA)
    }

    fn escrever(&self, como: c_ulong) -> Result<Vec<u8>, Falha> {
        #[repr(C)]
        struct Saida {
            versao: c_int,
            escrever: unsafe extern "C" fn(*mut Saida, *const c_void, c_ulong) -> c_int,
            bytes: Vec<u8>,
        }
        unsafe extern "C" fn escrever(saida: *mut Saida, dados: *const c_void, tamanho: c_ulong) -> c_int {
            // SAFETY: o PDFium devolve o ponteiro que recebeu, e `dados` tem `tamanho` bytes durante a chamada.
            unsafe { (*saida).bytes.extend_from_slice(std::slice::from_raw_parts(dados.cast::<u8>(), tamanho as usize)) };
            1
        }
        let mut saida = Saida { versao: 1, escrever, bytes: Vec::new() };
        // SAFETY: `Saida` começa com os dois campos de FPDF_FILEWRITE, e vive até o fim da chamada.
        let deu = unsafe { self.motor.0.FPDF_SaveAsCopy(self.documento.cast(), (&raw mut saida).cast(), como as _) };
        if deu == 0 || saida.versao != 1 {
            return Err(Falha::nova(Motivo::Estrutura, "o PDFium não conseguiu refazer o arquivo"));
        }
        Ok(saida.bytes)
    }
}

/// O que muda no desenho quando ele é para o papel.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Jeito {
    /// Com as marcas e os comentários.
    pub grifos: bool,
    pub cor: bool,
}

/// Onde a página cai, nos pontos da tela ou da impressora. `giro`: quartos de volta no sentido do relógio.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lugar {
    pub x: i32,
    pub y: i32,
    pub largura: i32,
    pub altura: i32,
    pub giro: u8,
}

/// Onde se desenha: uma imagem na memória ou a folha da impressora.
pub trait Tela {
    fn alvo(&self) -> Alvo;
}

pub enum Alvo {
    Imagem(*mut c_void),
    #[cfg(windows)]
    Impressora(windows_sys::Win32::Graphics::Gdi::HDC),
}

/// Uma imagem que começa branca. Quatro bytes por ponto: azul, verde, vermelho e um que não se usa.
pub struct Imagem<'a> {
    motor: &'a Motor,
    imagem: *mut c_void,
    largura: i32,
    altura: i32,
}

impl Drop for Imagem<'_> {
    fn drop(&mut self) {
        // SAFETY: criada em `Motor::imagem`.
        unsafe { self.motor.0.FPDFBitmap_Destroy(self.imagem.cast()) };
    }
}

impl Tela for Imagem<'_> {
    fn alvo(&self) -> Alvo {
        Alvo::Imagem(self.imagem)
    }
}

impl Motor {
    pub fn imagem(&self, largura: i32, altura: i32) -> Result<Imagem<'_>, Falha> {
        const AZUL_VERDE_VERMELHO: c_int = 3; // FPDFBitmap_BGRx
        // SAFETY: com o ponteiro nulo, quem reserva a memória é o PDFium; o preenchimento fica dentro dela.
        let imagem = unsafe { self.0.FPDFBitmap_CreateEx(largura, altura, AZUL_VERDE_VERMELHO, std::ptr::null_mut(), 0) };
        if imagem.is_null() {
            return Err(Falha::nova(Motivo::Outro, "não coube na memória"));
        }
        let imagem = Imagem { motor: self, imagem: imagem.cast(), largura, altura };
        unsafe { self.0.FPDFBitmap_FillRect(imagem.imagem.cast(), 0, 0, largura, altura, 0xFFFF_FFFF) };
        debug_assert_eq!(unsafe { self.0.FPDFBitmap_GetStride(imagem.imagem.cast()) }, largura * 4);
        Ok(imagem)
    }
}

impl Imagem<'_> {
    pub fn bytes(&self) -> &[u8] {
        // SAFETY: o PDFium reservou quatro bytes por ponto, e a imagem vive tanto quanto a fatia.
        unsafe { std::slice::from_raw_parts(self.motor.0.FPDFBitmap_GetBuffer(self.imagem.cast()).cast::<u8>(), (self.largura * self.altura * 4) as usize) }
    }

    #[cfg(windows)]
    pub fn medidas(&self) -> (i32, i32) {
        (self.largura, self.altura)
    }

    /// Na ordem que o navegador espera.
    pub fn em_rgba(&self) -> Vec<u8> {
        self.bytes().chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], 255]).collect()
    }
}

/// As marcas de quem lê: grifos, comentários, desenhos, carimbos e o que se escreveu por cima. Os campos de formulário,
/// os links e o que é da própria página não entram.
const MARCAS: std::ops::RangeInclusive<c_int> = 1..=17;
const LINK: c_int = 2;
const GRIFO: c_int = 9;
const JANELINHA: c_int = 16; // FPDF_ANNOT_POPUP
const CAMPO: c_int = 20; // FPDF_ANNOT_WIDGET
/// As marcas que não tapam o que está embaixo: comentário, link, grifo, os três jeitos de sublinhar e a janelinha.
const NAO_TAPAM: [c_int; 7] = [1, LINK, GRIFO, 10, 11, 12, JANELINHA];
const ESCONDIDA: c_int = 1 << 1;
const SAI_NO_PAPEL: c_int = 1 << 2;
const NAO_NA_TELA: c_int = 1 << 5;
const TEXTO: c_int = 1; // FPDF_PAGEOBJ_TEXT
const DESENHO: c_int = 5; // FPDF_PAGEOBJ_FORM
const COM_ANOTACOES: c_int = 0x01; // FPDF_ANNOT
const EM_CINZA: c_int = 0x08; // FPDF_GRAYSCALE
const PARA_PAPEL: c_int = 0x800; // FPDF_PRINTING
const ACHATAR_PARA_PAPEL: c_int = 1; // FLAT_PRINT
const ACHATOU: c_int = 1; // FLATTEN_SUCCESS
/// Numa página com mais peças que isto, procurar as letras de baixo dos grifos demoraria mais que imprimir.
const PECAS_DEMAIS: c_int = 3000;

/// Um retângulo na página: esquerda, pé, direita e alto.
type Caixa = [f32; 4];
fn se_tocam(a: &Caixa, b: &Caixa) -> bool {
    a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
}

impl Pdf<'_> {
    pub fn deixa_imprimir(&self) -> bool {
        (unsafe { self.motor.0.FPDF_GetDocPermissions(self.documento.cast()) } as c_ulong) & DEIXA_IMPRIMIR != 0
    }

    /// Nas travas antigas (revisão 2) o segundo bit não existe, e o primeiro vale pelos dois.
    pub fn deixa_imprimir_nitido(&self) -> bool {
        let (deixa, revisao) = unsafe {
            (self.motor.0.FPDF_GetDocPermissions(self.documento.cast()) as c_ulong, self.motor.0.FPDF_GetSecurityHandlerRevision(self.documento.cast()))
        };
        revisao < 3 || deixa & DEIXA_IMPRIMIR_NITIDO != 0
    }

    /// Ninguém proibiu nada, ou a senha dada é a de quem proibiu.
    pub fn deixa_tudo(&self) -> bool {
        let (deixa, revisao) = unsafe {
            (self.motor.0.FPDF_GetDocPermissions(self.documento.cast()) as c_ulong, self.motor.0.FPDF_GetSecurityHandlerRevision(self.documento.cast()))
        };
        let tudo = if revisao < 3 { DEIXA_TUDO } else { DEIXA_TUDO_NOVO };
        deixa & tudo == tudo
    }

    pub fn quantas_anotacoes(&self, indice: usize) -> usize {
        self.pagina(indice).map_or(0, |p| p.anotacoes().len())
    }

    /// A página como aparece na tela, quatro bytes por ponto. `None` quando ela não abre.
    pub fn desenho(&self, indice: usize, (largura, altura): (i32, i32), com_anotacoes: bool) -> Result<Option<Vec<u8>>, Falha> {
        let Some(pagina) = self.pagina(indice) else { return Ok(None) };
        let imagem = self.motor.imagem(largura, altura)?;
        let como = if com_anotacoes { COM_ANOTACOES } else { 0 };
        // SAFETY: a página e a imagem estão abertas.
        unsafe { self.motor.0.FPDF_RenderPageBitmap(imagem.imagem.cast(), pagina.pagina.cast(), 0, 0, largura, altura, 0, como) };
        Ok(Some(imagem.bytes().to_vec()))
    }

    /// Largura e altura em pontos, já girada como a pessoa a vê. Zero quando a página não abre.
    pub fn tamanho(&self, indice: usize) -> (f64, f64) {
        let mut medidas = [0f32; 2]; // como FS_SIZEF
        // SAFETY: o PDFium escreve dois números onde há lugar para dois.
        unsafe { self.motor.0.FPDF_GetPageSizeByIndexF(self.documento.cast(), indice as c_int, (&raw mut medidas).cast()) };
        (medidas[0].into(), medidas[1].into())
    }

    /// A página está lá. Não lê o desenho dela, que num arquivo malfeito pode ser enorme.
    pub fn tem_pagina(&self, indice: usize) -> bool {
        let mut medidas = [0f32; 2]; // como FS_SIZEF
        // SAFETY: o PDFium escreve dois números onde há lugar para dois.
        unsafe { self.motor.0.FPDF_GetPageSizeByIndexF(self.documento.cast(), indice as c_int, (&raw mut medidas).cast()) != 0 }
    }

    /// Desenha a página como ela sai no papel. É o mesmo desenho na prévia e na impressora. `false`: a página não abre.
    ///
    /// Vai em camadas, cada uma num PDF aberto de novo (`abrir`), porque o que se tira de uma página some só daquela
    /// abertura:
    /// 1. a página, com as marcas ou sem elas;
    /// 2. só na impressora, as letras que estão debaixo de um grifo, outra vez: o PDFium manda o pedaço grifado como
    ///    imagem, menos nítida que o resto;
    /// 3. os campos de formulário, que o PDFium deixa de fora do desenho comum.
    pub fn estampar<'a>(abrir: impl Fn() -> Result<Pdf<'a>, Falha>, indice: usize, tela: &impl Tela, lugar: Lugar, jeito: Jeito) -> Result<bool, Falha> {
        let pdf = abrir()?;
        let Some(pagina) = pdf.pagina(indice) else { return Ok(false) };
        let tem_campos = pagina.anotacoes().iter().any(|a| a.tipo == CAMPO);
        pagina.separar_as_marcas(jeito.grifos);
        pagina.desenhar(tela, lugar, jeito, COM_ANOTACOES)?;
        if !matches!(tela.alvo(), Alvo::Imagem(_)) && jeito.grifos && pagina.so_as_letras_grifadas() {
            pagina.desenhar(tela, lugar, jeito, 0)?;
        }
        drop(pagina);
        drop(pdf);
        if tem_campos {
            let pdf = abrir()?;
            let achatou = pdf.achatar_so_os_campos(indice);
            match &pdf.pagina(indice) {
                Some(campos) if achatou && campos.so_o_achatado() => campos.desenhar(tela, lugar, jeito, 0)?,
                _ => {}
            };
        }
        Ok(true)
    }

    /// Troca os campos da página pelo desenho deles, preenchidos, e tira as outras anotações. Só nesta abertura.
    /// Devolve se havia o que desenhar.
    fn achatar_so_os_campos(&self, indice: usize) -> bool {
        let b = &self.motor.0;
        // Com o formulário aberto, o PDFium desenha os campos que vieram só com o valor, sem o desenho.
        self.com_o_formulario(|formulario| {
            let Some(pagina) = self.pagina(indice) else { return false };
            // SAFETY: a página se fecha antes do formulário.
            unsafe {
                for a in pagina.anotacoes().iter().rev().filter(|a| a.tipo != CAMPO) {
                    b.FPDFPage_RemoveAnnot(pagina.pagina.cast(), a.indice);
                }
                if !formulario.is_null() {
                    b.FORM_OnAfterLoadPage(pagina.pagina.cast(), formulario.cast());
                }
                // Se a página herda a medida de quem está acima dela, o PDFium inventaria outra, do tamanho dos campos.
                let mut folha = [0f32; 4]; // como FS_RECTF: esquerda, alto, direita e pé
                if b.FPDF_GetPageBoundingBox(pagina.pagina.cast(), (&raw mut folha).cast()) != 0 {
                    let [esquerda, alto, direita, pe] = folha;
                    b.FPDFPage_SetMediaBox(pagina.pagina.cast(), esquerda, pe, direita, alto);
                    b.FPDFPage_SetCropBox(pagina.pagina.cast(), esquerda, pe, direita, alto);
                }
                let achatou = b.FPDFPage_Flatten(pagina.pagina.cast(), ACHATAR_PARA_PAPEL) == ACHATOU;
                if !formulario.is_null() {
                    b.FORM_OnBeforeClosePage(pagina.pagina.cast(), formulario.cast());
                }
                achatou
            }
        })
    }
}

/// O que o PDFium vê num campo de formulário.
#[derive(Debug, Clone, PartialEq)]
pub enum CampoVisto {
    Texto(String),
    /// A caixa ou a bolinha está marcada.
    Marca(bool),
}

const CAIXA_OU_BOLINHA: [c_int; 2] = [2, 3]; // FPDF_FORMFIELD_CHECKBOX e RADIOBUTTON

impl Pdf<'_> {
    /// Quem fez o PDF deixa preencher os campos: porque deixa anotar, que inclui isso, ou com a permissão que é só disso.
    /// Nas travas antigas (revisão 2) essa segunda não existe.
    pub fn deixa_preencher(&self) -> bool {
        // SAFETY: o documento está aberto.
        let revisao = unsafe { self.motor.0.FPDF_GetSecurityHandlerRevision(self.documento.cast()) };
        self.deixa_anotar() || revisao >= 3 && self.permissoes() & DEIXA_PREENCHER != 0
    }

    /// O que há nos campos que estão nestas posições da lista de anotações da página. `None` onde não há campo.
    pub fn campos(&self, indice: usize, posicoes: &[usize]) -> Vec<Option<CampoVisto>> {
        let b = &self.motor.0;
        let Some(pagina) = self.pagina(indice) else { return Vec::new() };
        // SAFETY: a página e o formulário estão abertos, cada anotação se fecha antes da seguinte, e o texto cabe no espaço
        // que o próprio PDFium pediu.
        let ver = |formulario: *mut c_void, posicao: usize| unsafe {
            let anotacao = b.FPDFPage_GetAnnot(pagina.pagina.cast(), posicao as c_int);
            if anotacao.is_null() {
                return None;
            }
            let tipo = b.FPDFAnnot_GetFormFieldType(formulario.cast(), anotacao);
            let visto = if tipo < 0 {
                None
            } else if CAIXA_OU_BOLINHA.contains(&tipo) {
                Some(CampoVisto::Marca(b.FPDFAnnot_IsChecked(formulario.cast(), anotacao) != 0))
            } else {
                let bytes = b.FPDFAnnot_GetFormFieldValue(formulario.cast(), anotacao, std::ptr::null_mut(), 0) as usize;
                let mut texto = vec![0u16; bytes.div_ceil(2)];
                b.FPDFAnnot_GetFormFieldValue(formulario.cast(), anotacao, texto.as_mut_ptr().cast(), bytes as _);
                let texto = String::from_utf16_lossy(&texto);
                Some(CampoVisto::Texto(crate::ler::arrumar(texto.trim_end_matches('\0'))))
            };
            b.FPDFPage_CloseAnnot(anotacao);
            visto
        };
        self.com_o_formulario(|formulario| {
            if formulario.is_null() {
                return vec![None; posicoes.len()];
            }
            // SAFETY: a página e o formulário estão abertos. O PDFium só sabe das caixas e bolinhas de uma página apresentada.
            unsafe { b.FORM_OnAfterLoadPage(pagina.pagina.cast(), formulario.cast()) };
            let vistos = posicoes.iter().map(|p| ver(formulario, *p)).collect();
            unsafe { b.FORM_OnBeforeClosePage(pagina.pagina.cast(), formulario.cast()) };
            vistos
        })
    }

    /// Abre o formulário do PDF. O ponteiro pode vir nulo. As páginas que `usar` abrir têm de se fechar nele.
    fn com_o_formulario<T>(&self, usar: impl FnOnce(*mut c_void) -> T) -> T {
        // É o começo de FPDF_FORMFILLINFO: a versão, e o resto zerado, porque ninguém vai clicar em nada. Com folga.
        let mut quem_ouve = [0u64; 128];
        quem_ouve[0] = 2;
        // SAFETY: `quem_ouve` vive até depois de o formulário fechar.
        let formulario = unsafe { self.motor.0.FPDFDOC_InitFormFillEnvironment(self.documento.cast(), quem_ouve.as_mut_ptr().cast()) };
        let saida = usar(formulario.cast());
        if !formulario.is_null() {
            // SAFETY: aberto aqui mesmo.
            unsafe { self.motor.0.FPDFDOC_ExitFormFillEnvironment(formulario) };
        }
        saida
    }
}

/// O formulário de um PDF aberto. Com ele, o PDFium desenha os campos, também os que vieram só com o valor.
struct ComCampos<'a> {
    pdf: &'a Pdf<'a>,
    formulario: *mut c_void,
    /// O começo de FPDF_FORMFILLINFO: a versão, e o resto zerado, porque ninguém vai clicar em nada. Com folga.
    _quem_ouve: Box<[u64; 128]>,
}

impl<'a> ComCampos<'a> {
    fn abrir(pdf: &'a Pdf<'a>) -> Option<Self> {
        let mut quem_ouve = Box::new([0u64; 128]);
        quem_ouve[0] = 2;
        // SAFETY: `quem_ouve` vive até depois de o formulário fechar, no Drop.
        let formulario = unsafe { pdf.motor.0.FPDFDOC_InitFormFillEnvironment(pdf.documento.cast(), quem_ouve.as_mut_ptr().cast()) };
        if formulario.is_null() {
            return None;
        }
        // SAFETY: o formulário está aberto. Os campos não ganham o fundo azulado de quem vai preencher.
        unsafe { pdf.motor.0.FPDF_SetFormFieldHighlightAlpha(formulario, 0) };
        Some(Self { pdf, formulario: formulario.cast(), _quem_ouve: quem_ouve })
    }

    /// `usar` recebe a página com os campos prontos para desenhar.
    fn com_a_pagina<T>(&self, indice: usize, usar: impl FnOnce(&Pagina) -> T) -> Option<T> {
        let pagina = self.pdf.pagina(indice)?;
        // SAFETY: a página se fecha antes do formulário.
        unsafe { self.pdf.motor.0.FORM_OnAfterLoadPage(pagina.pagina.cast(), self.formulario.cast()) };
        let saida = usar(&pagina);
        unsafe { self.pdf.motor.0.FORM_OnBeforeClosePage(pagina.pagina.cast(), self.formulario.cast()) };
        Some(saida)
    }

    fn desenhar(&self, pagina: &Pagina, imagem: &Imagem) {
        let (b, l, a) = (&self.pdf.motor.0, imagem.largura, imagem.altura);
        // SAFETY: a página, o formulário e a imagem estão abertos.
        unsafe {
            b.FPDF_RenderPageBitmap(imagem.imagem.cast(), pagina.pagina.cast(), 0, 0, l, a, 0, COM_ANOTACOES);
            b.FPDF_FFLDraw(self.formulario.cast(), imagem.imagem.cast(), pagina.pagina.cast(), 0, 0, l, a, 0, COM_ANOTACOES);
        }
    }
}

impl Drop for ComCampos<'_> {
    fn drop(&mut self) {
        // SAFETY: aberto em `abrir`, e as páginas já se fecharam.
        unsafe { self.pdf.motor.0.FPDFDOC_ExitFormFillEnvironment(self.formulario.cast()) };
    }
}

impl Pdf<'_> {
    /// A página com as anotações e com os campos preenchidos, quatro bytes por ponto. `None` quando ela não abre.
    pub fn desenho_inteiro(&self, indice: usize, (largura, altura): (i32, i32)) -> Result<Option<Vec<u8>>, Falha> {
        let Some(campos) = ComCampos::abrir(self) else { return self.desenho(indice, (largura, altura), true) };
        let imagem = self.motor.imagem(largura, altura)?;
        Ok(campos.com_a_pagina(indice, |p| campos.desenhar(p, &imagem)).map(|()| imagem.bytes().to_vec()))
    }

    /// O mesmo PDF, sem cifra, em que as anotações e os campos que só tinham o valor ganharam também o desenho.
    pub fn com_os_desenhos(&self) -> Result<Vec<u8>, Falha> {
        let imagem = self.motor.imagem(16, 16)?;
        if let Some(campos) = ComCampos::abrir(self) {
            for indice in 0..self.paginas() {
                campos.com_a_pagina(indice, |p| campos.desenhar(p, &imagem));
            }
        }
        self.refazer_sem_cifra()
    }
}

struct NaPagina {
    indice: c_int,
    tipo: c_int,
    marcas: c_int,
    caixa: Caixa,
}

impl Pagina<'_> {
    fn anotacoes(&self) -> Vec<NaPagina> {
        let b = &self.motor.0;
        // SAFETY: a página está aberta, e cada anotação se fecha antes da seguinte. A caixa são quatro números, como em
        // FS_RECTF: esquerda, alto, direita e pé.
        unsafe {
            (0..b.FPDFPage_GetAnnotCount(self.pagina.cast()))
                .filter_map(|indice| {
                    let a = b.FPDFPage_GetAnnot(self.pagina.cast(), indice);
                    if a.is_null() {
                        return None;
                    }
                    let mut r = [0f32; 4];
                    b.FPDFAnnot_GetRect(a, (&raw mut r).cast());
                    let achada = NaPagina {
                        indice,
                        tipo: b.FPDFAnnot_GetSubtype(a) as c_int,
                        marcas: b.FPDFAnnot_GetFlags(a),
                        caixa: [r[0].min(r[2]), r[1].min(r[3]), r[0].max(r[2]), r[1].max(r[3])],
                    };
                    b.FPDFPage_CloseAnnot(a);
                    Some(achada)
                })
                .collect()
        }
    }

    /// Deixa na página só o que vai para o papel. As marcas que a pessoa vê saem todas, também as que o outro programa
    /// esqueceu de dizer que são de imprimir; do resto (um botão "Imprimir", por exemplo), só o que diz que é.
    fn separar_as_marcas(&self, com_elas: bool) {
        let b = &self.motor.0;
        for a in self.anotacoes().iter().rev().filter(|a| a.tipo != CAMPO) {
            let marca = MARCAS.contains(&a.tipo) && a.tipo != LINK && a.tipo != JANELINHA;
            let fica = if marca { com_elas && (a.marcas & (ESCONDIDA | NAO_NA_TELA) == 0 || a.marcas & SAI_NO_PAPEL != 0) } else { a.marcas & SAI_NO_PAPEL != 0 };
            // SAFETY: do fim para o começo, os números das que faltam não mudam.
            unsafe {
                if !fica {
                    b.FPDFPage_RemoveAnnot(self.pagina.cast(), a.indice);
                    continue;
                }
                let anotacao = b.FPDFPage_GetAnnot(self.pagina.cast(), a.indice);
                if !anotacao.is_null() {
                    // A prévia é uma tela: a que é só do papel tem de aparecer nela também.
                    b.FPDFAnnot_SetFlags(anotacao, (a.marcas | SAI_NO_PAPEL) & !NAO_NA_TELA);
                    b.FPDFPage_CloseAnnot(anotacao);
                }
            }
        }
    }

    fn desenhar(&self, tela: &impl Tela, l: Lugar, jeito: Jeito, mais: c_int) -> Result<(), Falha> {
        let como = mais | PARA_PAPEL | if jeito.cor { 0 } else { EM_CINZA };
        match tela.alvo() {
            // SAFETY: a página e a imagem estão abertas.
            Alvo::Imagem(imagem) => unsafe {
                self.motor.0.FPDF_RenderPageBitmap(imagem.cast(), self.pagina.cast(), l.x, l.y, l.largura, l.altura, l.giro.into(), como)
            },
            #[cfg(windows)]
            // SAFETY: a página está aberta, e a folha da impressora, começada.
            Alvo::Impressora(folha) => unsafe {
                na_impressora()?(folha, self.pagina, l.x, l.y, l.largura, l.altura, l.giro.into(), como);
            },
        }
        Ok(())
    }

    fn pecas(&self) -> Vec<*mut c_void> {
        let b = &self.motor.0;
        // SAFETY: a página está aberta, e só se pedem as peças que ela diz ter.
        unsafe { (0..b.FPDFPage_CountObjects(self.pagina.cast())).map(|i| b.FPDFPage_GetObject(self.pagina.cast(), i).cast()).collect() }
    }

    fn tirar(&self, peca: *mut c_void) {
        // SAFETY: a peça é desta página; depois de tirada, é nossa, e se desfaz uma vez só.
        unsafe {
            if self.motor.0.FPDFPage_RemoveObject(self.pagina.cast(), peca.cast()) != 0 {
                self.motor.0.FPDFPageObj_Destroy(peca.cast());
            }
        }
    }

    /// Deixa na página só as letras que um grifo toca. `false`, e nada a fazer, quando não há nenhuma ou quando
    /// desenhá-las outra vez mostraria o que algo tapa.
    fn so_as_letras_grifadas(&self) -> bool {
        let b = &self.motor.0;
        let anotacoes = self.anotacoes();
        let grifos: Vec<Caixa> = anotacoes.iter().filter(|a| a.tipo == GRIFO).map(|a| a.caixa).collect();
        // SAFETY: a página está aberta.
        if grifos.is_empty() || unsafe { b.FPDFPage_CountObjects(self.pagina.cast()) } > PECAS_DEMAIS {
            return false;
        }
        let mut tapam: Vec<Caixa> = anotacoes.iter().filter(|a| !NAO_TAPAM.contains(&a.tipo)).map(|a| a.caixa).collect();
        let (mut letras, mut resto) = (Vec::new(), Vec::new());
        for peca in self.pecas() {
            let mut c: Caixa = [0.0; 4];
            let [esquerda, pe, direita, alto] = &mut c;
            // SAFETY: a peça é desta página, e os quatro números vivem durante a chamada.
            let (e_texto, transparente) = unsafe {
                b.FPDFPageObj_GetBounds(peca.cast(), esquerda, pe, direita, alto);
                (b.FPDFPageObj_GetType(peca.cast()) == TEXTO, b.FPDFPageObj_HasTransparency(peca.cast()) != 0)
            };
            if e_texto && !transparente && grifos.iter().any(|g| se_tocam(g, &c)) {
                letras.push(c);
            } else {
                resto.push(peca);
                if !e_texto || transparente {
                    tapam.push(c);
                }
            }
        }
        if letras.is_empty() || letras.iter().any(|l| tapam.iter().any(|t| se_tocam(l, t))) {
            return false;
        }
        resto.into_iter().for_each(|p| self.tirar(p));
        true
    }

    /// Depois de `achatar_so_os_campos`, o desenho dos campos é a última peça da página. Deixa só ela.
    ///
    /// O resto da página pode ter mudado: se ela usava a lista de letras e imagens de quem está acima dela, passou a ter
    /// uma só sua, e o que ela chamava pelo nome não se acha mais.
    fn so_o_achatado(&self) -> bool {
        let mut pecas = self.pecas();
        // SAFETY: a peça é desta página, que está aberta.
        let achatado = pecas.pop().is_some_and(|p| unsafe { self.motor.0.FPDFPageObj_GetType(p.cast()) } == DESENHO);
        if !achatado {
            return false;
        }
        pecas.into_iter().for_each(|p| self.tirar(p));
        true
    }
}

/// A função do PDFium que desenha direto na impressora só existe no Windows, e a `pdfium-render` a esconde atrás de outra
/// biblioteca. Aqui ela é pedida à mesma peça que já está ligada.
#[cfg(windows)]
#[allow(clippy::type_complexity)]
fn na_impressora() -> Result<unsafe extern "system" fn(windows_sys::Win32::Graphics::Gdi::HDC, *mut c_void, c_int, c_int, c_int, c_int, c_int, c_int), Falha> {
    use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
    let nome: Vec<u16> = "pdfium.dll\0".encode_utf16().collect();
    // SAFETY: a peça já está ligada (`motor`) e nunca se desliga; a forma da função é a de fpdfview.h.
    unsafe {
        let achada = GetProcAddress(GetModuleHandleW(nome.as_ptr()), c"FPDF_RenderPage".as_ptr().cast());
        achada.map(|f| std::mem::transmute(f)).ok_or_else(|| Falha::nova(Motivo::Outro, "o PDFium não tem FPDF_RenderPage"))
    }
}

pub struct Pagina<'a> {
    motor: &'a Motor,
    pagina: *mut c_void,
    _pdf: std::marker::PhantomData<&'a ()>,
}

impl Drop for Pagina<'_> {
    fn drop(&mut self) {
        // SAFETY: aberta em `Pdf::pagina`.
        unsafe { self.motor.0.FPDF_ClosePage(self.pagina.cast()) };
    }
}

/// Uma letra como o PDFium a lê.
#[derive(Debug, Clone, Copy)]
pub struct LetraLida {
    pub sinal: char,
    /// O PDFium não soube que letra é, e o `sinal` é só o código dela.
    pub sem_nome: bool,
    /// Um espaço ou um fim de linha que não está no PDF: o PDFium o supôs pelo lugar das outras.
    pub suposta: bool,
    /// O ponto em que ela se apoia.
    pub origem: [f64; 2],
    pub quadro: Quadro,
    /// Onde está a tinta, que num sinal de fórmula pode cair longe do quadro. `None` quando ela não tem nenhuma.
    pub tinta: Option<Quadro>,
    /// Para onde a linha corre, em radianos, no sentido dos ponteiros do relógio.
    pub angulo: f64,
    /// Só marca o lugar, sem tinta.
    pub invisivel: bool,
    /// O tamanho da letra é negativo: ela corre para o lado oposto ao do ângulo.
    pub ao_contrario: bool,
    /// A letra não veio no PDF, e o desenho é de uma do computador, se ele tem uma que sirva.
    pub emprestada: bool,
    /// De que pedaço de texto da página ela é: as de um mesmo pedaço têm o mesmo número.
    pub pedaco: usize,
}

impl Pagina<'_> {
    /// As letras da página, na ordem em que se leem.
    pub fn letras_lidas(&self) -> Option<Vec<LetraLida>> {
        const SEM_TINTA: c_int = 3; // FPDF_TEXTRENDERMODE_INVISIBLE
        let b = &self.motor.0;
        // SAFETY: o texto está aberto, e só se pedem as letras que ele diz ter.
        self.com_o_texto(|texto| unsafe {
            (0..b.FPDFText_CountChars(texto.cast()))
                .map(|i| {
                    // São quatro números, como em FS_RECTF: esquerda, alto, direita e pé.
                    let (mut caixa, mut x, mut y) = ([0f32; 4], 0.0, 0.0);
                    b.FPDFText_GetLooseCharBox(texto.cast(), i, (&raw mut caixa).cast());
                    b.FPDFText_GetCharOrigin(texto.cast(), i, &raw mut x, &raw mut y);
                    let [x1, y2, x2, y1] = caixa.map(f64::from);
                    let mut t = Quadro { x1: 0.0, y1: 0.0, x2: 0.0, y2: 0.0 };
                    b.FPDFText_GetCharBox(texto.cast(), i, &raw mut t.x1, &raw mut t.x2, &raw mut t.y1, &raw mut t.y2);
                    let sinal = match b.FPDFText_GetUnicode(texto.cast(), i) {
                        2 => '-', // o PDFium marca assim o hífen que parte uma palavra no fim da linha
                        outro => char::from_u32(outro).unwrap_or('\u{fffd}'),
                    };
                    let peca = b.FPDFText_GetTextObject(texto.cast(), i);
                    LetraLida {
                        sinal,
                        sem_nome: b.FPDFText_HasUnicodeMapError(texto.cast(), i) == 1,
                        suposta: b.FPDFText_IsGenerated(texto.cast(), i) == 1,
                        origem: [x, y],
                        quadro: Quadro { x1, y1, x2, y2 },
                        tinta: Some(t).filter(|t| [t.x1, t.y1, t.x2, t.y2].iter().all(|n| n.is_finite()) && t.x2 > t.x1 && t.y2 > t.y1),
                        angulo: b.FPDFText_GetCharAngle(texto.cast(), i).into(),
                        invisivel: !peca.is_null() && b.FPDFTextObj_GetTextRenderMode(peca) == SEM_TINTA,
                        ao_contrario: b.FPDFText_GetFontSize(texto.cast(), i) < 0.0,
                        emprestada: !peca.is_null() && b.FPDFFont_GetIsEmbedded(b.FPDFTextObj_GetFont(peca)) == 0,
                        pedaco: peca as usize,
                    }
                })
                .collect()
        })
    }

    /// Um pedaço do desenho que a página tem com esta largura e esta altura, com tudo fora do lugar por `anda` pontos da
    /// imagem, que podem não ser inteiros. O pedaço: x, y, largura e altura.
    pub fn pedaco(&self, (largura, altura): (i32, i32), anda: [f64; 2], [x, y, l, a]: [i32; 4]) -> Result<Vec<u8>, Falha> {
        let imagem = self.motor.imagem(l, a)?;
        let b = &self.motor.0;
        // SAFETY: a página e a imagem estão abertas. Os seis números são como em FS_MATRIX, e os quatro, como em FS_RECTF.
        unsafe {
            // O PDFium parte de um desenho do tamanho da página.
            let (de_l, de_a) = (f64::from(b.FPDF_GetPageWidthF(self.pagina.cast())).max(1.0), f64::from(b.FPDF_GetPageHeightF(self.pagina.cast())).max(1.0));
            let matriz = [f64::from(largura) / de_l, 0.0, 0.0, f64::from(altura) / de_a, anda[0] - f64::from(x), anda[1] - f64::from(y)].map(|n| n as f32);
            let recorte = [0.0, 0.0, l as f32, a as f32];
            b.FPDF_RenderPageBitmapWithMatrix(imagem.imagem.cast(), self.pagina.cast(), matriz.as_ptr().cast(), recorte.as_ptr().cast(), COM_ANOTACOES);
        }
        Ok(imagem.bytes().to_vec())
    }

    /// Os pontos da primeira figura da página, sem a transparência dela: largura, altura, quantas cores por ponto (uma
    /// ou três) e os bytes, linha por linha.
    pub fn primeira_figura(&self) -> Option<(usize, usize, usize, Vec<u8>)> {
        const CINZA: c_int = 1; // FPDFBitmap_Gray
        const BGR: c_int = 2;
        const FIGURA: c_int = 3; // FPDF_PAGEOBJ_IMAGE
        let b = &self.motor.0;
        let peca = self.pecas().into_iter().find(|p| unsafe { b.FPDFPageObj_GetType(p.cast()) } == FIGURA)?;
        // SAFETY: a peça é desta página. A imagem é nossa, e se desfaz depois de copiada; cada linha dela tem `passo` bytes.
        unsafe {
            let imagem = b.FPDFImageObj_GetBitmap(peca.cast());
            if imagem.is_null() {
                return None;
            }
            let (largura, altura) = (b.FPDFBitmap_GetWidth(imagem).max(0) as usize, b.FPDFBitmap_GetHeight(imagem).max(0) as usize);
            let (passo, formato) = (b.FPDFBitmap_GetStride(imagem).max(0) as usize, b.FPDFBitmap_GetFormat(imagem));
            let (cores, por_ponto) = match formato {
                CINZA => (1, 1),
                BGR => (3, 3),
                3 | 4 => (3, 4),
                _ => (0, 0),
            };
            let buffer = b.FPDFBitmap_GetBuffer(imagem).cast::<u8>();
            let mut pontos = Vec::new();
            if cores > 0 && !buffer.is_null() && passo >= largura * por_ponto {
                pontos.reserve(largura * altura * cores);
                for linha in std::slice::from_raw_parts(buffer, passo * altura).chunks_exact(passo) {
                    match cores {
                        1 => pontos.extend_from_slice(&linha[..largura]),
                        _ => linha[..largura * por_ponto].chunks_exact(por_ponto).for_each(|p| pontos.extend([p[2], p[1], p[0]])),
                    }
                }
            }
            b.FPDFBitmap_Destroy(imagem);
            (!pontos.is_empty()).then_some((largura, altura, cores, pontos))
        }
    }

    /// O código (/NM) de cada anotação da página, na ordem; vazio para as que não têm.
    pub fn codigos(&self) -> Vec<String> {
        let b = &self.motor.0;
        // SAFETY: a página está aberta, cada anotação se fecha antes da seguinte, e o texto cabe no espaço que o
        // próprio PDFium pediu.
        unsafe {
            (0..b.FPDFPage_GetAnnotCount(self.pagina.cast()))
                .map(|i| {
                    let anotacao = b.FPDFPage_GetAnnot(self.pagina.cast(), i);
                    if anotacao.is_null() {
                        return String::new();
                    }
                    let bytes = b.FPDFAnnot_GetStringValue(anotacao, "NM", std::ptr::null_mut(), 0) as usize;
                    let mut texto = vec![0u16; bytes.div_ceil(2)];
                    b.FPDFAnnot_GetStringValue(anotacao, "NM", texto.as_mut_ptr().cast(), bytes as _);
                    b.FPDFPage_CloseAnnot(anotacao);
                    String::from_utf16_lossy(&texto).trim_end_matches('\0').to_string()
                })
                .collect()
        }
    }

    /// Para cada trecho, o texto embaixo dos quadros dele, emendado com espaço. Vale a letra que tem o meio dentro do
    /// quadro: as marcas de muitos programas encostam nas linhas vizinhas.
    pub fn textos_em(&self, trechos: &[&[Quadro]]) -> Vec<String> {
        let letras = self.com_o_texto(|texto| self.letras(texto)).unwrap_or_default();
        let linha = |q: &Quadro| {
            let (mut linha, mut separa) = (String::new(), false);
            for (letra, x, y) in &letras {
                let dentro = (q.x1..=q.x2).contains(x) && (q.y1..=q.y2).contains(y);
                if letra.is_whitespace() || !dentro {
                    separa = true;
                    continue;
                }
                if std::mem::take(&mut separa) && !linha.is_empty() {
                    linha.push(' ');
                }
                linha.push(*letra);
            }
            linha
        };
        trechos.iter().map(|quadros| quadros.iter().map(linha).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ")).collect()
    }

    /// Cada letra da página e onde fica o meio dela.
    fn letras(&self, texto: *mut c_void) -> Vec<(char, f64, f64)> {
        let b = &self.motor.0;
        // SAFETY: o texto está aberto, e só se pedem as letras que ele diz ter.
        unsafe {
            (0..b.FPDFText_CountChars(texto.cast()))
                .filter_map(|i| {
                    // A caixa "folgada" vai do alto ao pé da linha: numa mesma linha, todas têm o meio na mesma altura.
                    // São quatro números, como em FS_RECTF: esquerda, alto, direita e pé.
                    let mut caixa = [0f32; 4];
                    b.FPDFText_GetLooseCharBox(texto.cast(), i, (&raw mut caixa).cast());
                    let [esquerda, alto, direita, pe] = caixa.map(f64::from);
                    let letra = match b.FPDFText_GetUnicode(texto.cast(), i) {
                        2 => '-', // o PDFium marca assim o hífen que parte uma palavra no fim da linha
                        outra => char::from_u32(outra)?,
                    };
                    Some((letra, (esquerda + direita) / 2.0, (alto + pe) / 2.0))
                })
                .collect()
        }
    }

    /// Quanto se gira a página, no sentido do relógio, para o texto do primeiro quadro que tem letras ficar em pé.
    pub fn giro_do_texto(&self, quadros: &[Quadro]) -> Option<i64> {
        let b = &self.motor.0;
        self.com_o_texto(|texto| {
            quadros.iter().find_map(|q| {
                let (largura, altura) = (q.x2 - q.x1, q.y2 - q.y1);
                // SAFETY: o texto está aberto; um lugar sem letra devolve um número negativo.
                let letra = unsafe {
                    b.FPDFText_GetCharIndexAtPos(texto.cast(), q.x1 + largura / 2.0, q.y1 + altura / 2.0, largura / 2.0, altura / 2.0)
                };
                let angulo = (letra >= 0).then(|| unsafe { b.FPDFText_GetCharAngle(texto.cast(), letra) }).filter(|a| *a >= 0.0)?;
                // O PDFium mede no sentido do relógio.
                Some((4 - (angulo / std::f32::consts::FRAC_PI_2).round() as i64).rem_euclid(4) * 90)
            })
        })?
    }

    fn com_o_texto<T>(&self, usar: impl FnOnce(*mut c_void) -> T) -> Option<T> {
        // SAFETY: a página está aberta, e o texto se fecha depois de usado.
        let texto = unsafe { self.motor.0.FPDFText_LoadPage(self.pagina.cast()) };
        if texto.is_null() {
            return None;
        }
        let saida = usar(texto.cast());
        unsafe { self.motor.0.FPDFText_ClosePage(texto) };
        Some(saida)
    }
}
