//! As impressoras do Windows. Todo o `unsafe` de falar com elas mora aqui. Fora do Windows não há nenhuma.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Impressora {
    pub nome: String,
    pub padrao: bool,
}

/// Em pontos (1/72 de polegada), com o papel em pé.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Papel {
    pub largura: f64,
    pub altura: f64,
    /// Onde a impressora consegue pôr tinta, a partir do canto de cima, à esquerda.
    pub util: Util,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Util {
    pub x: f64,
    pub y: f64,
    pub largura: f64,
    pub altura: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OQueFaz {
    pub cor: bool,
    pub frente_e_verso: bool,
    /// O papel que está escolhido para ela no Windows.
    pub papel: Papel,
    /// Não imprime: grava um arquivo com este final ("pdf", "oxps", "prn"), e é preciso dizer onde.
    pub arquivo: Option<String>,
}

/// O que a impressora diz de si, quando algo nela pede a pessoa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Situacao {
    Desligada,
    SemPapel,
    PapelPreso,
    Aberta,
    SemTinta,
    Pausada,
    /// Um problema que ela não explicou.
    Atencao,
}

#[cfg(windows)]
pub use windows::{listar, o_que_faz, Impressao};

#[cfg(not(windows))]
pub use nenhuma::{listar, o_que_faz, Impressao};

#[cfg(not(windows))]
mod nenhuma {
    use super::{Impressora, OQueFaz, Situacao};
    use crate::falha::{Falha, Motivo};
    use crate::imprimir::{NoPapel, Trabalho};
    use crate::pdfium::{Imagem, Lugar, Tela};

    fn so_no_windows<T>() -> Result<T, Falha> {
        Err(Falha::nova(Motivo::ImpressoraSumiu, "só se imprime no Windows"))
    }

    pub fn listar() -> Result<Vec<Impressora>, Falha> {
        Ok(Vec::new())
    }

    pub fn o_que_faz(_nome: &str) -> Result<OQueFaz, Falha> {
        so_no_windows()
    }

    /// Nunca existe de verdade: `comecar` sempre falha.
    pub enum Impressao {}
    pub enum Folha {}

    impl Impressao {
        pub fn comecar(_trabalho: &Trabalho) -> Result<Self, Falha> {
            so_no_windows()
        }
        pub fn folha(&mut self) -> Result<Folha, Falha> {
            match *self {}
        }
        pub fn acabar(self) -> Result<Option<Situacao>, Falha> {
            match self {}
        }
    }

    impl Folha {
        pub fn lugar(&self, _p: &NoPapel) -> Lugar {
            match *self {}
        }
        pub fn colar(&self, _imagem: &Imagem, _lugar: Lugar) -> Result<(), Falha> {
            match *self {}
        }
        pub fn virar(self) -> Result<(), Falha> {
            match self {}
        }
    }

    impl Tela for Folha {
        fn alvo(&self) -> crate::pdfium::Alvo {
            match *self {}
        }
    }
}

#[cfg(windows)]
mod windows {
    use super::{Impressora, OQueFaz, Papel, Situacao, Util};
    use crate::falha::{Falha, Motivo};
    use crate::imprimir::{NoPapel, Trabalho};
    use crate::pdfium::{Alvo, Imagem, Lugar, Tela};
    use std::path::PathBuf;
    use std::ptr::{null, null_mut};
    use std::time::Duration;
    use windows_sys::Win32::Foundation::{
        ERROR_ACCESS_DENIED, ERROR_CANCELLED, ERROR_FILE_NOT_FOUND, ERROR_INSUFFICIENT_BUFFER, ERROR_INVALID_PRINTER_NAME, ERROR_PRINTER_DELETED,
        ERROR_PRINT_CANCELLED,
    };
    use windows_sys::Win32::Graphics::Gdi::*;
    use windows_sys::Win32::Graphics::Printing::*;
    use windows_sys::Win32::Storage::Xps::*;

    /// RPC_S_SERVER_UNAVAILABLE: quem responderia é o serviço de impressão.
    const SEM_RESPOSTA: u32 = 1722;

    fn para_o_windows(s: &str) -> Vec<u16> {
        s.encode_utf16().filter(|c| *c != 0).chain([0]).collect()
    }

    /// SAFETY: `p` é nulo ou aponta para um texto que acaba em zero.
    unsafe fn do_windows(p: *const u16) -> String {
        if p.is_null() {
            return String::new();
        }
        let tamanho = (0..).take_while(|i| *p.add(*i) != 0).count();
        String::from_utf16_lossy(std::slice::from_raw_parts(p, tamanho))
    }

    /// O último erro do Windows, como motivo e nas palavras dele.
    fn falhou() -> Falha {
        na_lingua_dele(std::io::Error::last_os_error())
    }

    fn na_lingua_dele(erro: std::io::Error) -> Falha {
        let motivo = match erro.raw_os_error().unwrap_or(0) as u32 {
            ERROR_CANCELLED | ERROR_PRINT_CANCELLED => Motivo::Cancelou,
            ERROR_INVALID_PRINTER_NAME | ERROR_PRINTER_DELETED | ERROR_FILE_NOT_FOUND => Motivo::ImpressoraSumiu,
            SEM_RESPOSTA => Motivo::SemServico,
            _ => Motivo::ImpressoraFalhou,
        };
        // "Acesso negado. (os error 5)": o número é para quem programa.
        let palavras = erro.to_string();
        let palavras = palavras.split(" (os error").next().unwrap_or_default().trim();
        Falha::nova(motivo, if erro.raw_os_error() == Some(0) { "" } else { palavras })
    }

    /// As funções do Windows que se chamam duas vezes: a primeira só diz de quantos bytes precisam. O espaço é de `u64`
    /// para as estruturas caírem no lugar certo da memória.
    fn em_duas_vezes(mut chama: impl FnMut(*mut u8, u32, *mut u32) -> i32) -> Result<Vec<u64>, Falha> {
        let mut precisa = 0;
        let mut espaco: Vec<u64> = Vec::new();
        // Mais de uma volta: a lista pode crescer entre uma chamada e outra.
        for _ in 0..4 {
            let bytes = (espaco.len() * 8) as u32;
            if chama(if bytes == 0 { null_mut() } else { espaco.as_mut_ptr().cast() }, bytes, &mut precisa) != 0 {
                return Ok(espaco);
            }
            if std::io::Error::last_os_error().raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER as i32) {
                return Err(falhou());
            }
            espaco = vec![0; precisa.div_ceil(8) as usize];
        }
        Err(falhou())
    }

    pub fn listar() -> Result<Vec<Impressora>, Falha> {
        let mut quantas = 0;
        // O nível 4 só lê o que o Windows já sabe: não espera uma impressora de rede que não responde.
        let espaco = em_duas_vezes(|p, tamanho, precisa| unsafe {
            EnumPrintersW(PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS, null(), 4, p, tamanho, precisa, &mut quantas)
        })?;
        let padrao = a_padrao();
        // SAFETY: o Windows acabou de escrever `quantas` estruturas no começo do espaço.
        let lista = unsafe { std::slice::from_raw_parts(espaco.as_ptr().cast::<PRINTER_INFO_4W>(), if espaco.is_empty() { 0 } else { quantas as usize }) };
        let nomes = lista.iter().map(|p| unsafe { do_windows(p.pPrinterName) });
        let mut lista: Vec<Impressora> = nomes.map(|nome| Impressora { padrao: padrao.as_ref() == Some(&nome), nome }).collect();
        lista.sort_by_key(|i| i.nome.to_lowercase());
        Ok(lista)
    }

    fn a_padrao() -> Option<String> {
        let mut nome = [0u16; 1024];
        let mut letras = nome.len() as u32;
        // SAFETY: `letras` diz o tamanho de `nome`.
        (unsafe { GetDefaultPrinterW(nome.as_mut_ptr(), &mut letras) } != 0).then(|| unsafe { do_windows(nome.as_ptr()) })
    }

    /// Uma impressora aberta. Fecha sozinha.
    struct Aberta {
        nome: Vec<u16>,
        dono: PRINTER_HANDLE,
    }

    impl Drop for Aberta {
        fn drop(&mut self) {
            unsafe { ClosePrinter(self.dono) };
        }
    }

    impl Aberta {
        fn abrir(nome: &str) -> Result<Self, Falha> {
            let nome = para_o_windows(nome);
            let mut dono = PRINTER_HANDLE { Value: null_mut() };
            // SAFETY: os dois ponteiros vivem durante a chamada.
            if unsafe { OpenPrinterW(nome.as_ptr(), &mut dono, null()) } == 0 {
                return Err(falhou());
            }
            Ok(Self { nome, dono })
        }

        /// O que está escolhido para ela no Windows, com o papel em pé. Os drivers guardam coisas deles depois da parte
        /// comum: por isso é um espaço do tamanho que ela pede, e não uma estrutura.
        fn escolhas(&self, muda: impl FnOnce(&mut DEVMODEW)) -> Result<Vec<u64>, Falha> {
            // SAFETY: o espaço tem o tamanho que o driver pediu, e nunca menos que a parte comum.
            unsafe {
                let nome = self.nome.as_ptr();
                let tamanho = DocumentPropertiesW(null_mut(), self.dono, nome, null_mut(), null(), 0);
                if tamanho <= 0 {
                    return Err(falhou());
                }
                let mut espaco = vec![0u64; (tamanho as usize).max(size_of::<DEVMODEW>()).div_ceil(8)];
                let modo = espaco.as_mut_ptr().cast::<DEVMODEW>();
                if DocumentPropertiesW(null_mut(), self.dono, nome, modo, null(), DM_OUT_BUFFER) < 0 {
                    return Err(falhou());
                }
                (*modo).dmFields |= DM_ORIENTATION;
                (*modo).Anonymous1.Anonymous1.dmOrientation = DMORIENT_PORTRAIT as i16;
                muda(&mut *modo);
                // O driver confere e acerta o que pedimos.
                if DocumentPropertiesW(null_mut(), self.dono, nome, modo, modo, DM_IN_BUFFER | DM_OUT_BUFFER) < 0 {
                    return Err(falhou());
                }
                Ok(espaco)
            }
        }

        fn porta(&self) -> String {
            let espaco = em_duas_vezes(|p, tamanho, precisa| unsafe { GetPrinterW(self.dono, 5, p, tamanho, precisa) });
            // SAFETY: o Windows acabou de escrever a estrutura no começo do espaço.
            espaco.ok().filter(|e| !e.is_empty()).map(|e| unsafe { do_windows((*e.as_ptr().cast::<PRINTER_INFO_5W>()).pPortName) }).unwrap_or_default()
        }

        fn situacao(&self) -> Option<Situacao> {
            let espaco = em_duas_vezes(|p, tamanho, precisa| unsafe { GetPrinterW(self.dono, 2, p, tamanho, precisa) }).ok().filter(|e| !e.is_empty())?;
            // SAFETY: como em `porta`.
            let (estado, jeito) = unsafe {
                let info = &*espaco.as_ptr().cast::<PRINTER_INFO_2W>();
                (info.Status, info.Attributes)
            };
            let tem = |bits: u32| estado & bits != 0;
            if tem(PRINTER_STATUS_OFFLINE | PRINTER_STATUS_NOT_AVAILABLE | PRINTER_STATUS_SERVER_OFFLINE) || jeito & PRINTER_ATTRIBUTE_WORK_OFFLINE != 0 {
                Some(Situacao::Desligada)
            } else if tem(PRINTER_STATUS_PAPER_OUT) {
                Some(Situacao::SemPapel)
            } else if tem(PRINTER_STATUS_PAPER_JAM) {
                Some(Situacao::PapelPreso)
            } else if tem(PRINTER_STATUS_DOOR_OPEN) {
                Some(Situacao::Aberta)
            } else if tem(PRINTER_STATUS_NO_TONER) {
                Some(Situacao::SemTinta)
            } else if tem(PRINTER_STATUS_PAUSED) {
                Some(Situacao::Pausada)
            } else if tem(PRINTER_STATUS_ERROR | PRINTER_STATUS_PAPER_PROBLEM | PRINTER_STATUS_USER_INTERVENTION) {
                Some(Situacao::Atencao)
            } else {
                None
            }
        }
    }

    /// Por onde se desenha. Quem o cria decide se é para medir ou para imprimir.
    struct Desenho(HDC);

    impl Drop for Desenho {
        fn drop(&mut self) {
            unsafe { DeleteDC(self.0) };
        }
    }

    impl Desenho {
        fn mede(&self, o_que: u32) -> i32 {
            unsafe { GetDeviceCaps(self.0, o_que as i32) }
        }

        fn papel(&self) -> Papel {
            let (x, y) = (72.0 / f64::from(self.mede(LOGPIXELSX).max(1)), 72.0 / f64::from(self.mede(LOGPIXELSY).max(1)));
            let m = |o_que, ponto: f64| (f64::from(self.mede(o_que)) * ponto * 100.0).round() / 100.0;
            Papel {
                largura: m(PHYSICALWIDTH, x),
                altura: m(PHYSICALHEIGHT, y),
                util: Util { x: m(PHYSICALOFFSETX, x), y: m(PHYSICALOFFSETY, y), largura: m(HORZRES, x), altura: m(VERTRES, y) },
            }
        }
    }

    pub fn o_que_faz(nome: &str) -> Result<OQueFaz, Falha> {
        let impressora = Aberta::abrir(nome)?;
        let modo = impressora.escolhas(|_| {})?;
        // SAFETY: `modo` veio do driver.
        let desenho = unsafe { CreateICW(null(), impressora.nome.as_ptr(), null(), modo.as_ptr().cast()) };
        if desenho.is_null() {
            return Err(falhou());
        }
        let desenho = Desenho(desenho);
        let papel = desenho.papel();
        if !(papel.util.largura > 0.0 && papel.util.altura > 0.0 && papel.largura >= papel.util.largura && papel.altura >= papel.util.altura) {
            return Err(Falha::nova(Motivo::ImpressoraFalhou, ""));
        }
        let porta = impressora.porta();
        let porta_do_windows = para_o_windows(&porta);
        // SAFETY: os nomes vivem durante a chamada, e estas perguntas não escrevem em lugar nenhum.
        let faz = |o_que| unsafe { DeviceCapabilitiesW(impressora.nome.as_ptr(), porta_do_windows.as_ptr(), o_que, null_mut(), null()) } == 1;
        Ok(OQueFaz { cor: faz(DC_COLORDEVICE), frente_e_verso: faz(DC_DUPLEX), papel, arquivo: final_do_arquivo(&porta, nome) })
    }

    fn final_do_arquivo(porta: &str, nome: &str) -> Option<String> {
        let e = |p: &str| porta.eq_ignore_ascii_case(p);
        if e("PORTPROMPT:") {
            return Some(if nome.to_lowercase().contains("xps") { "oxps" } else { "pdf" }.into());
        }
        (e("FILE:") || e("XPSPort:")).then(|| if e("FILE:") { "prn" } else { "oxps" }.into())
    }

    pub struct Impressao {
        desenho: Desenho,
        impressora: Aberta,
        acabou: bool,
        /// O último a se desfazer: antes disso, o Windows ainda segura o arquivo.
        sobra: Sobra,
    }

    /// O arquivo que o Windows cria, vazio, ao começar um trabalho, e que ficaria na pasta quando ele não vai até o fim.
    /// Não havia nada com esse nome antes ([`Impressao::comecar`] confere), e só o vazio se apaga.
    struct Sobra(Option<PathBuf>);

    impl Drop for Sobra {
        fn drop(&mut self) {
            let Some(arquivo) = &self.0 else { return };
            for _ in 0..20 {
                if std::fs::metadata(arquivo).is_ok_and(|m| m.is_file() && m.len() == 0) && std::fs::remove_file(arquivo).is_ok() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }

    impl Drop for Impressao {
        fn drop(&mut self) {
            if !self.acabou {
                // Tira da fila o que já tinha ido.
                unsafe { AbortDoc(self.desenho.0) };
            }
        }
    }

    /// Quanto o papel pode diferir do que a tela mostrou, em pontos: só o arredondamento.
    const FOLGA: f64 = 0.5;

    impl Impressao {
        pub fn comecar(t: &Trabalho) -> Result<Self, Falha> {
            let impressora = Aberta::abrir(&t.impressora)?;
            let modo = impressora.escolhas(|m| {
                // Só se pede o que ela diz que faz; as cópias vão prontas, uma depois da outra.
                if m.dmFields & DM_COLOR != 0 {
                    m.dmColor = if t.cor { DMCOLOR_COLOR } else { DMCOLOR_MONOCHROME };
                }
                if m.dmFields & DM_DUPLEX != 0 || t.frente_e_verso {
                    m.dmFields |= DM_DUPLEX;
                    m.dmDuplex = if t.frente_e_verso { DMDUP_VERTICAL } else { DMDUP_SIMPLEX };
                }
                if m.dmFields & DM_COPIES != 0 {
                    m.Anonymous1.Anonymous1.dmCopies = 1;
                }
            })?;
            // SAFETY: `modo` veio do driver; os textos vivem até o fim da função.
            let desenho = unsafe { CreateDCW(null(), impressora.nome.as_ptr(), null(), modo.as_ptr().cast()) };
            if desenho.is_null() {
                return Err(falhou());
            }
            let desenho = Desenho(desenho);
            let (agora, antes) = (desenho.papel(), t.papel);
            let perto = |a: f64, b: f64| (a - b).abs() <= FOLGA;
            let u = (agora.util, antes.util);
            if !(perto(agora.largura, antes.largura) && perto(agora.altura, antes.altura) && perto(u.0.x, u.1.x) && perto(u.0.y, u.1.y)) {
                return Err(Falha::nova(Motivo::ImpressoraMudou, format!("{antes:?} virou {agora:?}")));
            }
            if t.arquivo.as_ref().is_some_and(|a| a.exists()) {
                return Err(Falha::nova(Motivo::JaExiste, "já há um arquivo com esse nome"));
            }
            let nome = para_o_windows(&t.nome.chars().take(200).collect::<String>());
            let arquivo = t.arquivo.as_ref().map(|a| para_o_windows(&a.to_string_lossy()));
            let documento = DOCINFOW {
                cbSize: size_of::<DOCINFOW>() as i32,
                lpszDocName: nome.as_ptr(),
                lpszOutput: arquivo.as_ref().map_or(null(), |a| a.as_ptr()),
                lpszDatatype: null(),
                fwType: 0,
            };
            // SAFETY: a estrutura e os textos dela vivem durante a chamada.
            if unsafe { StartDocW(desenho.0, &documento) } <= 0 {
                let erro = std::io::Error::last_os_error();
                let pasta_negou = t.arquivo.is_some() && erro.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32);
                let falha = na_lingua_dele(erro);
                return Err(if pasta_negou { Falha { motivo: Motivo::SoLeitura, ..falha } } else { falha });
            }
            Ok(Self { desenho, impressora, acabou: false, sobra: Sobra(t.arquivo.clone()) })
        }

        /// Uma folha nova na impressora.
        pub fn folha(&mut self) -> Result<Folha, Falha> {
            if unsafe { StartPage(self.desenho.0) } <= 0 {
                return Err(falhou());
            }
            Ok(Folha {
                desenho: self.desenho.0,
                pontos: (f64::from(self.desenho.mede(LOGPIXELSX)) / 72.0, f64::from(self.desenho.mede(LOGPIXELSY)) / 72.0),
                comeco: (f64::from(self.desenho.mede(PHYSICALOFFSETX)), f64::from(self.desenho.mede(PHYSICALOFFSETY))),
            })
        }

        pub fn acabar(mut self) -> Result<Option<Situacao>, Falha> {
            if unsafe { EndDoc(self.desenho.0) } <= 0 {
                return Err(falhou());
            }
            self.acabou = true;
            self.sobra.0 = None;
            Ok(self.impressora.situacao())
        }
    }

    /// O lado que se está imprimindo. Só vale até a [`Impressao`] pedir outro.
    pub struct Folha {
        desenho: HDC,
        /// Pontos da impressora por ponto do PDF.
        pontos: (f64, f64),
        /// Onde a impressora começa a contar, a partir do canto do papel.
        comeco: (f64, f64),
    }

    impl Tela for Folha {
        fn alvo(&self) -> Alvo {
            Alvo::Impressora(self.desenho)
        }
    }

    impl Folha {
        pub fn lugar(&self, p: &NoPapel) -> Lugar {
            // Arredonda os dois lados, e não o tamanho: duas páginas encostadas continuam encostadas.
            let x = |v: f64| (v * self.pontos.0 - self.comeco.0).round() as i32;
            let y = |v: f64| (v * self.pontos.1 - self.comeco.1).round() as i32;
            Lugar { x: x(p.x), y: y(p.y), largura: (x(p.x + p.largura) - x(p.x)).max(1), altura: (y(p.y + p.altura) - y(p.y)).max(1), giro: p.giro }
        }

        pub fn colar(&self, imagem: &Imagem, l: Lugar) -> Result<(), Falha> {
            let (largura, altura) = imagem.medidas();
            // SAFETY: é uma estrutura só de números; altura negativa quer dizer "de cima para baixo", como o PDFium faz.
            let mut como: BITMAPINFO = unsafe { std::mem::zeroed() };
            como.bmiHeader = BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: largura,
                biHeight: -altura,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..como.bmiHeader
            };
            // SAFETY: a imagem tem quatro bytes por ponto, sem sobra no fim da linha (`Motor::imagem`).
            let deu = unsafe {
                SetStretchBltMode(self.desenho, HALFTONE);
                StretchDIBits(self.desenho, l.x, l.y, l.largura, l.altura, 0, 0, largura, altura, imagem.bytes().as_ptr().cast(), &como, DIB_RGB_COLORS, SRCCOPY)
            };
            if deu == 0 { Err(falhou()) } else { Ok(()) }
        }

        pub fn virar(self) -> Result<(), Falha> {
            if unsafe { EndPage(self.desenho) } <= 0 { Err(falhou()) } else { Ok(()) }
        }
    }
}
