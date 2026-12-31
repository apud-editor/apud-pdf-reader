#!/usr/bin/env python3
"""Faz `pdfs/jpeg-2000.pdf`: três páginas inventadas, cada uma uma figura em JPEG 2000 guardada de um jeito.

Precisa do Pillow e do `opj_compress` (no Ubuntu, o pacote libopenjp2-tools). O arquivo já está no repositório: só se roda
de novo para mudar alguma coisa.
"""

import random
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

JEITOS = [
    # O de sempre.
    ("A HORTA", "-r 14"),
    # Em ladrilhos, canteiros e camadas.
    ("O POMAR", "-r 40,18 -p RPCL -c [64,64],[32,32] -t 90,110 -TP R -b 32,32"),
    # Cada passagem fechada sozinha, as finas sem apertar, e marcas no fim de cada plano e entre os pacotes.
    ("O JARDIM", "-r 12 -M 37 -b 32,32 -n 3 -I -SOP -EPH"),
]
LARGURA, ALTURA = 150, 110


def figura(titulo, sorte):
    im = Image.new("RGB", (LARGURA, ALTURA), (246, 240, 225))
    d = ImageDraw.Draw(im)
    d.text((40, 6), titulo, fill=(40, 60, 30))
    for y in range(26, ALTURA - 6, 12):
        x = 8
        while x < LARGURA - 24:
            comprido = sorte.randint(8, 30)
            for k in range(0, comprido, 5):
                d.line([(x + k, y + sorte.randint(0, 3)), (x + k + 3, y + 7)], fill=(40, 30, 30), width=2)
            x += comprido + 7
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    pontos = im.load()
    for _ in range(LARGURA * ALTURA // 5):
        x, y, r = sorte.randrange(LARGURA), sorte.randrange(ALTURA), sorte.randint(-12, 12)
        pontos[x, y] = tuple(max(0, min(255, c + r)) for c in pontos[x, y])
    return im


def main():
    sorte = random.Random(5)
    objetos = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Count 3/Kids[3 0 R 6 0 R 9 0 R]>>"]
    with tempfile.TemporaryDirectory() as pasta:
        for i, (titulo, jeito) in enumerate(JEITOS):
            de, para = Path(pasta, "figura.ppm"), Path(pasta, "figura.jp2")
            figura(titulo, sorte).save(de)
            subprocess.run(["opj_compress", "-i", de, "-o", para, *jeito.split()], check=True, capture_output=True)
            dados, n = para.read_bytes(), 3 + i * 3
            desenho = b"q 300 0 0 220 50 100 cm /Figura Do Q"
            objetos += [
                f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 420]/Resources<</XObject<</Figura {n + 2} 0 R>>>>/Contents {n + 1} 0 R>>".encode(),
                b"<</Length %d>>stream\n%s\nendstream" % (len(desenho), desenho),
                b"<</Type/XObject/Subtype/Image/Width %d/Height %d/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/JPXDecode/Length %d>>stream\n%s\nendstream" % (LARGURA, ALTURA, len(dados), dados),
            ]
    pdf, lugares = b"%PDF-1.5\n%\xe2\xe3\xcf\xd3\n", []
    for n, o in enumerate(objetos, 1):
        lugares.append(len(pdf))
        pdf += b"%d 0 obj\n%s\nendobj\n" % (n, o)
    indice = len(pdf)
    pdf += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1) + b"".join(b"%010d 00000 n \n" % l for l in lugares)
    pdf += b"trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % (len(objetos) + 1, indice)
    Path(__file__).with_name("pdfs").joinpath("jpeg-2000.pdf").write_bytes(pdf)


if __name__ == "__main__":
    main()
