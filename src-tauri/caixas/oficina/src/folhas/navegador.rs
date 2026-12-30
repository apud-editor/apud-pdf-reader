//! O navegador do Windows, sem janela e sem rede. Fica aberto nesta oficina: o segundo arquivo não espera ele subir.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;
use std::rc::Rc;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    wait_with_pump, CallDevToolsProtocolMethodCompletedHandler, CoTaskMemPWSTR, CoreWebView2EnvironmentOptions, CreateCoreWebView2ControllerCompletedHandler, CreateCoreWebView2EnvironmentCompletedHandler,
    Error, ExecuteScriptCompletedHandler, NavigationCompletedEventHandler, NavigationStartingEventHandler, WebResourceRequestedEventHandler,
};
use windows::core::{Interface, HSTRING, PWSTR};
use windows::Win32::Foundation::{E_FAIL, E_POINTER, RECT};
use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::SHCreateMemStream;
use windows::Win32::UI::WindowsAndMessaging::HWND_MESSAGE;

type Feito<T> = Result<T, Error>;

/// Um endereço que não existe: quem responde por ele é este arquivo.
const CASA: &str = "https://folhas.invalid/";
/// Nada de fora, e nada que rode.
const REGRA: &str = "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'";
/// Nem nome de site o navegador procura, e ele não fala com ninguém por conta própria.
const SEM_REDE: &str = "--host-resolver-rules=\"MAP * ~NOTFOUND\" --disable-background-networking --disable-component-update --disable-domain-reliability --disable-sync --no-pings --no-first-run --disable-features=msSmartScreenProtection";
/// Quanto encolhe: as folhas vêm com dez pontos de tela para cada ponto do papel (`ESCALA`, em src/conversor/word/index.ts).
const ESCALA: f64 = 4.0 / 30.0;
/// Quanto se espera pelas letras depois que a página carregou.
const LETRAS: Duration = Duration::from_secs(20);

type Servidas = Rc<RefCell<HashMap<String, (String, Vec<u8>)>>>;

struct Navegador {
    controle: ICoreWebView2Controller,
    pagina: ICoreWebView2,
    partes: Servidas,
}

impl Drop for Navegador {
    fn drop(&mut self) {
        // SAFETY: fecha o navegador que esta oficina abriu.
        let _ = unsafe { self.controle.Close() };
    }
}

thread_local! {
    static ABERTO: RefCell<Option<Navegador>> = const { RefCell::new(None) };
}

pub fn imprimir(pasta: &Path, partes: &[(String, String, &[u8])]) -> Feito<Vec<u8>> {
    ABERTO.with_borrow_mut(|vaga| {
        if vaga.is_none() {
            *vaga = Some(Navegador::abrir(pasta)?);
        }
        let feito = vaga.as_ref().unwrap().imprimir(partes);
        if feito.is_err() {
            *vaga = None;
        }
        feito
    })
}

fn falhou(o_que: &str) -> Error {
    Error::WindowsError(windows::core::Error::new(E_FAIL, o_que))
}

impl Navegador {
    fn abrir(pasta: &Path) -> Feito<Self> {
        // SAFETY: chamadas do WebView2 na linha que o criou, que é a que roda os avisos dele.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let opcoes = CoreWebView2EnvironmentOptions::default();
            opcoes.set_additional_browser_arguments(SEM_REDE.into());
            let opcoes: ICoreWebView2EnvironmentOptions = opcoes.into();
            let pasta = HSTRING::from(pasta);
            let ambiente: ICoreWebView2Environment = esperar(|manda| {
                CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
                    Box::new(move |aviso| CreateCoreWebView2EnvironmentWithOptions(None, &pasta, &opcoes, &aviso).map_err(Error::WindowsError)),
                    Box::new(move |erro, ambiente| manda(erro.and_then(|()| ambiente.ok_or(E_POINTER.into())))),
                )
            })?;
            // Sem guardar nada: nem o que passou pela página, nem que ela existiu.
            let da_janela = ambiente.cast::<ICoreWebView2Environment10>()?.CreateCoreWebView2ControllerOptions()?;
            da_janela.SetIsInPrivateModeEnabled(true)?;
            let dono = ambiente.cast::<ICoreWebView2Environment10>()?;
            let controle: ICoreWebView2Controller = esperar(|manda| {
                CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
                    Box::new(move |aviso| dono.CreateCoreWebView2ControllerWithOptions(HWND_MESSAGE, &da_janela, &aviso).map_err(Error::WindowsError)),
                    Box::new(move |erro, controle| manda(erro.and_then(|()| controle.ok_or(E_POINTER.into())))),
                )
            })?;
            controle.SetBounds(RECT { left: 0, top: 0, right: 1200, bottom: 1600 })?;
            let pagina = controle.CoreWebView2()?;
            let ajustes = pagina.Settings()?;
            ajustes.SetIsScriptEnabled(false)?;
            ajustes.SetAreDefaultScriptDialogsEnabled(false)?;
            ajustes.SetIsWebMessageEnabled(false)?;
            ajustes.SetAreHostObjectsAllowed(false)?;
            if let Ok(a) = ajustes.cast::<ICoreWebView2Settings8>() {
                a.SetIsReputationCheckingRequired(false)?;
            }
            let partes = Servidas::default();
            servir(&ambiente, &pagina, partes.clone())?;
            let mut ficha = 0;
            pagina.add_NavigationStarting(
                &NavigationStartingEventHandler::create(Box::new(|_, a| {
                    if let Some(a) = a {
                        let mut u = PWSTR::null();
                        a.Uri(&mut u)?;
                        if CoTaskMemPWSTR::from(u).to_string() != CASA {
                            a.SetCancel(true)?;
                        }
                    }
                    Ok(())
                })),
                &mut ficha,
            )?;
            Ok(Self { controle, pagina, partes })
        }
    }

    fn imprimir(&self, partes: &[(String, String, &[u8])]) -> Feito<Vec<u8>> {
        *self.partes.borrow_mut() = partes.iter().map(|(n, t, b)| (n.clone(), (t.clone(), b.to_vec()))).collect();
        let feito = self.ir().and_then(|()| self.pdf());
        self.partes.borrow_mut().clear();
        feito
    }

    fn ir(&self) -> Feito<()> {
        let (manda, chegou) = mpsc::channel();
        let mut ficha = 0;
        // SAFETY: como em `abrir`.
        unsafe {
            let aviso = NavigationCompletedEventHandler::create(Box::new(move |_, a| {
                let mut deu = windows::core::BOOL(0);
                if let Some(a) = a {
                    a.IsSuccess(&mut deu)?;
                }
                let _ = manda.send(deu.as_bool());
                Ok(())
            }));
            self.pagina.add_NavigationCompleted(&aviso, &mut ficha)?;
            self.pagina.Navigate(&HSTRING::from(CASA))?;
            let deu = wait_with_pump(chegou);
            self.pagina.remove_NavigationCompleted(ficha)?;
            if !deu? {
                return Err(falhou("a página não abriu"));
            }
        }
        // As figuras já chegaram; as letras podem vir depois.
        let inicio = Instant::now();
        while self.perguntar("document.fonts.status")? != "\"loaded\"" {
            if inicio.elapsed() > LETRAS {
                return Err(falhou("as letras não chegaram"));
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        Ok(())
    }

    /// Uma pergunta nossa: o que vem na página não roda.
    fn perguntar(&self, o_que: &str) -> Feito<String> {
        let (pagina, o_que) = (self.pagina.clone(), HSTRING::from(o_que));
        esperar(|manda| {
            ExecuteScriptCompletedHandler::wait_for_async_operation(
                // SAFETY: como em `abrir`.
                Box::new(move |aviso| unsafe { pagina.ExecuteScript(&o_que, &aviso) }.map_err(Error::WindowsError)),
                Box::new(move |erro, resposta| manda(erro.map(|()| resposta))),
            )
        })
    }

    fn pdf(&self) -> Feito<Vec<u8>> {
        let pagina = self.pagina.clone();
        let como = serde_json::json!({
            "preferCSSPageSize": true, "printBackground": true, "generateTaggedPDF": true, "generateDocumentOutline": true,
            "scale": ESCALA, "marginTop": 0, "marginBottom": 0, "marginLeft": 0, "marginRight": 0,
        });
        let como = HSTRING::from(como.to_string());
        let resposta: String = esperar(|manda| {
            CallDevToolsProtocolMethodCompletedHandler::wait_for_async_operation(
                // SAFETY: como em `abrir`.
                Box::new(move |aviso| unsafe { pagina.CallDevToolsProtocolMethod(windows::core::w!("Page.printToPDF"), &como, &aviso) }.map_err(Error::WindowsError)),
                Box::new(move |erro, resposta| manda(erro.map(|()| resposta))),
            )
        })?;
        #[derive(serde::Deserialize)]
        struct Impresso<'a> {
            #[serde(borrow)]
            data: std::borrow::Cow<'a, str>,
        }
        use base64::Engine;
        let Impresso { data } = serde_json::from_str(&resposta).map_err(|_| falhou("a impressão não veio"))?;
        base64::engine::general_purpose::STANDARD.decode(data.as_bytes()).map_err(|_| falhou("a impressão veio cortada"))
    }
}

/// Responde pela página e pelas partes dela. A qualquer outro endereço, a resposta é não.
unsafe fn servir(ambiente: &ICoreWebView2Environment, pagina: &ICoreWebView2, partes: Servidas) -> Feito<()> {
    pagina.AddWebResourceRequestedFilter(windows::core::w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
    let ambiente = ambiente.clone();
    let mut ficha = 0;
    let aviso = WebResourceRequestedEventHandler::create(Box::new(move |_, pedido| {
        let Some(pedido) = pedido else { return Ok(()) };
        let mut u = PWSTR::null();
        pedido.Request()?.Uri(&mut u)?;
        let endereco = CoTaskMemPWSTR::from(u).to_string();
        let partes = partes.borrow();
        let resposta = match endereco.strip_prefix(CASA).and_then(|nome| partes.get(nome)) {
            Some((tipo, bytes)) => {
                let cabeca = format!("Content-Type: {tipo}\r\nContent-Security-Policy: {REGRA}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
                let conteudo = SHCreateMemStream(Some(bytes)).ok_or(E_POINTER)?;
                ambiente.CreateWebResourceResponse(&conteudo, 200, windows::core::w!("OK"), &HSTRING::from(cabeca))?
            }
            None => ambiente.CreateWebResourceResponse(None, 403, windows::core::w!("Forbidden"), windows::core::w!(""))?,
        };
        pedido.SetResponse(&resposta)
    }));
    pagina.add_WebResourceRequested(&aviso, &mut ficha)?;
    Ok(())
}

/// O que só se sabe quando o aviso chega.
fn esperar<T: 'static>(pedir: impl FnOnce(Box<dyn FnOnce(windows::core::Result<T>) -> windows::core::Result<()>>) -> Feito<()>) -> Feito<T> {
    let (manda, chegou) = mpsc::channel();
    pedir(Box::new(move |r| {
        let _ = manda.send(r);
        Ok(())
    }))?;
    Ok(chegou.recv().map_err(|_| Error::SendError)??)
}
