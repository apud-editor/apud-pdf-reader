"""Uma folha de PDF feita à mão, para os PDFs de prova: texto, riscos, caixas, tabelas e imagens, onde se mandar.
As medidas são do alto da folha para baixo, como se lê. Usada por pdfs-que-nao-sao-iguais.py e pares-ao-acaso.py.
"""
import io

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.colors import HexColor, black
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

LETRAS = "/usr/share/fonts/truetype/liberation/"
pdfmetrics.registerFont(TTFont("Sans", LETRAS + "LiberationSans-Regular.ttf"))
L, A = 595.0, 842.0

CORRIDO = [
    "A associação dos moradores da Vila do Cedro se reuniu no salão da escola, com vinte e três pessoas,",
    "para acertar as contas do trimestre e combinar o que falta fazer na praça antes das chuvas.",
    "A tesoureira leu os valores um por um, e todos foram conferidos com as notas guardadas na pasta azul.",
    "Ficou decidido que a pintura do coreto começa na segunda-feira, com a tinta que sobrou da quadra.",
    "Quem quiser ajudar deixa o nome na padaria, e a lista fecha na véspera, no fim da tarde.",
]


class Folhas:
    """Um PDF feito à mão. As medidas são do alto da folha para baixo, como se lê."""

    def __init__(self, letra="Helvetica", tamanho=11):
        self.b = io.BytesIO()
        self.c = canvas.Canvas(self.b, pagesize=(L, A), pageCompression=1, invariant=1)
        self.letra, self.t = letra, tamanho
        self.c.setFont(letra, tamanho)

    def texto(self, x, y, t, tamanho=None, letra=None, meio=False, direita=False):
        self.c.setFont(letra or self.letra, tamanho or self.t)
        (self.c.drawCentredString if meio else self.c.drawRightString if direita else self.c.drawString)(x, A - y, t)
        return self

    def corrido(self, y=120, linhas=CORRIDO, passo=16):
        for i, l in enumerate(linhas):
            self.texto(70, y + i * passo, l)
        return self

    def risco(self, x1, y1, x2, y2, grossura=0.7):
        self.c.setLineWidth(grossura)
        self.c.line(x1, A - y1, x2, A - y2)
        return self

    def caixa(self, x, y, l, a, cor=None, linha=True, grossura=0.7):
        self.c.setLineWidth(grossura)
        if cor:
            self.c.setFillColor(HexColor(cor))
        self.c.rect(x, A - y - a, l, a, stroke=int(linha), fill=int(bool(cor)))
        self.c.setFillColor(black)
        return self

    def bola(self, x, y, r, cheia=False):
        self.c.setLineWidth(0.6)
        self.c.circle(x, A - y, r, stroke=1, fill=int(cheia))
        return self

    def tabela(self, y, larguras, linhas, x=70, altura=20, riscos=True, meio=()):
        """`linhas`: cada casa é um texto, ou uma função que a desenha."""
        xs = [x]
        for l in larguras:
            xs.append(xs[-1] + l)
        for i, linha in enumerate(linhas):
            for k, casa in enumerate(linha):
                if callable(casa):
                    casa(self, (xs[k] + xs[k + 1]) / 2, y + altura * (i + 0.5))
                elif casa:
                    self.texto((xs[k] + xs[k + 1]) / 2 if k in meio else xs[k] + 5, y + altura * i + altura * 0.68, casa, meio=k in meio)
        if riscos:
            for k in range(len(xs)):
                self.risco(xs[k], y, xs[k], y + altura * len(linhas))
            for i in range(len(linhas) + 1):
                self.risco(xs[0], y + altura * i, xs[-1], y + altura * i)
        return self

    def pagina(self):
        self.c.showPage()
        return self

    def pronto(self):
        self.c.save()
        return self.b.getvalue()


def imagem(desenhar, l, a, densidade=3):
    """Um desenho feito de pontos: `desenhar` recebe a tela e uma função que dá a letra do tamanho pedido, em pontos da folha."""
    im = Image.new("RGB", (int(l * densidade), int(a * densidade)), "white")
    d = ImageDraw.Draw(im)
    letra = lambda t: ImageFont.truetype(LETRAS + "LiberationSans-Regular.ttf", int(t * densidade))
    desenhar(d, letra, densidade)
    return im


def em_png(im):
    b = io.BytesIO()
    im.save(b, "PNG")
    b.seek(0)
    return ImageReader(b)
