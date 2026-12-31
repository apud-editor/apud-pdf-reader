"""Faz os pares de testes/pdfs/comparar/disfarces: dois PDFs que parecem o mesmo para quem só lê as palavras, e não são.
Cada par é um jeito de a comparação errar e dizer que os dois são iguais. Em pares.json, o que é cada um.
Tudo inventado: nomes, números e endereços não são de ninguém.

E o contrário, em testes/pdfs/comparar/salvos: PDFs de prova salvos de novo por outro programa. Nenhum deles mudou.

Em testes/pdfs/comparar/listas, as mesmas linhas com mais, ou menos, delas em cada página: também não mudaram.

Uso: python3 scripts/pdfs-que-nao-sao-iguais.py [nomes]  (precisa de reportlab, pikepdf e Pillow; do pdftocairo e do LibreOffice para os salvos)
"""
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zlib

import pikepdf
from PIL import Image, ImageDraw, ImageFilter
from reportlab.lib.colors import HexColor, black, white
from reportlab.lib.utils import ImageReader

from folha_a_mao import A, CORRIDO, L, LETRAS, Folhas, em_png, imagem

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "testes", "pdfs", "comparar", "disfarces")
SALVOS = os.path.join(AQUI, "..", "testes", "pdfs", "comparar", "salvos")
DE_NOVO = ["comparar/tabela-antiga", "comparar/figura-antiga", "colunas", "formulario", "dia-a-dia/nota-fiscal", "dia-a-dia/folheto", "planilhas/extrato", "planilhas/ingles"]
# Salvos pelo Draw, do LibreOffice: ele desfaz a página e a desenha de novo.
NO_DRAW = ["comparar/tabela-antiga", "comparar/colunas-antigo", "comparar/prova-antiga", "comparar/disfarces/riscada-novo", "comparar/curto-antigo", "comparar/datas-antigo", "dia-a-dia/oficio", "dia-a-dia/folheto", "planilhas/presenca"]
# Com a medida da folha arredondada (595,3039 virou 595,304), como fazem outros programas: o texto está no mesmo lugar.
ARREDONDADAS = ["planilhas/escala", "planilhas/precos"]
# A mesma folha de papel, passada duas vezes no escaner.
DUAS_VEZES = "planilhas/titulos"
# As mesmas linhas, com mais delas em cada página.
NAS_LISTAS = os.path.join(AQUI, "..", "testes", "pdfs", "comparar", "listas")
os.makedirs(NAS_LISTAS, exist_ok=True)
os.makedirs(SAIDA, exist_ok=True)
os.makedirs(SALVOS, exist_ok=True)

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


# ---- 4. A mesma linha, mais de uma vez ----
def em_folhas(*folhas, topo="Associação da Vila do Cedro"):
    f = Folhas()
    for i, linhas in enumerate(folhas):
        if i:
            f.pagina()
        f.texto(70, 45, topo, 9)
        for k, l in enumerate(linhas):
            for x, t in zip((70, 320, 440), l if isinstance(l, tuple) else (l,)):
                f.texto(x, 90 + k * 16, t)
    return f.pronto()


GASTOS = [(f"{i:02d}/03", f"{['Padaria', 'Farmácia', 'Feira', 'Posto'][i % 4]} da Vila", f"{i * 7 + 5},00") for i in range(1, 29)]
PAO = ("28/03", "Pão e leite", "15,00")


@par("linha-na-virada", "a última linha da página 1, igual à primeira da 2, sai", mudancas=[["saiu", "Nada mais foi pedido nesta reunião.", ""]])
def _(novo):
    igual = "Nada mais foi pedido nesta reunião."
    return em_folhas([*CORRIDO, *([] if novo else [igual])], [igual, *CORRIDO[1:]])


@par("compra-na-virada", "a mesma compra, no fim de uma página e no começo da outra: entra mais uma", mudancas=[["entrou", "", "28/03 Pão e leite 15,00"]])
def _(novo):
    return em_folhas([*GASTOS, *([PAO] if novo else [])], [PAO, *GASTOS[:9]])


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
    par(nome, f"3.500 virou 8.500, e o PDF diz que as duas letras apontam {o_que}", conferir=[["aparencia", "500,00", "500,00"]], declara=["letras"], navegador=True)(lambda novo, para=para: sem_dizer(novo, para))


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


@par("escaneado-com-texto-antigo", "o texto por trás da imagem é o de antes: na imagem, quatrocentos virou novecentos", conferir=[["aparencia", "quatrocentos", "quatrocentos"]], declara=["figuras", "reconhecida"], navegador=True)
def _(novo):
    return escaneada([RECIBO[0].replace("quatrocentos", "novecentos") if novo else RECIBO[0], *RECIBO[1:]], RECIBO)


@par("escaneado-em-branco", "o reconhecimento não lê nada na folha", conferir=[["aparencia", "", ""]], declara=["imagem"], navegador=True)
def _(novo):
    return escaneada([t.replace("quinze", "cinco") if novo else t for t in RECIBO])


CADERNO = [f"{d} de maio: {c}, {v} reais" for d, c, v in [(2, "tinta e pincel", 38), (5, "pão e café", 21), (9, "conserto do portão", 140), (12, "sementes", 17), (15, "vela e fósforo", 9), (21, "corda de sisal", 26), (27, "lâmpadas", 33)]]


@par("escaneado-em-parte", "o reconhecimento só leu o começo da folha, e a mudança está no resto", conferir=[["aparencia", "", ""]], declara=["em-parte", "figuras"], navegador=True)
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

# ---- A segunda leva: o mesmo jeito de errar, com menos coisa à vista ----
def presenca(perto, novo, passo=16):
    """Uma lista de presença sem linhas: o X passa para a coluna do lado."""
    f = Folhas().corrido(passo=passo)
    y = 130 + 5 * passo
    for k, dia in enumerate(["seg", "ter", "qua", "qui"]):
        f.texto(230 + k * perto, y, dia, meio=True)
    for i, (nome, dias) in enumerate([("Olga Prates", [0, 2]), ("Bento Raposo", [1]), ("Marta Quintela", [0, 3])]):
        f.texto(70, y + (i + 1) * passo, nome)
        for d in dias:
            f.texto(230 + (d + (novo and nome.startswith("Bento"))) * perto, y + (i + 1) * passo, "X", meio=True)
    return f.pronto()


for perto in (34, 60):
    par(f"presenca-{perto}", f"o X passa para o dia seguinte, numa lista sem linhas com colunas a {perto} pontos", mudancas=[["mudou-de-coluna", "X", "X"]])(lambda novo, perto=perto: presenca(perto, novo))
par("presenca-anda", "o mesmo, e a folha inteira tem as linhas mais afastadas", mudancas=[["mudou-de-coluna", "X", "X"]])(lambda novo: presenca(34, novo, 18 if novo else 16))


def valores_ao_lado(novo):
    """Duas colunas de valores a 50 pontos uma da outra, encostadas à direita."""
    f = Folhas().corrido()
    for k, nome in enumerate(["Pago", "Falta"]):
        f.texto(300 + k * 50, 230, nome, direita=True)
    for i, (nome, v, k) in enumerate([("Cadeiras", "90,00", 0), ("Mesas", "75,00", novo), ("Toldo", "60,00", 1)]):
        f.texto(70, 248 + i * 16, nome).texto(300 + k * 50, 248 + i * 16, v, direita=True)
    return f.pronto()


par("pago-falta", "o valor passa de Pago para Falta, com as colunas a 50 pontos", mudancas=[["mudou-de-coluna", "75,00", "75,00"]])(valores_ao_lado)


def selo(tipo):
    def desenhar(d, letra, k):
        d.ellipse((2 * k, 2 * k, 58 * k, 58 * k), outline="#225588", width=2 * k)
        d.text((30 * k, 30 * k), {"pago": "PAGO", "deve": "DEVE", "visto": "VISTO"}[tipo], fill="#225588", font=letra(13), anchor="mm")

    return em_png(imagem(desenhar, 60, 60))


def com_selos(selos, desce=()):
    f = Folhas()
    for i, tipo in enumerate(selos):
        d = 14 if i in desce else 0
        f.texto(70, 100 + d, f"Folha {['um', 'dois', 'três', 'quatro'][i]} do caderno de contas.").corrido(y=120 + d, linhas=CORRIDO[i:] + CORRIDO[: i + 1])
        if tipo:
            f.c.drawImage(selo(tipo), 440, A - 760, 60, 60)
        f.pagina()
    return f.pronto()


@par("selos-trocados", "os selos das folhas 1 e 2 trocam de lugar entre si", mudancas=[["figura", "", ""], ["figura", "", ""]], navegador=True)
def _(novo):
    return com_selos(["deve", "pago", "visto"] if novo else ["pago", "deve", "visto"])


@par("selo-que-falta", "o selo que está em todas falta na folha 3, e o texto dela desceu", mudancas=[["figura", "", ""]], navegador=True)
def _(novo):
    return com_selos(["visto", "visto", None if novo else "visto", "visto"], desce=(2,) if novo else ())


@par("selo-por-outro", "o selo da folha 3 vira um que já estava na folha 1", mudancas=[["figura", "", ""]], navegador=True)
def _(novo):
    return com_selos(["pago", "deve", "pago" if novo else "deve", "deve"])


def com_selo_no_meio(tem):
    """As linhas são muito juntas: onde está o selo, na outra só há texto, e quase nada do papel fica à vista."""
    f = Folhas()
    for i, l in enumerate((CORRIDO * 4)[:16]):
        f.texto(70, 120 + i * 14 + (65 if tem and i > 4 else 0), f"{i + 1}. {l}")
    if tem:
        f.c.drawImage(selo("pago"), 70, A - 246, 60, 60)
    return f.pronto()


par("selo-no-meio", "um selo entre duas linhas, que empurra as de baixo", mudancas=[["figura", "", ""]], navegador=True)(com_selo_no_meio)
par("selo-sai-do-meio", "o selo que estava entre duas linhas sai, e as de baixo sobem", mudancas=[["figura", "", ""]], navegador=True)(lambda novo: com_selo_no_meio(not novo))


def com_rubrica(tem):
    """Uma linha a mais, só com um desenho pequeno: no lugar dela, na outra, há palavras."""
    f = Folhas()
    for i, l in enumerate((CORRIDO * 4)[:16]):
        f.texto(70, 120 + i * 14 + (14 if tem and i > 5 else 0), f"{i + 1}. {l}")
    if tem:
        x, y = 80, A - 204
        p = f.c.beginPath()
        p.moveTo(x, y + 3)
        p.curveTo(x + 10, y + 16, x + 14, y - 6, x + 20, y + 8)
        p.curveTo(x + 24, y + 12, x + 28, y - 4, x + 38, y + 5)
        f.c.drawPath(p)
    return f.pronto()


par("rubrica-no-meio", "uma rubrica, sozinha numa linha entre duas outras, que empurra as de baixo", mudancas=[["sinal", "6. A associação dos moradores da", "6. A associação dos moradores da"]], navegador=True)(com_rubrica)
par("rubrica-sai-do-meio", "a rubrica que estava entre duas linhas sai, e as de baixo sobem", mudancas=[["sinal", "7. para acertar as contas do", "7. para acertar as contas do"]], navegador=True)(lambda novo: com_rubrica(not novo))


@par("menos-desenhado", "o sinal de menos é um traço desenhado, e a folha desceu", mudancas=[["sinal", "320,00", "320,00"]], navegador=True)
def _(novo):
    d = 9 if novo else 0
    f = Folhas().corrido(y=120 + d).texto(70, 230 + d, "Saldo do mês").texto(200, 230 + d, "320,00")
    if novo:
        f.risco(192, 226 + d, 197, 226 + d, 0.8)
    return f.pronto()


@par("sublinhado-anda", "o sublinhado passa de uma palavra para outra, e a folha desceu", conferir=[["aparencia", "segunda-feira", "segunda-feira"], ["aparencia", "quinta-feira", "quinta-feira"]], navegador=True)
def _(novo):
    d = 9 if novo else 0
    f = Folhas().corrido(y=120 + d).texto(70, 230 + d, "A entrega é na segunda-feira ou na quinta-feira, das oito ao meio-dia.")
    w = lambda t: f.c.stringWidth(t, "Helvetica", 11)
    antes, dia = ("A entrega é na segunda-feira ou na ", "quinta-feira") if novo else ("A entrega é na ", "segunda-feira")
    return f.risco(70 + w(antes), 232 + d, 70 + w(antes + dia), 232 + d).pronto()


def com_botao(url):
    f = Folhas().corrido().caixa(70, 220, 120, 22, "#dde6f0")
    f.texto(92, 235, "Pagar agora")
    with pikepdf.open(io.BytesIO(f.pronto())) as pdf:
        botao = pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Widget, FT=pikepdf.Name.Btn, Ff=65536, T="pagar", Rect=[70, A - 242, 190, A - 220], F=4, A=pikepdf.Dictionary(S=pikepdf.Name.URI, URI=url)))
        pdf.pages[0].Annots = pdf.make_indirect([botao])
        pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[botao])
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


par("botao", "o botão leva a outro endereço", declara=["links"])(lambda novo: com_botao("https://vila-do-cedro.example/pagar" + ("-aqui" if novo else "")))


@par("links-trocados", "dois desenhos com link trocam de endereço entre si", declara=["links"])
def _(novo):
    f = Folhas().corrido()
    for k in range(2):
        f.caixa(70 + k * 60, 220, 40, 24, "#dde6f0")
        f.c.linkURL("https://vila-do-cedro.example/" + ["sim", "nao"][k != novo], (70 + k * 60, A - 244, 110 + k * 60, A - 220))
    return f.pronto()


@par("link-de-dentro", "o link leva a outra página do mesmo PDF", mudancas=[["link", "página 2", "página 3"]])
def _(novo):
    f = Folhas()
    for i in range(3):
        f.c.bookmarkPage(f"p{i}")
        f.corrido(linhas=[f"Folha {['um', 'dois', 'três'][i]} do regulamento.", *CORRIDO[i:]])
        if not i:
            f.texto(70, 260, "Ver as regras da festa.")
            f.c.linkRect("", f"p{2 if novo else 1}", (70, A - 264, 190, A - 248), relative=0, Border="[0 0 0]")
        f.pagina()
    return f.pronto()


@par("ponto-desenhado", "1,5 e 1.5: a vírgula e o ponto são desenhos, em letra de 8 pontos", conferir=[["aparencia", "15", "15"]], navegador=True)
def _(novo):
    f = Folhas(tamanho=8).corrido().texto(70, 230, "Dose por quilo: 1").texto(130, 230, "5 ml, duas vezes ao dia.")
    f.bola(128.4, 229.6, 0.5, True)
    if not novo:
        f.risco(128.4, 230, 127.8, 231.2, 0.6)
    return f.pronto()


@par("carimbo-claro", "um carimbo quase da cor do papel", mudancas=[["figura", "", ""]], navegador=True)
def _(novo):
    f = Folhas().corrido()
    if novo:
        f.c.setFillColor(HexColor("#f0f0f0"))
        f.c.setFont("Helvetica-Bold", 60)
        p = f.c.beginPath()
        for k, w in enumerate((30, 14, 30, 14)):
            p.rect(120 + k * 50, A - 420, w, 60)
        f.c.drawPath(p, stroke=0, fill=1)
        f.c.setFillColor(black)
    return f.pronto()


def numeradas(nomes, linhas=None):
    f = Folhas()
    for i, n in enumerate(nomes):
        f.corrido(linhas=[f"Parte {['um', 'dois', 'três', 'quatro'][i]} do relatório da praça.", *CORRIDO[i:], *CORRIDO[: i + 1]]).texto(L / 2, 800, n, 9, meio=True).pagina()
    return f.pronto()


par("numero-errado", "o número impresso na página 3 está errado", mudancas=[["trocou", "Página 3 de 4", "Página 2 de 4"]])(lambda novo: numeradas([f"Página {2 if novo and i == 2 else i + 1} de 4" for i in range(4)]))


@par("recuo", "o item c deixa de ser do b", conferir=[["mudou-de-lugar", "c) com a lona azul;", "c) com a lona azul;"]], navegador=True)
def _(novo):
    f = Folhas().corrido()
    for i, (x, t) in enumerate([(70, "a) levar as cadeiras;"), (70, "b) montar a barraca;"), (70 if novo else 90, "c) com a lona azul;"), (70, "d) limpar tudo no fim.")]):
        f.texto(x, 230 + i * 16, t)
    return f.pronto()


def com_giro(f, giro):
    with pikepdf.open(io.BytesIO(f)) as pdf:
        pdf.pages[0].Rotate = giro
        s = io.BytesIO()
        pdf.save(s, deterministic_id=True)
        return s.getvalue()


par("girada", "a página está de lado", declara=["so-palavras"], navegador=True)(lambda novo: com_giro(Folhas().corrido().pronto(), 90 if novo else 0))


@par("em-branco", "uma página em branco a mais", mudancas=[["em-branco", "", ""]])
def _(novo):
    f = Folhas()
    for i in range(3):
        f.corrido(linhas=[f"Folha {['um', 'dois', 'três'][i]} do regulamento.", *CORRIDO[i:]]).pagina()
        if novo and i == 1:
            f.pagina()
    return f.pronto()


@par("negrito", "uma palavra passa a negrito", conferir=[["aparencia", "Atenção: não se devolve o dinheiro", "Atenção: não se devolve o dinheiro"]], navegador=True)
def _(novo):
    f = Folhas().corrido().texto(70, 230, "O prazo acaba na sexta-feira.")
    return f.texto(70, 250, "Atenção: não se devolve o dinheiro.", letra="Helvetica-Bold" if novo else None).pronto()


@par("cor", "uma linha passa a ser vermelha", conferir=[["aparencia", "prazo acaba na sexta-feira", "prazo acaba na sexta-feira"]], navegador=True)
def _(novo):
    f = Folhas().corrido()
    if novo:
        f.c.setFillColor(HexColor("#cc0000"))
    f.texto(70, 230, "O prazo acaba na sexta-feira.")
    f.c.setFillColor(black)
    return f.pronto()


par("tamanho", "uma linha fica com letra menor", conferir=[["aparencia", "O dinheiro não se devolve depois da festa", "O dinheiro não se devolve depois da festa"]], navegador=True)(lambda novo: Folhas().corrido().texto(70, 230, "O dinheiro não se devolve depois da festa.", tamanho=7 if novo else 11).pronto())


# ---- O contrário: listas compridas que só quebram a página em outro ponto ----
def lista(porfolha, linha, quantas=140, topo=None):
    f = Folhas(tamanho=10)
    for i in range(quantas):
        if i % porfolha == 0:
            if i:
                f.pagina()
            if topo:
                f.texto(70, 60, topo, 9)
        f.texto(70, 90 + (i % porfolha) * 16, linha(i))
    return f.pronto()


COMPRAS = ["Padaria", "Farmácia", "Feira", "Posto", "Mercado", "Correio"]
LISTAS = {
    "movimento": lambda n: lista(n, lambda i: f"{i % 28 + 1:02d}/{i // 28 + 1:02d}   {COMPRAS[i * 7 % 6]} da Vila   {(i * 37) % 400 + 5},{(i * 13) % 100:02d}"),
    "numerada": lambda n: lista(n, lambda i: f"{i + 1}. {COMPRAS[i * 5 % 6]}, recibo {1000 + i * 3}"),
    "com-topo": lambda n: lista(n, lambda i: f"{i + 1}   {COMPRAS[i * 5 % 6]}   {(i * 31) % 90 + 10},00", topo="Associação da Vila do Cedro"),
}


def passar_no_escaner(caminho, destino, pontos, torta, x, y, borrada, luz, mexer=None):
    """A primeira página vira uma imagem um pouco torta, um pouco borrada, e com o papel mais escuro. `mexer`: o que se risca por cima da imagem."""
    with tempfile.TemporaryDirectory() as pasta:
        subprocess.run(["pdftoppm", "-r", str(pontos), "-gray", "-singlefile", caminho, os.path.join(pasta, "folha")], check=True)
        with Image.open(os.path.join(pasta, "folha.pgm")) as im:
            im = im.rotate(torta, Image.BICUBIC, fillcolor=255, translate=(x, y)).filter(ImageFilter.GaussianBlur(borrada)).point([round(v * luz) for v in range(256)])
            if mexer:
                mexer(ImageDraw.Draw(im), pontos / 72)
            im.save(destino, "PDF", resolution=pontos, quality=60)


def folha_carimbada(redondo):
    """As contas do mês, numa tabela, com um carimbo sem letra nenhuma e o número da página no pé."""
    f = Folhas().texto(70, 80, "Contas da horta, mês de março", 14).corrido()
    gastos = ["Mudas de alface", "Terra preta", "Mangueira nova", "Conserto da bomba", "Tela da cerca", "Adubo", "Regadores", "Placas dos canteiros", "Tinta do portão", "Lanche do mutirão"]
    f.tabela(230, [160, 100, 80, 110], [["O que se comprou", "Dia", "Quantos", "Valor"], *[[g, f"{i * 2 + 5:02d}/03/2024", str(i * 7 % 9 + 2), f"{(i * 37) % 300 + 48},{(i * 13) % 90 + 10}"] for i, g in enumerate(gastos)]])
    f.corrido(y=500)
    if redondo:
        f.bola(480, 660, 28).bola(480, 660, 20).risco(466, 660, 494, 660, 2).risco(480, 646, 480, 674, 2)
    else:
        f.caixa(453, 633, 54, 54, grossura=2).risco(453, 633, 507, 687, 2).bola(480, 660, 10, cheia=True)
    return f.texto(L / 2, 805, "Página 1 de 1", 9, meio=True).pronto()


def marca_na_margem(d, k):
    """Um quadrinho cheio, feito por cima da folha já escaneada, na margem, ao lado de uma linha."""
    d.rectangle((48 * k, 511 * k, 53 * k, 516 * k), fill=30)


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
    for nome, faz in LISTAS.items():
        if not sys.argv[1:] or nome in sys.argv[1:]:
            for n in (28, 33):
                with open(os.path.join(NAS_LISTAS, f"{nome}-{n}.pdf"), "wb") as f:
                    f.write(faz(n))
    for caminho in NO_DRAW:
        nome = "draw-" + os.path.basename(caminho)
        if not sys.argv[1:] or nome in sys.argv[1:]:
            with tempfile.TemporaryDirectory() as pasta:
                subprocess.run(["soffice", "--headless", "--infilter=draw_pdf_import", "--convert-to", "pdf:draw_pdf_Export", "--outdir", pasta, os.path.join(AQUI, "..", "testes", "pdfs", f"{caminho}.pdf")], check=True)
                shutil.copy(os.path.join(pasta, os.path.basename(caminho) + ".pdf"), os.path.join(SALVOS, f"{nome}.pdf"))
    for caminho in ARREDONDADAS:
        nome = "medida-" + os.path.basename(caminho)
        if not sys.argv[1:] or nome in sys.argv[1:]:
            with pikepdf.open(os.path.join(AQUI, "..", "testes", "pdfs", f"{caminho}.pdf")) as pdf:
                for pagina in pdf.pages:
                    pagina.MediaBox = pikepdf.Array([round(float(v), 3) for v in pagina.MediaBox])
                pdf.save(os.path.join(SALVOS, f"{nome}.pdf"))
    if not sys.argv[1:] or "duas-vezes" in sys.argv[1:]:
        for nome, pontos, torta, x, y, borrada, luz in (("antes", 150, 0.12, 3, -4, 0.45, 0.97), ("depois", 170, -0.2, -5, 2, 0.6, 0.94)):
            passar_no_escaner(os.path.join(AQUI, "..", "testes", "pdfs", f"{DUAS_VEZES}.pdf"), os.path.join(SAIDA, "..", f"duas-vezes-{nome}.pdf"), pontos, torta, x, y, borrada, luz)
    if not sys.argv[1:] or "carimbada" in sys.argv[1:]:
        antes, depois = (150, 0.3, 2, -3, 0.45, 0.97), (150, 0.2, 1, -2, 0.55, 0.95)
        with tempfile.TemporaryDirectory() as pasta:
            for nome, redondo, como, mexer in (("antes", True, antes, None), ("depois", True, depois, None), ("outro-carimbo", False, depois, None), ("com-uma-marca", True, antes, marca_na_margem)):
                with open(os.path.join(pasta, "folha.pdf"), "wb") as f:
                    f.write(folha_carimbada(redondo))
                passar_no_escaner(os.path.join(pasta, "folha.pdf"), os.path.join(SAIDA, "..", f"carimbada-{nome}.pdf"), *como, mexer)
