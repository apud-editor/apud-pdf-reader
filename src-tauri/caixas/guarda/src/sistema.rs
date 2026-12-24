//! O que muda de um sistema para outro. O programa roda no Windows; o resto existe para os testes.

#[cfg(windows)]
pub(crate) use windows::*;

#[cfg(not(windows))]
pub(crate) use outros::*;

#[cfg(windows)]
mod windows {
    use crate::motivo::{NaoGravou, Onde};
    use std::ffi::c_void;
    use std::fs::{self, File, FileTimes, OpenOptions};
    use std::io;
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::fs::{FileTimesExt, OpenOptionsExt};
    use std::os::windows::io::AsRawHandle;
    use std::path::Path;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::{ERROR_INVALID_FUNCTION, ERROR_NOT_SUPPORTED, ERROR_SUCCESS, LocalFree};
    use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_FILE_OBJECT, SetSecurityInfo};
    use windows_sys::Win32::Security::{
        ACL, DACL_SECURITY_INFORMATION, GetSecurityDescriptorControl, PROTECTED_DACL_SECURITY_INFORMATION,
        SE_DACL_PROTECTED, UNPROTECTED_DACL_SECURITY_INFORMATION,
    };
    use windows_sys::Win32::Storage::FileSystem::{MOVEFILE_WRITE_THROUGH, MoveFileExW};

    const LER: u32 = 0x8000_0000; // GENERIC_READ
    const ESCREVER_DATAS: u32 = 0x0100; // FILE_WRITE_ATTRIBUTES
    const LER_PERMISSOES: u32 = 0x0002_0000; // READ_CONTROL
    const MUDAR_PERMISSOES: u32 = 0x0004_0000; // WRITE_DAC
    const DEIXA_TUDO: u32 = 7; // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
    const DEIXA_LER_E_TROCAR: u32 = 5; // FILE_SHARE_READ | FILE_SHARE_DELETE

    /// Enquanto existir, nenhum outro programa consegue escrever no arquivo.
    pub(crate) struct Trava {
        _arquivo: File,
    }

    pub(crate) fn travar(original: &Path) -> io::Result<Trava> {
        // Abrir para escrever, sem escrever, diz se o arquivo aceita mudanças: trocar um arquivo só de leitura
        // funcionaria, e é justamente o que não se pode fazer.
        drop(OpenOptions::new().read(true).write(true).share_mode(DEIXA_LER_E_TROCAR).open(original)?);
        Ok(Trava { _arquivo: OpenOptions::new().read(true).share_mode(DEIXA_LER_E_TROCAR).open(original)? })
    }

    pub(crate) fn motivo_da_troca(original: &Path, e: io::Error) -> NaoGravou {
        // O Windows responde "acesso negado" tanto para quem não tem permissão quanto para o arquivo que outro
        // programa segura. Se dá para abri-lo sozinho, ninguém o segura.
        let ninguem_segura = OpenOptions::new().read(true).share_mode(0).open(original).is_ok();
        match Onde::Troca.motivo(e) {
            NaoGravou::SoLeitura if !ninguem_segura => NaoGravou::Trancado,
            outro => outro,
        }
    }

    /// A cópia do Windows já leva o conteúdo, os atributos e as marcas (como "veio da internet"). Faltam a data de
    /// criação e as permissões.
    pub(crate) fn copiar_datas_e_permissoes(original: &Path, temporario: &Path) -> io::Result<()> {
        let criado = fs::metadata(original)?.created()?;
        let abrir = |caminho, acesso| {
            OpenOptions::new().access_mode(LER | LER_PERMISSOES | acesso).share_mode(DEIXA_TUDO).open(caminho)
        };
        let para = abrir(temporario, ESCREVER_DATAS)?;
        para.set_times(FileTimes::new().set_created(criado))?;

        let Some(certas) = Permissoes::de(&abrir(original, 0)?)? else { return Ok(()) };
        // Quase sempre as duas já são iguais, herdadas da pasta. Só se pede ao Windows para mudar quando é preciso:
        // muita pasta de rede deixa gravar, mas não deixa mexer nas permissões.
        if Permissoes::de(&para)?.is_some_and(|p| p.iguais(&certas)) {
            return Ok(());
        }
        certas.por_em(&abrir(temporario, MUDAR_PERMISSOES)?)
    }

    /// Quem pode ler e mudar um arquivo.
    struct Permissoes {
        descritor: *mut c_void,
        /// Aponta para dentro do descritor.
        lista: *mut ACL,
    }

    impl Permissoes {
        /// `None` quando o disco não guarda permissões (um pendrive, por exemplo).
        fn de(arquivo: &File) -> io::Result<Option<Self>> {
            let (mut lista, mut descritor): (*mut ACL, *mut c_void) = (null_mut(), null_mut());
            // SAFETY: o arquivo está aberto, e o Windows preenche os dois ponteiros. O descritor se solta no Drop.
            let r = unsafe {
                GetSecurityInfo(
                    arquivo.as_raw_handle(),
                    SE_FILE_OBJECT,
                    DACL_SECURITY_INFORMATION,
                    null_mut(),
                    null_mut(),
                    &mut lista,
                    null_mut(),
                    &mut descritor,
                )
            };
            let achadas = Self { descritor, lista };
            match r {
                ERROR_SUCCESS => Ok((!achadas.lista.is_null()).then_some(achadas)),
                ERROR_NOT_SUPPORTED | ERROR_INVALID_FUNCTION => Ok(None),
                _ => Err(io::Error::from_raw_os_error(r as i32)),
            }
        }

        fn bytes(&self) -> &[u8] {
            // SAFETY: `lista` não é nula (veja `de`) e diz o próprio tamanho no cabeçalho.
            unsafe { std::slice::from_raw_parts(self.lista.cast::<u8>(), (*self.lista).AclSize as usize) }
        }

        fn protegidas(&self) -> bool {
            let (mut controle, mut revisao) = (0u16, 0u32);
            // SAFETY: o descritor veio do Windows e ainda não foi solto.
            unsafe { GetSecurityDescriptorControl(self.descritor, &mut controle, &mut revisao) };
            controle & SE_DACL_PROTECTED != 0
        }

        fn iguais(&self, outras: &Self) -> bool {
            self.bytes() == outras.bytes() && self.protegidas() == outras.protegidas()
        }

        fn por_em(&self, arquivo: &File) -> io::Result<()> {
            let heranca = if self.protegidas() { PROTECTED_DACL_SECURITY_INFORMATION } else { UNPROTECTED_DACL_SECURITY_INFORMATION };
            // SAFETY: o arquivo está aberto, e a lista vive enquanto `self` viver.
            let r = unsafe {
                SetSecurityInfo(
                    arquivo.as_raw_handle(),
                    SE_FILE_OBJECT,
                    DACL_SECURITY_INFORMATION | heranca,
                    null_mut(),
                    null_mut(),
                    self.lista,
                    null(),
                )
            };
            if r == ERROR_SUCCESS { Ok(()) } else { Err(io::Error::from_raw_os_error(r as i32)) }
        }
    }

    impl Drop for Permissoes {
        fn drop(&mut self) {
            // SAFETY: foi o Windows que reservou o descritor. Soltar um ponteiro nulo não faz nada.
            unsafe { LocalFree(self.descritor) };
        }
    }

    /// `fs::rename` passaria por cima. Este falha quando o nome já existe, e funciona também em pendrive.
    pub(crate) fn renomear_sem_passar_por_cima(temporario: &Path, destino: &Path) -> io::Result<()> {
        // Na forma longa do Windows, que passa dos 260 caracteres.
        let pasta = destino.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
        let pasta = fs::canonicalize(pasta)?;
        let largo = |c: &Path| -> Vec<u16> {
            pasta.join(c.file_name().unwrap_or_default()).as_os_str().encode_wide().chain([0]).collect()
        };
        // SAFETY: os dois textos terminam em zero e vivem até o fim da chamada.
        let deu = unsafe { MoveFileExW(largo(temporario).as_ptr(), largo(destino).as_ptr(), MOVEFILE_WRITE_THROUGH) };
        if deu != 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
    }

    /// O NTFS anota a troca no próprio diário; não há o que firmar.
    pub(crate) fn firmar_a_pasta(_: &Path) {}
}

#[cfg(not(windows))]
mod outros {
    use crate::motivo::{NaoGravou, Onde};
    use std::fs::{self, File, OpenOptions};
    use std::io;
    use std::path::Path;

    pub(crate) struct Trava;

    pub(crate) fn travar(original: &Path) -> io::Result<Trava> {
        if fs::metadata(original)?.permissions().readonly() {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        OpenOptions::new().read(true).write(true).open(original).map(|_| Trava)
    }

    pub(crate) fn motivo_da_troca(_: &Path, e: io::Error) -> NaoGravou {
        Onde::Troca.motivo(e)
    }

    /// As permissões já vieram com `fs::copy`, e fora do Windows não se muda a data de criação.
    pub(crate) fn copiar_datas_e_permissoes(_: &Path, _: &Path) -> io::Result<()> {
        Ok(())
    }

    pub(crate) fn renomear_sem_passar_por_cima(temporario: &Path, destino: &Path) -> io::Result<()> {
        fs::hard_link(temporario, destino)?;
        let _ = fs::remove_file(temporario);
        Ok(())
    }

    pub(crate) fn firmar_a_pasta(arquivo: &Path) {
        if let Some(pasta) = arquivo.parent().and_then(|p| File::open(p).ok()) {
            let _ = pasta.sync_all();
        }
    }
}
