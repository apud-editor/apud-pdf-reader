"""Inventa pares de PDFs ao acaso, para a comparação de dois PDFs: uma ata com parágrafos, tabela, opções de marcar, figuras, selos e setas.
De cada semente saem três PDFs:
  <semente>-antigo.pdf
  <semente>-igual.pdf    o mesmo, com o que o `jeito` diz: salvo por outro programa ("cairo"), com um trecho a mais que empurra o resto
                         ("empurra"), com uma palavra a mais ("palavra"), ou sem nada ("nada"). Fora o trecho a mais, nada mudou.
  <semente>-novo.pdf     esse, com uma mudança só: um algarismo, um X em outra coluna, uma opção marcada, um selo trocado...

Os pares que ficam no repositório, em testes/pdfs/comparar/acaso, são os que já enganaram a comparação. Para procurar outros:
  python3 scripts/pares-ao-acaso.py                        faz de novo os que ficam
  python3 scripts/pares-ao-acaso.py 5000 5200 zz-novos     as sementes de 5000 a 5199, em testes/pdfs/comparar/zz-novos
  PARES=zz-novos npx vitest run src/comparar/acaso.chrome.test.ts   diz quais enganaram

Tudo inventado: nomes e números não são de ninguém. Precisa de reportlab, pikepdf e Pillow, e do pdftocairo para os salvos por outro programa.
"""
import copy
import json
import os
import random
import subprocess
import sys
import tempfile

import pikepdf
from reportlab.lib.colors import HexColor, black
from reportlab.pdfbase.pdfmetrics import stringWidth

from folha_a_mao import A, L, Folhas, em_png, imagem

COMPARAR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "testes", "pdfs", "comparar")
JEITOS = ["nada", "cairo-empurra", "empurra", "cairo-palavra", "cairo", "palavra"]

# Os que ficam: a semente, o que mudou, o jeito, e com que nome a mudança tem de aparecer.
QUE_FICAM = [
    (343, "semsub", "cairo-empurra", "aparencia"),
    (1015, "opcao", "cairo-empurra", "sinal"),
    (3034, "seta", "cairo-empurra", "figura"),
    (3036, "opcao", "cairo-empurra", "sinal"),
    (3111, "claro", "cairo", "aparencia"),
    (3121, "coluna", "cairo-empurra", "mudou-de-coluna"),
    (3137, "digito", "cairo-empurra", "trocou"),
    (3188, "selos", "empurra", "figura"),
    (3141, "figanda", "cairo-empurra", "figura"),
    (5196, "sinal", "cairo-empurra", "sinal"),
    (5200, "digito", "empurra", "trocou"),
    (7207, "semsub", "cairo-empurra", "aparencia"),
    (9077, "opcao", "cairo-empurra", "sinal"),
    (13014, "recuo", "empurra", "mudou-de-lugar"),
    (13058, "cor", "cairo", "so-palavras"),
    (770091, "cobre", "empurra", "coberto"),
    (770105, "figanda", "cairo-palavra", "figura"),
    (887358, "sublinha", "cairo-empurra", "aparencia"),
    (990095, "figanda", "cairo-empurra", "figura"),
    (991181, "recuo", "cairo-palavra", "mudou-de-lugar"),
    (992009, "rubrica", "cairo-empurra", "sinal"),
]

FRASES = [
    "O prédio tem quatro andares e uma garagem coberta para nove carros.",
    "A caixa de água foi lavada em março, e a próxima lavagem fica para setembro.",
    "O portão da frente não abre depois das dez da noite sem aviso ao porteiro.",
    "As contas de luz do corredor somam R$ 312,40 por mês, em média.",
    "Cada morador guarda uma cópia das chaves da lavanderia no quadro verde.",
    "O jardineiro vem às terças, das oito ao meio-dia, e recebe por visita.",
    "Ninguém pode deixar bicicletas na escada, nem por poucas horas.",
    "A pintura da fachada custa R$ 18.500,00, divididos em cinco parcelas.",
    "O síndico assina os recibos e guarda tudo por cinco anos na sala dele.",
    "A assembleia do dia 14 escolheu a cor areia para o muro dos fundos.",
    "Os extintores foram trocados, e o seguro do prédio vale até novembro.",
    "O barulho depois das 22h dá aviso na primeira vez e multa na segunda.",
]
NOMES = ["Aline Prado", "Bento Farias", "Carla Nunes", "Davi Rocha", "Elisa Gomes", "Fábio Leal", "Gilda Reis", "Heitor Luz"]


# ─── o que há na ata ─────────────────────────────────────────────────────────────────────────────────────────────
# A ordem dos sorteios faz parte da semente: mudar uma linha destas muda todos os pares.


def paragrafo(r, n):
    return {"tipo": "paragrafo", "linhas": [r.choice(FRASES) for _ in range(n)]}


def inventar(r):
    itens = []
    for _ in range(r.randint(3, 5)):
        itens.append(paragrafo(r, r.randint(2, 5)))
    onde = r.randint(1, len(itens))
    tabela = {
        "tipo": "tabela",
        "riscos": r.random() < 0.6,
        "colunas": [130] + [r.choice([34, 50, 60, 75])] * r.randint(3, 5),
        "altura": r.choice([15, 18, 20]),
        "nomes": [r.choice(NOMES) for _ in range(r.randint(4, 8))],
        "marca": r.choice(["valor", "X", "bola"]),
        "sombra": r.random() < 0.3,
    }
    itens.insert(onde, tabela)
    casas = len(tabela["colunas"]) - 1
    tabela["casa"] = [r.randrange(casas) for _ in tabela["nomes"]]
    tabela["valores"] = [f"{r.randint(1, 999)},{r.randint(0, 99):02d}" for _ in tabela["nomes"]]
    tabela["negativo"] = [r.random() < 0.2 for _ in tabela["nomes"]]
    itens.insert(r.randint(1, len(itens)), {"tipo": "opcoes", "opcoes": [(r.choice(["Mensal", "Anual", "Semanal", "Por visita"]), r.random() < 0.5) for _ in range(3)], "jeito": r.choice(["bola", "caixa"])})
    itens.insert(r.randint(1, len(itens)), {"tipo": "sublinhada", "linha": r.choice(FRASES[:8]), "palavra": r.randint(1, 4), "cor": None, "negrito": None, "tamanho": 11, "riscada": False})
    itens.insert(r.randint(1, len(itens)), {"tipo": "figura", "numero": r.randint(10, 99), "lado": r.choice([60, 90, 120])})
    itens.insert(r.randint(1, len(itens)), {"tipo": "desenhado", "algarismo": r.choice([3]), "tamanho": r.choice([8, 10, 12])})
    itens.insert(r.randint(1, len(itens)), {"tipo": "seta", "para": r.choice([1, -1])})
    for _ in range(r.randint(2, 5)):
        itens.append(paragrafo(r, r.randint(2, 5)))
    return {
        "itens": itens,
        "selos": [r.randint(1, 3) if r.random() < 0.8 else 0 for _ in range(6)],
        "tamanho": r.choice([9, 10, 11]),
        "letra": r.choice(["Helvetica", "Sans", "Times-Roman"]),
        "carimbo": None,
        "cabecalhos": {},
        "numeros": {},
        "em_branco": False,
    }


# ─── como se desenha ─────────────────────────────────────────────────────────────────────────────────────────────

SELOS = {}


def selo(n):
    def desenhar(d, letra, k):
        d.ellipse([3 * k, 3 * k, 37 * k, 37 * k], outline="navy", width=int(1.5 * k))
        if n == 1:
            d.text((13 * k, 8 * k), "A", font=letra(20), fill="navy")
        elif n == 2:
            d.rectangle([12 * k, 12 * k, 28 * k, 28 * k], fill="navy")
        else:
            d.line([10 * k, 30 * k, 30 * k, 10 * k], fill="navy", width=int(3 * k))

    if n not in SELOS:
        SELOS[n] = em_png(imagem(desenhar, 40, 40))
    return SELOS[n]


class Ata:
    """As folhas de uma ata, com a altura em que se está."""

    ALTO, PE = 90, 770

    def __init__(self, ata):
        self.ata = ata
        self.f = Folhas(ata["letra"], ata["tamanho"])
        self.t = ata["tamanho"]
        self.passo = self.t * 1.45
        self.folha, self.y = 0, self.ALTO
        self.alto_e_pe()

    def alto_e_pe(self):
        f, ata, n = self.f, self.ata, self.folha
        f.texto(L / 2, 45, ata["cabecalhos"].get(n, "Condomínio Vale Verde, ata de julho"), tamanho=8, meio=True)
        f.texto(L / 2, 810, f"Página {ata['numeros'].get(n, n + 1)}", tamanho=8, meio=True)
        if n < len(ata["selos"]) and ata["selos"][n]:
            f.c.drawImage(selo(ata["selos"][n]), 490, A - 70, 40, 40)
        if ata["carimbo"] == n:
            f.caixa(200, 460, 150, 40, "#eeeeee", linha=False)

    def cabe(self, altura):
        if self.y + altura > self.PE:
            self.f.pagina()
            self.folha, self.y = self.folha + 1, self.ALTO
            self.alto_e_pe()

    def largura(self, texto, letra=None, tamanho=None):
        return stringWidth(texto, letra or self.ata["letra"], tamanho or self.t)

    def paragrafo(self, o):
        comeco = self.y
        for n, linha in enumerate(o["linhas"]):
            self.cabe(self.passo)
            self.f.texto(70 + o.get("recuo", {}).get(n, 0), self.y, linha)
            self.y += self.passo
        if o.get("moldura"):
            self.f.caixa(62, comeco - self.t - 3, 460, self.y - comeco + 4)
        if o.get("coberta") is not None and self.y > comeco:
            self.f.caixa(68, comeco + o["coberta"] * self.passo - self.t, 200, self.t * 1.4, "#ffffff", linha=False)

    def tabela(self, o):
        f, altura, linhas, colunas = self.f, o["altura"], len(o["nomes"]), o["colunas"]
        self.cabe(altura * linhas + 4)
        alto = self.y
        for i in range(linhas):
            if o["sombra"] and i % 2 == 0:
                f.caixa(70, alto + altura * i, sum(colunas), altura, "#e4e4e4", linha=False)
            if o.get("realcada") == i:
                f.caixa(70, alto + altura * i, sum(colunas), altura, "#f3f3f3", linha=False)
        for i, nome in enumerate(o["nomes"]):
            base = alto + altura * i + altura * 0.68
            f.texto(75, base, nome)
            x, l = 70 + colunas[0] + sum(colunas[1 : 1 + o["casa"][i]]), colunas[1]
            if o["marca"] == "valor":
                f.texto(x + l - 4, base, o["valores"][i], direita=True, tamanho=min(self.t, 9))
                if o["negativo"][i]:
                    ate = x + l - 4 - self.largura(o["valores"][i], tamanho=min(self.t, 9))
                    f.risco(ate - 5, base - 2.8, ate - 1.5, base - 2.8, 0.7)
            elif o["marca"] == "X":
                f.texto(x + l / 2, base, "X", meio=True)
            else:
                f.bola(x + l / 2, base - 3, 3, True)
        if o["riscos"]:
            xs = [70 + sum(colunas[:k]) for k in range(len(colunas) + 1)]
            for x in xs:
                f.risco(x, alto, x, alto + altura * linhas)
            for i in range(linhas + 1):
                if o.get("sem_risco") != i:
                    f.risco(xs[0], alto + altura * i, xs[-1], alto + altura * i)
        self.y = alto + altura * linhas + self.passo * 1.5

    def opcoes(self, o):
        for texto, marcada in o["opcoes"]:
            self.cabe(self.passo)
            meio = self.y - self.t * 0.33
            if o["jeito"] == "bola":
                self.f.bola(76, meio, 3.2)
                if marcada:
                    self.f.bola(76, meio, 1.7, True)
            else:
                self.f.caixa(72.5, meio - 3.5, 7, 7)
                if marcada:
                    self.f.risco(74, meio - 2, 78, meio + 2, 0.8)
                    self.f.risco(74, meio + 2, 78, meio - 2, 0.8)
            self.f.texto(86, self.y, texto)
            self.y += self.passo

    def sublinhada(self, o):
        self.cabe(self.passo * 1.5)
        x, tamanho = 70, self.t * o["tamanho"] / 11
        forte = "Times-Bold" if self.ata["letra"] == "Times-Roman" else "Helvetica-Bold"
        for i, palavra in enumerate(o["linha"].split(" ")):
            letra = forte if o["negrito"] == i else self.ata["letra"]
            if o["cor"]:
                self.f.c.setFillColor(HexColor(o["cor"]))
            self.f.texto(x, self.y, palavra, letra=letra, tamanho=tamanho)
            largura = self.largura(palavra, letra, tamanho)
            if i == o["palavra"]:
                self.f.risco(x, self.y + 1.6, x + largura, self.y + 1.6, 0.6)
            x += largura + self.largura(" ", tamanho=tamanho)
        self.f.c.setFillColor(black)
        if o["riscada"]:
            self.f.risco(70, self.y - self.t * 0.3, x, self.y - self.t * 0.3, 0.7)
        self.y += self.passo * 1.5

    def figura(self, o):
        lado = o["lado"]

        def desenhar(d, letra, k):
            d.rectangle([k, k, (lado - 1) * k, (lado - 1) * k], outline="black", width=int(k))
            d.line([0, lado * k * 0.4, lado * k, lado * k * 0.4], fill="gray", width=int(k))
            d.text((lado * k * 0.3, lado * k * 0.55), str(o["numero"]), font=letra(9), fill="black")

        self.cabe(lado + 10)
        self.f.c.drawImage(em_png(imagem(desenhar, lado, lado)), 80 + o.get("para_o_lado", 0), A - self.y - lado + 10, lado, lado)
        self.y += lado + self.passo

    def desenhado(self, o):
        """"Quantidade combinada: 3,5 caixas", com o 3 e a vírgula feitos de riscos, e não de letras."""
        self.cabe(self.passo * 1.3)
        f, t, y = self.f, o["tamanho"], self.y
        f.texto(70, y, "Quantidade combinada:", tamanho=t)
        x, l, a = 70 + self.largura("Quantidade combinada: ", tamanho=t), t * 0.42, t * 0.36
        riscos = [((0, 2), (1, 2)), ((1, 2), (1, 1)), ((1, 1), (1, 0)), ((0, 1), (1, 1)), ((0, 0), (1, 0))]
        riscos += {8: [((0, 2), (0, 1)), ((0, 1), (0, 0))], 9: [((0, 2), (0, 1))]}.get(o["algarismo"], [])
        for (x1, y1), (x2, y2) in riscos:
            f.risco(x + x1 * l, y - y1 * a, x + x2 * l, y - y2 * a, t * 0.08)
        x += l + t * 0.15
        f.bola(x + 0.5, y - 0.5, 0.4, True)
        if not o.get("ponto"):
            f.risco(x + 0.6, y, x + 0.1, y + t * 0.12, 0.5)
        f.texto(x + t * 0.2, y, "5 caixas por semana", tamanho=t)
        self.y += self.passo * 1.3

    def rubrica(self, o):
        """Um desenho pequeno, sozinho numa linha."""
        self.cabe(self.passo)
        f, x, y = self.f, 80, self.y - self.t * 0.3
        if o["qual"] == "rabisco":
            p = f.c.beginPath()
            p.moveTo(x, A - y)
            p.curveTo(x + 10, A - y + 13, x + 14, A - y - 9, x + 20, A - y + 5)
            p.curveTo(x + 24, A - y + 9, x + 28, A - y - 7, x + 38, A - y + 2)
            f.c.setLineWidth(0.8)
            f.c.drawPath(p)
        elif o["qual"] == "certo":
            f.risco(x, y, x + 4, y + 4, 1).risco(x + 4, y + 4, x + 12, y - 5, 1)
        else:
            f.risco(x, y, x + 14, y)
        self.y += self.passo

    def seta(self, o):
        self.cabe(self.passo * 1.2)
        f, meio = self.f, self.y - self.t * 0.3
        f.texto(70, self.y, "Entrada")
        f.texto(190, self.y, "Saída")
        f.risco(130, meio, 170, meio)
        ponta = 170 if o["para"] == 1 else 130
        f.risco(ponta, meio, ponta - 4 * o["para"], meio - 3)
        f.risco(ponta, meio, ponta - 4 * o["para"], meio + 3)
        self.y += self.passo * 1.2


def desenhar(ata):
    """O PDF, e quantas páginas tem."""
    a = Ata(ata)
    for o in ata["itens"]:
        getattr(a, o["tipo"])(o)
    if ata["em_branco"]:
        a.f.pagina()
        a.f.c.showPage()
    return a.f.pronto(), a.folha + 1


# ─── as mudanças: cada função faz uma, ou devolve False quando nesta ata não há onde fazê-la ───────────────────────


def primeiro(ata, tipo):
    return next(o for o in ata["itens"] if o["tipo"] == tipo)


def um_paragrafo(r, ata):
    return r.choice([o for o in ata["itens"] if o["tipo"] == "paragrafo"])


def digito(r, ata, _):
    onde = [(o, n) for o in ata["itens"] if o["tipo"] == "paragrafo" for n, l in enumerate(o["linhas"]) if any(c.isdigit() for c in l)]
    if not onde:
        return False
    o, n = r.choice(onde)
    l = o["linhas"][n]
    k = r.choice([k for k, c in enumerate(l) if c.isdigit()])
    o["linhas"][n] = l[:k] + str((int(l[k]) + r.randint(1, 8)) % 10) + l[k + 1 :]


def coluna(r, ata, _):
    t = primeiro(ata, "tabela")
    i = r.randrange(len(t["nomes"]))
    t["casa"][i] = (t["casa"][i] + r.randint(1, len(t["colunas"]) - 2)) % (len(t["colunas"]) - 1)


def sinal(r, ata, _):
    t = primeiro(ata, "tabela")
    if t["marca"] != "valor":
        return False
    i = r.randrange(len(t["nomes"]))
    t["negativo"][i] = not t["negativo"][i]


def opcao(r, ata, _):
    o, i = primeiro(ata, "opcoes")["opcoes"], r.randrange(3)
    o[i] = (o[i][0], not o[i][1])


def sublinha(r, ata, _):
    o = primeiro(ata, "sublinhada")
    o["palavra"] = (o["palavra"] + r.randint(1, 3)) % 5


def semsub(r, ata, _):
    primeiro(ata, "sublinhada")["palavra"] = -1


def cor(r, ata, _):
    primeiro(ata, "sublinhada")["cor"] = r.choice(["#cc0000", "#0044cc", "#777777"])


def negrito(r, ata, _):
    primeiro(ata, "sublinhada")["negrito"] = r.randint(0, 4)


def tamanho(r, ata, _):
    primeiro(ata, "sublinhada")["tamanho"] = r.choice([8, 9, 13])


def risco(r, ata, _):
    primeiro(ata, "sublinhada")["riscada"] = True


def figura(r, ata, _):
    o = primeiro(ata, "figura")
    o["numero"] = (o["numero"] - 9) % 90 + 10


def figanda(r, ata, _):
    primeiro(ata, "figura")["para_o_lado"] = 60


def desenho(r, ata, _):
    primeiro(ata, "desenhado")["algarismo"] = r.choice([8, 9])


def ponto(r, ata, _):
    """A vírgula feita de riscos vira um ponto: a comparação não a garante, e a tela o diz."""
    primeiro(ata, "desenhado")["ponto"] = True


def seta(r, ata, _):
    primeiro(ata, "seta")["para"] *= -1


def um_selo(r, ata, paginas):
    n = r.randrange(paginas)
    era = ata["selos"][n]
    ata["selos"][n] = r.choice([k for k in (0, 1, 2, 3) if k != era])


def selos(r, ata, paginas):
    s = ata["selos"]
    for p in range(paginas):
        for q in range(p + 1, paginas):
            if s[p] != s[q]:
                s[p], s[q] = s[q], s[p]
                return None
    return False


def claro(r, ata, paginas):
    ata["carimbo"] = r.randrange(paginas)


def cabecalho(r, ata, paginas):
    ata["cabecalhos"][r.randrange(paginas)] = "Condomínio Vale Verde, ata de junho"


def numero(r, ata, paginas):
    n = r.randrange(paginas)
    ata["numeros"][n] = n + 2


def branca(r, ata, _):
    ata["em_branco"] = True


def recuo(r, ata, _):
    o = um_paragrafo(r, ata)
    o["recuo"] = {r.randrange(len(o["linhas"])): r.choice([14, 20, 30])}


def moldura(r, ata, _):
    um_paragrafo(r, ata)["moldura"] = True


def cobre(r, ata, _):
    o = um_paragrafo(r, ata)
    o["coberta"] = r.randrange(len(o["linhas"]))


def semlinha(r, ata, _):
    t = primeiro(ata, "tabela")
    if not t["riscos"]:
        return False
    t["sem_risco"] = r.randrange(len(t["nomes"]) + 1)


def realce(r, ata, _):
    t = primeiro(ata, "tabela")
    t["realcada"] = r.randrange(len(t["nomes"]))


def figentra(r, ata, _):
    """Uma figura a mais, no meio do texto, que empurra o resto."""
    ata["itens"].insert(r.randint(1, len(ata["itens"]) - 1), {"tipo": "figura", "numero": r.randint(10, 99), "lado": r.choice([60, 90, 120])})


def figsai(r, ata, _):
    ata["itens"].remove(primeiro(ata, "figura"))


def rubrica(r, ata, _):
    ata["itens"].insert(r.randint(1, len(ata["itens"]) - 1), {"tipo": "rubrica", "qual": r.choice(["rabisco", "certo", "traco"])})


MUDANCAS = [digito, coluna, sinal, opcao, sublinha, semsub, cor, negrito, tamanho, risco, figura, figanda, desenho, ponto, seta, um_selo, selos, claro, cabecalho, numero, branca, recuo, moldura, cobre, semlinha, realce, figentra, figsai, rubrica]


# ─── os pares ────────────────────────────────────────────────────────────────────────────────────────────────────


def com_jeito(r, ata, jeito):
    ata = copy.deepcopy(ata)
    if jeito.endswith("empurra"):
        ata["itens"].insert(1, {"tipo": "paragrafo", "linhas": ["Este trecho novo empurra o resto da ata para baixo."] * r.randint(1, 4)})
    if jeito.endswith("palavra"):
        primeira = ata["itens"][0]["linhas"]
        primeira[0] = primeira[0].replace(" ", " mesmo ", 1)
    return ata


def salvar(pdf, jeito, destino):
    if not jeito.startswith("cairo"):
        with open(destino, "wb") as f:
            f.write(pdf)
        return
    with tempfile.TemporaryDirectory() as t:
        with open(f"{t}/antes.pdf", "wb") as f:
            f.write(pdf)
        subprocess.run(["pdftocairo", "-pdf", f"{t}/antes.pdf", f"{t}/depois.pdf"], check=True)
        # A data de hoje ficaria gravada nele, e o PDF sairia outro a cada vez.
        with pikepdf.open(f"{t}/depois.pdf") as salvo:
            del salvo.docinfo["/CreationDate"]
            salvo.save(destino, static_id=True)


def fazer(pasta, semente, mudanca, jeito):
    ata = inventar(random.Random(semente))
    igual = com_jeito(random.Random(semente), ata, jeito)
    pdf, paginas = desenhar(igual)
    novo = copy.deepcopy(igual)
    if mudanca(random.Random(semente + 1e6), novo, paginas) is False:
        return False
    mudado, _ = desenhar(novo)
    if mudado == pdf:
        return False
    salvar(desenhar(ata)[0], "nada", f"{pasta}/{semente}-antigo.pdf")
    salvar(pdf, jeito, f"{pasta}/{semente}-igual.pdf")
    salvar(mudado, jeito, f"{pasta}/{semente}-novo.pdf")
    return True


def main():
    if len(sys.argv) == 1:
        pasta = os.path.join(COMPARAR, "acaso")
        por_nome = {m.__name__: m for m in MUDANCAS}
        quais = [(s, por_nome[m], j, e) for s, m, j, e in QUE_FICAM]
    else:
        pasta = os.path.join(COMPARAR, sys.argv[3])
        n = len(MUDANCAS)
        quais = [(s, MUDANCAS[s % n], JEITOS[(s // n) % len(JEITOS)], None) for s in range(int(sys.argv[1]), int(sys.argv[2]))]
    os.makedirs(pasta, exist_ok=True)
    lista = []
    for semente, mudanca, jeito, espera in quais:
        if fazer(pasta, semente, mudanca, jeito):
            lista.append({"semente": semente, "mudou": mudanca.__name__, "jeito": jeito, **({"espera": espera} if espera else {})})
        elif espera:
            sys.exit(f"a semente {semente} não dá para mudar assim: {mudanca.__name__}")
    with open(os.path.join(pasta, "lista.json"), "w") as f:
        f.write("[\n" + ",\n".join(" " + json.dumps(o, ensure_ascii=False) for o in lista) + "\n]\n")
    print(len(lista), "pares em", os.path.normpath(pasta))


main()
