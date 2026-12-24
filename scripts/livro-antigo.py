"""Faz testes/pdfs/livro-antigo.pdf: uma página de livro velho e uma carta à mão, as duas escaneadas. Tudo inventado; o
texto certo de cada uma está em testes/pdfs/livro-antigo.json.

Uso: LETRAS=pasta python3 scripts/livro-antigo.py  (precisa de playwright com Chrome, numpy, pillow e img2pdf)
Na pasta vão duas letras livres (OFL), que não entram no repositório nem no programa: `impressa.woff2` (Old Standard TT) e
`mao.woff2` (La Belle Aurore). As daqui vieram de @fontsource/old-standard-tt e @fontsource/la-belle-aurore, do npm.
"""
import base64
import html
import io
import json
import os

import img2pdf
import numpy as np
from PIL import Image, ImageFilter
from playwright.sync_api import sync_playwright

AQUI = os.path.dirname(os.path.abspath(__file__))
PDFS = os.path.join(AQUI, "..", "testes", "pdfs")
TEXTO = json.load(open(os.path.join(PDFS, "livro-antigo.json"), encoding="utf-8"))
#: Uma folha de 14 por 20 cm, a 200 pontos por polegada.
LARGURA, ALTURA, PONTOS = 1102, 1575, 200
acaso = np.random.default_rng(1881)


def letra(nome):
    dados = base64.b64encode(open(os.path.join(os.environ["LETRAS"], f"{nome}.woff2"), "rb").read()).decode()
    return f"@font-face{{font-family:{nome};src:url(data:font/woff2;base64,{dados})}}"


def livro():
    miolo = "".join(f"<p class={tipo}>{html.escape(texto)}</p>" for tipo, texto in TEXTO["livro"])
    return f"""<style>{letra("impressa")}body{{margin:0;padding:95px 118px;font:31.5px/1.3 impressa;color:#000}}p{{margin:0;text-align:justify;text-indent:1.6em}}
.alto{{text-align:center;text-indent:0;font-size:.8em;margin-bottom:28px}}.titulo{{text-align:center;text-indent:0;font-size:1.25em;margin:10px 0 18px}}</style><main lang=pt>{miolo}"""


def carta():
    """Cada palavra e cada letra saem um pouco fora do lugar, como numa mão de verdade."""
    r = lambda quanto: f"{acaso.uniform(-quanto, quanto):.2f}"
    solta = lambda c: f'<i style="font-size:{1 + acaso.uniform(-.1, .1):.3f}em;transform:rotate({r(5)}deg) translateY({r(2.4)}px)">{html.escape(c)}</i>'
    palavra = lambda p: f'<i style="transform:rotate({r(2.5)}deg) translateY({r(4.5)}px)">{"".join(map(solta, p))}</i>'
    linhas = "".join(f"<p>{' '.join(map(palavra, linha.split()))}</p>" for linha in TEXTO["carta"])
    return f"""<style>{letra("mao")}body{{margin:0;padding:120px 90px;font:46px/1.35 mao;color:#1a1a2a}}p{{margin:0 0 26px;white-space:nowrap}}i{{font-style:normal;display:inline-block}}</style>{linhas}"""


def nuvem(lado):
    """Um tom que sobe e desce pela folha, em manchas mais ou menos deste tamanho: de -1 a 1."""
    pontos = acaso.integers(0, 256, (ALTURA // lado + 2, LARGURA // lado + 2), dtype=np.uint8)
    return np.asarray(Image.fromarray(pontos).resize((LARGURA, ALTURA), Image.BICUBIC), dtype=np.float32) / 128 - 1


def escanear(foto, gasta):
    """A tinta falha aqui e entope ali, o papel tem grão, manchas leves de umidade e pontinhos, e a folha entrou torta."""
    borrada = np.asarray(foto.filter(ImageFilter.GaussianBlur(1.0)), dtype=np.float32)
    papel_a_vista = np.clip((borrada - 128 - gasta * (34 * nuvem(60) + 50 * nuvem(3))) * 3 + 128, 0, 255) / 255
    papel = 224 + 14 * nuvem(270) + 7 * nuvem(2)
    y, x = np.mgrid[0:ALTURA, 0:LARGURA]
    for _ in range(4):
        longe = np.hypot(x - acaso.uniform(0, LARGURA), y - acaso.uniform(0, ALTURA)) / acaso.uniform(60, 190)
        papel -= np.where(longe < 1, 12 + 16 * (longe > 0.93), 0)
    folha = np.clip(62 + (papel - 62) * papel_a_vista, 0, 255).astype(np.uint8)
    for i, j, lado in zip(acaso.integers(0, ALTURA - 3, 700), acaso.integers(0, LARGURA - 3, 700), acaso.integers(1, 3, 700)):
        folha[i : i + lado, j : j + lado] = 100
    pronta = io.BytesIO()
    Image.fromarray(folha).rotate(0.4, Image.BICUBIC, fillcolor=214).save(pronta, "JPEG", quality=55, dpi=(PONTOS, PONTOS))
    return pronta.getvalue()


with sync_playwright() as p:
    chrome = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
    aba = chrome.new_page(viewport={"width": LARGURA, "height": ALTURA})
    folhas = []
    for pagina, gasta in ((livro(), 1.0), (carta(), 0.4)):
        aba.set_content(pagina)
        aba.evaluate("document.fonts.ready")
        assert aba.evaluate("document.documentElement.scrollHeight") <= ALTURA, "o texto passou da folha"
        folhas.append(escanear(Image.open(io.BytesIO(aba.screenshot())).convert("L"), gasta))
    chrome.close()
open(os.path.join(PDFS, "livro-antigo.pdf"), "wb").write(img2pdf.convert(folhas))
