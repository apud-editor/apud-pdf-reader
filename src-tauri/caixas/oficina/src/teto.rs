//! O teto de memória da oficina. Um arquivo malfeito de propósito pode pedir mais memória do que o computador tem, e aí tudo
//! trava, e não só o leitor. Com o teto, quem cai é a oficina, e a pessoa fica sabendo que aquele arquivo não deu.
//!
//! Cada trabalho já se cuida para não chegar perto. Isto é para o que ninguém previu, também dentro do PDFium.

use std::process::Child;
use windows_sys::Win32::Foundation::CloseHandle;
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_PROCESS_MEMORY, JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
};
use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

const MENOR: u64 = 4 << 30;

/// Metade da memória do computador, e nunca menos de 4 GB: um PDF muito grande precisa de bastante.
pub fn quanto() -> u64 {
    // SAFETY: a estrutura é só de números, e leva o próprio tamanho.
    let total = unsafe {
        let mut m: MEMORYSTATUSEX = std::mem::zeroed();
        m.dwLength = size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut m) == 0 { 0 } else { m.ullTotalPhys }
    };
    MENOR.max(total / 2)
}

/// Se o Windows não deixar pôr o teto, ela trabalha sem ele.
pub fn por(filho: &Child) {
    use std::os::windows::io::AsRawHandle;
    // SAFETY: o processo é nosso filho e está vivo na mão de quem chama; a estrutura é só de números, e o tamanho dela vai junto.
    unsafe {
        let trabalho = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if trabalho.is_null() {
            return;
        }
        let mut limites: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        // O navegador que imprime as folhas do Word é outro programa, e fica de fora.
        limites.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
        limites.ProcessMemoryLimit = usize::try_from(quanto()).unwrap_or(usize::MAX);
        if SetInformationJobObject(trabalho, JobObjectExtendedLimitInformation, (&raw const limites).cast(), size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32) != 0 {
            AssignProcessToJobObject(trabalho, filho.as_raw_handle());
        }
        // O teto vale enquanto o processo viver, também com isto fechado.
        CloseHandle(trabalho);
    }
}
