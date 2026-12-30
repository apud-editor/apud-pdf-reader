//! Páginas montadas pela interface, impressas em PDF pelo navegador do Windows. Fora do Windows, a recusa.

use leitor_oficina::{Motivo, Oficina, Parte};
use std::sync::atomic::AtomicBool;

fn oficina() -> Oficina {
    Oficina::nova(env!("CARGO_BIN_EXE_oficina-de-prova").into())
}

fn parte(nome: &str, tipo: &str, bytes: &[u8]) -> Parte {
    Parte { nome: nome.into(), tipo: tipo.into(), tamanho: bytes.len() }
}

#[test]
fn partes_que_nao_batem_com_os_bytes_se_recusam() {
    let segue = AtomicBool::new(false);
    let falta = oficina().imprimir_folhas(1, vec![Parte { nome: String::new(), tipo: "text/html".into(), tamanho: 99 }], b"<p>", &segue);
    assert_eq!(falta.unwrap_err().motivo, Motivo::PedidoErrado);
    let torto = oficina().imprimir_folhas(1, vec![parte("", "text/html\r\nX: y", b"<p>")], b"<p>", &segue);
    assert_eq!(torto.unwrap_err().motivo, Motivo::PedidoErrado);
}

#[cfg(not(windows))]
#[test]
fn fora_do_windows_diz_que_nao_imprime() {
    let erro = oficina().imprimir_folhas(1, vec![parte("", "text/html", b"<p>")], b"<p>", &AtomicBool::new(false)).unwrap_err();
    assert_eq!(erro.motivo, Motivo::Outro);
}

#[cfg(windows)]
mod no_windows {
    use super::*;
    use lopdf::{Document, Object};
    use std::io::Cursor;
    use std::net::TcpListener;
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};

    /// Como as do conversor: tudo dez vezes maior, encolhido na impressão, e uma regra `@page` para cada tamanho.
    const ESTILO: &str = "*{margin:0;padding:0}html,body{font-size:0;line-height:0}\
        .folha{position:relative;overflow:hidden;contain:strict}\
        .papel{position:absolute;left:0;top:0;width:5950px;height:8420px;transform:scale(calc(4 / 30));transform-origin:0 0}\
        @page p1{size:595pt 842pt;margin:0}.p1{page:p1;width:595pt;height:842pt}\
        @page p2{size:842pt 595pt;margin:0}.p2{page:p2;width:842pt;height:595pt}\
        .folha+.folha{break-before:page}h1,p{font:400 120px/160px Arial,sans-serif;position:absolute;left:700px}";

    fn figura() -> Vec<u8> {
        let mut png = Cursor::new(Vec::new());
        image::RgbImage::from_fn(40, 20, |x, _| image::Rgb([(x * 6) as u8, 120, 40])).write_to(&mut png, image::ImageFormat::Png).unwrap();
        png.into_inner()
    }

    fn pagina(classe: &str, dentro: &str) -> String {
        format!("<div class=\"folha {classe}\"><div class=papel>{dentro}</div></div>")
    }

    fn html(paginas: &[String]) -> Vec<u8> {
        format!("<!doctype html><html lang=pt-BR><head><meta charset=utf-8><title></title><style>{ESTILO}</style></head><body>{}</body></html>", paginas.concat()).into_bytes()
    }

    fn numero(o: &Object) -> f32 {
        o.as_float().unwrap()
    }

    fn medidas(pdf: &Document) -> Vec<(i32, i32)> {
        let caixa = |id| {
            let mut quem = pdf.get_dictionary(id).unwrap();
            loop {
                match quem.get(b"MediaBox") {
                    Ok(c) => return c.as_array().unwrap().clone(),
                    Err(_) => quem = pdf.get_dictionary(quem.get(b"Parent").unwrap().as_reference().unwrap()).unwrap(),
                }
            }
        };
        pdf.get_pages().values().map(|&id| caixa(id)).map(|c| ((numero(&c[2]) - numero(&c[0])).round() as i32, (numero(&c[3]) - numero(&c[1])).round() as i32)).collect()
    }

    #[test]
    fn imprime_do_tamanho_certo_com_texto_figura_e_titulos() {
        let (oficina, figura, segue) = (oficina(), figura(), AtomicBool::new(false));
        let paginas = [
            pagina("p1", "<h1 style=top:700px>Lição de casa</h1><p style=top:1000px>Coração, avó e pêssego.</p><img src=figuras/1 style=position:absolute;left:700px;top:2000px;width:2000px>"),
            pagina("p2", "<p style=top:700px>A página deitada</p>"),
        ];
        let html = html(&paginas);
        let partes = || vec![parte("", "text/html; charset=utf-8", &html), parte("figuras/1", "image/png", &figura)];
        let bytes = [&html[..], &figura].concat();
        let inicio = Instant::now();
        let pdf = oficina.imprimir_folhas(2, partes(), &bytes, &segue).unwrap();
        let primeira = inicio.elapsed();
        oficina.imprimir_folhas(2, partes(), &bytes, &segue).unwrap();
        println!("a primeira levou {primeira:?}; a segunda, {:?}", inicio.elapsed() - primeira);

        let lido = Document::load_mem(&pdf).unwrap();
        assert_eq!(medidas(&lido), [(595, 842), (842, 595)]);
        let texto = lido.extract_text(&[1]).unwrap();
        assert!(texto.contains("Lição de casa") && texto.contains("Coração, avó e pêssego."), "{texto:?}");
        let imagens = lido.objects.values().filter(|o| o.as_stream().is_ok_and(|s| s.dict.get(b"Subtype").and_then(Object::as_name).is_ok_and(|n| n == b"Image"))).count();
        assert_eq!(imagens, 1);
        let raiz = lido.catalog().unwrap();
        assert!(raiz.has(b"StructTreeRoot") && raiz.has(b"Outlines"), "o texto vai marcado, e os títulos viram o sumário");
    }

    #[test]
    fn a_pagina_nao_busca_nada_fora_nem_roda_nada() {
        let espia = TcpListener::bind("127.0.0.1:0").unwrap();
        espia.set_nonblocking(true).unwrap();
        let fora = format!("http://{}", espia.local_addr().unwrap());
        let dentro = format!(
            "<p style=top:700px>Ninguém soube.</p><img src={fora}/a.png><img src=//{0}/b.png><iframe src={fora}/c></iframe><object data={fora}/d></object>\
             <link rel=stylesheet href={fora}/e.css><link rel=dns-prefetch href={fora}><link rel=preconnect href={fora}><style>@import '{fora}/f.css';@font-face{{font-family:x;src:url({fora}/g.ttf)}}p{{font-family:x}}</style>\
             <meta http-equiv=refresh content='0;url={fora}/h'><script>document.body.innerHTML='<p>rodou</p>';fetch('{fora}/i')</script><img src=x onerror=\"fetch('{fora}/j')\"><video src={fora}/k autoplay></video>\
             <img src=file:///C:/Windows/Web/Screen/img100.jpg>",
            espia.local_addr().unwrap()
        );
        let html = html(&[pagina("p1", &dentro)]);
        let pdf = oficina().imprimir_folhas(1, vec![parte("", "text/html; charset=utf-8", &html)], &html, &AtomicBool::new(false)).unwrap();
        let texto = Document::load_mem(&pdf).unwrap().extract_text(&[1]).unwrap();
        assert!(texto.contains("Ninguém soube.") && !texto.contains("rodou"), "{texto:?}");
        std::thread::sleep(Duration::from_secs(1));
        assert!(espia.accept().is_err(), "alguém bateu no servidor de mentira");
    }

    #[test]
    fn paginas_a_mais_se_descobrem_e_nao_se_entregam() {
        let html = html(&[pagina("p1", "<p>uma</p>"), pagina("p1", "<p>duas</p>")]);
        let erro = oficina().imprimir_folhas(1, vec![parte("", "text/html", &html)], &html, &AtomicBool::new(false)).unwrap_err();
        assert_eq!(erro.motivo, Motivo::Outro);
    }

    #[test]
    fn duzentas_paginas_e_cancelar_no_meio() {
        let frase = "<p style=position:static>A reunião começou às nove, com a leitura da ata anterior, aprovada sem emendas.</p>".repeat(40);
        let html = html(&vec![pagina("p1", &frase); 200]);
        let partes = || vec![parte("", "text/html; charset=utf-8", &html)];
        let inicio = Instant::now();
        let pdf = oficina().imprimir_folhas(200, partes(), &html, &AtomicBool::new(false)).unwrap();
        println!("200 páginas em {:?}, {} KB", inicio.elapsed(), pdf.len() / 1024);

        let parar = AtomicBool::new(false);
        std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(600));
                parar.store(true, Ordering::Relaxed);
            });
            let inicio = Instant::now();
            let erro = oficina().imprimir_folhas(200, partes(), &html, &parar).unwrap_err();
            assert_eq!(erro.motivo, Motivo::Cancelou);
            assert!(inicio.elapsed() < Duration::from_secs(3), "demorou a parar: {:?}", inicio.elapsed());
        });
    }

    #[test]
    fn a_pasta_temporaria_some_com_a_oficina() {
        let em = || std::fs::read_dir(std::env::temp_dir()).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("apud-pdf-reader-trabalho-")).map(|e| e.path()).collect::<Vec<_>>();
        let (oficina, antes) = (oficina(), em());
        let html = html(&[pagina("p1", "<p>uma</p>")]);
        oficina.imprimir_folhas(1, vec![parte("", "text/html", &html)], &html, &AtomicBool::new(false)).unwrap();
        // Os outros testes têm as suas: qual é a desta oficina só se sabe fechando.
        let durante: Vec<_> = em().into_iter().filter(|p| !antes.contains(p)).collect();
        assert!(!durante.is_empty());
        drop(oficina);
        let inicio = Instant::now();
        while durante.iter().all(|p| p.exists()) {
            assert!(inicio.elapsed() < Duration::from_secs(40), "a pasta ficou para trás");
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}
