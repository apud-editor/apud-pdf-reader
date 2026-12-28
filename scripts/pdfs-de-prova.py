"""Faz os PDFs de prova de testes/pdfs. Tudo inventado: nenhum documento de pessoa de verdade entra no repositório.

Uso: python3 scripts/pdfs-de-prova.py  (precisa de playwright com Chrome, pikepdf, pypdfium2, img2pdf e reportlab)
Os PDFs prontos ficam guardados; só rode de novo para mudar algum.
"""
import io
import os

import img2pdf
import pikepdf
import pypdfium2 as pdfium
from pikepdf import Array, Dictionary, Name, String
from playwright.sync_api import sync_playwright
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "testes", "pdfs")
os.makedirs(SAIDA, exist_ok=True)
em = lambda nome: os.path.join(SAIDA, nome)

VASO = """<svg viewBox="0 0 480 270" width="480" role="img" aria-label="Corte de um vaso"><path d="M96 40H304L282 238H118Z" fill="none" stroke="#262626" stroke-width="2"/><path d="M100 72H300L287 180H113Z" fill="#a9825f"/><path d="M113 180H287L286 189H114Z" fill="#e9e2d2"/><path d="M114 189H286L281 237H119Z" fill="#c9774f"/><path d="M200 74V22" stroke="#4f7d46" stroke-width="3"/><path d="M200 48C182 46 172 34 170 20C188 22 198 32 200 48Z" fill="#6fa463"/><g font-family="Arial" font-size="14"><text x="344" y="61">Dois dedos livres</text><text x="344" y="131">Substrato</text><text x="344" y="190">Manta</text><text x="344" y="221">Drenagem</text></g></svg>"""
LINHAS = [("Alface", "20 cm", "4 horas"), ("Rúcula", "15 cm", "4 horas"), ("Hortelã", "20 cm", "3 horas"), ("Manjericão", "20 cm", "6 horas"), ("Pimenta", "25 cm", "6 horas"), ("Tomate-cereja", "35 cm", "6 horas")]
TABELA = "<table><caption>Tabela 1. O vaso e o sol de cada planta</caption><thead><tr><th>Planta<th>Fundura do vaso<th>Sol por dia</thead><tbody>" + "".join(f"<tr><th>{a}<td>{b}<td>{c}" for a, b, c in LINHAS) + "</tbody></table>"
HORTA = f"""<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Horta em vasos</title><style>
@page{{size:A4;margin:0}}body{{margin:0;font:13.5pt/1.6 Georgia,serif;color:#262626}}section{{height:297mm;box-sizing:border-box;padding:24mm 25mm;break-after:page;overflow:hidden}}section:last-child{{break-after:auto}}
h1,h2,table,figcaption{{font-family:Arial,sans-serif}}h1{{font-size:24pt;margin:0 0 7mm}}h2{{font-size:13.5pt;margin:8mm 0 3mm}}p{{margin:0 0 4mm}}a{{color:inherit}}table{{width:100%;border-collapse:collapse;font-size:10.5pt;margin:6mm 0}}caption{{text-align:left;margin-bottom:2mm}}th,td{{text-align:left;border-bottom:1px solid #bbb;padding:2mm 3mm 2mm 0;font-weight:400}}thead th{{font-weight:700;border-color:#262626}}figure{{margin:7mm 0}}figcaption{{font-size:10pt}}.capa{{background:#dfe8d3;padding-top:150mm}}.capa h1{{font-size:44pt;line-height:1}}
</style><section class="capa"><h1>Horta em vasos</h1><p>Um guia para quem mora em apartamento</p></section>
<section><h1>Antes de plantar</h1><p>Uma horta em casa começa pela luz, e não pela planta. Antes de comprar mudas, observe a janela ou a varanda por um dia inteiro e anote a que horas o sol entra e a que horas ele sai.</p><p>Hortaliças de folha, como a alface e a rúcula, vão bem com umas quatro horas de sol direto. As que dão fruto, como o tomate e a pimenta, pedem seis ou mais.</p><h2>O vento também conta</h2><p>Em andares altos, o vento seca a terra mais depressa e quebra os galhos novos. Encoste os vasos na parede e agrupe as plantas: juntas, elas perdem menos água.</p><h2>O que cabe no seu espaço</h2><p>A <a href="#tab1">Tabela 1</a> mostra o vaso que cada planta pede. Escolha primeiro o lugar, depois o vaso e só então a muda.</p></section>
<section><h1>O vaso</h1><p>Quase todo vaso serve, desde que tenha furos no fundo. Sem eles, a água se acumula e as raízes apodrecem.</p><p>No fundo vai a drenagem, com argila expandida ou brita. Por cima dela, uma manta impede que a terra escorra.</p><figure id="fig1">{VASO}<figcaption>Figura 1. As camadas do vaso</figcaption></figure><p>Os dois dedos livres seguram a água da rega.</p></section>
<section><h1>O que plantar</h1><p>Comece com três ou quatro plantas.</p><div id="tab1">{TABELA}</div><p>As medidas são o mínimo. Num vaso maior, a terra demora mais para secar.</p></section>
<section><h1>A rega</h1><p>É mais comum matar uma planta de vaso por excesso de água do que por falta. Enfie o dedo na terra: se os dois primeiros centímetros estiverem secos, é hora de regar.</p><p>Se a água demorar a sair, a drenagem pode estar entupida. Confira as camadas na <a href="#fig1">Figura 1</a>.</p><h2>A melhor hora</h2><p>Regue de manhã cedo. À noite, a umidade parada favorece os fungos.</p><h2>Nas férias</h2><p>Junte os vasos na sombra e regue bem antes de sair. Há mais dicas em <a href="https://example.com/horta">example.com/horta</a>.</p></section>
<section><h1>Quando algo dá errado</h1><p>Folhas amarelas embaixo costumam ser água demais.</p><p>Caules compridos e tortos são falta de luz. Mude o vaso de lugar e gire um pouco a cada semana.</p><ol><li>Olhe embaixo das folhas.</li><li>Lave com água.</li><li>Se voltarem, use sabão neutro.</li></ol></section></html>"""
COLUNAS = """<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Boletim do prédio</title><style>@page{size:A4;margin:18mm}body{font:10.5pt/1.45 Georgia,serif}h1{font:700 22pt Arial}div{columns:2;column-gap:8mm}p{margin:0 0 3mm;text-align:justify;hyphens:auto}table{width:100%;border-collapse:collapse;font:9.5pt Arial;margin:4mm 0}td,th{border:1px solid #555;padding:1.5mm 2mm;text-align:left}</style><h1>Boletim do prédio</h1><div>""" + "".join(f"<p>{i + 1}. A reunião do mês tratou do jardim, da garagem e do elevador. O síndico apresentou as contas, e os moradores pediram que a manutenção seja feita pela manhã, para não atrapalhar quem trabalha em casa à tarde.</p>" for i in range(14)) + "</div><table><tr><th>Mês<th>Água<th>Luz<th>Jardim</tr><tr><td>Outubro<td>R$ 812,40<td>R$ 1.204,00<td>R$ 350,00</tr><tr><td>Novembro<td>R$ 798,10<td>R$ 1.180,55<td>R$ 350,00</tr></table></html>"


def do_chrome():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
        for nome, html in (("horta.pdf", HORTA), ("colunas.pdf", COLUNAS)):
            pg = b.new_page()
            pg.set_content(html)
            pg.pdf(path=em(nome), prefer_css_page_size=True, print_background=True, tagged=True, outline=True)
        b.close()


def escaneado():
    folhas = []
    doc = pdfium.PdfDocument(em("horta.pdf"))
    for n in (1, 4):
        img = doc[n].render(scale=200 / 72).to_pil().convert("L").rotate(0.7, fillcolor=238)
        b = io.BytesIO()
        img.point(lambda v: 18 + int(v * 0.86)).save(b, "JPEG", quality=62, dpi=(200, 200))
        folhas.append(b.getvalue())
    open(em("escaneado.pdf"), "wb").write(img2pdf.convert(folhas))


def com_senha():
    with pikepdf.open(em("horta.pdf")) as d:
        d.save(em("senha.pdf"), encryption=pikepdf.Encryption(user="vaso", owner="dono", R=6))
    with pikepdf.open(em("horta.pdf")) as d:
        d.save(em("nao-aceita-mudancas.pdf"), encryption=pikepdf.Encryption(user="", owner="dono", R=6, allow=pikepdf.Permissions(modify_annotation=False, modify_other=False, modify_form=False, modify_assembly=False)))


def anotado_por_outro():
    """Anotações com cara de feitas em outro programa: cor fora das seis, nota, tinta e grifo comentado."""
    with pikepdf.open(em("horta.pdf")) as d:
        def poe(n, **campos):
            pg = d.pages[n]
            if "/Annots" not in pg:
                pg.Annots = d.make_indirect(Array([]))
            pg.Annots.append(d.make_indirect(Dictionary(Type=Name.Annot, P=pg.obj, F=4, T=String("Outra pessoa"), M=String("D:20261101120000Z"), **campos)))
        poe(1, Subtype=Name.Highlight, Rect=Array([71, 660, 400, 680]), QuadPoints=Array([71, 680, 400, 680, 71, 660, 400, 660]), C=Array([1, 1, 0]), Contents=String("Feito em outro programa: ação, é, ç"))
        poe(1, Subtype=Name.Underline, Rect=Array([71, 600, 300, 616]), QuadPoints=Array([71, 616, 300, 616, 71, 600, 300, 600]), C=Array([1, 0, 0]))
        poe(2, Subtype=Name.Text, Rect=Array([500, 700, 520, 720]), Contents=String("Uma nota solta"), Name=Name.Comment, C=Array([1, 0.8, 0]))
        poe(2, Subtype=Name.Ink, Rect=Array([90, 200, 300, 260]), InkList=Array([Array([90, 200, 150, 260, 220, 205, 300, 255])]), C=Array([0, 0, 1]), BS=Dictionary(W=2))
        d.save(em("anotado-em-outro.pdf"))


def respostas():
    """Conversas nos comentários, como o Acrobat as grava, e os casos tortos: quem responde a quem não se vê, a um grupo, ou em volta."""
    ESCONDIDA, DO_ACROBAT = 2, 28
    with pikepdf.open(em("horta.pdf")) as d:
        vez = iter(range(1, 99))

        def poe(n, dia, subtipo, lugar, texto="", quem="", **campos):
            """`dia` de dezembro de 2026. Devolve a anotação, para outra responder a ela."""
            pg = d.pages[n]
            if "/Annots" not in pg:
                pg.Annots = d.make_indirect(Array([]))
            x1, y1, x2, y2 = lugar
            a = Dictionary(Type=Name.Annot, Subtype=subtipo, P=pg.obj, Rect=Array(lugar), F=4, NM=String(f"0f3c2a10-0000-4000-8000-{next(vez):012d}"), M=String(f"D:202612{dia:02d}100000Z"), CreationDate=String(f"D:202612{dia:02d}100000Z"))
            if subtipo == Name.Highlight:
                a.QuadPoints, a.C = Array([x1, y2, x2, y2, x1, y1, x2, y1]), Array([1, 0.82, 0])
            if texto:
                a.Contents = String(texto)
            if quem:
                a.T = String(quem)
            for chave, valor in campos.items():
                a[f"/{chave}"] = valor
            a = d.make_indirect(a)
            pg.Annots.append(a)
            return a

        def responde(n, dia, a, texto, quem=""):
            """Com tudo o que o Acrobat põe: a janelinha, o texto com estilo, "Nota" no assunto, e sem /RT."""
            rico = f'<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="Acrobat:25.1.0" xfa:spec="2.0.2"><p dir="ltr"><span dir="ltr" style="font-size:10.0pt;text-align:left;color:#000000;font-weight:normal;font-style:normal">{texto}</span></p></body>'
            r = poe(n, dia, Name.Text, [24, 800, 48, 824], texto, quem, F=DO_ACROBAT, IRT=a, RC=String(rico), Subj=String("Nota"), Name=Name.Comment, C=Array([1, 0.82, 0]))
            r.Popup = d.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Popup, Rect=Array([595, 700, 799, 814]), F=DO_ACROBAT, Parent=r, Open=False))
            d.pages[n].Annots.append(r.Popup)
            return r

        # Um comentário com duas respostas. A mais nova vem antes no arquivo.
        comentado = poe(1, 1, Name.Highlight, [70.8, 621.5, 311.6, 636.4], "Qual das duas aguenta mais sombra?", "Marta Lemos")
        responde(1, 3, comentado, "A alface também, se pegar o sol da manhã.", "Rui Torres")
        responde(1, 2, comentado, "A rúcula. A minha fica na janela da cozinha.", "Ana Prado")
        # Um grifo sem comentário, com resposta.
        so_grifado = poe(1, 4, Name.Highlight, [70.8, 503.7, 324, 518.7], quem="Marta Lemos")
        responde(1, 5, so_grifado, "Fiz isso, e o vento parou de derrubar os vasos.", "Ana Prado")

        # Uma nota, com resposta, resposta da resposta, resposta sem nome e um "Aceita", que não se mostra.
        nota = poe(2, 6, Name.Text, [500, 700, 520, 720], "Argila ou brita?", "Rui Torres", Name=Name.Comment, C=Array([1, 0.82, 0]))
        argila = responde(2, 7, nota, "Argila, que pesa menos.", "Ana Prado")
        responde(2, 8, argila, "Então compro argila.", "Marta Lemos")
        responde(2, 9, nota, "Caco de telha também serve.")
        poe(2, 10, Name.Text, [500, 700, 520, 720], "Aceita definido por Marta Lemos", "Marta Lemos", F=30, IRT=nota, StateModel=String("Review"), State=String("Accepted"))

        # A quem não se vê: fica solta. E um grupo, que é uma anotação só em duas partes.
        escondida = poe(3, 11, Name.Text, [500, 640, 520, 660], "Esta não se vê.", "Rui Torres", F=ESCONDIDA)
        responde(3, 12, escondida, "Respondi a uma nota escondida.", "Ana Prado")
        do_grupo = poe(3, 13, Name.Highlight, [70.8, 698, 264.3, 713], "Três já está bom.", "Marta Lemos")
        poe(3, 13, Name.Text, [500, 700, 520, 720], "A outra parte do grupo.", "Marta Lemos", IRT=do_grupo, RT=Name.Group)

        # Uma responde à outra, em volta.
        uma = poe(4, 14, Name.Text, [500, 700, 520, 720], "Regar de manhã.", "Ana Prado")
        outra = poe(4, 15, Name.Text, [500, 660, 520, 680], "Ou no fim da tarde.", "Rui Torres", IRT=uma)
        uma.IRT = outra
        d.save(em("respostas.pdf"))


def estragados():
    open(em("estragado.pdf"), "wb").write(b"%PDF-1.7\n" + os.urandom(6000))
    with pikepdf.open(em("horta.pdf")) as d:
        b = io.BytesIO()
        d.save(b, object_stream_mode=pikepdf.ObjectStreamMode.disable)
    solto = b.getvalue()
    # O índice aponta para o lugar errado: um bom leitor remonta e abre tudo.
    fim = solto.rindex(b"startxref")
    open(em("sem-indice.pdf"), "wb").write(solto[: solto.rindex(b"xref", 0, fim)] + solto[solto.rindex(b"trailer") : fim] + b"startxref\n7\n%%EOF\n")
    # O arquivo termina no meio, como um download que caiu: não abre.
    open(em("cortado.pdf"), "wb").write(solto[: int(len(solto) * 0.6)])
    # O objeto da página 4 virou lixo, do mesmo tamanho, para o resto do arquivo não sair do lugar.
    with pikepdf.open(io.BytesIO(solto)) as d:
        numero = d.pages[3].obj.objgen[0]
    comeco = solto.index(b"\n%d 0 obj" % numero) + 1
    inicio, final = solto.index(b"<<", comeco), solto.index(b"endobj", comeco)
    open(em("pagina-estragada.pdf"), "wb").write(solto[:inicio] + b"]" * (final - inicio - 1) + b"\n" + solto[final:])

    # O que está desenhado na página 4 não se lê (comprimido estragado), mas a página existe.
    with pikepdf.open(em("horta.pdf")) as d:
        lixo = d.make_stream(b"")
        lixo.write(b"\x78\x9c" + bytes((i * 37) % 251 for i in range(4000)), filter=Name.FlateDecode)
        d.pages[3].obj.Contents = lixo
        d.save(em("conteudo-estragado.pdf"), stream_decode_level=pikepdf.StreamDecodeLevel.none)


def formulario():
    c = canvas.Canvas(em("formulario.pdf"))
    c.setTitle("Ficha de inscrição")
    c.setFont("Helvetica-Bold", 20)
    c.drawString(72, 760, "Ficha de inscrição")
    c.setFont("Helvetica", 11)
    f = c.acroForm
    for i, (nome, rot) in enumerate((("nome", "Nome"), ("nascimento", "Data de nascimento"), ("telefone", "Telefone"))):
        y = 700 - i * 52
        c.drawString(72, y + 26, rot)
        f.textfield(name=nome, tooltip=rot, x=72, y=y, width=300, height=22, borderColor=HexColor("#888888"), fillColor=HexColor("#ffffff"))
    c.drawString(72, 540, "Turno")
    for i, t in enumerate(("manha", "tarde")):
        f.radio(name="turno", value=t, x=72 + i * 90, y=514, size=16, selected=False, tooltip=t)
        c.drawString(94 + i * 90, 518, {"manha": "Manhã", "tarde": "Tarde"}[t])
    f.checkbox(name="aceito", x=72, y=470, size=16, tooltip="Li e aceito")
    c.drawString(94, 474, "Li e aceito as regras")
    f.choice(name="cidade", tooltip="Cidade", value="Itajaí", options=["Itajaí", "Curitiba", "Lages"], x=72, y=420, width=200, height=22)
    c.save()


def cores():
    """Foto, tabela de fundo colorido, nota na margem, foto de página inteira e folha deitada. Pede a primeira sozinha."""
    from PIL import Image, ImageDraw, ImageFilter

    def foto(l, a):
        """Um morro ao pôr do sol, inventado."""
        im = Image.new("RGB", (l, a))
        d = ImageDraw.Draw(im)
        for y in range(a):
            t = y / a
            d.line((0, y, l, y), fill=(int(70 + 180 * t), int(110 + 60 * t), int(190 - 110 * t)))
        d.ellipse((l * 0.6, a * 0.3, l * 0.6 + a * 0.22, a * 0.52), fill=(255, 226, 150))
        d.polygon([(0, a * 0.7), (l * 0.3, a * 0.42), (l * 0.62, a * 0.74), (l, a * 0.55), (l, a), (0, a)], fill=(52, 74, 60))
        d.polygon([(0, a * 0.86), (l * 0.5, a * 0.7), (l, a * 0.9), (l, a), (0, a)], fill=(30, 44, 38))
        b = io.BytesIO()
        im.filter(ImageFilter.GaussianBlur(1.2)).save(b, "JPEG", quality=80)
        b.seek(0)
        return ImageReader(b)

    c = canvas.Canvas(em("cores.pdf"), pagesize=(595.28, 841.89), invariant=1)
    c.setTitle("Passeio no morro")
    c._doc._catalog.setPageLayout("TwoColumnRight")
    texto = "A trilha começa atrás da igreja e sobe devagar pela mata. Leve água, chapéu e um agasalho leve.".split()

    def linhas(y, quantas, x=90, cor="#000000"):
        c.setFont("Times-Roman", 12)
        c.setFillColor(HexColor(cor))
        for i in range(quantas):
            c.drawString(x, y - i * 18, " ".join((texto * 2)[i % 9 : i % 9 + 11]))

    def titulo(t, n):
        c.setFont("Helvetica-Bold", 20)
        c.setFillColor(HexColor("#262626"))
        c.drawString(90, 730, t)
        c.setFont("Helvetica", 9)
        c.drawCentredString(297, 60, str(n))

    titulo("O morro", 1)
    linhas(690, 6)
    c.drawImage(foto(900, 560), 90, 300, 415, 258)
    c.setFont("Helvetica", 9)
    c.setFillColor(HexColor("#5c5c5c"))
    c.drawString(90, 284, "Foto 1. O morro no fim da tarde")
    linhas(250, 6)
    c.showPage()

    titulo("Os horários", 2)
    linhas(690, 3)
    for i, (dia, hora, preco) in enumerate((("Dia", "Saída", "Preço"), ("Sábado", "7 h", "R$ 20"), ("Domingo", "6 h", "R$ 25"), ("Feriado", "8 h", "R$ 30"), ("Outros dias", "Não há", "—"))):
        y = 590 - i * 28
        c.setFillColor(HexColor("#2f6b3a" if i == 0 else "#e3f0dc" if i % 2 else "#fff3c4"))
        c.rect(90, y, 415, 28, stroke=0, fill=1)
        c.setFillColor(HexColor("#ffffff" if i == 0 else "#262626"))
        c.setFont("Helvetica-Bold" if i == 0 else "Helvetica", 11)
        for x, t in ((100, dia), (260, hora), (400, preco)):
            c.drawString(x, y + 10, t)
    linhas(430, 4, cor="#a01818")
    linhas(340, 4, cor="#1a4fa0")
    linhas(250, 4, cor="#6a6a6a")
    c.showPage()

    titulo("Uma nota na margem", 3)
    linhas(690, 12)
    c.setFont("Helvetica", 8)
    c.drawString(24, 640, "Ver o mapa")
    c.line(90, 118, 200, 118)
    c.drawString(90, 104, "1. A trilha fecha quando chove.")
    c.showPage()

    c.drawImage(foto(900, 1273), 0, 0, 595.28, 841.89)
    c.showPage()

    c.setPageSize((841.89, 595.28))
    c.setFont("Helvetica-Bold", 20)
    c.setFillColor(HexColor("#262626"))
    c.drawString(90, 500, "O mapa")
    c.setStrokeColor(HexColor("#4f7d46"))
    c.setLineWidth(3)
    c.bezier(120, 200, 300, 420, 480, 120, 720, 380)
    c.setFont("Helvetica", 9)
    c.drawCentredString(421, 60, "5")
    c.showPage()
    c.save()


def giradas():
    with pikepdf.open(em("horta.pdf")) as d:
        for n, g in ((1, 90), (2, 180), (3, 270)):
            d.pages[n].Rotate = g
        d.save(em("giradas.pdf"))


def marcas_do_word():
    """O sumário só com as marcas escondidas do Word e do Google Docs, como o InDesign as grava."""
    with pikepdf.open(em("horta.pdf")) as d:
        with d.open_outline() as sumario:
            sumario.root.clear()
            sumario.root.extend(pikepdf.OutlineItem(t, n) for n, t in enumerate(("_gjdgxs", "_30j0zll", "_1fob9te", "_Hlk45902232")))
            sumario.root[1].children.append(pikepdf.OutlineItem("_3znysh7", 2))
        d.save(em("marcas-do-word.pdf"))


for passo in (do_chrome, escaneado, com_senha, anotado_por_outro, respostas, estragados, formulario, cores, giradas, marcas_do_word):
    passo()
for n in sorted(os.listdir(SAIDA)):
    print(f"{os.path.getsize(em(n)) / 1000:8.0f} KB  {n}")
