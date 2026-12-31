//! As cores: o arquivo passa a dizer de que vermelho, verde e azul fala (o sRGB, o de toda tela), e as tintas de
//! impressora ganham um perfil. Nenhuma cor muda de número; as tintas podem mudar um pouco na tela, porque sem perfil
//! cada leitor inventava a sua conta.

use super::conferir::desenhos::{iguais, perfil, Jpx};
use super::conferir::objetos::{em_utf8, sem_acentos};
use crate::cobrir::limpo::nome;
use crate::inteiro::{apertar, Inteiro};
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream, StringFormat};
use std::collections::HashMap;

/// As tintas da impressão comum (CC0), a mesma que o PDF.js usa.
const TINTAS: &[u8] = include_bytes!("../../cores/CGATS001Compat-v2-micro.icc");

/// `no_desenho`: há desenho que pinta com as tintas da impressora.
pub fn arrumar(pdf: &mut Inteiro, no_desenho: bool) {
    let propria = tinta_do_arquivo(pdf);
    let icc = match propria {
        Some(id) => id,
        None => pdf.por(Stream::new(dictionary! { "N" => 4, "Filter" => "FlateDecode" }, apertar(TINTAS))),
    };
    let tinta = pdf.por(vec![Object::Name(b"ICCBased".to_vec()), icc.into()]);
    em_cada(pdf, |pdf, id, o| if id != icc && id != tinta { sem_tinta_solta(pdf, o, tinta) });
    if no_desenho {
        // Só depois de todas trocadas: os recursos que se copiam podem morar noutro objeto.
        em_cada(pdf, |pdf, _, o| com_a_de_reserva(pdf, o, tinta));
    }
    especiais(pdf);
    por_saida(pdf);
}

fn em_cada(pdf: &mut Inteiro, faz: impl Fn(&Inteiro, ObjectId, &mut Object)) {
    let ids: Vec<ObjectId> = pdf.objetos().keys().copied().collect();
    for id in ids {
        let Some(mut o) = pdf.objetos_mut().get_mut(&id).map(|o| std::mem::replace(o, Object::Null)) else { continue };
        faz(pdf, id, &mut o);
        pdf.objetos_mut().insert(id, o);
    }
}

/// O perfil de tintas que o próprio arquivo diz ser o dele, quando é de gráfica.
fn tinta_do_arquivo(pdf: &Inteiro) -> Option<ObjectId> {
    let Some(Object::Array(v)) = pdf.campo(pdf.catalogo()?, "OutputIntents") else { return None };
    v.iter().filter_map(|i| pdf.seguir(i)?.as_dict().ok()).find_map(|i| {
        let id = i.get(b"DestOutputProfile").ok()?.as_reference().ok()?;
        let Some(Object::Stream(s)) = pdf.objetos().get(&id) else { return None };
        let quatro = pdf.campo(&s.dict, "N").and_then(|n| n.as_i64().ok()) == Some(4);
        (quatro && perfil(pdf, s).is_some_and(|(classe, cor)| &classe == b"prtr" && &cor == b"CMYK")).then_some(id)
    })
}

fn sem_tinta_solta(pdf: &Inteiro, o: &mut Object, tinta: ObjectId) {
    if let Some(n) = perfil_ruim(pdf, o) {
        *o = Object::Name(n.to_vec());
    }
    match o {
        Object::Name(n) if n == b"DeviceCMYK" => *o = tinta.into(),
        Object::Array(v) => {
            if matches!(&v[..], [Object::Name(n)] if n == b"DeviceCMYK") {
                *o = tinta.into();
                return;
            }
            v.iter_mut().for_each(|o| sem_tinta_solta(pdf, o, tinta));
        }
        Object::Dictionary(d) => d.iter_mut().for_each(|(_, o)| sem_tinta_solta(pdf, o, tinta)),
        Object::Stream(s) => {
            // O que um perfil diz de reserva não é uma cor usada.
            let reserva = s.dict.has(b"N").then(|| s.dict.remove(b"Alternate")).flatten();
            s.dict.iter_mut().for_each(|(_, o)| sem_tinta_solta(pdf, o, tinta));
            if let Some(r) = reserva.filter(|_| nome(pdf, &s.dict, "Subtype").is_empty()) {
                s.dict.set("Alternate", r);
            }
            // Uma foto em JPEG 2000 diz a cor dentro dela.
            if nome(pdf, &s.dict, "Subtype") == b"Image" && !s.dict.has(b"ColorSpace") && Jpx::ler(&s.content).is_some_and(|j| j.cores.iter().any(|c| c.2 == Some(12))) {
                s.dict.set("ColorSpace", tinta);
            }
        }
        _ => {}
    }
}

/// Quem pinta com as tintas da impressora acha nos recursos o perfil delas.
fn com_a_de_reserva(pdf: &Inteiro, o: &mut Object, tinta: ObjectId) {
    let d = match o {
        Object::Array(v) => return v.iter_mut().for_each(|o| com_a_de_reserva(pdf, o, tinta)),
        Object::Dictionary(d) => d,
        Object::Stream(s) => &mut s.dict,
        _ => return,
    };
    d.iter_mut().for_each(|(_, o)| com_a_de_reserva(pdf, o, tinta));
    let Some(mut r) = pdf.dicionario(d, "Resources").cloned() else { return };
    let mut cores = pdf.dicionario(&r, "ColorSpace").cloned().unwrap_or_default();
    if !cores.has(b"DefaultCMYK") {
        cores.set("DefaultCMYK", tinta);
        r.set("ColorSpace", cores);
        d.set("Resources", r);
    }
}

/// A cor que fica no lugar de um perfil que não se lê, a mesma que os leitores usam: pelo número de tintas.
fn perfil_ruim(pdf: &Inteiro, o: &Object) -> Option<&'static [u8]> {
    let Object::Array(v) = o else { return None };
    let [Object::Name(n), s] = &v[..] else { return None };
    let Some(Object::Stream(s)) = pdf.seguir(s).filter(|_| n == b"ICCBased") else { return None };
    let bom = perfil(pdf, s).is_some_and(|(classe, cor)| matches!(&classe, b"prtr" | b"mntr" | b"scnr" | b"spac") && matches!(&cor, b"RGB " | b"CMYK" | b"GRAY" | b"Lab "));
    match pdf.campo(&s.dict, "N").and_then(|n| n.as_i64().ok()).filter(|_| !bom)? {
        1 => Some(b"DeviceGray"),
        3 => Some(b"DeviceRGB"),
        4 => Some(b"DeviceCMYK"),
        _ => None,
    }
}

/// O perfil da tela, num arquivo que não tem outro. O que ele dizia de uma impressora fica nos perfis de cada cor.
fn por_saida(pdf: &mut Inteiro) {
    let icc = pdf.por(Stream::new(dictionary! { "N" => 3, "Filter" => "FlateDecode" }, apertar(&srgb())));
    let t = |t: &str| Object::String(t.into(), StringFormat::Literal);
    let saida = pdf.por(dictionary! {
        "Type" => "OutputIntent", "S" => "GTS_PDFA1", "OutputConditionIdentifier" => t("sRGB"), "RegistryName" => t("http://www.color.org"),
        "Info" => t("sRGB IEC61966-2.1"), "DestOutputProfile" => icc,
    });
    let raiz = pdf.raiz();
    if let Some(Object::Dictionary(c)) = pdf.objetos_mut().get_mut(&raiz) {
        c.set("OutputIntents", vec![Object::Reference(saida)]);
    }
}

/// O sRGB (IEC 61966-2-1) escrito como a ICC pede, na versão 2, que todo programa lê.
pub fn srgb() -> Vec<u8> {
    fn fixo(n: f64) -> [u8; 4] {
        ((n * 65536.0).round() as i32).to_be_bytes()
    }
    let xyz = |v: [f64; 3]| [&b"XYZ \0\0\0\0"[..], &v.map(fixo).concat()].concat();
    let escrito = |t: &str| [&b"text\0\0\0\0"[..], t.as_bytes(), b"\0"].concat();
    let descrito = |t: &str| {
        let mut d = b"desc\0\0\0\0".to_vec();
        d.extend((t.len() as u32 + 1).to_be_bytes());
        d.extend(t.as_bytes());
        // O fim da frase, e os lugares para ela em outras línguas, vazios.
        d.extend([0; 1 + 8 + 3 + 67]);
        d
    };
    // Quanto cada número de cor acende, em 1024 passos.
    let luz: Vec<u8> = (0..1024).flat_map(|i| {
        let v = f64::from(i) / 1023.0;
        let l = if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
        ((l * 65535.0).round() as u16).to_be_bytes()
    }).collect();
    let curva = [&b"curv\0\0\0\0"[..], &1024u32.to_be_bytes(), &luz].concat();
    let partes: [(&[&[u8; 4]], Vec<u8>); 7] = [
        (&[b"desc"], descrito("sRGB")),
        (&[b"cprt"], escrito("CC0")),
        (&[b"wtpt"], xyz([0.9642, 1.0, 0.8249])),
        (&[b"rXYZ"], xyz([0.43607, 0.22249, 0.01392])),
        (&[b"gXYZ"], xyz([0.38515, 0.71687, 0.09708])),
        (&[b"bXYZ"], xyz([0.14307, 0.06061, 0.7141])),
        (&[b"rTRC", b"gTRC", b"bTRC"], curva),
    ];
    let quantas: usize = partes.iter().map(|p| p.0.len()).sum();
    let (mut indice, mut corpo) = ((quantas as u32).to_be_bytes().to_vec(), Vec::new());
    for (nomes, dados) in partes {
        let onde = 128 + 4 + 12 * quantas + corpo.len();
        for n in nomes {
            indice.extend_from_slice(*n);
            indice.extend((onde as u32).to_be_bytes());
            indice.extend((dados.len() as u32).to_be_bytes());
        }
        corpo.extend(dados);
        corpo.resize(corpo.len().next_multiple_of(4), 0);
    }
    let mut p = vec![0u8; 128];
    p[..4].copy_from_slice(&((128 + indice.len() + corpo.len()) as u32).to_be_bytes());
    p[8] = 2;
    p[9] = 0x10;
    p[12..24].copy_from_slice(b"mntrRGB XYZ ");
    p[24..36].copy_from_slice(&[7, 0xea, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0]);
    p[36..40].copy_from_slice(b"acsp");
    p[68..80].copy_from_slice(&[0.9642, 1.0, 0.8249].map(fixo).concat());
    [p, indice, corpo].concat()
}

/// As tintas especiais de uma gráfica: a mesma tem de ser igual no arquivo todo, e cada uma de um grupo se explica.
fn especiais(pdf: &mut Inteiro) {
    let mut achadas = Vec::new();
    for (id, o) in pdf.objetos() {
        procurar(o, &mut vec![], &mut |caminho, v| achadas.push((*id, caminho.to_vec(), v.to_vec())));
    }
    // De cada nome, as que há. Uma repetida com outra receita ganha outro nome.
    let mut por_nome = PorNome::new();
    let mut trocas: Vec<(ObjectId, Vec<Passo>, Vec<Object>)> = Vec::new();
    for (id, caminho, v) in achadas.iter().filter(|a| a.2.len() == 4) {
        let Some(n) = pdf.seguir(&v[1]).and_then(|n| n.as_name().ok()) else { continue };
        let iguais_a = |o: &[Object]| iguais(pdf, &o[2], &v[2], 0) && iguais(pdf, &o[3], &v[3], 0);
        let dela = por_nome.entry(n.to_vec()).or_default();
        let novo = match dela.iter().find(|(o, _)| iguais_a(o)) {
            Some((_, novo)) => novo.clone(),
            None => {
                let limpo = if em_utf8(n) { n.to_vec() } else { sem_acentos(n) };
                let novo = if dela.is_empty() { limpo } else { [&limpo[..], format!(" {}", dela.len() + 1).as_bytes()].concat() };
                dela.push((v.clone(), novo.clone()));
                novo
            }
        };
        if novo != n {
            let mut v = v.clone();
            v[1] = Object::Name(novo);
            trocas.push((*id, caminho.clone(), v));
        }
    }
    let mut livre = pdf.objetos().keys().map(|id| id.0).max().unwrap_or(0);
    let mut contas: Vec<(ObjectId, Object)> = Vec::new();
    for (id, caminho, v) in achadas.iter().filter(|a| a.2.len() >= 4 && matches!(&a.2[0], Object::Name(n) if n == b"DeviceN")) {
        let mut solta = |o: Object| {
            livre += 1;
            contas.push(((livre, 0), o));
            (livre, 0)
        };
        if let Some(novo) = explicada(pdf, v, &por_nome, &mut solta) {
            trocas.push((*id, caminho.clone(), novo));
        }
    }
    pdf.objetos_mut().extend(contas);
    for (id, caminho, v) in trocas {
        if let Some(lugar) = pdf.objetos_mut().get_mut(&id).and_then(|o| chegar(o, &caminho)) {
            *lugar = Object::Array(v);
        }
    }
}

/// De cada nome de tinta, as que há com ele: a receita e o nome com que fica.
type PorNome = HashMap<Vec<u8>, Vec<(Vec<Object>, Vec<u8>)>>;

/// Um grupo de tintas em que cada uma diz como é. `None`: já dizia, ou não se sabe dizer.
fn explicada(pdf: &Inteiro, v: &[Object], por_nome: &PorNome, soltar: &mut impl FnMut(Object) -> ObjectId) -> Option<Vec<Object>> {
    let nomes: Vec<Vec<u8>> = match pdf.seguir(&v[1])? {
        Object::Array(v) => v.iter().map(|n| Some(pdf.seguir(n)?.as_name().ok()?.to_vec())).collect::<Option<_>>()?,
        _ => return None,
    };
    let mut mais = v.get(4).and_then(|d| pdf.seguir(d)).and_then(|d| d.as_dict().ok()).cloned().unwrap_or_default();
    let mut ditas = pdf.dicionario(&mais, "Colorants").cloned().unwrap_or_default();
    let antes = ditas.len();
    for (i, n) in nomes.iter().enumerate() {
        if matches!(&n[..], b"Cyan" | b"Magenta" | b"Yellow" | b"Black" | b"None") || ditas.has(n) {
            continue;
        }
        let uma = match por_nome.get(n).and_then(|p| p.first()) {
            Some((v, _)) => v.clone(),
            // Ela sozinha é o grupo com as outras em zero.
            None => vec![Object::Name(b"Separation".to_vec()), Object::Name(n.clone()), v[2].clone(), soltar(so_uma(pdf, &v[3], i, nomes.len())?).into()],
        };
        ditas.set(n.clone(), uma);
    }
    let com_acentos = nomes.iter().any(|n| !em_utf8(n));
    if ditas.len() == antes && !com_acentos {
        return None;
    }
    let certo = |n: &[u8]| if em_utf8(n) { n.to_vec() } else { sem_acentos(n) };
    mais.set("Colorants", ditas.into_iter().map(|(n, c)| (certo(&n), c)).collect::<Dictionary>());
    let mut novo = v[..4].to_vec();
    if com_acentos {
        novo[1] = Object::Array(nomes.iter().map(|n| Object::Name(certo(n))).collect());
    }
    novo.push(mais.into());
    Some(novo)
}

/// A conta do grupo com uma tinta só: as outras entram em zero. Só para a conta escrita como um pequeno programa.
fn so_uma(pdf: &Inteiro, conta: &Object, qual: usize, quantas: usize) -> Option<Object> {
    let Object::Stream(s) = pdf.seguir(conta)? else { return None };
    if pdf.campo(&s.dict, "FunctionType")?.as_i64().ok()? != 4 {
        return None;
    }
    let b = crate::cobrir::limpo::aberto(pdf, s)?;
    let abre = b.iter().position(|c| *c == b'{')?;
    let nova = [b"{ ", "0 exch ".repeat(qual).as_bytes(), "0 ".repeat(quantas - 1 - qual).as_bytes(), &b[abre + 1..]].concat();
    let mut d = dictionary! { "FunctionType" => 4, "Domain" => vec![0.into(), 1.into()] };
    d.set("Range", crate::cobrir::limpo::resolvido(pdf, s.dict.get(b"Range").ok()?, 0));
    Some(Stream::new(d, nova).into())
}

#[derive(Debug, Clone)]
enum Passo {
    Lugar(usize),
    Chave(Vec<u8>),
}

fn procurar(o: &Object, caminho: &mut Vec<Passo>, achou: &mut impl FnMut(&[Passo], &[Object])) {
    let mut no_dicionario = |d: &Dictionary, caminho: &mut Vec<Passo>| {
        for (k, o) in d {
            caminho.push(Passo::Chave(k.clone()));
            procurar(o, caminho, achou);
            caminho.pop();
        }
    };
    match o {
        Object::Array(v) => {
            if matches!(v.first(), Some(Object::Name(n)) if n == b"Separation" || n == b"DeviceN") {
                achou(caminho, v);
            }
            for (i, o) in v.iter().enumerate() {
                caminho.push(Passo::Lugar(i));
                procurar(o, caminho, achou);
                caminho.pop();
            }
        }
        Object::Dictionary(d) => no_dicionario(d, caminho),
        Object::Stream(s) => no_dicionario(&s.dict, caminho),
        _ => {}
    }
}

fn chegar<'o>(o: &'o mut Object, caminho: &[Passo]) -> Option<&'o mut Object> {
    caminho.iter().try_fold(o, |o, p| match (o, p) {
        (Object::Array(v), Passo::Lugar(i)) => v.get_mut(*i),
        (Object::Dictionary(d), Passo::Chave(k)) => d.get_mut(k).ok(),
        (Object::Stream(s), Passo::Chave(k)) => s.dict.get_mut(k).ok(),
        _ => None,
    })
}
