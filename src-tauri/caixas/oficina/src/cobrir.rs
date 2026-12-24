//! Cobrir dados: uma cópia em que o que foi coberto não existe mais, em lugar nenhum do arquivo.

mod conferencia;
mod dado;
mod desenho;
mod faxina;
mod fechar;
mod figuras;
mod fontes;
mod foto;
mod geometria;
mod leitura;
mod letra;
mod limpo;
mod linhas;
mod mapa;
mod pagina;
mod tipo1;
mod trabalho;
mod tracos;

#[cfg(test)]
mod testes {
    use super::*;
    use crate::conferir::diferenca_com_campos;
    use crate::inteiro::Inteiro;
    use crate::pdfium::motor;
    use std::collections::BTreeMap;

    #[test]
    fn primeira_copia() {
        use trabalho::*;
        let Ok(arquivo) = std::env::var("PDF") else { return };
        let termos: Vec<String> = std::env::var("TERMOS").unwrap_or_default().split('|').filter(|t| !t.is_empty()).map(String::from).collect();
        for arquivo in arquivo.split(' ') {
            let nome = arquivo.rsplit('/').next().unwrap();
            let t = std::time::Instant::now();
            let mut c = match Cobrindo::nova(std::fs::read(arquivo).unwrap(), "") { Ok(c) => c, Err(e) => { println!("{nome}: {e}"); continue } };
            let mut trechos = vec![];
            let mut i = 0;
            while i < c.paginas() {
                let (ate, paginas) = c.letras(i).unwrap();
                for (n, letras) in paginas.iter().enumerate() {
                    let texto: String = letras.iter().map(|l| l.sinal).collect();
                    let em_letra = |b: usize| texto[..b].chars().count();
                    let mut quais: Vec<(usize, usize)> = termos.iter().flat_map(|t| dado::Dado::novo(t).unwrap().onde(&texto)).map(|(a, b)| (em_letra(a), em_letra(b))).collect();
                    if termos.is_empty() {
                        // De sete em sete palavras.
                        let mut comeco = None;
                        let mut palavras = vec![];
                        for (k, l) in letras.iter().enumerate() {
                            if l.sinal.is_whitespace() { if let Some(c) = comeco.take() { palavras.push((c, k)) } } else if comeco.is_none() { comeco = Some(k) }
                        }
                        if let Some(c) = comeco { palavras.push((c, letras.len())) }
                        quais = palavras.into_iter().skip(1).step_by(7).collect();
                    }
                    trechos.extend(quais.into_iter().map(|(a, b)| Trecho { pagina: i + n, onde: Onde::Letras(a, b) }));
                }
                i = ate;
            }
            let lido = t.elapsed();
            if trechos.is_empty() { println!("{nome}: nada"); continue }
            let n = trechos.len();
            c.cobrir(trechos).unwrap();
            let r = loop { match c.andar() { Ok(f) if f >= 1.0 => break c.acabar(), Ok(_) => {}, Err(e) => break Err(e) } };
            match r {
                Ok((c, copia)) => {
                    std::fs::create_dir_all("/tmp/cobertos").unwrap();
                    std::fs::write(format!("/tmp/cobertos/{nome}"), &copia).unwrap();
                    println!("{nome}: {n} trechos, imagens {:?} continuam {:?} {:?} {} bytes, leu {lido:?} fez {:?}", c.imagens, c.continuam.iter().map(|c| (&c.texto, &c.paginas)).take(4).collect::<Vec<_>>(), c.ficou, copia.len(), t.elapsed() - lido);
                }
                Err(e) => println!("{nome}: {n} trechos, NÃO: {e}"),
            }
        }
    }

    #[test]
    fn ver_glifos() {
        let Ok(arquivo) = std::env::var("PDF") else { return };
        let c: Vec<f64> = std::env::var("ONDE").unwrap().split(' ').map(|n| n.parse().unwrap()).collect();
        let motor = motor().unwrap();
        let bytes = std::fs::read(&arquivo).unwrap();
        let de = Inteiro::mesmo_assinado(&bytes, "", &motor.abrir(&bytes, Some("")).unwrap()).unwrap();
        let de = limpo::limpar(&de).pdf;
        let bytes = de.escrever(&BTreeMap::new(), None).unwrap();
        let pdf = motor.abrir(&bytes, Some("")).unwrap();
        let mut banca = pagina::Banca::nova(&de);
        let l = leitura::ler(&motor, &pdf, &de, &mut banca, c[0] as usize);
        let o = match &l.olhada { Ok(o) => o, Err(e) => { println!("{e:?}"); return } };
        for l in &l.letras {
            if l.quadro.x1 >= c[1] && l.quadro.x2 <= c[3] && l.quadro.y1 >= c[2] && l.quadro.y2 <= c[4] {
                println!("{:?} {} {:?} {:?}", l.sinal, l.suposta, l.quadro, l.glifo.map(|g| &o.glifos[g]));
            }
        }
    }

    #[test]
    fn as_letras_caem_onde_o_pdfium_diz() {
        for pasta in ["/tmp/limpos"] {
            for f in std::fs::read_dir(pasta).unwrap().flatten() {
                let caminho = f.path();
                let bytes = std::fs::read(&caminho).unwrap();
                let motor = motor().unwrap();
                let Ok(pdf) = motor.abrir(&bytes, Some("")) else { println!("{caminho:?} nao abre"); continue };
                let de = Inteiro::mesmo_assinado(&bytes, "", &pdf).unwrap();
                let mut banca = pagina::Banca::nova(&de);
                for i in 0..pdf.paginas().min(30) {
                    let Some(p) = pdf.pagina(i) else { println!("{caminho:?} {i} nao abre"); continue };
                    let lidas = p.letras_lidas().unwrap_or_default();
                    match pagina::olhar(&motor, &de, &mut banca, i) {
                        Err(e) => println!("{caminho:?} {i} {e:?} ({} letras)", lidas.len()),
                        Ok(o) => {
                            let (mut longe, mut sem) = (0.0f64, vec![]);
                            for l in lidas.iter().filter(|l| !l.suposta) {
                                let d = o.glifos.iter().map(|g| geometria::tamanho([g.origem()[0] - l.origem[0], g.origem()[1] - l.origem[1]])).fold(f64::INFINITY, f64::min);
                                if d > 0.5 { sem.push((l.sinal, d, l.origem)) } else { longe = longe.max(d) }
                            }
                            println!("{caminho:?} {i}: glifos {} lidas {} supostas {} longe {longe:.4} sem {} {:?}", o.glifos.len(), lidas.len(), lidas.iter().filter(|l| l.suposta).count(), sem.len(), &sem[..sem.len().min(3)]);
                        }
                    }
                }
            }
        }
    }

    /// Escreve de novo todo o texto de cada página, com todas as letras refeitas, e o PDFium tem de ver o mesmo.
    #[test]
    fn o_texto_escrito_de_novo_e_o_mesmo() {
        let pasta = std::env::var("PASTA").unwrap_or("/tmp/limpos".into());
        for f in std::fs::read_dir(pasta).unwrap().flatten() {
            let caminho = f.path();
            let bytes = std::fs::read(&caminho).unwrap();
            let motor = motor().unwrap();
            let Ok(pdf) = motor.abrir(&bytes, Some("")) else { println!("{caminho:?} nao abre"); continue };
            let de = Inteiro::mesmo_assinado(&bytes, "", &pdf).unwrap();
            let bytes = limpo::limpar(&de).pdf.escrever(&BTreeMap::new(), None).unwrap();
            drop(pdf);
            let pdf = motor.abrir(&bytes, Some("")).unwrap();
            let de = Inteiro::mesmo_assinado(&bytes, "", &pdf).unwrap();
            let mut banca = pagina::Banca::nova(&de);
            let lidas: Vec<_> = (0..pdf.paginas()).map(|i| leitura::ler(&motor, &pdf, &de, &mut banca, i)).collect();
            let mut todos: BTreeMap<lopdf::ObjectId, Vec<u32>> = BTreeMap::new();
            for l in &lidas {
                let Ok(o) = &l.olhada else { println!("{caminho:?} {:?}", l.olhada.as_ref().err()); continue };
                for (id, cs) in leitura::usados(&o.glifos, |_| true) {
                    let v = todos.entry(id).or_default();
                    for c in cs { if !v.contains(&c) { v.push(c) } }
                }
            }
            let mut novas = std::collections::HashMap::new();
            let mut trocas: BTreeMap<lopdf::ObjectId, lopdf::Object> = BTreeMap::new();
            for (n, (id, cs)) in todos.iter().enumerate() {
                let l = banca.letra(&de, *id).unwrap();
                match fontes::refazer(&de, &l, cs, n, &mut || banca.numero()) {
                    None => println!("{caminho:?} letra {id:?} não se refaz {:?}", de.objetos()[id]),
                    Some(fontes::Refeita::Mesma { objeto, outros }) => { trocas.extend(outros); trocas.insert(*id, objeto); }
                    Some(fontes::Refeita::Outra(mut n)) => {
                        trocas.extend(std::mem::take(&mut n.outros));
                        trocas.insert(*id, n.objeto.clone());
                        novas.insert(*id, n);
                    }
                }
            }
            for (i, l) in lidas.iter().enumerate() {
                let Ok(o) = &l.olhada else { continue };
                let passo = if i % 2 == 0 { 3 } else { 1 << 30 };
                let destinos: Vec<_> = o.glifos.iter().enumerate().map(|(k, g)| if k % passo == 1 { pagina::Destino::Vai { para: g.origem(), comeca: false } } else { pagina::Destino::Fica }).collect();
                let r = pagina::refazer(&motor, &de, &mut banca, i, o, &pagina::Plano { destinos: &destinos, tarjas: &[], faixas: &[], letras: &novas }).unwrap();
                let desenho = banca.por(lopdf::Stream::new(Default::default(), r.desenho));
                trocas.insert(de.paginas()[i], fechar::com_outro_desenho(&de, de.paginas()[i], desenho, r.recursos).into());
            }
            trocas.append(&mut banca.novos);
            let novo = fechar::juntar(&de, trocas).escrever(&BTreeMap::new(), None).unwrap();
            std::fs::create_dir_all("/tmp/refeitos").unwrap();
            std::fs::write(format!("/tmp/refeitos/{}", caminho.file_name().unwrap().to_string_lossy()), &novo).unwrap();
            let depois = motor.abrir(&novo, None).unwrap();
            let (mut maior, mut texto) = (0.0f64, 0);
            for i in 0..pdf.paginas().min(20) {
                match diferenca_com_campos(&pdf, &depois, i) { Ok(Some(d)) => maior = maior.max(d.pedaco), Ok(None) => {}, Err(e) => println!("{caminho:?} {i} {e}") }
                let t = |p: &crate::pdfium::Pdf| p.pagina(i).and_then(|p| p.letras_lidas()).unwrap_or_default().iter().filter(|l| !l.suposta).map(|l| l.sinal).collect::<String>();
                if t(&pdf) != t(&depois) { if texto == 0 { println!("{:?}\n{:?}", t(&pdf).chars().take(80).collect::<String>(), t(&depois).chars().take(80).collect::<String>()); } texto += 1 }
            }
            println!("{caminho:?}: letras {} novas {} | {maior:.2} textos diferentes {texto} {}->{}", todos.len(), novas.len(), bytes.len(), novo.len());
        }
    }

    #[test]
    fn o_limpo_desenha_igual() {
        for pasta in ["tests/pdfs", "../../../testes/pdfs", "../../../testes/pdfs/dia-a-dia"] {
            for f in std::fs::read_dir(pasta).unwrap().flatten() {
                let caminho = f.path();
                if caminho.extension().is_none_or(|e| e != "pdf") {
                    continue;
                }
                let bytes = std::fs::read(&caminho).unwrap();
                let motor = motor().unwrap();
                let Ok(pdf) = motor.abrir(&bytes, Some("")) else {
                    println!("{caminho:?}: não abre");
                    continue;
                };
                let de = match Inteiro::mesmo_assinado(&bytes, "", &pdf) {
                    Ok(d) => d,
                    Err(e) => {
                        println!("{caminho:?}: {e}");
                        continue;
                    }
                };
                let t = std::time::Instant::now();
                let de = if limpo::faltam_desenhos(&de) {
                    let com = pdf.com_os_desenhos().unwrap();
                    std::fs::write("/tmp/com.pdf", &com).unwrap();
                    let pdf = motor.abrir(&com, Some("")).unwrap();
                    let de = Inteiro::mesmo_assinado(&com, "", &pdf).unwrap();
                    de
                } else { de };
                let limpo = limpo::limpar(&de);
                let novo = limpo.pdf.escrever(&BTreeMap::new(), None).unwrap();
                let t = t.elapsed();
                std::fs::write(format!("/tmp/limpos/{}", caminho.file_name().unwrap().to_string_lossy()), &novo).unwrap();
                let depois = motor.abrir(&novo, None).unwrap();
                let mut maior = 0.0f64;
                for i in 0..pdf.paginas().min(20) {
                    match diferenca_com_campos(&pdf, &depois, i) {
                        Ok(Some(d)) => maior = maior.max(d.pedaco),
                        Ok(None) => {}
                        Err(e) => println!("{i} {e} {:?} {:?}", pdf.tamanho(i), depois.tamanho(i)),
                    }
                }
                println!("{caminho:?}: {maior:.2} duvidas {} {:?} {t:?} {}->{}", limpo.paginas.iter().filter(|p| p.duvida).count(), limpo.ficou, bytes.len(), novo.len());
            }
        }
    }
}
