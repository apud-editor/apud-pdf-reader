//! Os trabalhos que o programa faz no computador da pessoa: gravar num PDF, criar um arquivo, imprimir.
//!
//! No Windows, instalar encerra o programa na hora. Por isso a instalação espera os que andam e, daí em diante, não
//! deixa outro começar.

use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

#[derive(Default)]
struct Situacao {
    andando: usize,
    parados: bool,
}

#[derive(Default)]
pub struct Trabalhos {
    situacao: Mutex<Situacao>,
    mudou: Condvar,
}

impl Trabalhos {
    pub const fn novo() -> Self {
        Trabalhos { situacao: Mutex::new(Situacao { andando: 0, parados: false }), mudou: Condvar::new() }
    }

    fn ver(&self) -> MutexGuard<'_, Situacao> {
        self.situacao.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Um trabalho começa, e anda até soltar o que recebeu. Com tudo parado, espera.
    pub fn comecar(&self) -> Andando<'_> {
        let mut s = self.mudou.wait_while(self.ver(), |s| s.parados).unwrap_or_else(PoisonError::into_inner);
        s.andando += 1;
        Andando(self)
    }

    /// Espera os que andam, e segura os próximos até soltar o que recebeu. `None`: não acabaram a tempo.
    pub fn parar(&self, limite: Duration) -> Option<Parados<'_>> {
        let (mut s, _) = self.mudou.wait_timeout_while(self.ver(), limite, |s| s.andando > 0 || s.parados).unwrap_or_else(PoisonError::into_inner);
        if s.andando > 0 || s.parados {
            return None;
        }
        s.parados = true;
        Some(Parados(self))
    }
}

#[must_use]
pub struct Andando<'a>(&'a Trabalhos);

impl Drop for Andando<'_> {
    fn drop(&mut self) {
        self.0.ver().andando -= 1;
        self.0.mudou.notify_all();
    }
}

#[must_use]
pub struct Parados<'a>(&'a Trabalhos);

impl Drop for Parados<'_> {
    fn drop(&mut self) {
        self.0.ver().parados = false;
        self.0.mudou.notify_all();
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread::{scope, sleep};

    const POUCO: Duration = Duration::from_millis(60);
    const MUITO: Duration = Duration::from_secs(10);

    #[test]
    fn a_instalacao_espera_a_gravacao_que_anda() {
        let t = Trabalhos::novo();
        let gravou = AtomicBool::new(false);
        let gravando = t.comecar();
        scope(|s| {
            s.spawn(|| {
                sleep(POUCO);
                gravou.store(true, Ordering::SeqCst);
                drop(gravando);
            });
            assert!(t.parar(MUITO).is_some());
            assert!(gravou.load(Ordering::SeqCst));
        });
    }

    #[test]
    fn um_trabalho_que_nao_acaba_nao_e_cortado() {
        let t = Trabalhos::novo();
        let _imprimindo = t.comecar();
        assert!(t.parar(POUCO).is_none());
    }

    #[test]
    fn com_tudo_parado_nada_comeca_ate_a_instalacao_desistir() {
        let t = Trabalhos::novo();
        let comecou = AtomicBool::new(false);
        let parados = t.parar(POUCO).unwrap();
        scope(|s| {
            s.spawn(|| {
                let _gravando = t.comecar();
                comecou.store(true, Ordering::SeqCst);
            });
            sleep(POUCO);
            assert!(!comecou.load(Ordering::SeqCst));
            drop(parados);
        });
        assert!(comecou.load(Ordering::SeqCst));
        assert!(t.parar(POUCO).is_some());
    }
}
