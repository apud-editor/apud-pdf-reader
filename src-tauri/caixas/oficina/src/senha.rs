//! Pôr e tirar a senha de um PDF. O PDFium não sabe fazer isto; a lopdf sabe, e ele confere o resultado.

use crate::conferir::mesmo_desenho;
use crate::falha::{Falha, Motivo};
use crate::inteiro::{ao_acaso, Inteiro};
use crate::pdf_a::marca;
use crate::pdfium::{motor, Motor};
use lopdf::encryption::{crypt_filters::{Aes256CryptFilter, CryptFilter}, EncryptionState, EncryptionVersion, Permissions};
use std::collections::BTreeMap;
use std::sync::Arc;

/// O formato só olha os primeiros 127 bytes, e cortar sem avisar faria a senha valer por menos do que a pessoa escreveu.
const MAIOR_SENHA: usize = 127;

/// Um PDF que só abre com `nova`. `senha` é a que ele já tinha, se tinha.
pub fn colocar(bytes: &[u8], senha: &str, nova: &str) -> Result<Vec<u8>, Falha> {
    serve(nova)?;
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    let mut inteiro = Inteiro::abrir(bytes, senha, &pdf)?;
    marca::tirar(&mut inteiro);
    // Quem escolhe a senha manda na cópia. Mas o que o autor proibiu continua proibido, e a senha de dono, que
    // desfaz a proibição, ninguém fica sabendo.
    let (deixa, do_dono) = match inteiro.cifra() {
        Some(cifra) if !pdf.deixa_tudo() => (cifra.permissions(), ao_acaso::<32>()?.iter().map(|b| format!("{b:02x}")).collect()),
        _ => (Permissions::all(), nova.to_string()),
    };
    let filtro: Arc<dyn CryptFilter> = Arc::new(Aes256CryptFilter);
    let nome = b"StdCF".to_vec();
    let cifra = EncryptionState::try_from(EncryptionVersion::V5 {
        encrypt_metadata: true,
        crypt_filters: BTreeMap::from([(nome.clone(), filtro)]),
        file_encryption_key: &ao_acaso::<32>()?,
        stream_filter: nome.clone(),
        string_filter: nome,
        owner_password: &do_dono,
        user_password: nova,
        permissions: deixa,
    })
    .map_err(|_| Falha::nova(Motivo::SenhaNaoServe, "a cifra não aceitou a senha"))?;
    let pronto = inteiro.escrever(&BTreeMap::new(), Some(&cifra))?;
    drop(inteiro);
    if !pede_senha(&motor, &pronto) {
        return Err(Falha::nova(Motivo::Outro, "a cópia abriu sem senha"));
    }
    mesmo_desenho(&pdf, &motor.abrir(&pronto, Some(nova))?)?;
    Ok(pronto)
}

/// Um PDF que abre sem senha e em que tudo pode. Serve também para o que abre sem senha, mas em que o autor proibiu
/// mudar ou imprimir (decisão do Francisco, 24 de dezembro de 2026).
pub fn tirar(bytes: &[u8], senha: &str) -> Result<Vec<u8>, Falha> {
    let motor = motor()?;
    let pdf = motor.abrir(bytes, Some(senha))?;
    let inteiro = Inteiro::abrir(bytes, senha, &pdf)?;
    if inteiro.cifra().is_none() {
        return Err(Falha::nova(Motivo::SemSenha, "o arquivo não está cifrado"));
    }
    let pronto = inteiro.escrever(&BTreeMap::new(), None)?;
    drop(inteiro);
    mesmo_desenho(&pdf, &motor.abrir(&pronto, None)?)?;
    Ok(pronto)
}

/// O formato manda trocar alguns sinais por outros parecidos ("º" vira "o") antes de usar a senha, e uns leitores trocam
/// e outros não. Só se aceita a que dá no mesmo dos dois jeitos: essa abre em qualquer um.
fn serve(senha: &str) -> Result<(), Falha> {
    let igual = stringprep::saslprep(senha).is_ok_and(|s| s == senha);
    if senha.is_empty() || senha.len() > MAIOR_SENHA || !igual {
        return Err(Falha::nova(Motivo::SenhaNaoServe, "a senha não abriria em qualquer leitor"));
    }
    Ok(())
}

fn pede_senha(motor: &Motor, bytes: &[u8]) -> bool {
    motor.abrir(bytes, None).is_err_and(|f| f.motivo == Motivo::PedeSenha)
}
