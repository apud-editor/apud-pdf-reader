//! Um Word de mentira: responde pela automação do Windows como o de verdade, escreve tudo o que lhe pedem e tem defeitos
//! de propósito. Quem o usa é tests/word.rs, que o copia com o nome WINWORD.EXE.
// Como o de verdade, não abre a janela preta: uma janela à vista quer dizer que a pessoa está usando o Word.
#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() {}

#[cfg(windows)]
fn main() {
    falso::servir()
}

#[cfg(windows)]
mod falso {
    use std::io::Write;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicI32, Ordering};
    use std::sync::LazyLock;
    use std::time::Duration;
    use windows::core::{implement, IUnknown, Interface, Ref, Result, BOOL, GUID, PCWSTR};
    use windows::Win32::Foundation::{CLASS_E_NOAGGREGATION, DISP_E_EXCEPTION, DISP_E_UNKNOWNNAME, E_FAIL, E_NOTIMPL, RPC_E_CALL_REJECTED};
    use windows::Win32::System::Com::*;
    use windows::Win32::System::Variant::{VARIANT, VT_BOOL, VT_BSTR, VT_ERROR, VT_I4};

    /// "WINWORD.EXE <defeito> <classe>".
    static DEFEITO: LazyLock<String> = LazyLock::new(|| std::env::args().nth(1).unwrap());
    static AQUI: LazyLock<PathBuf> = LazyLock::new(|| std::env::current_exe().unwrap().parent().unwrap().into());
    static ABERTOS: AtomicI32 = AtomicI32::new(0);
    static MACROS: AtomicI32 = AtomicI32::new(1);
    static CHAMADAS: AtomicI32 = AtomicI32::new(0);

    fn anotar(linha: &str) {
        let mut a = std::fs::OpenOptions::new().append(true).create(true).open(AQUI.join(format!("{}.txt", *DEFEITO))).unwrap();
        writeln!(a, "{linha}").unwrap();
    }

    pub fn servir() {
        anotar(&format!("subiu {}", std::process::id()));
        if *DEFEITO == "nao-sobe" {
            std::process::exit(1);
        }
        let classe = GUID::try_from(std::env::args().nth(2).unwrap().trim_matches(['{', '}'])).unwrap();
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).unwrap();
            // Como o Word: cada vez que alguém o chama, sobe outro.
            CoRegisterClassObject(&classe, &IClassFactory::from(Fabrica), CLSCTX_LOCAL_SERVER, REGCLS_SINGLEUSE).unwrap();
        }
        // Nada fica para trás, aconteça o que acontecer no teste.
        std::thread::sleep(Duration::from_secs(90));
    }

    #[implement(IClassFactory)]
    struct Fabrica;

    impl IClassFactory_Impl for Fabrica_Impl {
        fn CreateInstance(&self, fora: Ref<IUnknown>, iid: *const GUID, volta: *mut *mut core::ffi::c_void) -> Result<()> {
            if fora.is_some() {
                return Err(CLASS_E_NOAGGREGATION.into());
            }
            unsafe { IDispatch::from(Coisa).query(iid, volta).ok() }
        }
        fn LockServer(&self, _: BOOL) -> Result<()> {
            Ok(())
        }
    }

    /// O programa, a lista de documentos e o documento: os nomes não se repetem, e um objeto serve aos três.
    #[implement(IDispatch)]
    struct Coisa;

    const NOMES: [&str; 11] = ["Documents", "Count", "UserControl", "Visible", "DisplayAlerts", "AutomationSecurity", "Open", "ExportAsFixedFormat", "Close", "Quit", "Nada"];

    fn dizer(v: &VARIANT) -> String {
        // SAFETY: o tipo diz qual dos campos vale.
        unsafe {
            let dentro = &v.Anonymous.Anonymous;
            // "false" e 0 são coisas diferentes.
            match dentro.vt {
                VT_ERROR => "-".into(),
                VT_BSTR => dentro.Anonymous.bstrVal.to_string(),
                VT_BOOL => dentro.Anonymous.boolVal.as_bool().to_string(),
                VT_I4 => dentro.Anonymous.lVal.to_string(),
                outro => format!("tipo {}", outro.0),
            }
        }
    }

    impl IDispatch_Impl for Coisa_Impl {
        fn GetTypeInfoCount(&self) -> Result<u32> {
            Ok(0)
        }
        fn GetTypeInfo(&self, _: u32, _: u32) -> Result<ITypeInfo> {
            Err(E_NOTIMPL.into())
        }
        fn GetIDsOfNames(&self, _: *const GUID, nomes: *const PCWSTR, _: u32, _: u32, ids: *mut i32) -> Result<()> {
            let nome = unsafe { (*nomes).to_string() }.unwrap();
            let qual = NOMES.iter().position(|n| *n == nome).ok_or(DISP_E_UNKNOWNNAME)?;
            unsafe { *ids = qual as i32 };
            Ok(())
        }
        fn Invoke(&self, qual: i32, _: *const GUID, _: u32, como: DISPATCH_FLAGS, lista: *const DISPPARAMS, volta: *mut VARIANT, porque: *mut EXCEPINFO, _: *mut u32) -> Result<()> {
            let nome = NOMES[qual as usize];
            let mut valores = unsafe { std::slice::from_raw_parts((*lista).rgvarg, (*lista).cArgs as usize) }.to_vec();
            valores.reverse();
            if *DEFEITO == "ocupado" && CHAMADAS.fetch_add(1, Ordering::Relaxed) < 3 {
                return Err(RPC_E_CALL_REJECTED.into());
            }
            if como != DISPATCH_PROPERTYGET {
                anotar(&format!("{nome} {}", valores.iter().map(dizer).collect::<Vec<_>>().join(" | ")));
            }
            let responde: VARIANT = match (nome, como) {
                ("Documents", _) => IDispatch::from(Coisa).into(),
                ("Count", _) => ABERTOS.load(Ordering::Relaxed).into(),
                ("UserControl", _) => (*DEFEITO == "em-uso").into(),
                ("Visible", DISPATCH_PROPERTYGET) => false.into(),
                ("AutomationSecurity", DISPATCH_PROPERTYGET) => MACROS.load(Ordering::Relaxed).into(),
                ("AutomationSecurity", _) => {
                    if *DEFEITO != "macros" {
                        MACROS.store(dizer(&valores[0]).parse().unwrap(), Ordering::Relaxed);
                    }
                    VARIANT::default()
                }
                ("Open", _) => {
                    match DEFEITO.as_str() {
                        "trava" => std::thread::sleep(Duration::from_secs(60)),
                        "demora" => std::thread::sleep(Duration::from_secs(8)),
                        _ => {}
                    }
                    std::fs::copy(dizer(&valores[0]), AQUI.join(format!("{}.aberto", *DEFEITO))).unwrap();
                    ABERTOS.fetch_add(1, Ordering::Relaxed);
                    IDispatch::from(Coisa).into()
                }
                ("ExportAsFixedFormat", _) => {
                    if *DEFEITO == "falha" {
                        unsafe { porque.write(EXCEPINFO { scode: E_FAIL.0, bstrDescription: std::mem::ManuallyDrop::new("o Word não quis".into()), ..Default::default() }) };
                        return Err(DISP_E_EXCEPTION.into());
                    }
                    if *DEFEITO == "da-pessoa" {
                        // Ela abriu um arquivo dela, e veio cair justo aqui.
                        ABERTOS.fetch_add(1, Ordering::Relaxed);
                    }
                    std::fs::copy(AQUI.join("modelo.pdf"), dizer(&valores[0])).unwrap();
                    VARIANT::default()
                }
                ("Close", _) => {
                    ABERTOS.fetch_sub(1, Ordering::Relaxed);
                    VARIANT::default()
                }
                ("Quit", _) => {
                    std::thread::spawn(|| {
                        std::thread::sleep(Duration::from_millis(100));
                        std::process::exit(0);
                    });
                    VARIANT::default()
                }
                _ => VARIANT::default(),
            };
            if !volta.is_null() {
                unsafe { volta.write(responde) };
            }
            Ok(())
        }
    }

}
