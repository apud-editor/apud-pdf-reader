"""Faz os pares de testes/pdfs/comparar/disfarces: dois PDFs que parecem o mesmo para quem só lê as palavras, e não são.
Cada par é um jeito de a comparação errar e dizer que os dois são iguais. Em pares.json, o que é cada um.
Tudo inventado: nomes, números e endereços não são de ninguém.

E o contrário, em testes/pdfs/comparar/salvos: PDFs de prova salvos de novo por outro programa. Nenhum deles mudou.

Uso: python3 scripts/pdfs-que-nao-sao-iguais.py [nomes]  (precisa de reportlab, pikepdf e Pillow, e do pdftocairo para os salvos)
"""
import io
import json
import os
import subprocess
import sys
import zlib

import pikepdf
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.colors import HexColor, black, white
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "testes", "pdfs", "comparar", "disfarces")
LETRAS = "/usr/share/fonts/truetype/liberation/"
SALVOS = os.path.join(AQUI, "..", "testes", "pdfs", "comparar", "salvos")
DE_NOVO = ["comparar/tabela-antiga", "comparar/figura-antiga", "colunas", "formulario", "dia-a-dia/nota-fiscal", "dia-a-dia/folheto", "planilhas/extrato", "planilhas/ingles"]
os.makedirs(SAIDA, exist_ok=True)
os.makedirs(SALVOS, exist_ok=True)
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


PARES = {}


def par(nome, o_que_e, mudancas=None, conferir=None, declara=None, navegador=False):
    """`mudancas` e `conferir`: o que tem de aparecer. `declara`: o que tem de estar em "Ficou fora da comparação"."""

    def guardar(faz):
        PARES[nome] = (faz, {"o_que_e": o_que_e, **({"mudancas": mudancas} if mudancas else {}), **({"conferir": conferir} if conferir else {}), **({"declara": declara} if declara else {}), **({"navegador": True} if navegador else {})})
        return faz

    return guardar


# ---- 1. A mesma palavra em outra coluna ----
CABECA = ["Dia", "Descrição", "Entrada", "Saída", "Saldo"]


def caixa_da_vila(entrou, riscos=True):
    v = ["450,00", ""] if entrou else ["", "450,00"]
    return Folhas().corrido().tabela(230, [60, 160, 80, 80, 80], [CABECA, ["02/03", "Rifa da festa", "820,00", "", "820,00"], ["05/03", "Conserto do portão", "", "210,00", "610,00"], ["09/03", "Bazar da igreja", *v, "1.060,00"], ["15/03", "Conta de luz", "", "96,40", "963,60"]], riscos=riscos).pronto()


@par("coluna", "o valor passa de Entrada para Saída", mudancas=[["mudou-de-coluna", "450,00", "450,00"]])
def _(novo):
    return caixa_da_vila(not novo)


@par("coluna-sem-riscos", "o mesmo, numa tabela sem linhas desenhadas", mudancas=[["mudou-de-coluna", "450,00", "450,00"]])
def _(novo):
    return caixa_da_vila(not novo, riscos=False)


@par("sim-nao", "o X passa de Sim para Não", mudancas=[["mudou-de-coluna", "X", "X"]])
def _(novo):
    r = lambda sim: ["X", ""] if sim else ["", "X"]
    return Folhas().tabela(100, [260, 60, 60], [["Pergunta", "Sim", "Não"], ["Tem alergia a algum remédio?", *r(not novo)], ["Já foi operado?", *r(False)], ["Toma remédio todo dia?", *r(True)]], meio=(1, 2)).pronto()


@par("sim-nao-solto", "o mesmo, em duas linhas sem tabela nenhuma", mudancas=[["mudou-de-coluna", "X", "X"]])
def _(novo):
    return Folhas().corrido().texto(330, 230, "Sim").texto(420, 230, "Não").texto(70, 250, "Autoriza o uso da imagem?").texto(424 if novo else 334, 250, "X").pronto()


@par("xis-desenhado", "o X é feito de dois riscos, e passa de uma casa para a outra", mudancas=[["sinal", "Tem alergia a algum remédio?", "Tem alergia a algum remédio?"]], navegador=True)
def _(novo):
    xis = lambda f, x, y: f.risco(x - 3, y - 3, x + 3, y + 3, 1).risco(x - 3, y + 3, x + 3, y - 3, 1)
    r = lambda sim: [xis, ""] if sim else ["", xis]
    return Folhas().tabela(100, [260, 60, 60], [["Pergunta", "Sim", "Não"], ["Tem alergia a algum remédio?", *r(not novo)], ["Já foi operado?", *r(False)], ["Toma remédio todo dia?", *r(True)]], meio=(1, 2)).pronto()


# ---- 2 e 3. O alto e o pé das páginas ----
def com_margens(altos, pes=None, paginas=4):
    f = Folhas()
    for i in range(paginas):
        if altos[i]:
            f.texto(70, 45, altos[i], 9)
        f.corrido(linhas=[f"Parte {['um', 'dois', 'três', 'quatro', 'cinco'][i]} do relatório da praça.", *CORRIDO[i % 3 :], *CORRIDO[: i + 1]])
        if pes and pes[i]:
            f.texto(L / 2, 800, pes[i], 9, meio=True)
        f.pagina()
    return f.pronto()


@par("cabecalho-de-uma", "o cabeçalho muda só na página 3, para um que já existia", mudancas=[["saiu", "Versão aprovada em 12/03", ""], ["entrou", "", "Versão em estudo"]])
def _(novo):
    return com_margens(["Versão em estudo", "Versão em estudo", "Versão em estudo" if novo else "Versão aprovada em 12/03", "Versão aprovada em 12/03"], paginas=4)


@par("cabecalho-some", "o cabeçalho some da página 2", mudancas=[["saiu", "Documento sigiloso", ""]])
def _(novo):
    return com_margens(["Documento sigiloso", None if novo else "Documento sigiloso", "Documento sigiloso", "Documento sigiloso"])


@par("anexo-no-cabecalho", "o número do anexo é, por acaso, o da página", mudancas=[["trocou", "4", "5"]])
def _(novo):
    return com_margens(["Prefeitura de Serra Clara", "Prefeitura de Serra Clara", "Prefeitura de Serra Clara", "Prefeitura de Serra Clara, Anexo 5" if novo else "Prefeitura de Serra Clara, Anexo 4"])


@par("parcela", "um carnê: a parcela da página 4 vira a 3", mudancas=[["saiu", "Carnê do bazar, parcela 4", ""], ["entrou", "", "Carnê do bazar, parcela 3"]])
def _(novo):
    return com_margens([f"Carnê do bazar, parcela {3 if novo and i == 3 else i + 1}" for i in range(4)])


@par("parcelas-andam", "todas as parcelas do carnê andam uma", mudancas=[["trocou", "1", "2"]])
def _(novo):
    return com_margens([f"Carnê do bazar, parcela {i + 1 + novo}" for i in range(4)])


# ---- 5. Uma tabela que é imagem, com letra pequena ----
@par("figura-letra-miuda", "um número trocado numa tabela que é imagem, com letra de 8 pontos", mudancas=[["figura", "", ""]], navegador=True)
def _(novo):
    linhas = [("Tinta branca", "3 latas", "186,00"), ("Tinta amarela", "2 latas", "124,00"), ("Rolos e pincéis", "1 jogo", "847,50" if novo else "247,50"), ("Lixa", "20 folhas", "38,00"), ("Massa corrida", "2 baldes", "92,30"), ("Fita", "4 rolos", "31,60"), ("Lona", "1 peça", "74,90"), ("Escada (aluguel)", "2 dias", "60,00")]

    def desenhar(d, letra, k):
        for i, casas in enumerate([("Material", "Quanto", "Valor"), *linhas]):
            y = (8 + i * 15) * k
            for x, t in zip((8, 200, 340), casas):
                d.text((x * k, y), t, fill="black", font=letra(8))
            d.line((0, y + 12 * k, 440 * k, y + 12 * k), fill="#888888", width=2)

    f = Folhas().corrido()
    f.c.drawImage(em_png(imagem(desenhar, 440, 150)), 70, A - 400, 440, 150)
    return f.pronto()


# ---- 6. Bolinhas de opção ----
@par("bolinhas", "a bolinha cheia passa de uma opção para a outra", mudancas=[["sinal", "Mensal", "Mensal"], ["sinal", "Anual", "Anual"]])
def _(novo):
    f = Folhas().corrido().texto(70, 230, "Como prefere pagar?")
    for i, nome in enumerate(["Mensal", "Trimestral", "Anual"]):
        y = 252 + i * 18
        f.bola(76, y - 4, 3.4)
        if i == (2 if novo else 0):
            f.bola(76, y - 4, 1.7, True)
        f.texto(90, y, nome)
    return f.pronto()


@par("quadradinho", "um quadradinho de marcar, sozinho, passa de vazio a cheio", mudancas=[["sinal", "Aceito receber os avisos da associação.", "Aceito receber os avisos da associação."]])
def _(novo):
    f = Folhas().corrido().caixa(72, 223, 7, 7)
    if novo:
        f.caixa(73.5, 224.5, 4, 4, "#000000", linha=False)
    return f.texto(90, 230, "Aceito receber os avisos da associação.").pronto()


# ---- 7. Letras que o PDF desenha e não diz quais são ----
def sem_dizer(novo, para):
    """O "3" e o "8" desenhados com a letra de sempre; na tabela que diz qual é cada uma, os dois viram `para`."""
    f = Folhas("Sans").corrido(linhas=["O conserto do telhado ficou combinado em R$ " + ("8.500,00" if novo else "3.500,00") + ", pagos em duas vezes."] + CORRIDO)
    b = io.BytesIO(f.pronto())
    with pikepdf.open(b) as pdf:
        for fonte in pdf.pages[0].Resources.Font.values():
            if "/ToUnicode" not in fonte:
                continue
            mapa = fonte.ToUnicode.read_bytes().decode()
            for c in "38":
                mapa = mapa.replace(f"<{ord(c):04X}>", f"<{para:04X}>")
            fonte.ToUnicode = pdf.make_stream(mapa.encode())
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


for nome, para, o_que in (("letra-nula", 0, "para o nulo"), ("letra-de-controle", 3, "para um sinal de controle"), ("letra-sem-largura", 0x200B, "para um sinal sem largura"), ("letra-espaco", 0x20, "para um espaço")):
    par(nome, f"3.500 virou 8.500, e o PDF diz que as duas letras apontam {o_que}", mudancas=[["sinal", "O conserto do telhado ficou combinado em R$ .500,00, pagos", "O conserto do telhado ficou combinado em R$ .500,00, pagos"]], declara=["letras"], navegador=True)(lambda novo, para=para: sem_dizer(novo, para))


@par("letra-mentirosa", "o PDF desenha 8.500 e diz que é 3.500", conferir=[["aparencia", "3.500,00", "3.500,00"]], navegador=True)
def _(novo):
    f = Folhas("Sans").corrido(linhas=["O conserto do telhado ficou combinado em R$ " + ("8.500,00" if novo else "3.500,00") + ", pagos em duas vezes."] + CORRIDO)
    b = io.BytesIO(f.pronto())
    with pikepdf.open(b) as pdf:
        for fonte in pdf.pages[0].Resources.Font.values():
            if "/ToUnicode" in fonte:
                fonte.ToUnicode = pdf.make_stream(fonte.ToUnicode.read_bytes().replace(b"<0038>", b"<0033>"))
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


# ---- 8. A página lida pela metade ----
@par("cortada", "o desenho da página está cortado no meio: do resto, nada se sabe", declara=["pela-metade"])
def _(novo):
    f = Folhas().corrido(linhas=CORRIDO * 4 + [f"O total do trimestre foi de R$ {'9' if novo else '4'}.310,00."])
    with pikepdf.open(io.BytesIO(f.pronto())) as pdf:
        inteiro = zlib.compress(pdf.pages[0].Contents.read_bytes(), 9)
        cortado = pdf.make_stream(b"")
        cortado.write(inteiro[: int(len(inteiro) * 0.6)], filter=pikepdf.Name.FlateDecode)
        pdf.pages[0].Contents = cortado
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


# ---- 9. Está escrito, e não se vê, ou não vale ----
LINHA = "A multa por atraso é de dois por cento ao mês."


@par("riscada", "uma linha riscada por um traço", mudancas=[["riscado", LINHA, LINHA]])
def _(novo):
    f = Folhas().corrido(linhas=CORRIDO + [LINHA])
    if novo:
        f.risco(70, 196.5, 70 + f.c.stringWidth(LINHA, "Helvetica", 11), 196.5)
    return f.pronto()


@par("coberta", "uma linha coberta por uma caixa preta", mudancas=[["coberto", LINHA[:-1], LINHA[:-1]]], navegador=True)
def _(novo):
    f = Folhas().corrido(linhas=CORRIDO + [LINHA])
    if novo:
        f.caixa(68, 190, 240, 14, "#000000", linha=False)
    return f.pronto()


@par("coberta-de-branco", "uma linha coberta por uma caixa branca", mudancas=[["coberto", LINHA[:-1], LINHA[:-1]]], navegador=True)
def _(novo):
    f = Folhas().corrido(linhas=CORRIDO + [LINHA])
    if novo:
        f.caixa(68, 190, 240, 14, "#ffffff", linha=False)
    return f.pronto()


@par("letra-branca", "uma linha escrita em branco no papel branco", mudancas=[["coberto", LINHA[:-1], LINHA[:-1]]], navegador=True)
def _(novo):
    f = Folhas().corrido()
    if novo:
        f.c.setFillColor(white)
    return f.texto(70, 200, LINHA).pronto()


@par("coberta-por-imagem", "uma linha coberta por uma imagem", mudancas=[["coberto", LINHA[:-1], LINHA[:-1]]], navegador=True)
def _(novo):
    f = Folhas().corrido(linhas=CORRIDO + [LINHA])
    if novo:
        f.c.drawImage(em_png(Image.new("RGB", (240, 14), "#dddddd")), 68, A - 204, 240, 14)
    return f.pronto()


# ---- 10. Um algarismo desenhado ----
@par("algarismo-desenhado", "o número do quarto é um desenho, sozinho", mudancas=[["sinal", "Quarto número", "Quarto número"]], navegador=True)
def _(novo):
    f = Folhas().corrido().texto(70, 230, "Quarto número").texto(170, 230, "no segundo andar, com vista para a praça.")
    p = f.c.beginPath()
    pontos = [(0, 8), (5, 8), (5, 7), (2, 0), (0.9, 0), (3.8, 7), (0, 7)] if novo else [(3, 0), (4, 0), (4, 2), (5, 2), (5, 3), (4, 3), (4, 8), (3, 8), (0, 3), (0, 2), (3, 2)]
    for i, (x, y) in enumerate(pontos):
        (p.lineTo if i else p.moveTo)(150 + x, A - 230 + y)
    p.close()
    f.c.drawPath(p, stroke=0, fill=1)
    return f.pronto()


# ---- 11 e 4. O escaneado ----
def escaneada(linhas, por_tras=None, fraca=None):
    def desenhar(d, letra, k):
        for i, t in enumerate(linhas):
            d.text((70 * k, (110 + i * 18) * k), t, fill=fraca if fraca and i == len(linhas) - 1 else "black", font=letra(12))

    f = Folhas(tamanho=12)
    im = imagem(desenhar, L, A, 1.6).convert("L")
    b = io.BytesIO()
    im.save(b, "JPEG", quality=55)
    b.seek(0)
    f.c.drawImage(ImageReader(b), 0, 0, L, A)
    if por_tras:
        t = f.c.beginText()
        t.setTextRenderMode(3)
        for i, l in enumerate(por_tras):
            t.setTextOrigin(70, A - 121 - i * 18)
            t.textOut(l)
        f.c.drawText(t)
    return f.pronto()


RECIBO = ["Recebi de Olga Prates a quantia de quatrocentos reais", "pelo aluguel do salão no dia quinze de maio.", "Serra Clara, 16 de maio de 2026."]


@par("escaneado-com-texto-antigo", "o texto por trás da imagem é o de antes: na imagem, quatrocentos virou novecentos", conferir=[["aparencia", "quatrocentos", "quatrocentos"]], declara=["reconhecida"], navegador=True)
def _(novo):
    return escaneada([RECIBO[0].replace("quatrocentos", "novecentos") if novo else RECIBO[0], *RECIBO[1:]], RECIBO)


@par("escaneado-em-branco", "o reconhecimento não lê nada na folha", conferir=[["aparencia", "", ""]], declara=["imagem"], navegador=True)
def _(novo):
    return escaneada([t.replace("quinze", "cinco") if novo else t for t in RECIBO])


CADERNO = [f"{d} de maio: {c}, {v} reais" for d, c, v in [(2, "tinta e pincel", 38), (5, "pão e café", 21), (9, "conserto do portão", 140), (12, "sementes", 17), (15, "vela e fósforo", 9), (21, "corda de sisal", 26), (27, "lâmpadas", 33)]]


@par("escaneado-em-parte", "o reconhecimento só leu o começo da folha, e a mudança está no resto", conferir=[["aparencia", "", ""]], declara=["em-parte"], navegador=True)
def _(novo):
    return escaneada([*RECIBO, "", *[t.replace("140", "740") if novo else t for t in CADERNO]], RECIBO)


# ---- 12. O que não é texto nem figura ----
@par("link", "o endereço do link é outro", mudancas=[["link", "https://vila-do-cedro.example/pagar", "https://vila-do-cedro.example/pagar-aqui"]])
def _(novo):
    f = Folhas().corrido().texto(70, 230, "Pague a sua parte nesta página.")
    f.c.linkURL("https://vila-do-cedro.example/pagar" + ("-aqui" if novo else ""), (130, A - 234, 240, A - 218))
    return f.pronto()


@par("anexo", "o arquivo que vai dentro do PDF é outro", declara=["anexos"])
def _(novo):
    with pikepdf.open(io.BytesIO(Folhas().corrido().pronto())) as pdf:
        pdf.attachments["contas.txt"] = pikepdf.AttachedFileSpec(pdf, b"total: 9310" if novo else b"total: 4310", filename="contas.txt", creation_date="D:20260301000000Z", mod_date="D:20260301000000Z")
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


@par("tarja-por-aplicar", "uma tarja marcada, e ainda não aplicada", declara=["anotacoes"])
def _(novo):
    with pikepdf.open(io.BytesIO(Folhas().corrido().pronto())) as pdf:
        if novo:
            pdf.pages[0].Annots = pdf.make_indirect([pikepdf.Dictionary(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Redact, Rect=[70, A - 124, 300, A - 110], QuadPoints=[70, A - 110, 300, A - 110, 70, A - 124, 300, A - 124], IC=[0, 0, 0], F=4)])
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


# ---- Os pequenos ----
def uma_linha(antes, depois):
    return lambda novo: Folhas().corrido(linhas=[*CORRIDO, depois if novo else antes, *CORRIDO[:2]]).pronto()


par("ponto-do-meio", "3 · 4 e 3 4", mudancas=[["saiu", "·", ""]])(uma_linha("O resultado da conta é 3 · 4, sem erro.", "O resultado da conta é 3 4, sem erro."))
par("menos-no-comeco", "- x vale 5 e x vale 5", mudancas=[["saiu", "-", ""]])(lambda novo: Folhas().corrido().texto(70, 240, "x vale 5 em todas as contas." if novo else "- x vale 5 em todas as contas.").pronto())
par("letras-soltas", "A B C D E e AB CD E", mudancas=[["trocou", "A B C D", "AB CD"]])(uma_linha("As turmas são A B C D E e começam cedo.", "As turmas são AB CD E e começam cedo."))
par("mc-ao-cubo", "mc² e mc³", mudancas=[["trocou", "mc²", "mc³"]])(uma_linha("A energia é E = mc², como no quadro.", "A energia é E = mc³, como no quadro."))


@par("pagina-em-dobro", "a página 2 aparece duas vezes", mudancas=[["entrou", "", "Segunda folha"]])
def _(novo):
    f = Folhas()
    for i in [0, 1, 1, 2] if novo else [0, 1, 2]:
        f.texto(70, 100, ["Primeira folha", "Segunda folha", "Terceira folha"][i] + " do caderno de contas.").corrido(linhas=CORRIDO[i:] + CORRIDO[: i + 2]).pagina()
    return f.pronto()


@par("marca-dagua", "a marca-d'água atravessada muda de MINUTA para MINUTO", mudancas=[["trocou", "MINUTA", "MINUTO"]])
def _(novo):
    f = Folhas()
    for i in range(3):
        f.texto(70, 100, ["Primeira", "Segunda", "Terceira"][i] + " folha do caderno.").corrido()
        f.c.saveState()
        f.c.translate(110, 180)
        f.c.rotate(45)
        f.c.setFillColor(HexColor("#cccccc"))
        f.c.setFont("Helvetica", 120)
        f.c.drawString(0, 0, "MINUTO" if novo else "MINUTA")
        f.c.restoreState()
        f.pagina()
    return f.pronto()


if __name__ == "__main__":
    for nome in sys.argv[1:] or PARES:
        if nome not in PARES:
            continue
        for novo in (False, True):
            with open(os.path.join(SAIDA, f"{nome}-{'novo' if novo else 'antigo'}.pdf"), "wb") as f:
                f.write(PARES[nome][0](novo))
    with open(os.path.join(SAIDA, "pares.json"), "w", encoding="utf-8") as f:
        json.dump({n: c for n, (_, c) in PARES.items()}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    for caminho in DE_NOVO:
        nome = os.path.basename(caminho)
        if not sys.argv[1:] or nome in sys.argv[1:]:
            subprocess.run(["pdftocairo", "-pdf", os.path.join(AQUI, "..", "testes", "pdfs", f"{caminho}.pdf"), os.path.join(SALVOS, f"{nome}.pdf")], check=True)
