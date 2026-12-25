//! Os arquivos novos que uma ferramenta faz de uma vez valem como um grupo: ou ficam todos, ou saem todos. O grupo que
//! chega aos poucos fica aberto até alguém dizer que acabou; se o programa fecha antes disso, ele se desfaz sozinho.

use crate::Novo;
use std::collections::HashSet;
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

/// O que se criou desde que o programa abriu.
#[derive(Default)]
pub struct Grupos {
    criados: Mutex<Vec<(String, Novo)>>,
    abertos: Mutex<HashSet<String>>,
}

fn segurar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Grupos {
    /// Um grupo que vai chegar aos poucos.
    pub fn abrir(&self, grupo: String) {
        segurar(&self.abertos).insert(grupo);
    }

    /// Chegaram todos: fechar o programa não os tira mais da pasta.
    pub fn concluir(&self, grupo: &str) {
        segurar(&self.abertos).remove(grupo);
    }

    /// Um grupo ainda está chegando?
    pub fn ha_aberto(&self) -> bool {
        !segurar(&self.abertos).is_empty()
    }

    pub fn guardar(&self, grupo: String, novo: Novo) {
        segurar(&self.criados).push((grupo, novo));
    }

    pub fn criou(&self, caminho: &Path) -> bool {
        segurar(&self.criados).iter().any(|(_, n)| n.caminho == caminho)
    }

    /// Tira os arquivos do grupo. O que a pessoa já tiver mudado fica.
    pub fn desfazer(&self, grupo: &str) {
        self.concluir(grupo);
        let deste: Vec<Novo> = {
            let mut lista = segurar(&self.criados);
            let (deste, resto): (Vec<_>, Vec<_>) = lista.drain(..).partition(|(g, _)| g == grupo);
            *lista = resto;
            deste.into_iter().map(|(_, novo)| novo).collect()
        };
        deste.into_iter().for_each(Novo::desfazer);
    }

    /// O programa está fechando: um grupo pela metade não fica na pasta da pessoa. Os que se completaram ficam.
    pub fn fechar(&self) {
        let abertos: Vec<String> = segurar(&self.abertos).drain().collect();
        abertos.iter().for_each(|grupo| self.desfazer(grupo));
    }
}
