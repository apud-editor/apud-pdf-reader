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
const ERRO_DE_SENHA: c_ulong = 4; // FPDF_ERR_PASSWORD
/// O sexto bit das permissões do PDF: criar e mudar anotações.
const DEIXA_ANOTAR: c_ulong = 1 << 5;

pub struct Motor(Box<dyn PdfiumLibraryBindings>);

/// Onde procurar a peça do PDFium: ao lado do programa instalado, ou, nos testes, onde scripts/pdfium.mjs a deixou.
/// Só por caminho inteiro: assim ninguém põe outra peça com o mesmo nome no caminho do sistema.
fn peca() -> Result<PathBuf, Falha> {
    let nome = Pdfium::pdfium_platform_library_name();
    let ao_lado = std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.join(&nome)));
    let dos_testes = Path::new(env!("CARGO_MANIFEST_DIR")).join("pdfium").join(std::env::consts::OS).join(&nome);
    [ao_lado, Some(dos_testes)]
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

    pub fn deixa_anotar(&self) -> bool {
        (unsafe { self.motor.0.FPDF_GetDocPermissions(self.documento.cast()) } as c_ulong) & DEIXA_ANOTAR != 0
    }

    /// `None` quando a página está estragada.
    pub fn pagina(&self, indice: usize) -> Option<Pagina<'_>> {
        let pagina = unsafe { self.motor.0.FPDF_LoadPage(self.documento.cast(), indice as c_int) };
        (!pagina.is_null()).then(|| Pagina { motor: self.motor, pagina: pagina.cast(), _pdf: std::marker::PhantomData })
    }

    /// Escreve o PDF inteiro de novo, sem o que estava estragado ou sobrando.
    pub fn refazer(&self) -> Result<Vec<u8>, Falha> {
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
        let deu = unsafe { self.motor.0.FPDF_SaveAsCopy(self.documento.cast(), (&raw mut saida).cast(), ACRESCENTAR_NAO as _) };
        if deu == 0 || saida.versao != 1 {
            return Err(Falha::nova(Motivo::Estrutura, "o PDFium não conseguiu refazer o arquivo"));
        }
        Ok(saida.bytes)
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

impl Pagina<'_> {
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

    /// O texto embaixo de cada quadro, uma linha por quadro, emendado com espaço.
    pub fn texto_em(&self, quadros: &[Quadro]) -> String {
        let b = &self.motor.0;
        let linhas = self.com_o_texto(|texto| {
            let linha = |q: &Quadro| {
                // SAFETY: o texto está aberto, e as letras cabem no espaço que o próprio PDFium pediu.
                unsafe {
                    let n = b.FPDFText_GetBoundedText(texto.cast(), q.x1, q.y2, q.x2, q.y1, std::ptr::null_mut(), 0);
                    let mut letras = vec![0u16; n.max(0) as usize];
                    b.FPDFText_GetBoundedText(texto.cast(), q.x1, q.y2, q.x2, q.y1, letras.as_mut_ptr(), n);
                    String::from_utf16_lossy(&letras).replace('\0', "")
                }
            };
            quadros.iter().map(linha).collect::<Vec<_>>()
        });
        linhas.unwrap_or_default().join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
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
