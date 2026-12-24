"""Faz os PDFs de testes/pdfs/dia-a-dia: papéis como os que as pessoas têm, feitos pelos programas que elas usam (um editor
de texto, um navegador, um sistema de notas). Tudo inventado: nomes, números e endereços não são de ninguém.

Uso: python3 scripts/pdfs-do-dia-a-dia.py  (precisa de LibreOffice, playwright com Chrome, python-docx, pikepdf, reportlab, pypdfium2 e img2pdf)
Os PDFs prontos ficam guardados; só rode de novo para mudar algum.
"""
import io
import os
import subprocess
import tempfile

import img2pdf
import pikepdf
import pypdfium2 as pdfium
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH as AL, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "testes", "pdfs", "dia-a-dia")
os.makedirs(SAIDA, exist_ok=True)
em = lambda nome: os.path.join(SAIDA, nome)


# ---- Do editor de texto ----
def folha(letra, tamanho, margens=(3, 2, 3, 2)):
    d = Document()
    s = d.styles["Normal"]
    s.font.name, s.font.size = letra, Pt(tamanho)
    s.element.rPr.rFonts.set(qn("w:eastAsia"), letra)
    s.paragraph_format.space_after = Pt(0)
    k = d.sections[0]
    k.page_width, k.page_height = Cm(21), Cm(29.7)
    k.left_margin, k.right_margin, k.top_margin, k.bottom_margin = (Cm(m) for m in margens)
    return d


def par(d, texto="", alinha=None, negrito=False, antes=0, depois=0, recuo=None, tamanho=None, passo=None, esquerda=None):
    """O que vem entre ** sai em negrito."""
    p = d.add_paragraph()
    for i, parte in enumerate(texto.split("**")):
        if parte:
            r = p.add_run(parte)
            r.bold = negrito or i % 2 == 1
            if tamanho:
                r.font.size = Pt(tamanho)
    f = p.paragraph_format
    f.space_before, f.space_after = Pt(antes), Pt(depois)
    if alinha is not None:
        p.alignment = alinha
    if recuo is not None:
        f.first_line_indent = Cm(recuo)
    if esquerda is not None:
        f.left_indent = Cm(esquerda)
    if passo:
        f.line_spacing = passo
    return p


def campo(p, codigo):
    for tipo, texto in (("begin", None), (None, codigo), ("end", None)):
        r = p.add_run()
        if tipo:
            e = OxmlElement("w:fldChar")
            e.set(qn("w:fldCharType"), tipo)
        else:
            e = OxmlElement("w:instrText")
            e.text = texto
        r._r.append(e)


def fundo(celula, cor):
    e = OxmlElement("w:shd")
    e.set(qn("w:val"), "clear")
    e.set(qn("w:fill"), cor)
    celula._tc.get_or_add_tcPr().append(e)


def exportar(d, nome):
    with tempfile.TemporaryDirectory() as t:
        base = os.path.join(t, nome[:-4] + ".docx")
        d.save(base)
        filtro = 'pdf:writer_pdf_Export:{"UseTaggedPDF":{"type":"boolean","value":"false"}}'
        subprocess.run(["soffice", "--headless", "--convert-to", filtro, "--outdir", t, base], check=True, capture_output=True)
        with pikepdf.open(os.path.join(t, nome)) as p:
            p.save(em(nome))


def brasao():
    i = Image.new("RGB", (240, 240), "white")
    r = ImageDraw.Draw(i)
    r.polygon([(30, 20), (210, 20), (210, 140), (120, 225), (30, 140)], fill="#2f5d3a", outline="#1b3823")
    r.ellipse((75, 55, 165, 145), fill="#f1c232")
    b = io.BytesIO()
    i.save(b, "PNG")
    b.seek(0)
    return b


def oficio():
    d = folha("Liberation Serif", 12)
    c = d.sections[0].header.paragraphs[0]
    c.alignment = AL.CENTER
    c.add_run().add_picture(brasao(), width=Cm(1.9))
    for t, n in (("PREFEITURA MUNICIPAL DE SERRA CLARA", True), ("Secretaria de Obras e Jardins", False)):
        h = d.sections[0].header.add_paragraph()
        h.alignment = AL.CENTER
        r = h.add_run(t)
        r.bold, r.font.size = n, Pt(12)
    f = d.sections[0].footer.paragraphs[0]
    f.alignment = AL.CENTER
    f.add_run("Rua das Palmeiras, 100, Centro, Serra Clara\nTelefone: (00) 5555-0100  |  obras@serraclara.example").font.size = Pt(9)
    par(d, "Ofício nº 123/2026/SOJ", negrito=True, antes=14)
    par(d, "Serra Clara, 14 de abril de 2026.", AL.RIGHT, antes=12, depois=18)
    for t in ("À Senhora", "**MARINA TEIXEIRA**", "Diretora da Escola Municipal Ipê Amarelo", "Avenida dos Ipês, 45", "00000-000  Serra Clara"):
        par(d, t)
    par(d, "**Assunto: Poda das árvores do pátio e troca do portão.**", antes=18, depois=12)
    par(d, "Senhora Diretora,", recuo=2.5, depois=8)
    corpo = [
        "1.\tEm resposta ao pedido de 2 de março, informamos que a equipe de jardins fará a poda das cinco árvores do pátio na semana de 4 a 8 de maio, sempre depois das aulas, para que nenhum aluno esteja por perto.",
        "2.\tO portão da entrada lateral será trocado na mesma semana. O serviço leva dois dias, e durante esse tempo a entrada será feita só pela Avenida dos Ipês.",
        "3.\tPedimos que a escola:",
    ]
    for t in corpo:
        p = par(d, t, AL.JUSTIFY, depois=8, passo=1.15)
        p.paragraph_format.tab_stops.add_tab_stop(Cm(2.5))
    for t in ("a)\tavise as famílias sobre a mudança da entrada;", "b)\tretire os bancos que ficam embaixo das árvores; e", "c)\tindique uma pessoa para acompanhar a equipe."):
        p = par(d, t, AL.JUSTIFY, depois=4, esquerda=2.5)
        p.paragraph_format.tab_stops.add_tab_stop(Cm(3.5))
    p = par(d, "4.\tQualquer dúvida pode ser tratada com a servidora Lúcia Prado, no telefone (00) 5555-0102, das 8h às 17h.", AL.JUSTIFY, antes=4, depois=14, passo=1.15)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(2.5))
    par(d, "Atenciosamente,", recuo=2.5, depois=44)
    par(d, "**ANTÔNIO FERRAZ**", AL.CENTER)
    par(d, "Secretário de Obras e Jardins", AL.CENTER)
    exportar(d, "oficio.pdf")


CLAUSULAS = [
    ("DO IMÓVEL", ["**CLÁUSULA PRIMEIRA.** O LOCADOR aluga ao LOCATÁRIO o apartamento 32 da Rua do Lago, 210, em Serra Clara, com dois quartos, sala, cozinha, banheiro e uma vaga na garagem.", "**Parágrafo único.** O imóvel é entregue limpo e pintado, com as instalações de água, luz e gás funcionando, como descreve o laudo de vistoria que as partes assinam junto com este contrato."]),
    ("DO PRAZO", ["**CLÁUSULA SEGUNDA.** O prazo é de 30 (trinta) meses, de 1º de junho de 2026 a 30 de novembro de 2028, quando o LOCATÁRIO devolverá o imóvel nas mesmas condições em que o recebeu, sem precisar de aviso."]),
    ("DO ALUGUEL", ["**CLÁUSULA TERCEIRA.** O aluguel é de R$ 1.850,00 (mil oitocentos e cinquenta reais) por mês, pago até o dia 5 do mês seguinte, por transferência para a conta indicada pelo LOCADOR.", "**§ 1º** O valor muda uma vez por ano, pelo IPCA, ou pelo índice que o substituir.", "**§ 2º** O atraso no pagamento gera multa de 2% (dois por cento), mais juros de 1% (um por cento) ao mês, contados do dia do vencimento até o dia em que for pago."]),
    ("DAS DESPESAS", ["**CLÁUSULA QUARTA.** Além do aluguel, o LOCATÁRIO paga:", "a) a conta de luz e a de gás, desde o dia em que receber as chaves;", "b) as despesas comuns do condomínio, menos as de obras que aumentem o valor do prédio, que são do LOCADOR; e", "c) o IPTU, em parcelas, nas mesmas datas do carnê."]),
    ("DO USO", ["**CLÁUSULA QUINTA.** O imóvel serve só para moradia. O LOCATÁRIO não pode emprestar, sublocar nem mudar o uso dele sem que o LOCADOR concorde por escrito.", "**CLÁUSULA SEXTA.** Os consertos pequenos, do uso de todo dia, são do LOCATÁRIO. Os defeitos da estrutura, dos canos e da fiação são do LOCADOR, que tem 10 (dez) dias para começar o conserto depois de avisado."]),
    ("DA SAÍDA ANTES DO PRAZO", ["**CLÁUSULA SÉTIMA.** Se o LOCATÁRIO sair antes do fim, paga multa de três aluguéis, na proporção do tempo que faltar. Depois de 12 (doze) meses não há multa, desde que avise com 30 (trinta) dias de antecedência."]),
    ("DO FORO", ["**CLÁUSULA OITAVA.** As partes escolhem o foro de Serra Clara para resolver o que não se resolver por acordo."]),
]


def contrato():
    d = folha("Carlito", 11, (3, 2.5, 2.5, 2))
    f = d.sections[0].footer.paragraphs[0]
    f.alignment = AL.RIGHT
    f.add_run("Página ")
    campo(f, "PAGE")
    f.add_run(" de ")
    campo(f, "NUMPAGES")
    par(d, "CONTRATO DE ALUGUEL RESIDENCIAL", AL.CENTER, True, tamanho=14, depois=16)
    for t in ("**LOCADOR:** Rui Campos Leal, brasileiro, casado, comerciante, RG 00.000.000-0 e CPF 000.000.000-00, morador da Rua das Flores, 12, em Serra Clara.", "**LOCATÁRIO:** Joana Dias Melo, brasileira, solteira, professora, RG 11.111.111-1 e CPF 111.111.111-11, moradora da Rua do Campo, 88, em Serra Clara.", "As partes combinam o aluguel do imóvel descrito abaixo, com estas cláusulas:"):
        par(d, t, AL.JUSTIFY, depois=8, passo=1.3)
    for titulo, ps in CLAUSULAS:
        par(d, titulo, negrito=True, antes=10, depois=6).paragraph_format.keep_with_next = True
        for t in ps:
            item = t[1] == ")"
            par(d, t, AL.JUSTIFY, depois=4 if item else 8, passo=1.3, esquerda=1.25 if item else None, recuo=-0.6 if item else None)
    par(d, "E, por estarem de acordo, as partes assinam este contrato em duas vias iguais, com duas testemunhas.", AL.JUSTIFY, antes=8, depois=16, passo=1.3)
    par(d, "Serra Clara, ____ de ______________ de 2026.", depois=36)
    t = d.add_table(rows=2, cols=2)
    dados = [("Rui Campos Leal", "LOCADOR", "Joana Dias Melo", "LOCATÁRIO"), ("1ª testemunha", "CPF:", "2ª testemunha", "CPF:")]
    for i, (a, b, c, e) in enumerate(dados):
        for k, (x, y) in enumerate(((a, b), (c, e))):
            cel = t.cell(i, k)
            cel.paragraphs[0].add_run("_" * 32)
            cel.add_paragraph(x)
            q = cel.add_paragraph(y)
            q.paragraph_format.space_after = Pt(30)
    exportar(d, "contrato.pdf")


def apostila():
    d = folha("Carlito", 11, (2.5, 2.5, 2.5, 2))
    d.sections[0].different_first_page_header_footer = True
    h = d.sections[0].header.paragraphs[0]
    h.paragraph_format.tab_stops.add_tab_stop(Cm(16), WD_TAB_ALIGNMENT.RIGHT)
    r = h.add_run("Curso de Jardinagem\tMódulo 2")
    r.font.size = Pt(9)
    f = d.sections[0].footer.paragraphs[0]
    f.alignment = AL.CENTER
    campo(f, "PAGE")
    azul = RGBColor(0x1F, 0x4E, 0x79)
    for nome, tam in (("Heading 1", 18), ("Heading 2", 13)):
        s = d.styles[nome]
        s.font.name, s.font.size, s.font.color.rgb, s.font.bold = "Carlito", Pt(tam), azul, True
        s.element.rPr.rFonts.set(qn("w:asciiTheme"), "")
        del s.element.rPr.rFonts.attrib[qn("w:asciiTheme")]
        s.paragraph_format.space_before, s.paragraph_format.space_after = Pt(14), Pt(6)
    par(d, "Curso de Jardinagem", tamanho=11)
    d.add_heading("Módulo 2: A terra e o adubo", 1)
    par(d, "Neste módulo você vai aprender a reconhecer os tipos de terra, a misturar um bom substrato e a escolher o adubo certo para cada fase da planta. No fim há exercícios para fazer em casa.", AL.JUSTIFY, depois=8, passo=1.15)
    d.add_heading("2.1 Os tipos de terra", 2)
    par(d, "A terra é feita de areia, silte e argila. O que muda de um lugar para outro é a proporção entre os três, e é ela que diz se a água fica ou vai embora.", AL.JUSTIFY, depois=6, passo=1.15)
    for t in ("**Arenosa:** seca depressa e segura pouco adubo.", "**Argilosa:** segura a água, mas endurece quando seca.", "**Siltosa:** macia, boa para a maioria das hortas, embora forme uma crosta na superfície quando chove muito forte logo depois do plantio."):
        p = d.add_paragraph(style="List Bullet")
        for i, x in enumerate(t.split("**")):
            p.add_run(x).bold = i % 2 == 1
    par(d, "Tabela 1. O que fazer com cada terra", negrito=True, antes=12, depois=4, tamanho=10)
    linhas = [("Terra", "Como reconhecer", "O que misturar", ""), ("", "", "Antes do plantio", "Durante o ano"), ("Arenosa", "Não forma bolinha na mão", "Húmus e argila", "Cobertura de folhas"), ("Argilosa", "Forma uma bolinha lisa, que não quebra quando se aperta", "Areia grossa e composto", "Composto a cada três meses"), ("Siltosa", "Forma uma bolinha que se desmancha", "Composto", "Cobertura de palha")]
    t = d.add_table(rows=len(linhas), cols=4)
    t.style, t.alignment = "Table Grid", WD_TABLE_ALIGNMENT.CENTER
    for i, l in enumerate(linhas):
        for k, x in enumerate(l):
            c = t.cell(i, k)
            c.text = x
            for r in c.paragraphs[0].runs:
                r.font.size, r.bold = Pt(10), i < 2
            if i < 2:
                fundo(c, "D9E2F3")
    t.cell(0, 2).merge(t.cell(0, 3))
    t.cell(0, 0).merge(t.cell(1, 0))
    t.cell(0, 1).merge(t.cell(1, 1))
    d.add_heading("2.2 O adubo", 2)
    for x in ("O adubo repõe o que a planta tira da terra. Os três principais são o nitrogênio (N), o fósforo (P) e o potássio (K), e é por isso que as embalagens trazem três números, como 10-10-10.", "O nitrogênio faz crescer as folhas; o fósforo cuida das raízes e das flores; o potássio deixa a planta mais forte contra pragas e frio. Adubo demais queima as raízes: siga sempre a medida da embalagem."):
        par(d, x, AL.JUSTIFY, depois=6, passo=1.15)
    q = d.add_table(rows=1, cols=1)
    q.style = "Table Grid"
    fundo(q.cell(0, 0), "FFF2CC")
    q.cell(0, 0).paragraphs[0].add_run("Atenção").bold = True
    q.cell(0, 0).add_paragraph("Nunca adube a planta com a terra seca. Regue antes, espere uma hora e só então ponha o adubo, longe do caule.")
    d.add_heading("2.3 A conta do substrato", 2)
    par(d, "Para saber quanto substrato comprar, multiplique as medidas do vaso em centímetros e divida por mil. O resultado sai em litros:", AL.JUSTIFY, depois=6, passo=1.15)
    par(d, "20 × 20 × 25 ÷ 1.000 = 10 litros", AL.CENTER, depois=8)
    d.add_heading("Exercícios", 2)
    perguntas = [("Qual destas terras seca mais depressa?", ("Argilosa", "Arenosa", "Siltosa", "Todas secam igual")), ("Uma embalagem 4-14-8 tem mais de qual nutriente?", ("Nitrogênio", "Fósforo", "Potássio", "Não dá para saber"))]
    for n, (x, ops) in enumerate(perguntas, 1):
        par(d, f"{n}. {x}", antes=6, depois=3)
        for letra, o in zip("abcd", ops):
            par(d, f"({letra}) {o}", esquerda=1)
    par(d, "3. Quantos litros de substrato cabem num vaso de 30 × 30 × 40 cm?", antes=6, depois=3)
    par(d, "Resposta: ________________________________________")
    exportar(d, "apostila.pdf")


# ---- Do navegador ----
CURRICULO = """<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Currículo</title><style>@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font:10pt/1.45 Carlito,sans-serif;color:#333}.f{display:grid;grid-template-columns:68mm 1fr;height:297mm}.l{background:#23395b;color:#fff;padding:14mm 9mm}.l h2{font-size:11pt;letter-spacing:.08em;text-transform:uppercase;border-bottom:1px solid #8fa6c8;padding-bottom:1.5mm;margin:8mm 0 3mm}.l p{margin:0 0 1.5mm}.foto{width:34mm;height:34mm;border-radius:50%;background:#8fa6c8;margin:0 auto 6mm;overflow:hidden}.b{height:1.6mm;background:#4d6488;margin:1mm 0 3mm}.b i{display:block;height:100%;background:#f1c232}.d{padding:14mm 12mm}h1{font-size:25pt;line-height:1.1;margin:0;color:#23395b}.c{font-size:13pt;color:#777;margin:1mm 0 7mm}.d h2{font-size:13pt;color:#23395b;margin:6mm 0 2.5mm;border-bottom:1.5px solid #23395b}.e{margin:0 0 4mm}.e b{font-size:11pt}.q{float:right;color:#777}ul{margin:1mm 0 0;padding-left:5mm}</style>
<div class="f"><div class="l"><div class="foto"><svg viewBox="0 0 100 100"><circle cx="50" cy="40" r="18" fill="#fff"/><ellipse cx="50" cy="92" rx="34" ry="30" fill="#fff"/></svg></div><h2>Contato</h2><p>(00) 5555-0199</p><p>bia.nunes@exemplo.example</p><p>Serra Clara</p><h2>Habilidades</h2>""" + "".join(f'<p>{n}</p><div class="b"><i style="width:{v}%"></i></div>' for n, v in (("Atendimento", 95), ("Planilhas", 80), ("Organização de estoque", 85), ("Inglês", 55))) + """<h2>Cursos</h2><p>Primeiros socorros, 2024</p><p>Excel intermediário, 2023</p></div><div class="d"><h1>Beatriz Nunes</h1><div class="c">Supervisora de loja</div><h2>Resumo</h2><p>Dez anos de comércio, os quatro últimos à frente de uma equipe de oito pessoas. Gosto de arrumar processos: na última loja, a conferência do estoque passou de três dias para um.</p><h2>Experiência</h2>
<div class="e"><span class="q">2022 a 2026</span><b>Supervisora</b><br>Mercado Bom Dia, Serra Clara<ul><li>Escala, treinamento e avaliação de oito pessoas.</li><li>Conferência semanal do estoque, com 2.400 itens.</li><li>Atendimento das reclamações e trocas mais difíceis, com retorno em até um dia para o cliente.</li></ul></div><div class="e"><span class="q">2018 a 2022</span><b>Caixa e fiscal de caixa</b><br>Mercado Bom Dia, Serra Clara<ul><li>Fechamento diário de seis caixas.</li><li>Treinamento dos novos.</li></ul></div><div class="e"><span class="q">2016 a 2018</span><b>Vendedora</b><br>Papelaria Aquarela, Vale Verde<ul><li>Balcão, encomendas e vitrine.</li></ul></div><h2>Formação</h2><div class="e"><span class="q">2015</span><b>Técnico em Administração</b><br>Escola Técnica de Serra Clara</div></div></div></html>"""

FOLHETO = """<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Feira de mudas</title><style>@page{size:A4 landscape;margin:0}*{box-sizing:border-box}body{margin:0;font:11pt/1.45 Carlito,sans-serif;color:#2b2b2b}.f{display:grid;grid-template-columns:1fr 1fr 1fr;height:210mm;break-after:page}.f:last-child{break-after:auto}.p{padding:12mm 10mm}.v{background:#2f6b3c;color:#fff}.a{background:#f6e7b8}h1{font-size:34pt;line-height:1;margin:24mm 0 6mm}h2{font-size:17pt;margin:0 0 4mm;color:#2f6b3c}.v h2{color:#f6d25a}p{margin:0 0 3mm}.g{font-size:15pt}table{border-collapse:collapse;width:100%}td{padding:1.5mm 0;border-bottom:1px solid #2f6b3c}td:last-child{text-align:right;font-weight:700}.m{margin-top:8mm;padding:4mm;border:2px solid #2f6b3c;border-radius:3mm}</style>
<div class="f"><div class="p a"><h2>Como chegar</h2><p>A praça fica a duas quadras da rodoviária. Os ônibus 12 e 40 param em frente.</p><p>Há vagas para bicicleta perto do coreto.</p><svg viewBox="0 0 200 130" width="100%"><rect width="200" height="130" fill="#e4d49a"/><path d="M0 40H200M60 0V130M140 0V130" stroke="#fff" stroke-width="10"/><rect x="72" y="52" width="56" height="50" fill="#7fb069"/><text x="100" y="80" font-size="11" text-anchor="middle">Praça</text><text x="30" y="30" font-size="9" text-anchor="middle">Rodoviária</text></svg><div class="m"><b>Se chover</b><br>A feira muda para o ginásio da escola, no mesmo horário.</div></div><div class="p"><h2>Quem faz</h2><p>A feira é organizada pelos moradores do bairro, com o apoio da Escola Ipê Amarelo.</p><p>Quer ajudar? Precisamos de gente para montar as barracas na sexta e para cuidar da troca de sementes.</p><p><b>Fale com a gente</b><br>(00) 5555-0144<br>feira@exemplo.example</p></div><div class="p v"><h1>Feira de mudas</h1><p class="g">Sábado, 9 de maio<br>das 8h às 14h</p><p class="g">Praça do Coreto<br>Serra Clara</p><p>Entrada livre</p></div></div>
<div class="f"><div class="p"><h2>Para comprar</h2><table><tr><td>Temperos<td>R$ 5,00<tr><td>Hortaliças<td>R$ 3,00<tr><td>Suculentas<td>R$ 8,00<tr><td>Frutíferas<td>R$ 25,00<tr><td>Saco de composto<td>R$ 12,00</table><p style="margin-top:5mm">Leve uma caixa ou sacola firme: as mudas viajam melhor em pé.</p></div><div class="p a"><h2>Oficinas</h2><p><b>9h: Horta na janela</b><br>O que plantar quando só há um parapeito.</p><p><b>10h30: Compostagem</b><br>Como fazer adubo com as cascas da cozinha, sem cheiro.</p><p><b>13h: Poda sem medo</b><br>Traga uma tesoura e a sua planta.</p></div><div class="p"><h2>Troca de sementes</h2><p>Traga as que sobraram, num envelope com o nome e o ano. Cada envelope vale outro, de quem quiser trocar.</p><ul><li>Só sementes secas</li><li>Até dez envelopes por pessoa</li><li>As crianças têm uma mesa só para elas</li></ul></div></div></html>"""


def do_navegador():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
        for nome, html in (("curriculo.pdf", CURRICULO), ("folheto.pdf", FOLHETO)):
            pg = b.new_page()
            pg.set_content(html)
            pg.pdf(path=em(nome), prefer_css_page_size=True, print_background=True, tagged=False)
        b.close()


# ---- Do sistema de notas ----
def nota_fiscal():
    c = canvas.Canvas(em("nota-fiscal.pdf"), pagesize=A4, invariant=1, pageCompression=1)
    alto = A4[1]
    y = [alto - 24]
    X, L = 20, A4[0] - 40

    def caixa(x, l, a, rotulo, valor="", alinha="e", negrito=False, corpo=8):
        c.setLineWidth(0.5)
        c.rect(x, y[0] - a, l, a)
        c.setFont("Helvetica", 5.2)
        c.drawString(x + 2, y[0] - 6.4, rotulo)
        c.setFont("Helvetica-Bold" if negrito else "Helvetica", corpo)
        if alinha == "d":
            c.drawRightString(x + l - 3, y[0] - a + 4, valor)
        elif alinha == "c":
            c.drawCentredString(x + l / 2, y[0] - a + 4, valor)
        else:
            c.drawString(x + 2, y[0] - a + 4, valor)

    def fileira(a, *celulas):
        x = X
        for l, *resto in celulas:
            caixa(x, l * L, a, *resto)
            x += l * L
        y[0] -= a

    def titulo(t):
        y[0] -= 9
        c.setFont("Helvetica-Bold", 6.5)
        c.drawString(X, y[0] + 1.5, t)

    # O alto: quem vende, o quadro do documento e o código de barras.
    a = 92
    c.setLineWidth(0.5)
    c.rect(X, y[0] - a, L * 0.42, a)
    c.rect(X + L * 0.42, y[0] - a, L * 0.16, a)
    c.rect(X + L * 0.58, y[0] - a, L * 0.42, a)
    m = X + L * 0.21
    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(m, y[0] - 26, "Viveiro Boa Terra Ltda")
    c.setFont("Helvetica", 7.5)
    for i, t in enumerate(("Estrada do Vale, km 4, Zona Rural", "Serra Clara  CEP 00000-000", "Fone: (00) 5555-0170")):
        c.drawCentredString(m, y[0] - 42 - i * 10, t)
    m = X + L * 0.5
    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(m, y[0] - 14, "DANFE")
    c.setFont("Helvetica", 6)
    for i, t in enumerate(("Documento Auxiliar da", "Nota Fiscal Eletrônica")):
        c.drawCentredString(m, y[0] - 23 - i * 7, t)
    c.setFont("Helvetica", 7)
    c.drawString(X + L * 0.44, y[0] - 44, "0 - ENTRADA")
    c.drawString(X + L * 0.44, y[0] - 53, "1 - SAÍDA")
    c.rect(X + L * 0.545, y[0] - 54, 12, 14)
    c.drawCentredString(X + L * 0.545 + 6, y[0] - 50, "1")
    c.setFont("Helvetica-Bold", 8)
    for i, t in enumerate(("Nº 000.012.345", "SÉRIE 001", "FOLHA 1/1")):
        c.drawCentredString(m, y[0] - 66 - i * 9, t)
    x0 = X + L * 0.6
    for i in range(110):
        g = 0.5 + ((i * 7919) % 5) * 0.28
        c.rect(x0 + i * 1.92, y[0] - 40, g, 34, stroke=0, fill=1)
    c.line(X + L * 0.58, y[0] - 46, X + L, y[0] - 46)
    c.setFont("Helvetica", 5.2)
    c.drawString(X + L * 0.58 + 2, y[0] - 52, "CHAVE DE ACESSO")
    c.setFont("Helvetica-Bold", 7)
    c.drawCentredString(X + L * 0.79, y[0] - 62, "0000 0000 0000 0000 0000 0000 0000 0000 0000 0000 0000")
    c.line(X + L * 0.58, y[0] - 67, X + L, y[0] - 67)
    c.setFont("Helvetica", 7)
    c.drawCentredString(X + L * 0.79, y[0] - 76, "Consulta de autenticidade no portal nacional da NF-e")
    c.drawCentredString(X + L * 0.79, y[0] - 85, "www.nfe.example/portal")
    y[0] -= a
    fileira(19, (0.58, "NATUREZA DA OPERAÇÃO", "Venda de mercadoria"), (0.42, "PROTOCOLO DE AUTORIZAÇÃO DE USO", "000000000000000 09/05/2026 08:41", "c"))
    fileira(19, (0.34, "INSCRIÇÃO ESTADUAL", "000.000.000.000"), (0.33, "INSC. ESTADUAL DO SUBST. TRIB.", ""), (0.33, "CNPJ", "00.000.000/0001-00"))
    titulo("DESTINATÁRIO / REMETENTE")
    fileira(19, (0.6, "NOME / RAZÃO SOCIAL", "Condomínio Jardim das Acácias"), (0.24, "CNPJ / CPF", "11.111.111/0001-11"), (0.16, "DATA DA EMISSÃO", "09/05/2026", "c"))
    fileira(19, (0.45, "ENDEREÇO", "Rua das Acácias, 300"), (0.25, "BAIRRO / DISTRITO", "Centro"), (0.14, "CEP", "00000-000"), (0.16, "DATA DA SAÍDA", "09/05/2026", "c"))
    fileira(19, (0.45, "MUNICÍPIO", "Serra Clara"), (0.2, "FONE / FAX", "(00) 5555-0133"), (0.05, "UF", "XX"), (0.3, "HORA DA SAÍDA", "09:15", "c"))
    titulo("CÁLCULO DO IMPOSTO")
    fileira(19, *((0.2, r, v, "d") for r, v in (("BASE DE CÁLCULO DO ICMS", "0,00"), ("VALOR DO ICMS", "0,00"), ("BASE DE CÁLC. ICMS SUBST.", "0,00"), ("VALOR DO ICMS SUBST.", "0,00"), ("VALOR TOTAL DOS PRODUTOS", "1.284,50"))))
    fileira(19, *((l, r, v, "d", n) for l, r, v, n in ((0.16, "VALOR DO FRETE", "60,00", False), (0.16, "VALOR DO SEGURO", "0,00", False), (0.16, "DESCONTO", "44,50", False), (0.16, "OUTRAS DESPESAS", "0,00", False), (0.16, "VALOR DO IPI", "0,00", False), (0.2, "VALOR TOTAL DA NOTA", "1.300,00", True))))
    titulo("DADOS DOS PRODUTOS / SERVIÇOS")
    cols = [("CÓDIGO", 0.08, "c"), ("DESCRIÇÃO DO PRODUTO / SERVIÇO", 0.38, "e"), ("NCM/SH", 0.09, "c"), ("CFOP", 0.06, "c"), ("UN", 0.05, "c"), ("QTD", 0.08, "d"), ("V. UNIT.", 0.09, "d"), ("V. TOTAL", 0.09, "d"), ("ALÍQ.", 0.08, "d")]
    itens = [("0101", "Muda de ipê-amarelo, 1,20 m", "06022000", "5102", "UN", "6,00", "85,00", "510,00", "0,00"), ("0114", "Muda de lavanda, vaso 15", "06029090", "5102", "UN", "20,00", "9,90", "198,00", "0,00"), ("0230", "Grama em placa, tapete com rolo de 0,40 x 1,25 m,", "06029090", "5102", "M2", "45,00", "8,50", "382,50", "0,00"), ("", "entregue no local", "", "", "", "", "", "", ""), ("0305", "Composto orgânico, saco de 20 kg", "31010000", "5102", "SC", "10,00", "19,40", "194,00", "0,00")]
    x = X
    c.setFont("Helvetica-Bold", 5.6)
    for r, l, _ in cols:
        c.rect(x, y[0] - 12, l * L, 12)
        c.drawCentredString(x + l * L / 2, y[0] - 8, r)
        x += l * L
    y[0] -= 12
    fim = 190
    x = X
    for _, l, _ in cols:
        c.rect(x, y[0] - fim, l * L, fim)
        x += l * L
    c.setFont("Helvetica", 7)
    for i, item in enumerate(itens):
        x = X
        for (_, l, al), v in zip(cols, item):
            yy = y[0] - 10 - i * 11
            {"c": lambda: c.drawCentredString(x + l * L / 2, yy, v), "d": lambda: c.drawRightString(x + l * L - 3, yy, v), "e": lambda: c.drawString(x + 2, yy, v)}[al]()
            x += l * L
    y[0] -= fim
    titulo("DADOS ADICIONAIS")
    c.rect(X, y[0] - 70, L * 0.64, 70)
    c.rect(X + L * 0.64, y[0] - 70, L * 0.36, 70)
    c.setFont("Helvetica", 5.2)
    c.drawString(X + 2, y[0] - 6.4, "INFORMAÇÕES COMPLEMENTARES")
    c.drawString(X + L * 0.64 + 2, y[0] - 6.4, "RESERVADO AO FISCO")
    c.setFont("Helvetica", 7)
    for i, t in enumerate(("Entrega combinada para sábado, até as 11h, na portaria da Rua das Acácias.", "Empresa optante pelo Simples Nacional. Não gera crédito de ICMS.", "Pedido 4471. Pagamento em duas vezes: 09/05/2026 e 08/06/2026.")):
        c.drawString(X + 2, y[0] - 16 - i * 9, t)
    c.setTitle("Nota fiscal 12345")
    c.save()


def misturado():
    """Um contrato em que a segunda página foi escaneada, com uma folha em branco no fim."""
    with pikepdf.open(em("contrato.pdf")) as d, pikepdf.new() as novo:
        novo.pages.append(d.pages[0])
        img = pdfium.PdfDocument(em("contrato.pdf"))[1].render(scale=200 / 72).to_pil().convert("L")
        b = io.BytesIO()
        img.point(lambda v: 20 + int(v * 0.85)).save(b, "JPEG", quality=55, dpi=(200, 200))
        with pikepdf.open(io.BytesIO(img2pdf.convert(b.getvalue()))) as foto:
            novo.pages.append(foto.pages[0])
        novo.add_blank_page(page_size=(595.3, 841.9))
        novo.save(em("misturado.pdf"))


oficio()
contrato()
apostila()
do_navegador()
nota_fiscal()
misturado()
print(*(f"{n}: {os.path.getsize(em(n)) // 1024} KB" for n in sorted(os.listdir(SAIDA))), sep="\n")
