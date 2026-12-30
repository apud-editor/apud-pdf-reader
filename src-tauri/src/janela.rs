//! A janela que sai do maximizado cabe na área livre da tela, que é a tela sem a barra de tarefas.
//!
//! O tamanho de tauri.conf.json é em pontos, e cada ponto cresce com a escala do Windows: 1280×840 a 150% pede 1920×1260
//! pixels. O Tauri sabe encolher a janela ao criá-la (`preventOverflow`), mas o tamanho mínimo a cresce de novo, e nada a
//! confere quando a tela muda com o programa aberto. Aqui o Windows avisa cada mudança, e a janela se ajusta.
//!
//! Enquanto ela está maximizada, o que se ajusta é o lugar para onde vai voltar: a pessoa não vê nada andar.

#[cfg_attr(not(windows), allow(dead_code))]
mod caber;

use tauri::WebviewWindow;

pub fn cabe_na_tela(janela: &WebviewWindow) -> tauri::Result<()> {
    #[cfg(windows)]
    sistema::vigiar(janela.hwnd()?);
    #[cfg(not(windows))]
    let _ = janela;
    Ok(())
}

/// O programa tem uma pergunta para a pessoa, e a janela pode estar minimizada: a barra de tarefas também a fecha.
#[tauri::command]
pub fn trazer_a_janela(janela: WebviewWindow) {
    if janela.is_minimized().unwrap_or(false) {
        let _ = janela.unminimize();
    }
    let _ = janela.set_focus();
}

#[cfg(windows)]
mod sistema {
    use super::caber::{caber, maior, minimo, Retangulo};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetGUIThreadInfo, GetWindowLongW, GetWindowPlacement, PostMessageW, SetWindowPlacement, GUITHREADINFO, GUI_INMOVESIZE, GWL_STYLE, MINMAXINFO,
        SIZE_MAXIMIZED, SPI_SETWORKAREA, SW_SHOWNA, WINDOWPLACEMENT, WM_APP, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_GETMINMAXINFO, WM_SETTINGCHANGE,
        WM_SIZE, WS_THICKFRAME,
    };

    /// Um recado da janela para ela mesma: conferir depois que o Windows e o Tauri acabarem de tratar a mudança.
    const CONFERIR: u32 = WM_APP + 0x3A7;
    const TUDO: usize = 0;
    /// Quem deixou a janela meio para fora da tela, maximizou e restaurou a quer onde estava.
    const SO_O_TAMANHO: usize = 1;

    pub fn vigiar(janela: HWND) {
        // SAFETY: a janela é desta linha de trabalho, e `ao_receber` não guarda nada.
        unsafe {
            let _ = SetWindowSubclass(janela, Some(ao_receber), 1, 0);
        }
        conferir(janela, TUDO);
    }

    unsafe extern "system" fn ao_receber(janela: HWND, recado: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
        if recado == CONFERIR {
            conferir(janela, w.0);
            return LRESULT(0);
        }
        let resposta = DefSubclassProc(janela, recado, w, l);
        let depois = match recado {
            WM_GETMINMAXINFO => {
                if let Some((area, _)) = telas(janela) {
                    // SAFETY: neste recado, `l` aponta para as medidas que o Windows espera de volta.
                    let menor = &mut (*(l.0 as *mut MINMAXINFO)).ptMinTrackSize;
                    menor.x = minimo(menor.x, area.direita - area.esquerda);
                    menor.y = minimo(menor.y, area.pe - area.topo);
                }
                None
            }
            WM_DISPLAYCHANGE | WM_DPICHANGED => Some(TUDO),
            WM_SETTINGCHANGE if w.0 == SPI_SETWORKAREA.0 as usize => Some(TUDO),
            WM_SIZE if w.0 == SIZE_MAXIMIZED as usize => Some(SO_O_TAMANHO),
            _ => None,
        };
        if let Some(oque) = depois {
            let _ = PostMessageW(Some(janela), CONFERIR, WPARAM(oque), LPARAM(0));
        }
        resposta
    }

    fn conferir(janela: HWND, oque: usize) {
        let mut lugar = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
        // SAFETY: a janela existe, e o Windows só escreve em `lugar`.
        if em_tela_cheia(janela) || na_mao_da_pessoa() || unsafe { GetWindowPlacement(janela, &mut lugar) }.is_err() {
            return;
        }
        let Some((area, tela)) = telas(janela) else { return };
        // O Windows conta este lugar a partir do canto da área livre, e não do canto da tela.
        let (x, y) = (area.esquerda - tela.esquerda, area.topo - tela.topo);
        let r = lugar.rcNormalPosition;
        let agora = Retangulo { esquerda: r.left + x, topo: r.top + y, direita: r.right + x, pe: r.bottom + y };
        let certo = caber(agora, area);
        if certo == agora || (oque == SO_O_TAMANHO && !maior(agora, area)) {
            return;
        }
        lugar.rcNormalPosition = RECT { left: certo.esquerda - x, top: certo.topo - y, right: certo.direita - x, bottom: certo.pe - y };
        // Maximizada ou minimizada, continua como está, sem passar à frente de outro programa.
        lugar.showCmd = SW_SHOWNA.0 as u32;
        // SAFETY: `lugar` veio do próprio Windows, com outro tamanho.
        let _ = unsafe { SetWindowPlacement(janela, &lugar) };
    }

    /// A área livre e a tela inteira do monitor em que a janela está.
    fn telas(janela: HWND) -> Option<(Retangulo, Retangulo)> {
        let mut monitor = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        // SAFETY: o Windows só escreve em `monitor`, que diz o próprio tamanho.
        let achou = unsafe { GetMonitorInfoW(MonitorFromWindow(janela, MONITOR_DEFAULTTONEAREST), &mut monitor) };
        let r = |r: RECT| Retangulo { esquerda: r.left, topo: r.top, direita: r.right, pe: r.bottom };
        achou.as_bool().then(|| (r(monitor.rcWork), r(monitor.rcMonitor)))
    }

    /// Na tela cheia a janela perde as bordas, e cobre a barra de tarefas de propósito.
    fn em_tela_cheia(janela: HWND) -> bool {
        // SAFETY: só lê.
        unsafe { GetWindowLongW(janela, GWL_STYLE) as u32 & WS_THICKFRAME.0 == 0 }
    }

    /// Puxada de um monitor para outro, a janela é da pessoa até ela soltar.
    fn na_mao_da_pessoa() -> bool {
        let mut linha = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        // SAFETY: o Windows só escreve em `linha`, que diz o próprio tamanho.
        unsafe { GetGUIThreadInfo(GetCurrentThreadId(), &mut linha) }.is_ok() && linha.flags.contains(GUI_INMOVESIZE)
    }
}
