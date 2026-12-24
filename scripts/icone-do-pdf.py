"""Monta o ícone do arquivo PDF no Windows: um desenho por tamanho em src-tauri/windows/pdf-icone/ e o pdf.ico.

Uso, na raiz do repositório: pip install resvg_py && python3 scripts/icone-do-pdf.py
O resvg_py (MIT) só serve para este script; o programa não usa.
"""
import pathlib
import re
import struct

import resvg_py

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DESTINO = RAIZ / "src-tauri/windows"
TINTA, MEL, CORPO, BRANCO = "#201e19", "#f4b92a", "#e8a200", "#ffffff"
BORDA, DOBRA, MEL_CLARO = "#9a958a", "#f7d989", "#fbe0a0"

# tamanho: (folha x, y, largura, altura, dobra, canto, borda), linha do mel, altura do "PDF"
TAMANHOS = {
    16: ((1, 0, 14, 16, 4, 1.5, 1), 9, 5),
    20: ((1, 0, 18, 20, 5, 2, 1), 12, 6),
    24: ((2, 0, 20, 24, 6, 2, 1), 15, 6),
    32: ((3, 1, 26, 30, 8, 3, 1), 19, 8),
    40: ((4, 1, 32, 38, 10, 3.5, 1), 24, 10),
    48: ((5, 2, 38, 44, 12, 4, 1), 28, 11),
    64: ((7, 2, 50, 60, 15, 5, 1.5), 38, 14),
    128: ((14, 4, 100, 120, 30, 10, 2.5), 76, 28),
    256: ((28, 8, 200, 240, 58, 20, 4.5), 152, 56),
}

# "PDF" ponto a ponto, para não borrar nos tamanhos pequenos (altura: letras).
PONTOS = {
    5: ("111 101 111 100 100", "110 101 101 101 110", "111 100 110 100 100"),
    6: ("1110 1001 1001 1110 1000 1000", "1110 1001 1001 1001 1001 1110", "1111 1000 1110 1000 1000 1000"),
    8: (
        "11110 11011 11011 11011 11110 11000 11000 11000",
        "11110 11011 11011 11011 11011 11011 11011 11110",
        "11111 11000 11000 11110 11000 11000 11000 11000",
    ),
}
# "PDF" em traço, para os outros.
TRACOS = (
    "M331.2 838V731.2H368.4C405.6 731.2 405.6 780.4 368.4 780.4H331.2",
    "M436.8 731.2H462.84C514.92 731.2 514.92 824.8 462.84 824.8H436.8Z",
    "M542.4 838V731.2H616.8M542.4 780.4H600.432",
)

# A abelha simplificada (só até 24 px): corpo x, y, largura, altura; asas (x, y, raios, giro);
# olho x, y, lado; folga entre as faixas x, largura; largura da cabeça.
ABELHINHA = {
    16: ((3, 4, 10, 4), ((5, 2.9, 1.5, 1.1, 25), (8.4, 2.4, 1.4, 1.5, 10)), (11, 5, 1), (6, 1), 3),
    20: ((3, 6, 12, 5), ((6, 4.4, 2.1, 1.5, 30), (9.8, 3.6, 1.8, 2.2, 10)), (13, 7, 1), (6, 1), 4),
    24: ((4, 8, 14, 6), ((7.4, 5.8, 2.7, 1.9, 30), (12, 4.6, 2.3, 2.9, 10)), (15.5, 9.5, 1.5), (8, 1), 5),
}


def n(valor):
    return f"{valor:.6f}".rstrip("0").rstrip(".")


def folha(x, y, l, a, d, c):
    return (
        f"M{n(x + c)} {n(y)}H{n(x + l - d)}L{n(x + l)} {n(y + d)}V{n(y + a - c)}Q{n(x + l)} {n(y + a)} {n(x + l - c)} {n(y + a)}"
        f"H{n(x + c)}Q{n(x)} {n(y + a)} {n(x)} {n(y + a - c)}V{n(y + c)}Q{n(x)} {n(y)} {n(x + c)} {n(y)}Z"
    )


def abelha(cx, cy, largura):
    """A abelha da marca, sem mudança."""
    nome = "pequena" if largura <= 24 else "media" if largura < 48 else "grande"
    arquivo = (RAIZ / f"src/marca/desenhos/abelha-{nome}-fundo-claro.svg").read_text("utf-8")
    miolo = re.sub(r"^.*?<svg[^>]*>|</svg>\s*$", "", arquivo, flags=re.S)
    x0, y0, x1, y1 = (43, 12, 981, 1012) if nome == "pequena" else (54, 12, 970, 1012)
    return f'<g transform="translate({n(cx)} {n(cy)}) scale({n(largura / (x1 - x0))}) translate({n(-(x0 + x1) / 2)} {n(-(y0 + y1) / 2)})">{miolo}</g>'


def abelhinha(tamanho):
    (x, y, l, a), asas, (ox, oy, ol), (fx, fl), cabeca = ABELHINHA[tamanho]
    r, hx, fim = a / 2, x + l - cabeca, x + l
    s = "".join(
        f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" transform="rotate({g} {cx} {cy})" fill="{TINTA}"/>' for cx, cy, rx, ry, g in asas
    )
    s += f'<path d="M{hx - 1} {y}H{n(x + r)}Q{x} {y} {x} {n(y + r)}Q{x} {y + a} {n(x + r)} {y + a}H{hx - 1}Z" fill="{CORPO}"/>'
    s += f'<rect x="{fx}" y="{y}" width="{fl}" height="{a}" fill="{BRANCO}"/>'
    s += f'<path d="M{hx} {y}H{n(fim - r)}Q{fim} {y} {fim} {n(y + r)}Q{fim} {y + a} {n(fim - r)} {y + a}H{hx}Z" fill="{TINTA}"/>'
    return s + f'<rect x="{ox}" y="{oy}" width="{ol}" height="{ol}" fill="{BRANCO}"/>'


def letras(x, linha, l, fundo, altura):
    if altura in PONTOS:
        desenho = [letra.split() for letra in PONTOS[altura]]
        passo = len(desenho[0][0]) + 1
        topo = linha + (altura == 8)
        x0, y0 = x + (l - (3 * passo - 1)) // 2, topo + (fundo - linha - altura) // 2
        return "".join(
            f'<rect x="{x0 + i * passo + c}" y="{y0 + r}" width="1" height="1" fill="{TINTA}"/>'
            for i, letra in enumerate(desenho)
            for r, fila in enumerate(letra)
            for c, ponto in enumerate(fila)
            if ponto == "1"
        )
    tracos = "".join(f'<path d="{t}" fill="none" stroke="{TINTA}" stroke-width="26.4" stroke-linejoin="round"/>' for t in TRACOS)
    return f'<g transform="translate({n(x + l / 2)} {n(linha + (fundo - linha) * 0.53)}) scale({n(altura / 120)}) translate(-467.5 -778)">{tracos}</g>'


def icone(tamanho):
    (x, y, l, a, d, c, b), mel, altura = TAMANHOS[tamanho]
    direita, fundo, cd = x + l, y + a, c * 0.6
    s = f'<path d="{folha(x, y, l, a, d, c)}" fill="{BORDA}"/>'
    s += f'<path d="{folha(x + b, y + b, l - 2 * b, a - 2 * b, d - b * 0.41, max(c - b, 0.5))}" fill="{BRANCO}"/>'
    s += f'<path d="M{direita - d} {y}L{direita} {y + d}H{n(direita - d + cd)}Q{direita - d} {y + d} {direita - d} {n(y + d - cd)}Z" fill="{DOBRA}"/>'
    base = f"V{n(fundo - c)}Q{direita} {fundo} {n(direita - c)} {fundo}H{n(x + c)}Q{x} {fundo} {x} {n(fundo - c)}Z"
    if tamanho < 32:
        s += f'<path d="M{x} {mel}H{direita}{base}" fill="{MEL}"/>'
    else:
        o = a * 0.032

        def onda(t, lado, cor):
            return (
                f'<path d="M{x} {n(t + o * lado)}C{n(x + l * 0.18)} {n(t - o * 1.6 * lado)} {n(x + l * 0.32)} {n(t - o * 1.6 * lado)} {n(x + l * 0.5)} {n(t)}'
                f'S{n(x + l * 0.82)} {n(t + o * 1.6 * lado)} {direita} {n(t - o * lado)}{base}" fill="{cor}"/>'
            )

        if tamanho >= 48:
            s += onda(mel - a * 0.012, -1, MEL_CLARO)
        s += onda(mel, 1, MEL)
    s += letras(x, mel, l, fundo, altura)
    if tamanho in ABELHINHA:
        s += abelhinha(tamanho)
    else:
        s += abelha(x + l * 0.47, y + (mel - y) * 0.515, (mel - y) * 0.77)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {tamanho} {tamanho}" width="{tamanho}" height="{tamanho}">{s}</svg>\n'


def main():
    fichas, imagens, lugar = b"", b"", 6 + 16 * len(TAMANHOS)
    for tamanho in TAMANHOS:
        svg = icone(tamanho)
        (DESTINO / f"pdf-icone/{tamanho}.svg").write_text(svg, "utf-8", newline="\n")
        png = bytes(resvg_py.svg_to_bytes(svg_string=svg))
        # Na ficha do .ico, 0 quer dizer 256.
        fichas += struct.pack("<BBBBHHII", tamanho % 256, tamanho % 256, 0, 0, 1, 32, len(png), lugar + len(imagens))
        imagens += png
    (DESTINO / "pdf.ico").write_bytes(struct.pack("<HHH", 0, 1, len(TAMANHOS)) + fichas + imagens)


if __name__ == "__main__":
    main()
