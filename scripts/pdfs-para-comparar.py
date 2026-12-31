"""Faz os pares de testes/pdfs/comparar: o antigo e o novo do mesmo papel, com a lista do que mudou ao lado (pares.json).
Tudo inventado: nomes, números e endereços não são de ninguém.

Uso: python3 scripts/pdfs-para-comparar.py [nomes]  (precisa de LibreOffice, Chrome, python-docx, pikepdf, pypdfium2, img2pdf e reportlab)
Os PDFs prontos ficam guardados; só rode de novo para mudar algum.
"""
import copy
import io
import json
import os
import random
import re
import subprocess
import sys
import tempfile

import img2pdf
import pikepdf
import pypdfium2 as pdfium
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH as AL
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
from reportlab.lib.enums import TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "testes", "pdfs", "comparar")
os.makedirs(SAIDA, exist_ok=True)
em = lambda nome: os.path.join(SAIDA, nome + ".pdf")
LETRAS = "/usr/share/fonts/truetype/liberation/"

# ---- O contrato ----
CLAUSULAS = [
    ("Do objeto", ["O LOCADOR dá em locação ao LOCATÁRIO a casa da Rua das Amoreiras, 210, em Serra Clara, com três quartos, quintal e garagem para um carro, do jeito descrito na vistoria que acompanha este contrato.", "A casa será usada só para moradia do LOCATÁRIO e da família dele."]),
    ("Do prazo", ["A locação dura trinta meses, começa em 1º de março de 2026 e termina em 31 de agosto de 2028, quando o LOCATÁRIO devolverá a casa sem precisar de aviso.", "Se o LOCATÁRIO continuar na casa por mais de trinta dias depois do fim do prazo, sem que o LOCADOR se oponha, a locação passa a valer por tempo indeterminado."]),
    ("Do aluguel", ["O aluguel mensal é de R$ 1.500,00 (mil e quinhentos reais), pago até o dia dez de cada mês, por depósito na conta que o LOCADOR indicar por escrito.", "O atraso traz multa de 10% (dez por cento) sobre o valor da parcela e juros de 1% (um por cento) ao mês, contados do dia do vencimento."]),
    ("Do reajuste", ["O aluguel será corrigido a cada doze meses pela variação do índice de preços ao consumidor, ou por outro que venha a tomar o lugar dele.", "O reajuste só vale depois de o LOCADOR avisar o LOCATÁRIO com quinze dias de antecedência."]),
    ("Da garantia", ["O LOCATÁRIO entrega, a título de caução, a quantia de três aluguéis, que ficará guardada numa caderneta de poupança aberta para esse fim.", "O valor da caução volta para o LOCATÁRIO, com os rendimentos, em até trinta dias depois da entrega das chaves, descontado o que ele ainda dever."]),
    ("Dos encargos", ["São do LOCATÁRIO as contas de água, luz, gás e internet, e a taxa de lixo.", "São do LOCADOR o imposto do imóvel e o seguro contra incêndio, cujos recibos ele guardará por cinco anos."]),
    ("Da vistoria", ["As duas partes visitaram a casa juntas e assinaram o laudo com fotos que mostra o estado de cada cômodo.", "O LOCATÁRIO tem dez dias, contados da entrega das chaves, para apontar por escrito algum defeito que o laudo não traga."]),
    ("Da conservação", ["O LOCATÁRIO cuidará da casa como se fosse dele e a devolverá limpa e pintada com as mesmas cores, salvo o desgaste do uso normal.", "Pequenos consertos, como torneiras, tomadas e fechaduras, são por conta do LOCATÁRIO."]),
    ("Das benfeitorias", ["Nenhuma parede será derrubada nem aberta sem autorização escrita do LOCADOR.", "As melhorias necessárias serão pagas pelo LOCADOR; as úteis, só quando ele as tiver autorizado; as de enfeite não dão direito a pagamento nenhum."]),
    ("Dos consertos urgentes", ["Um vazamento, um curto-circuito ou uma telha quebrada podem ser consertados na hora pelo LOCATÁRIO, que apresentará a nota ao LOCADOR em até cinco dias.", "O valor será descontado do aluguel seguinte."]),
    ("Do jardim", ["A jabuticabeira do quintal não pode ser cortada nem podada fora do inverno.", "O LOCATÁRIO regará as plantas da frente ao menos duas vezes por semana, menos quando chover."]),
    ("Dos animais", ["São permitidos até dois animais de pequeno porte, desde que não incomodem os vizinhos.", "Os estragos que eles fizerem serão consertados pelo LOCATÁRIO antes da entrega das chaves."]),
    ("Da sublocação", ["O LOCATÁRIO não pode emprestar, sublocar nem ceder a casa, no todo ou em parte, sem o consentimento escrito do LOCADOR.", "Hóspedes de passagem, por até vinte dias, não contam como sublocação."]),
    ("Das visitas do locador", ["O LOCADOR pode visitar a casa, com aviso de dois dias, para ver o estado dela ou mostrá-la a quem queira comprar.", "As visitas são em dias úteis, entre as nove e as dezoito horas."]),
    ("Da venda da casa", ["Se a casa for posta à venda, o LOCATÁRIO tem preferência para comprá-la pelo mesmo preço e nas mesmas condições.", "Ele terá trinta dias para responder, a partir da carta em que o LOCADOR disser o preço."]),
    ("Da saída antes do prazo", ["O LOCATÁRIO pode sair antes do fim do prazo pagando multa de três aluguéis, proporcional ao tempo que faltar.", "A multa não é devida se ele for transferido para trabalhar em outra cidade e avisar com trinta dias."]),
    ("Do descumprimento", ["Quem descumprir qualquer cláusula paga à outra parte multa de dois aluguéis, além de poder dar o contrato por encerrado.", "A falta de cobrança imediata não quer dizer perdão."]),
    ("Das chaves", ["As chaves serão entregues em mãos, com recibo, e só assim termina a obrigação de pagar o aluguel.", "A perda de uma chave obriga a trocar o miolo da fechadura, por conta de quem a perdeu."]),
    ("Dos avisos", ["Os avisos entre as partes valem por carta com recibo ou por mensagem para os endereços do início deste contrato.", "Quem mudar de endereço avisará o outro em até sete dias."]),
    ("Do seguro", ["O seguro contra incêndio cobrirá o valor de reconstrução da casa, e a apólice ficará com o LOCADOR.", "O LOCATÁRIO pode contratar por conta dele o seguro dos móveis."]),
    ("Dos vizinhos", ["O LOCATÁRIO respeitará o silêncio entre as vinte e duas e as sete horas.", "Obras com barulho só aos sábados pela manhã, depois de avisar os vizinhos dos dois lados."]),
    ("Dos documentos", ["Fazem parte deste contrato o laudo da vistoria, as cópias dos documentos pessoais e o recibo da caução de que trata a cláusula 5.", "Cada parte fica com uma via de tudo."]),
    ("Da morte de uma das partes", ["Se o LOCATÁRIO morrer, a família que morava com ele continua na casa com os mesmos direitos e deveres.", "Se morrer o LOCADOR, a locação segue com os herdeiros dele."]),
    ("Das mudanças neste contrato", ["Qualquer mudança só vale por escrito e com a assinatura dos dois.", "O que for combinado de boca não altera o que está aqui, nem mesmo a multa da cláusula 17."]),
    ("Do foro", ["As partes escolhem o foro da comarca de Serra Clara para resolver o que não conseguirem acertar conversando.", "Antes de ir ao juiz, elas tentarão um acordo com a ajuda de um mediador, conforme a cláusula 24."]),
]
ABRE = [
    "Pelo presente contrato, de um lado MARINA TEIXEIRA ALVES, brasileira, professora, moradora da Avenida dos Ipês, 45, em Serra Clara, daqui em diante chamada LOCADOR, e de outro lado RENATO CAMPOS LIMA, brasileiro, marceneiro, morador da Rua do Moinho, 8, na mesma cidade, daqui em diante chamado LOCATÁRIO, fica combinado o que segue.",
]
FECHA = ["E, por estarem de acordo, assinam este contrato em duas vias iguais, diante de duas testemunhas.", "Serra Clara, 20 de fevereiro de 2026."]


class Texto(list):
    """Parágrafos: (papel, texto). Papéis: titulo, clausula, corpo, tabela (com linhas), nota."""


def contrato(clausulas=None):
    t = Texto()
    t.append(("titulo", "CONTRATO DE LOCAÇÃO DE CASA"))
    t += [("corpo", x) for x in ABRE]
    for i, (nome, paragrafos) in enumerate(clausulas or CLAUSULAS, 1):
        t.append(("clausula", f"Cláusula {i}. {nome}"))
        t += [("corpo", f"{i}.{k}. {x}") for k, x in enumerate(paragrafos, 1)]
    t += [("corpo", x) for x in FECHA]
    return t


def trocar(t, de, para, vezes=1):
    n = Texto()
    feitas = 0
    for p in t:
        if isinstance(p[1], str) and de in p[1] and feitas < vezes:
            feitas += 1
            p = (p[0], p[1].replace(de, para, 1), *p[2:])
        n.append(p)
    assert feitas == vezes, (de, feitas)
    return n


# ---- Os programas ----
def campo(p, codigo):
    for tipo, texto in (("begin", None), (None, codigo), ("end", None)):
        r = p.add_run()
        e = OxmlElement("w:fldChar" if tipo else "w:instrText")
        if tipo:
            e.set(qn("w:fldCharType"), tipo)
        else:
            e.text = texto
        r._r.append(e)


def nota_de_rodape(d, notas):
    """O python-docx não sabe fazer notas: o LibreOffice lê esta parte do arquivo como a do Word."""
    corpo = "".join(
        f'<w:footnote w:id="{i}"><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:rPr><w:vertAlign w:val="superscript"/><w:sz w:val="18"/></w:rPr><w:footnoteRef/></w:r><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> {t}</w:t></w:r></w:p></w:footnote>'
        for i, t in enumerate(notas, 1)
    )
    xml = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>{corpo}</w:footnotes>'
    from docx.opc.constants import RELATIONSHIP_TYPE as RT
    from docx.opc.packuri import PackURI
    from docx.opc.part import Part

    parte = Part(PackURI("/word/footnotes.xml"), "application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml", xml.encode(), d.part.package)
    d.part.relate_to(parte, RT.FOOTNOTES)


def no_editor(t, nome, letra="Liberation Serif", tamanho=12, margens=(3, 2, 3, 2), cabecalho="Contrato de locação nº 12/2026", numero=True, passo=1.15, colunas=1, papel=(21, 29.7), marcado=False, figura=None):
    d = Document()
    s = d.styles["Normal"]
    s.font.name, s.font.size = letra, Pt(tamanho)
    s.element.rPr.rFonts.set(qn("w:eastAsia"), letra)
    s.paragraph_format.space_after = Pt(6)
    s.paragraph_format.line_spacing = passo
    k = d.sections[0]
    k.page_width, k.page_height = Cm(papel[0]), Cm(papel[1])
    k.left_margin, k.right_margin, k.top_margin, k.bottom_margin = (Cm(m) for m in margens)
    if colunas > 1:
        c = OxmlElement("w:cols")
        c.set(qn("w:num"), str(colunas))
        c.set(qn("w:space"), "500")
        for velho in k._sectPr.findall(qn("w:cols")):
            k._sectPr.remove(velho)
        k._sectPr.append(c)
    if cabecalho:
        p = k.header.paragraphs[0]
        p.alignment = AL.RIGHT
        p.add_run(cabecalho).font.size = Pt(tamanho - 3)
    if numero:
        p = k.footer.paragraphs[0]
        p.alignment = AL.CENTER
        p.add_run("Página ")
        campo(p, "PAGE")
        p.add_run(" de ")
        campo(p, "NUMPAGES")
        for r in p.runs:
            r.font.size = Pt(tamanho - 3)
    notas = []
    for papel_, texto, *mais in t:
        if papel_ == "tabela":
            tab = d.add_table(rows=0, cols=len(texto[0]))
            if not mais or mais[0] != "sem-linhas":
                tab.style = "Table Grid"
            for linha in texto:
                casas = tab.add_row().cells
                for c, v in zip(casas, linha):
                    c.paragraphs[0].add_run(v)
                    c.paragraphs[0].paragraph_format.space_after = Pt(2)
            d.add_paragraph()
            continue
        if papel_ == "figura":
            p = d.add_paragraph()
            p.alignment = AL.CENTER
            p.add_run().add_picture(texto, width=Cm(mais[0] if mais else 8))
            continue
        p = d.add_paragraph()
        partes = re.split(r"\{\{(.*?)\}\}", texto)
        for i, parte in enumerate(partes):
            if i % 2:
                notas.append(parte)
                r = p.add_run()
                r.font.superscript = True
                e = OxmlElement("w:footnoteReference")
                e.set(qn("w:id"), str(len(notas)))
                r._r.append(e)
            elif parte:
                r = p.add_run(parte)
                r.bold = papel_ in ("titulo", "clausula")
                if papel_ == "titulo":
                    r.font.size = Pt(tamanho + 2)
        if papel_ == "titulo":
            p.alignment = AL.CENTER
            p.paragraph_format.space_after = Pt(18)
        elif papel_ == "clausula":
            p.paragraph_format.space_before = Pt(8)
            p.paragraph_format.keep_with_next = True
        elif papel_ == "corpo":
            p.alignment = AL.JUSTIFY
    if notas:
        nota_de_rodape(d, notas)
    with tempfile.TemporaryDirectory() as pasta:
        base = os.path.join(pasta, "x.docx")
        d.save(base)
        filtro = 'pdf:writer_pdf_Export:{"UseTaggedPDF":{"type":"boolean","value":"%s"}}' % ("true" if marcado else "false")
        subprocess.run(["soffice", "--headless", "--convert-to", filtro, "--outdir", pasta, base], check=True, capture_output=True)
        with pikepdf.open(os.path.join(pasta, "x.pdf")) as p:
            p.save(em(nome), object_stream_mode=pikepdf.ObjectStreamMode.generate)


def no_navegador(t, nome, letra="Liberation Sans", tamanho="10.5pt", margem="22mm 18mm", colunas=1):
    corpo = []
    for papel_, texto, *mais in t:
        if papel_ == "titulo":
            corpo.append(f"<h1>{texto}</h1>")
        elif papel_ == "clausula":
            corpo.append(f"<h2>{texto}</h2>")
        elif papel_ == "tabela":
            corpo.append("<table class='" + (mais[0] if mais else "") + "'>" + "".join("<tr>" + "".join(f"<td>{v}</td>" for v in l) + "</tr>" for l in texto) + "</table>")
        else:
            corpo.append(f"<p>{texto}</p>")
    html = f"""<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Contrato</title><style>
      body{{font:{tamanho}/1.45 '{letra}';margin:0;columns:{colunas};column-gap:8mm}} h1{{font-size:1.3em;text-align:center;column-span:all}} h2{{font-size:1em;margin:1.2em 0 .3em;break-after:avoid}} p{{margin:0 0 .6em}}
      table{{border-collapse:collapse;width:100%;margin:.6em 0}} td{{border:1px solid #555;padding:3px 6px}} .sem-linhas td{{border:0}}</style><body>{''.join(corpo)}</body></html>"""
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/opt/pw-browsers/chromium")
        pg = b.new_page()
        pg.set_content(html)
        pg.pdf(path=em(nome), format="A4", margin=dict(zip(("top", "right", "bottom", "left"), (margem.split() * 2))), display_header_footer=True, header_template="<span></span>", footer_template="<div style='font-size:8px;width:100%;text-align:center'><span class='pageNumber'></span> / <span class='totalPages'></span></div>")
        b.close()


def no_gerador(t, nome, tamanho=11, margem=70):
    for n, a in (("Cor", "LiberationSerif-Regular"), ("Neg", "LiberationSerif-Bold")):
        pdfmetrics.registerFont(TTFont(n, LETRAS + a + ".ttf"))
    corpo = ParagraphStyle("c", fontName="Cor", fontSize=tamanho, leading=tamanho * 1.35, spaceAfter=5, alignment=TA_JUSTIFY)
    titulo = ParagraphStyle("t", parent=corpo, fontName="Neg", spaceBefore=7)

    def pe(tela, doc):
        tela.setFont("Cor", 9)
        tela.drawCentredString(A4[0] / 2, 30, str(doc.page))

    d = BaseDocTemplate(em(nome), pagesize=A4, title="Contrato", invariant=1)
    d.addPageTemplates(PageTemplate(frames=[Frame(margem, 60, A4[0] - 2 * margem, A4[1] - 120)], onPage=pe))
    d.build([Paragraph(x, corpo if p == "corpo" else titulo) for p, x in t])


def escanear(de, nome, dpi=150, torto=0.4):
    """Imprime e fotografa: cada página vira uma imagem cinza, um pouco torta."""
    folhas = []
    pdf = pdfium.PdfDocument(em(de))
    for pagina in pdf:
        i = pagina.render(scale=dpi / 72).to_pil().convert("L").rotate(torto, resample=Image.BICUBIC, fillcolor=250)
        b = io.BytesIO()
        i.save(b, "JPEG", quality=62)
        folhas.append(b.getvalue())
    with open(em(nome), "wb") as f:
        f.write(img2pdf.convert(folhas, layout_fun=img2pdf.get_layout_fun((img2pdf.mm_to_pt(210), img2pdf.mm_to_pt(297))), nodate=True))


def planta(preco):
    """Uma figura com letras dentro da imagem: quem só lê o texto do PDF não as vê."""
    i = Image.new("RGB", (900, 520), "#f7f3e8")
    r = ImageDraw.Draw(i)
    for c in ((40, 40, 420, 300), (420, 40, 860, 220), (420, 220, 860, 480), (40, 300, 420, 480)):
        r.rectangle(c, outline="#33413a", width=6)
    f = ImageFont.truetype(LETRAS + "LiberationSans-Regular.ttf", 34)
    for x, y, s in ((120, 150, "Sala"), (560, 110, "Quarto"), (560, 330, "Cozinha"), (120, 370, preco)):
        r.text((x, y), s, font=f, fill="#33413a")
    b = io.BytesIO()
    i.save(b, "PNG")
    b.seek(0)
    return b


# ---- Os pares ----
PARES = {}


def par(nome):
    def guardar(fazer):
        PARES[nome] = fazer
        return fazer

    return guardar


def trocou(antes, depois, p, q=None):
    return {"tipo": "trocou", "antes": antes, "depois": depois, "paginas": [p, q or p]}


def base():
    """O contrato antigo de quase todos os pares."""
    if not os.path.exists(em("contrato")) or "contrato" in sys.argv:
        no_editor(contrato(), "contrato")
    return "contrato"


@par("valor")
def valor():
    no_editor(trocar(trocar(contrato(), "R$ 1.500,00 (mil e quinhentos reais)", "R$ 1.800,00 (mil e oitocentos reais)"), "pago até o dia dez", "pago até o dia quinze"), "valor")
    return base(), "valor", [["trocou", "1.500,00 (mil e quinhentos", "1.800,00 (mil e oitocentos"], ["trocou", "dez", "quinze"]]


@par("nao")
def nao():
    no_editor(trocar(contrato(), "O LOCATÁRIO pode sair antes", "O LOCATÁRIO não pode sair antes"), "nao")
    return base(), "nao", [["entrou", "", "não"]]


NOVA = ("Da bicicleta", ["A bicicleta da garagem fica na casa e pode ser usada pelo LOCATÁRIO, que a devolverá com os pneus cheios.", "Uma peça gasta será trocada por outra igual."])


@par("clausula-nova")
def clausula_nova():
    c = copy.deepcopy(CLAUSULAS)
    c.insert(20, NOVA)
    t = contrato(c)
    # Quem escreveu acertou as citações das cláusulas que andaram.
    no_editor(trocar(t, "conforme a cláusula 24", "conforme a cláusula 25"), "clausula-nova")
    return base(), "clausula-nova", [["entrou", "", "Cláusula 21. Da bicicleta"], ["numeracao", "21", "22"]]


@par("clausula-tirada")
def clausula_tirada():
    c = copy.deepcopy(CLAUSULAS)
    del c[10]
    t = trocar(trocar(contrato(c), "a multa da cláusula 17", "a multa da cláusula 16"), "conforme a cláusula 24", "conforme a cláusula 23")
    no_editor(t, "clausula-tirada", tamanho=11.5)
    return base(), "clausula-tirada", [["saiu", "Cláusula 11. Do jardim", ""], ["numeracao", "12", "11"]]


@par("mudou-de-lugar")
def mudou():
    t = contrato()
    i = next(i for i, p in enumerate(t) if p[1].startswith("19.2."))
    j = next(i for i, p in enumerate(t) if p[1].startswith("3.2."))
    # "Quem mudar de endereço…" sai do fim da 19 e vai para o fim da 3.
    p = t.pop(i)
    t.insert(j + 1, ("corpo", p[1].replace("19.2.", "3.3.")))
    no_editor(t, "mudou-de-lugar")
    return base(), "mudou-de-lugar", [["mudou-de-lugar", "Quem mudar de endereço avisará", "Quem mudar de endereço avisará"]]


@par("letra-e-margens")
def letra():
    no_editor(contrato(), "letra-e-margens", letra="Carlito", tamanho=10.5, margens=(2, 2, 2, 2.5), papel=(21.59, 27.94), passo=1.0, cabecalho="Contrato de locação nº 12/2026")
    return base(), "letra-e-margens", []


@par("outro-programa")
def outro():
    no_navegador(contrato(), "outro-programa")
    # Sem o cabeçalho, que o navegador não põe.
    no_editor(contrato(), "sem-cabecalho", cabecalho="")
    return "sem-cabecalho", "outro-programa", []


@par("gerador")
def gerador():
    no_gerador(contrato(), "gerador")
    return "outro-programa", "gerador", []


@par("salvo-de-novo")
def salvo():
    with pikepdf.open(em(base())) as p:
        p.remove_unreferenced_resources()
        p.save(em("salvo-de-novo"), object_stream_mode=pikepdf.ObjectStreamMode.disable, compress_streams=True, recompress_flate=True, linearize=True)
    return base(), "salvo-de-novo", []


@par("cabecalho")
def cabecalho():
    no_editor(contrato(), "cabecalho", cabecalho="Contrato de locação nº 21/2026", margens=(3, 2.5, 3, 2))
    return base(), "cabecalho", [["trocou", "12/2026", "21/2026"]]


PRECOS = [["Serviço", "Quando", "Quem paga", "Valor"], ["Pintura das paredes de dentro e de fora da casa", "Na saída", "LOCATÁRIO", "2.350,00"], ["Limpeza da caixa-d'água", "A cada seis meses", "LOCATÁRIO", "180,00"], ["Troca das telhas quebradas", "Quando precisar", "LOCADOR", "640,00"], ["Dedetização de todos os cômodos e do quintal", "Uma vez por ano", "LOCADOR", "320,00"], ["Revisão da parte elétrica", "A cada dois anos", "LOCADOR", "415,50"]]


def com_tabela(precos, jeito=None):
    t = contrato(CLAUSULAS[:6])
    i = len(t) - 2
    t[i:i] = [("clausula", "Tabela de serviços"), ("tabela", precos, *([jeito] if jeito else []))]
    return t


def precos_novos():
    p = copy.deepcopy(PRECOS)
    p[3][3] = "690,00"
    return p


@par("tabela")
def tabela():
    no_editor(com_tabela(PRECOS), "tabela-antiga", tamanho=11)
    no_editor(com_tabela(precos_novos()), "tabela-nova", letra="Liberation Sans", tamanho=10, margens=(2, 4, 2, 2))
    return "tabela-antiga", "tabela-nova", [["trocou", "640,00", "690,00"]]


@par("tabela-sem-linhas")
def tabela_sem_linhas():
    no_editor(com_tabela(PRECOS, "sem-linhas"), "tabela-solta-antiga", tamanho=11)
    no_navegador(com_tabela(precos_novos(), "sem-linhas"), "tabela-solta-nova", tamanho="10pt")
    return "tabela-solta-antiga", "tabela-solta-nova", [["saiu", "Contrato de locação nº 12/2026", ""], ["trocou", "640,00", "690,00"]]


@par("duas-colunas")
def colunas():
    no_editor(contrato(), "colunas-antigo", tamanho=9.5, colunas=2, margens=(1.8, 1.8, 2, 2))
    no_editor(trocar(contrato(), "até dois animais", "até três animais"), "colunas-novo", tamanho=10, colunas=2, margens=(2, 2, 2, 2), letra="Liberation Sans")
    return "colunas-antigo", "colunas-novo", [["trocou", "dois", "três"]]


NOTAS = [("por depósito na conta que o LOCADOR indicar por escrito.", "por depósito na conta que o LOCADOR indicar por escrito.{{O recibo do banco vale como prova do pagamento, mesmo sem assinatura.}}"), ("índice de preços ao consumidor", "índice de preços ao consumidor{{Na falta dele, vale a média dos doze meses anteriores.}}"), ("com fotos que mostra o estado", "com fotos{{São quarenta e duas fotos, numeradas e datadas.}} que mostra o estado"), ("nas mesmas condições.", "nas mesmas condições.{{A preferência vale por trinta dias, como diz o parágrafo seguinte.}}")]


def com_notas(mudar=lambda x: x):
    t = contrato()
    for de, para in NOTAS:
        t = trocar(t, de, mudar(para))
    return t


@par("nota-de-rodape")
def nota():
    no_editor(com_notas(), "nota-antiga")
    no_editor(com_notas(lambda x: x.replace("quarenta e duas fotos", "quarenta e três fotos")), "nota-nova", tamanho=11, margens=(3, 3, 2.5, 2.5))
    return "nota-antiga", "nota-nova", [["trocou", "duas", "três"]]


@par("figura")
def figura():
    def com(preco, largura):
        t = contrato(CLAUSULAS[:4])
        t.insert(5, ("figura", planta(preco), largura))
        return t

    no_editor(com("Área: 82 m²", 9), "figura-antiga")
    no_editor(com("Área: 72 m²", 11), "figura-nova", tamanho=11)
    no_editor(com("Área: 82 m²", 11), "figura-maior", tamanho=11)
    return "figura-antiga", "figura-nova", [["figura", "", ""]]


@par("figura-igual")
def figura_igual():
    return "figura-antiga", "figura-maior", []


@par("nada-em-comum")
def nada():
    receita = ["Lave o arroz até a água sair limpa e deixe escorrer por meia hora numa peneira.", "Doure a cebola picada em fogo baixo, junte o alho e mexa por um minuto, sem deixar queimar.", "Ponha o arroz na panela e refogue até os grãos ficarem soltos e brilhantes.", "Cubra com água fervente, dois dedos acima dos grãos, e tempere com sal.", "Quando a água secar, desligue, tampe e espere dez minutos antes de servir.", "Sirva com couve cortada bem fina, feijão, farofa e uma laranja em gomos."]
    no_editor(Texto([("titulo", "ARROZ SOLTINHO DE TODO DIA")] + [("corpo", f"{i}) {x}") for i, x in enumerate(receita, 1)]), "receita", cabecalho="Caderno de receitas")
    return base(), "receita", ["nada-em-comum"]


@par("escaneado")
def escaneado():
    curto = contrato(CLAUSULAS[:6])
    no_editor(curto, "curto-antigo")
    no_editor(trocar(curto, "trinta meses", "vinte meses"), "curto-novo")
    escanear("curto-novo", "curto-escaneado")
    return "curto-antigo", "curto-escaneado", [["trocou", "trinta", "vinte"]]


# ---- Os Words de prova da parte Word em PDF, com outra letra, outro tamanho e outras margens: o texto não muda ----
def outra_cara(word, antigo, novo):
    pasta = tempfile.mkdtemp()
    d = Document(os.path.join(AQUI, "..", "testes", "words", word + ".docx"))
    d.save(os.path.join(pasta, antigo + ".docx"))
    for s in d.sections:
        s.left_margin += Cm(1)
        s.bottom_margin += Cm(1.5)
    for parte in (d.element, d.styles.element):
        for t in parte.iter(qn("w:sz"), qn("w:szCs")):
            t.set(qn("w:val"), str(int(t.get(qn("w:val"))) + 2))
        for f in parte.iter(qn("w:rFonts")):
            for k in ("ascii", "hAnsi", "cs"):
                f.attrib.pop(qn(f"w:{k}Theme"), None)
                f.set(qn(f"w:{k}"), "Liberation Serif")
    d.save(os.path.join(pasta, novo + ".docx"))
    for n in (antigo, novo):
        subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", SAIDA, os.path.join(pasta, n + ".docx")], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return antigo, novo, []


@par("prova-em-colunas")
def prova():
    """Duas colunas separadas por um risco, com pouco texto em cada linha."""
    return outra_cara("prova", "prova-antiga", "prova-nova")


@par("datas-na-direita")
def datas():
    """As datas de um currículo, na ponta direita da linha. O segundo sai com uma folha vazia no fim."""
    return *outra_cara("curriculo", "datas-antigo", "datas-novo")[:2], [["em-branco", "", ""]]


@par("tabela-comprida")
def comprida():
    """Uma tabela de três páginas, que repete o cabeçalho e quebra uma linha no meio."""
    return outra_cara("relatorio", "comprida-antiga", "comprida-nova")


@par("empurrado")
def empurrado():
    """O mesmo programa, e um parágrafo a mais no começo. As páginas andam para baixo e o cabeçalho não, que cairia em cima da primeira linha
    delas, e as tabelas quebram em outra linha. As palavras são sorteadas: só importa onde caem."""
    vistas = "casa barco horta feira praia chuva café milho terra pedra vento rio ponte igreja escola mercado janela porta mesa livro carta moeda preço prazo valor multa vizinho avó bairro cidade queijo doce sal farinha lenha fogo verde claro grande novo cedo sempre pagar vender levar abrir medir plantar regar o a os as um uma de do da no em com para por que e se quando como mais pouco".split()
    corpo = ParagraphStyle("e", fontName="Helvetica", fontSize=10, leading=12, spaceBefore=6)

    def pe(tela, doc):
        tela.setFont("Helvetica", 9)
        tela.drawString(72, 805, "Caderno de lembranças da vila")
        tela.drawCentredString(297, 30, f"Página {doc.page}")

    def fazer(nome, comeco):
        sorte = random.Random(5)
        partes = [Paragraph(x, corpo) for x in comeco]
        for i in range(70):
            partes += [Paragraph(f"{i + 1}. " + " ".join(sorte.choice(vistas) for _ in range(sorte.randint(40, 110))).capitalize() + ".", corpo), Spacer(1, 4)]
            if i % 15 == 10:
                linhas = [[sorte.choice(vistas), f"{sorte.randint(1, 28):02}/{sorte.randint(1, 12):02}/2026", f"{sorte.randint(10, 9999)},00"] for _ in range(14)]
                partes += [Spacer(1, 8), Table(linhas, colWidths=[200, 100, 100], style=[("GRID", (0, 0), (-1, -1), 0.5, "black")])]
        d = BaseDocTemplate(em(nome), pagesize=A4, title="Caderno", invariant=1)
        d.addPageTemplates(PageTemplate(frames=[Frame(72, 72, A4[0] - 144, A4[1] - 144)], onPage=pe))
        d.build(partes)

    fazer("empurrado-antigo", [])
    fazer("empurrado-novo", ["Este parágrafo entrou na versão nova e empurra todas as páginas do caderno para baixo. " * 3])
    return "empurrado-antigo", "empurrado-novo", [["entrou", "", "Este parágrafo entrou"]]


@par("ficha-preenchida")
def ficha():
    """A ficha de testes/pdfs, com outras respostas. O número dela foi trocado por um programa que não refez o desenho do campo."""
    with pikepdf.open(os.path.join(AQUI, "..", "testes", "pdfs", "ficha.pdf")) as p:
        campos = {str(c.T): c for c in p.Root.AcroForm.Fields if "/T" in c}
        campos["numero"].V = pikepdf.String("0148/2026")
        campos["cidade"].V = pikepdf.String("Blumenau")
        campos["dias"].V, campos["dias"].I = pikepdf.String("Quarta"), pikepdf.Array([2])
        for c in ("cidade", "dias"):
            del campos[c]["/AP"]
        campos["usou.furadeira"].V = campos["usou.furadeira"].AS = pikepdf.Name("/Sim")
        p.save(em("ficha-mudada"), deterministic_id=True)
    return "../ficha", "ficha-mudada", [["trocou", "Itajaí", "Blumenau"], ["trocou", "☐", "☒"], ["entrou", "", "0148/2026"], ["trocou", "Terça", "Quarta"]]


if __name__ == "__main__":
    arquivo = os.path.join(SAIDA, "pares.json")
    prontos = json.load(open(arquivo)) if os.path.exists(arquivo) else {}
    pedidos = sys.argv[1:] or list(PARES)
    for nome in pedidos:
        antigo, novo, mudancas = PARES[nome]()
        prontos[nome] = {"antigo": antigo + ".pdf", "novo": novo + ".pdf", "mudancas": mudancas}
        print(nome)
    with open(arquivo, "w") as f:
        json.dump({n: prontos[n] for n in PARES if n in prontos}, f, ensure_ascii=False, indent=1)
        f.write("\n")
