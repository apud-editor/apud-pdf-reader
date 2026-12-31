//! Lê um XML pequeno e bem escrito, como o da ficha do PDF. O que foge disso não se lê: nem DTD, nem entidades de fora.

#[derive(Debug, Clone, Default, PartialEq)]
pub struct No {
    /// O endereço da família do nome, e o nome.
    pub familia: String,
    pub nome: String,
    pub prefixo: String,
    pub atributos: Vec<Atributo>,
    pub filhos: Vec<No>,
    pub texto: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Atributo {
    pub familia: String,
    pub nome: String,
    pub prefixo: String,
    pub valor: String,
}

/// Uma instrução (`<?xpacket …?>`): o nome e o resto.
pub type Instrucao = (String, String);

const FUNDO: usize = 40;

struct Leitor<'a> {
    b: &'a str,
    instrucoes: Vec<Instrucao>,
}

/// A raiz e as instruções de volta dela.
pub fn ler(b: &str) -> Option<(No, Vec<Instrucao>)> {
    let mut l = Leitor { b: b.trim_start_matches('\u{feff}'), instrucoes: Vec::new() };
    l.entre()?;
    let raiz = l.no(&mut vec![("xml".into(), "http://www.w3.org/XML/1998/namespace".into())], 0)?;
    l.entre()?;
    l.b.trim_end_matches('\0').trim().is_empty().then_some((raiz, l.instrucoes))
}

fn de_nome(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '-' | '.' | ':')
}

fn sem_entidades(t: &str) -> Option<String> {
    let (mut saida, mut resto) = (String::new(), t);
    while let Some(i) = resto.find('&') {
        saida.push_str(&resto[..i]);
        let fim = i + resto[i..].find(';')?;
        saida.push(match &resto[i + 1..fim] {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "quot" => '"',
            "apos" => '\'',
            n => {
                let n = n.strip_prefix('#')?;
                char::from_u32(n.strip_prefix('x').map_or_else(|| n.parse(), |h| u32::from_str_radix(h, 16)).ok()?)?
            }
        });
        resto = &resto[fim + 1..];
    }
    saida.push_str(resto);
    saida.chars().all(|c| c >= ' ' || matches!(c, '\t' | '\n' | '\r')).then_some(saida)
}

impl<'a> Leitor<'a> {
    fn ate(&mut self, fim: &str) -> Option<&'a str> {
        let i = self.b.find(fim)?;
        let dito = &self.b[..i];
        self.b = &self.b[i + fim.len()..];
        Some(dito)
    }

    fn comeca(&mut self, com: &str) -> bool {
        self.b.strip_prefix(com).map(|r| self.b = r).is_some()
    }

    /// O que pode haver fora da raiz: espaços, comentários e instruções.
    fn entre(&mut self) -> Option<()> {
        loop {
            self.b = self.b.trim_start();
            if self.comeca("<!--") {
                self.ate("-->")?;
            } else if self.comeca("<?") {
                let antes = self.b;
                self.nome()?;
                self.b = antes;
                let dentro = self.ate("?>")?;
                let (nome, resto) = dentro.split_once(char::is_whitespace).unwrap_or((dentro, ""));
                self.instrucoes.push((nome.into(), resto.into()));
            } else {
                return Some(());
            }
        }
    }

    fn nome(&mut self) -> Option<(&'a str, &'a str)> {
        let comeca_bem = |n: &str| n.starts_with(|c: char| c.is_alphabetic() || c == '_');
        let fim = self.b.find(|c| !de_nome(c))?;
        let dito = &self.b[..fim];
        self.b = &self.b[fim..];
        match dito.split_once(':') {
            Some((p, n)) if comeca_bem(p) && comeca_bem(n) && !n.contains(':') => Some((p, n)),
            None if comeca_bem(dito) => Some(("", dito)),
            _ => None,
        }
    }

    fn no(&mut self, familias: &mut Vec<(String, String)>, fundo: usize) -> Option<No> {
        if fundo > FUNDO || !self.comeca("<") {
            return None;
        }
        let daqui = familias.len();
        let (prefixo, nome) = self.nome()?;
        let mut lidos: Vec<(&str, &str, String)> = Vec::new();
        let vazio = loop {
            let antes = self.b.len();
            self.b = self.b.trim_start();
            if self.comeca("/>") {
                break true;
            }
            if self.comeca(">") {
                break false;
            }
            if self.b.len() == antes {
                return None; // colado no anterior
            }
            let (p, n) = self.nome()?;
            self.b = self.b.trim_start();
            if !self.comeca("=") {
                return None;
            }
            self.b = self.b.trim_start();
            let aspas = if self.comeca("\"") { "\"" } else if self.comeca("'") { "'" } else { return None };
            let valor = self.ate(aspas)?;
            if valor.contains('<') || lidos.iter().any(|l| (l.0, l.1) == (p, n)) {
                return None;
            }
            let valor = sem_entidades(valor)?;
            match (p, n) {
                ("xmlns", _) => familias.push((n.into(), valor)),
                ("", "xmlns") => familias.push((String::new(), valor)),
                _ => lidos.push((p, n, valor)),
            }
        };
        let familia = |p: &str| match familias.iter().rev().find(|f| f.0 == p) {
            Some(f) => Some(f.1.clone()),
            None => p.is_empty().then(String::new),
        };
        let mut no = No { familia: familia(prefixo)?, nome: nome.into(), prefixo: prefixo.into(), ..No::default() };
        for (p, n, valor) in lidos {
            // Um atributo sem prefixo não é de família nenhuma.
            let familia = if p.is_empty() { String::new() } else { familia(p)? };
            no.atributos.push(Atributo { familia, nome: n.into(), prefixo: p.into(), valor });
        }
        loop {
            if vazio {
                break;
            }
            let i = self.b.find('<')?;
            if self.b[..i].contains("]]>") {
                return None;
            }
            no.texto.push_str(&sem_entidades(&self.b[..i])?);
            self.b = &self.b[i..];
            if self.comeca("</") {
                if self.nome()? != (prefixo, nome) {
                    return None;
                }
                self.b = self.b.trim_start();
                if !self.comeca(">") {
                    return None;
                }
                break;
            } else if self.comeca("<!--") {
                self.ate("-->")?;
            } else if self.comeca("<![CDATA[") {
                no.texto.push_str(self.ate("]]>")?);
            } else if self.b.starts_with("<?") {
                self.b = &self.b[2..];
                self.nome()?;
                self.ate("?>")?;
            } else {
                no.filhos.push(self.no(familias, fundo + 1)?);
            }
        }
        familias.truncate(daqui);
        Some(no)
    }
}

/// O nó escrito de volta. Cada família se diz onde aparece pela primeira vez.
pub fn escrever(n: &No) -> String {
    fn limpo(t: &str) -> String {
        t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
    }
    fn um(n: &No, ditas: &[(String, String)], saida: &mut String) {
        let mut ditas = ditas.to_vec();
        let nome = |p: &str, n: &str| if p.is_empty() { n.to_string() } else { format!("{p}:{n}") };
        let este = nome(&n.prefixo, &n.nome);
        saida.push_str(&format!("<{este}"));
        let familias = std::iter::once((&n.prefixo, &n.familia)).chain(n.atributos.iter().filter(|a| !a.prefixo.is_empty()).map(|a| (&a.prefixo, &a.familia)));
        for (p, f) in familias.filter(|(p, _)| *p != "xml") {
            if ditas.iter().rev().find(|d| d.0 == *p).map_or("", |d| &d.1) != f {
                saida.push_str(&format!(" {}=\"{}\"", if p.is_empty() { "xmlns".into() } else { format!("xmlns:{p}") }, limpo(f)));
                ditas.push((p.clone(), f.clone()));
            }
        }
        for a in &n.atributos {
            saida.push_str(&format!(" {}=\"{}\"", nome(&a.prefixo, &a.nome), limpo(&a.valor)));
        }
        saida.push('>');
        saida.push_str(&limpo(&n.texto));
        n.filhos.iter().for_each(|f| um(f, &ditas, saida));
        saida.push_str(&format!("</{este}>"));
    }
    let mut saida = String::new();
    um(n, &[], &mut saida);
    saida
}

impl No {
    pub fn e(&self, familia: &str, nome: &str) -> bool {
        self.familia == familia && self.nome == nome
    }

    pub fn atributo(&self, familia: &str, nome: &str) -> Option<&str> {
        self.atributos.iter().find(|a| a.familia == familia && a.nome == nome).map(|a| &a.valor[..])
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn le_o_bem_escrito_e_recusa_o_resto() {
        let (r, i) = ler("<?xpacket begin='' id='x'?>\n<a:b xmlns:a='u' c=\"1 &lt; 2\"><!-- oi --><d>&#231;<![CDATA[<x>]]></d></a:b>\n<?xpacket end='w'?>  ").unwrap();
        assert!(r.e("u", "b") && r.atributos[0].valor == "1 < 2" && r.filhos[0].texto == "ç<x>");
        assert_eq!(i.len(), 2);
        for ruim in ["", "<a>", "<a></b>", "<a b=1/>", "<a b='1'c='2'/>", "<x:a/>", "<a/><b/>", "<a>&nada;</a>", "<!DOCTYPE a><a/>", "<a b='1' b='2'/>", "<a>\u{1}</a>", "<a xmlns:3='u'/>", "<a xmlns:b='u' b:3='1'/>", "<?< x?><a/>", "<?x?><3/>"] {
            assert_eq!(ler(ruim), None, "{ruim}");
        }
    }
}
