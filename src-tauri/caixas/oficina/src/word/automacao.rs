//! A conversa com o Word, pela automação do Windows (COM): sobe um Word só nosso, sem janela, e pede o PDF a ele. Tudo
//! aqui roda no processo separado, que se pode largar se o Word travar.

use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use windows::core::{BOOL, BSTR, GUID, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, DISP_E_EXCEPTION, DISP_E_PARAMNOTFOUND, FILETIME, HWND, LPARAM, RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER};
use windows::Win32::System::Com::Marshal::{CoMarshalInterface, CoReleaseMarshalData};
use windows::Win32::System::Com::{
    CLSIDFromProgID, CoCreateInstance, CoInitializeEx, IDispatch, CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED, DISPATCH_FLAGS, DISPATCH_METHOD, DISPATCH_PROPERTYGET, DISPATCH_PROPERTYPUT, DISPPARAMS, EXCEPINFO,
    MSHCTX_LOCAL, MSHLFLAGS_NORMAL, STREAM_SEEK_SET,
};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Ole::DISPID_PROPERTYPUT;
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CLASSES_ROOT, REG_ROUTINE_FLAGS, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6432KEY, RRF_SUBKEY_WOW6464KEY};
use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE};
use windows::Win32::System::Variant::{VARIANT, VT_BOOL, VT_DISPATCH, VT_ERROR, VT_I2, VT_I4};
use windows::Win32::UI::Shell::SHCreateMemStream;
use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};

/// Outros programas (o WPS, por exemplo) respondem pelo nome do Word. O de verdade é este.
const PROGRAMA: &str = "WINWORD.EXE";
/// Uma senha que ninguém pôs: num arquivo com senha, o Word recusa em vez de perguntar, escondido.
const SENHA_NENHUMA: &str = "apud-sem-senha";
/// O Word responde "agora não" enquanto arruma as coisas dele.
const OCUPADO: Duration = Duration::from_secs(60);
/// Quanto se espera, depois do "sair", para ele largar o arquivo.
const SAIDA: Duration = Duration::from_secs(8);

/// Se este computador tem o Word. `nome`: "Word.Application".
pub fn instalado(nome: &str) -> bool {
    let Some(classe) = registro(&format!("{nome}\\CLSID"), REG_ROUTINE_FLAGS(0)) else { return false };
    [RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY].into_iter().filter_map(|vista| registro(&format!("CLSID\\{classe}\\LocalServer32"), vista)).any(|linha| onde_esta(&linha).is_some_and(|p| p.is_file()))
}

/// Do comando que o sobe ("C:\…\WINWORD.EXE" /Automation), só o arquivo.
fn onde_esta(linha: &str) -> Option<PathBuf> {
    let fim = linha.to_ascii_uppercase().find(PROGRAMA)? + PROGRAMA.len();
    Some(linha.get(..fim)?.trim_start_matches([' ', '"']).into())
}

fn registro(chave: &str, vista: REG_ROUTINE_FLAGS) -> Option<String> {
    let chave = HSTRING::from(chave);
    let mut valor = [0u16; 1024];
    let mut bytes = size_of_val(&valor) as u32;
    // SAFETY: o tamanho do que recebe vai junto.
    unsafe { RegGetValueW(HKEY_CLASSES_ROOT, &chave, PCWSTR::null(), RRF_RT_REG_SZ | vista, None, Some(valor.as_mut_ptr().cast()), Some(&mut bytes)) }.ok().ok()?;
    let texto = String::from_utf16_lossy(&valor[..bytes as usize / 2]);
    Some(texto.trim_end_matches('\0').to_string())
}

/// Um processo do Word. A hora em que nasceu distingue dois com o mesmo número.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Processo {
    numero: u32,
    nasceu: u64,
}

fn processos() -> Vec<Processo> {
    let mut saida = Vec::new();
    // SAFETY: a lista é nossa e se fecha no fim.
    unsafe {
        let Ok(lista) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return saida };
        let mut um = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut tem = Process32FirstW(lista, &mut um).is_ok();
        while tem {
            let nome = String::from_utf16_lossy(&um.szExeFile);
            if nome.trim_end_matches('\0').eq_ignore_ascii_case(PROGRAMA) {
                saida.extend(nascimento(um.th32ProcessID).map(|nasceu| Processo { numero: um.th32ProcessID, nasceu }));
            }
            tem = Process32NextW(lista, &mut um).is_ok();
        }
        let _ = CloseHandle(lista);
    }
    saida
}

/// `None` também quando ele já acabou.
fn nascimento(numero: u32) -> Option<u64> {
    // SAFETY: o processo só se consulta, e se larga em seguida.
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, numero).ok()?;
        let [mut nasceu, mut morreu, mut a, mut b] = [FILETIME::default(); 4];
        let deu = GetProcessTimes(p, &mut nasceu, &mut morreu, &mut a, &mut b);
        let _ = CloseHandle(p);
        deu.ok()?;
        let junto = |t: FILETIME| (t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64;
        // Quem ainda está de pé não tem hora de morte.
        (junto(morreu) == 0).then(|| junto(nasceu))
    }
}

/// Uma janela à vista é de alguém: ou a pessoa está usando este Word, ou ele quer dizer algo a ela.
fn tem_janela(numero: u32) -> bool {
    struct Busca(u32, bool);
    unsafe extern "system" fn uma(janela: HWND, busca: LPARAM) -> BOOL {
        let busca = &mut *(busca.0 as *mut Busca);
        let mut dono = 0;
        GetWindowThreadProcessId(janela, Some(&mut dono));
        busca.1 |= dono == busca.0 && IsWindowVisible(janela).as_bool();
        (!busca.1).into()
    }
    let mut busca = Busca(numero, false);
    // SAFETY: `busca` vive mais que a chamada.
    let _ = unsafe { EnumWindows(Some(uma), LPARAM(&mut busca as *mut Busca as isize)) };
    busca.1
}

fn diario(o_que: String) {
    use std::io::Write;
    if let Ok(mut a) = std::fs::OpenOptions::new().append(true).create(true).open(std::env::temp_dir().join("diario-do-word.txt")) {
        let _ = writeln!(a, "{:?} {} {o_que}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis(), std::process::id());
    }
}

fn janelas(numero: u32) -> String {
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    struct Busca(u32, String);
    unsafe extern "system" fn uma(janela: HWND, busca: LPARAM) -> BOOL {
        let busca = &mut *(busca.0 as *mut Busca);
        let mut dono = 0;
        GetWindowThreadProcessId(janela, Some(&mut dono));
        if dono == busca.0 {
            let mut nome = [0u16; 200];
            let n = GetClassNameW(janela, &mut nome);
            busca.1 += &format!("[{} {}]", String::from_utf16_lossy(&nome[..n as usize]), IsWindowVisible(janela).as_bool());
        }
        true.into()
    }
    let mut busca = Busca(numero, String::new());
    let _ = unsafe { EnumWindows(Some(uma), LPARAM(&mut busca as *mut Busca as isize)) };
    busca.1
}

/// Só um Word que nós abrimos, e que ninguém está vendo.
fn matar(p: Processo) {
    diario(format!("matar {p:?} nasceu {:?} janelas {}", nascimento(p.numero), janelas(p.numero)));
    if nascimento(p.numero) != Some(p.nasceu) || tem_janela(p.numero) {
        return;
    }
    // SAFETY: confere de novo quem é antes de encerrar.
    unsafe {
        let Ok(dele) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, false, p.numero) else { return };
        let mut nome = [0u16; 1024];
        let mut quanto = nome.len() as u32;
        let sabe = QueryFullProcessImageNameW(dele, PROCESS_NAME_WIN32, PWSTR(nome.as_mut_ptr()), &mut quanto).is_ok();
        if sabe && Path::new(&String::from_utf16_lossy(&nome[..quanto as usize])).file_name().is_some_and(|n| n.eq_ignore_ascii_case(PROGRAMA)) {
            let _ = TerminateProcess(dele, 1);
        }
        let _ = CloseHandle(dele);
    }
}

/// O Word que este processo abriu, para fechá-lo mesmo que o leitor suma no meio.
static NOSSO: Mutex<Option<(Processo, PathBuf)>> = Mutex::new(None);

fn nosso() -> MutexGuard<'static, Option<(Processo, PathBuf)>> {
    NOSSO.lock().unwrap_or_else(|e| e.into_inner())
}

/// O leitor fechou, e este processo vai junto.
pub fn ao_sumir() {
    if let Some((p, pasta)) = nosso().take() {
        matar(p);
        std::thread::sleep(Duration::from_millis(300));
        let _ = std::fs::remove_dir_all(pasta);
    }
}

/// O mesmo, do lado do leitor, quando este processo é que travou. O número dele ficou escrito na pasta.
pub fn matar_o_da(pasta: &Path) {
    let escrito = std::fs::read_to_string(pasta.join(NUMERO)).unwrap_or_default();
    if let Some((numero, nasceu)) = escrito.split_once(' ').and_then(|(n, h)| Some((n.parse().ok()?, h.parse().ok()?))) {
        matar(Processo { numero, nasceu });
    }
}

const NUMERO: &str = "word.txt";

type Feito<T> = Result<T, String>;

/// Um objeto do Word, chamado pelo nome do que se quer dele.
#[derive(Clone)]
struct Coisa(IDispatch);

impl Coisa {
    fn chamar(&self, nome: &str, como: DISPATCH_FLAGS, valores: Vec<VARIANT>) -> Feito<VARIANT> {
        let inicio = Instant::now();
        let mut valores = valores;
        // O Word os quer de trás para a frente.
        valores.reverse();
        loop {
            let (mut volta, mut porque) = (VARIANT::default(), EXCEPINFO::default());
            // SAFETY: as listas vivem até o fim da chamada, com os tamanhos certos.
            let deu = unsafe {
                let largo = HSTRING::from(nome);
                let mut qual = 0;
                self.0.GetIDsOfNames(&GUID::zeroed(), &PCWSTR(largo.as_ptr()), 1, 0, &mut qual).and_then(|()| {
                    let mut por = DISPID_PROPERTYPUT;
                    let mut lista = DISPPARAMS { rgvarg: valores.as_mut_ptr(), cArgs: valores.len() as u32, ..Default::default() };
                    if como == DISPATCH_PROPERTYPUT {
                        (lista.rgdispidNamedArgs, lista.cNamedArgs) = (&mut por, 1);
                    }
                    self.0.Invoke(qual, &GUID::zeroed(), 0, como, &lista, Some(&mut volta), Some(&mut porque), None)
                })
            };
            // SAFETY: os três textos são nossos agora, e se largam aqui.
            let [texto, _, _] = unsafe { [&mut porque.bstrDescription, &mut porque.bstrSource, &mut porque.bstrHelpFile].map(|t| std::mem::ManuallyDrop::take(t)) };
            match deu {
                Err(e) if [RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER].contains(&e.code()) && inicio.elapsed() < OCUPADO => std::thread::sleep(Duration::from_millis(200)),
                Err(e) if e.code() == DISP_E_EXCEPTION => return Err(format!("{nome}: {texto} ({:#x})", porque.scode)),
                Err(e) => return Err(format!("{nome}: {} ({:#x})", e.message(), e.code().0)),
                Ok(()) => return Ok(volta),
            }
        }
    }

    fn fazer(&self, nome: &str, valores: Vec<VARIANT>) -> Feito<VARIANT> {
        self.chamar(nome, DISPATCH_METHOD, valores)
    }

    fn por(&self, nome: &str, valor: impl Into<VARIANT>) -> Feito<()> {
        self.chamar(nome, DISPATCH_PROPERTYPUT, vec![valor.into()]).map(drop)
    }

    fn numero(&self, nome: &str) -> Feito<i32> {
        inteiro(&self.chamar(nome, DISPATCH_PROPERTYGET, vec![])?).ok_or_else(|| format!("{nome}: não é um número"))
    }

    fn sim(&self, nome: &str) -> Feito<bool> {
        self.numero(nome).map(|n| n != 0)
    }

    fn coisa(&self, nome: &str) -> Feito<Coisa> {
        coisa(self.chamar(nome, DISPATCH_PROPERTYGET, vec![])?).ok_or_else(|| format!("{nome}: não é um objeto"))
    }
}

fn coisa(v: VARIANT) -> Option<Coisa> {
    // SAFETY: o tipo diz qual dos campos vale.
    unsafe {
        let dentro = &v.Anonymous.Anonymous;
        (dentro.vt == VT_DISPATCH).then(|| (*dentro.Anonymous.pdispVal).clone()).flatten().map(Coisa)
    }
}

/// Um número ou um sim, que o Windows guarda como -1.
fn inteiro(v: &VARIANT) -> Option<i32> {
    // SAFETY: o tipo diz qual dos campos vale.
    unsafe {
        let dentro = &v.Anonymous.Anonymous;
        match dentro.vt {
            VT_I4 => Some(dentro.Anonymous.lVal),
            VT_I2 => Some(dentro.Anonymous.iVal.into()),
            VT_BOOL => Some(dentro.Anonymous.boolVal.0.into()),
            _ => None,
        }
    }
}

/// O que não se diz: vale o que o Word faria.
fn nada() -> VARIANT {
    let mut v = VARIANT::default();
    // SAFETY: um código de erro é só um número.
    unsafe {
        let dentro = &mut *v.Anonymous.Anonymous;
        dentro.vt = VT_ERROR;
        dentro.Anonymous.scode = DISP_E_PARAMNOTFOUND.0;
    }
    v
}

fn caminho(p: &Path) -> VARIANT {
    BSTR::from_wide(&HSTRING::from(p)).into()
}

/// Onde a referência de um objeto diz em que processo ele mora: os 16 bits de baixo do número, no primeiro lugar no
/// Windows e no segundo no Wine.
fn metades_do_numero(de: &IDispatch) -> Option<[u16; 2]> {
    // SAFETY: a referência se escreve na memória, se lê e se desfaz.
    unsafe {
        let fluxo = SHCreateMemStream(None)?;
        CoMarshalInterface(&fluxo, &<IDispatch as windows::core::Interface>::IID, de, MSHCTX_LOCAL.0 as u32, None, MSHLFLAGS_NORMAL.0 as u32).ok()?;
        let mut b = [0u8; 64];
        let mut veio = 0;
        fluxo.Seek(0, STREAM_SEEK_SET, None).ok()?;
        let leu = fluxo.Read(b.as_mut_ptr() as *mut c_void, b.len() as u32, Some(&mut veio));
        fluxo.Seek(0, STREAM_SEEK_SET, None).ok()?;
        let _ = CoReleaseMarshalData(&fluxo);
        // "MEOW", o tipo, a interface, e só então o endereço do objeto, com o número no meio.
        (leu.is_ok() && veio >= 64 && b.starts_with(b"MEOW") && b[4] == 1).then(|| [u16::from_le_bytes([b[52], b[53]]), u16::from_le_bytes([b[54], b[55]])])
    }
}

/// O Word aberto por nós. Serve a vários arquivos.
pub struct Word {
    app: Coisa,
    processo: Processo,
}

// SAFETY: quem o usa está sempre no apartamento de várias linhas (COINIT_MULTITHREADED), onde o objeto vale para todas.
unsafe impl Send for Word {}

impl Word {
    /// Só devolve um Word que não existia antes e que não tem nada aberto. Se vier o da pessoa, ele fica como está.
    pub fn abrir(nome: &str, pasta: &Path) -> Feito<Self> {
        // SAFETY: a primeira chamada de COM desta linha.
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok().map_err(|e| e.message())?;
        let antes = processos();
        // SAFETY: cria um objeto que se larga sozinho.
        let app: IDispatch = unsafe { CLSIDFromProgID(&HSTRING::from(nome)).and_then(|c| CoCreateInstance(&c, None, CLSCTX_LOCAL_SERVER)) }.map_err(|e| format!("o Word não subiu: {}", e.message()))?;
        let (metades, app) = (metades_do_numero(&app), Coisa(app));
        let novos: Vec<_> = processos().into_iter().filter(|p| !antes.contains(p)).collect();
        let em_uso = app.sim("UserControl")? || app.coisa("Documents")?.numero("Count")? != 0 || app.sim("Visible")?;
        if em_uso || novos.is_empty() {
            return Err("o Word que respondeu já está em uso".into());
        }
        let candidatos: Vec<_> = novos.iter().filter(|p| metades.is_none_or(|m| m[0] == u16::MAX || m.contains(&(p.numero as u16)))).collect();
        let [&processo] = candidatos[..] else {
            let _ = app.fazer("Quit", vec![0.into()]);
            return Err(format!("não se sabe qual é o Word que abrimos: {novos:?}, {metades:?}"));
        };
        *nosso() = Some((processo, pasta.into()));
        let _ = std::fs::write(pasta.join(NUMERO), format!("{} {}", processo.numero, processo.nasceu));
        let word = Self { app, processo };
        word.app.por("DisplayAlerts", 0)?;
        // Nem as macros assinadas. Sem isto, nada se abre.
        word.app.por("AutomationSecurity", 3)?;
        if word.app.numero("AutomationSecurity")? != 3 {
            return Err("o Word não desligou as macros".into());
        }
        Ok(word)
    }

    fn quantos(&self) -> Feito<i32> {
        self.app.coisa("Documents")?.numero("Count")
    }

    /// `parou`: a pessoa desistiu. Olha-se entre um passo e outro, que é quando dá para o Word parar direito.
    pub fn exportar(&self, copia: &Path, pdf: &Path, parou: impl Fn() -> bool) -> Feito<()> {
        if parou() {
            return Err("a pessoa parou".into());
        }
        let abertos = self.app.coisa("Documents")?;
        let aberto = abertos.fazer(
            "Open",
            vec![
                caminho(copia),
                false.into(), // sem confirmar a conversão
                true.into(),  // só para leitura
                false.into(), // fora da lista de recentes
                SENHA_NENHUMA.into(),
                SENHA_NENHUMA.into(),
                false.into(),
                SENHA_NENHUMA.into(),
                SENHA_NENHUMA.into(),
                nada(),
                nada(),
                false.into(), // sem janela
                nada(),
                nada(),
                true.into(), // sem perguntar a codificação
            ],
        )?;
        let documento = coisa(aberto).ok_or("o Word não abriu o arquivo")?;
        let feito = if parou() { Err("a pessoa parou".into()) } else { self.pedir_pdf(&documento, pdf) };
        let fechou = documento.fazer("Close", vec![0.into()]);
        feito.and(fechou.map(drop))
    }

    fn pedir_pdf(&self, documento: &Coisa, pdf: &Path) -> Feito<()> {
        documento
            .fazer(
                "ExportAsFixedFormat",
                vec![
                    caminho(pdf),
                    17.into(),    // PDF
                    false.into(), // sem abrir depois
                    0.into(),     // para imprimir
                    0.into(),     // inteiro
                    1.into(),
                    1.into(),
                    0.into(), // só o documento, sem comentários nem marcas de revisão
                    true.into(),
                    true.into(),
                    1.into(),    // os títulos viram o sumário
                    true.into(), // com a estrutura do texto, para quem ouve
                    true.into(), // a letra que não se pode levar vira desenho
                    false.into(),
                ],
            )
            .map(drop)
    }
}

impl Drop for Word {
    fn drop(&mut self) {
        // Se a pessoa abriu um arquivo dela justo neste Word, ele agora é dela: aparece e fica.
        diario(format!("largar {:?} quantos {:?} janelas {}", self.processo, self.quantos(), janelas(self.processo.numero)));
        let livre = self.quantos().is_ok_and(|n| n == 0) && !tem_janela(self.processo.numero);
        if livre {
            let saiu = self.app.fazer("Quit", vec![0.into()]);
            diario(format!("Quit {:?}", saiu.map(drop)));
            let inicio = Instant::now();
            while nascimento(self.processo.numero) == Some(self.processo.nasceu) && inicio.elapsed() < SAIDA {
                std::thread::sleep(Duration::from_millis(50));
            }
            matar(self.processo);
        } else if self.quantos().is_ok_and(|n| n > 0) {
            let _ = self.app.por("Visible", true);
        } else {
            matar(self.processo);
        }
        // O que ficou de pé já não é nosso: ninguém mais pode encerrá-lo.
        if let Some((_, pasta)) = nosso().take() {
            let _ = std::fs::remove_file(pasta.join(NUMERO));
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn acha_o_arquivo_no_comando() {
        for linha in ["\"C:\\Program Files\\Microsoft Office\\Root\\Office16\\WINWORD.EXE\" /Automation", "C:\\Program Files\\Microsoft Office\\Root\\Office16\\winword.exe /Automation", " C:\\Program Files\\Microsoft Office\\Root\\Office16\\WINWORD.EXE"] {
            assert!(onde_esta(linha).unwrap().to_str().unwrap().eq_ignore_ascii_case("C:\\Program Files\\Microsoft Office\\Root\\Office16\\WINWORD.EXE"), "{linha}");
        }
        assert_eq!(onde_esta("\"C:\\WPS Office\\wps.exe\" /Automation"), None);
        assert!(!instalado("Nao.Existe"));
    }

    #[test]
    fn um_processo_que_nao_e_o_word_nunca_se_encerra() {
        let mut outro = std::process::Command::new("cmd").args(["/c", "pause"]).stdin(std::process::Stdio::piped()).spawn().unwrap();
        let nasceu = nascimento(outro.id()).unwrap();
        matar(Processo { numero: outro.id(), nasceu });
        assert!(outro.try_wait().unwrap().is_none());
        outro.kill().unwrap();
    }
}
