//! Onde cada foto aparece, e de que tamanho: é o que diz quantos pontos dela a vista aproveita. Lê os comandos de
//! desenho das páginas, só os que mudam o lugar das coisas e os que põem uma figura.

use crate::inteiro::Inteiro;
use crate::Quadro;
use lopdf::content::Content;
use lopdf::{Dictionary, Object, ObjectId, Stream};
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

/// Um desenho maior que isto, depois de aberto, não se lê: as fotos dele ficam sem medida.
const MAIOR_DESENHO: usize = 24 << 20;
/// Um arquivo forjado pode repetir um desenho dentro do outro sem fim.
const COMANDOS_DEMAIS: usize = 5_000_000;
const FUNDO: u8 = 12;

#[derive(Debug, Clone, Copy)]
pub struct Aparece {
    /// Pontos da foto por polegada de papel, onde ela aparece maior.
    pub por_polegada: f64,
    /// A partir de 0, onde ela aparece maior.
    pub pagina: usize,
    pub quadro: Quadro,
}

/// Uma foto que não está aqui aparece de um jeito que não se mediu (num fundo repetido, numa anotação).
pub fn onde(pdf: &Inteiro) -> BTreeMap<ObjectId, Aparece> {
    let mut leitor = Leitor { pdf, achadas: BTreeMap::new(), pagina: 0, faltam: COMANDOS_DEMAIS, lidos: HashMap::new() };
    let nenhum = Dictionary::new();
    for indice in 0..pdf.paginas().len() {
        let Some(pagina) = pdf.pagina(indice) else { continue };
        let recursos = pdf.herdado(pagina, "Resources").and_then(|r| r.as_dict().ok()).unwrap_or(&nenhum);
        // Página sem nenhuma figura: nem se lê.
        if pdf.dicionario(recursos, "XObject").is_none_or(Dictionary::is_empty) {
            continue;
        }
        let partes: Vec<&Object> = match pdf.campo(pagina, "Contents") {
            Some(Object::Array(v)) => v.iter().filter_map(|o| pdf.seguir(o)).collect(),
            Some(o) => vec![o],
            None => continue,
        };
        let mut desenho = Vec::new();
        for parte in partes.iter().filter_map(|o| o.as_stream().ok()) {
            desenho.extend(aberto(parte).unwrap_or_default());
            desenho.push(b'\n');
        }
        if desenho.len() <= MAIOR_DESENHO {
            leitor.pagina = indice;
            leitor.andar(&comandos(&desenho), recursos, [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], 0);
        }
        leitor.lidos.clear();
    }
    leitor.achadas
}

type Matriz = [f64; 6];

fn vezes(a: Matriz, b: Matriz) -> Matriz {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

enum Comando {
    Guardar,
    Voltar,
    Mexer(Matriz),
    Por(Vec<u8>),
}

fn aberto(s: &Stream) -> Option<Vec<u8>> {
    s.decompressed_content_with_limit(MAIOR_DESENHO).ok()
}

fn comandos(desenho: &[u8]) -> Vec<Comando> {
    let Ok(lido) = Content::decode(desenho) else { return Vec::new() };
    lido.operations
        .iter()
        .filter_map(|o| match (o.operator.as_str(), &o.operands[..]) {
            ("q", _) => Some(Comando::Guardar),
            ("Q", _) => Some(Comando::Voltar),
            ("cm", numeros) => matriz(numeros).map(Comando::Mexer),
            ("Do", [Object::Name(n)]) => Some(Comando::Por(n.clone())),
            _ => None,
        })
        .collect()
}

fn matriz(numeros: &[Object]) -> Option<Matriz> {
    let lidos: Vec<f64> = numeros.iter().filter_map(|n| n.as_float_f64().ok()).collect();
    lidos.try_into().ok()
}

struct Leitor<'a> {
    pdf: &'a Inteiro,
    achadas: BTreeMap<ObjectId, Aparece>,
    pagina: usize,
    faltam: usize,
    /// Os desenhos que se repetem na mesma página.
    lidos: HashMap<ObjectId, Rc<Vec<Comando>>>,
}

impl Leitor<'_> {
    fn andar(&mut self, comandos: &[Comando], recursos: &Dictionary, inicio: Matriz, fundo: u8) {
        let (mut agora, mut guardadas) = (inicio, Vec::new());
        let figuras = self.pdf.dicionario(recursos, "XObject");
        for comando in comandos {
            if self.faltam == 0 {
                return;
            }
            self.faltam -= 1;
            match comando {
                Comando::Guardar => guardadas.push(agora),
                Comando::Voltar => agora = guardadas.pop().unwrap_or(agora),
                Comando::Mexer(m) => agora = vezes(*m, agora),
                Comando::Por(nome) => {
                    let Some(&Object::Reference(id)) = figuras.and_then(|f| f.get(nome).ok()) else { continue };
                    let Some(Object::Stream(s)) = self.pdf.objetos().get(&id) else { continue };
                    match s.dict.get(b"Subtype").and_then(Object::as_name) {
                        Ok(b"Image") => self.foto(id, &s.dict, agora),
                        Ok(b"Form") if fundo < FUNDO => {
                            let dentro = self.lidos.entry(id).or_insert_with(|| Rc::new(aberto(s).map(|d| self::comandos(&d)).unwrap_or_default())).clone();
                            let m = self.pdf.campo(&s.dict, "Matrix").and_then(|m| matriz(m.as_array().ok()?));
                            let deles = self.pdf.dicionario(&s.dict, "Resources").unwrap_or(recursos);
                            self.andar(&dentro, deles, m.map_or(agora, |m| vezes(m, agora)), fundo + 1);
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    fn foto(&mut self, id: ObjectId, d: &Dictionary, m: Matriz) {
        let numero = |chave| self.pdf.campo(d, chave).and_then(|n| n.as_float_f64().ok()).unwrap_or(0.0);
        // A foto enche um quadrado de lado 1, que a matriz põe no lugar.
        let (largura, altura) = (m[0].hypot(m[1]), m[2].hypot(m[3]));
        if largura <= 0.0 || altura <= 0.0 {
            return;
        }
        let por_polegada = (numero("Width") / largura).min(numero("Height") / altura) * 72.0;
        if self.achadas.get(&id).is_some_and(|a| a.por_polegada <= por_polegada) {
            return;
        }
        let (xs, ys) = ([0.0, m[0], m[2], m[0] + m[2]], [0.0, m[1], m[3], m[1] + m[3]]);
        let menor = |v: [f64; 4]| v.into_iter().fold(f64::INFINITY, f64::min);
        let maior = |v: [f64; 4]| v.into_iter().fold(f64::NEG_INFINITY, f64::max);
        let quadro = Quadro { x1: m[4] + menor(xs), y1: m[5] + menor(ys), x2: m[4] + maior(xs), y2: m[5] + maior(ys) };
        self.achadas.insert(id, Aparece { por_polegada, pagina: self.pagina, quadro });
    }
}
