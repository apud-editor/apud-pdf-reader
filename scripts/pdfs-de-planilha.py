"""Faz os PDFs de testes/pdfs/planilhas: papéis cheios de tabela, dos que as pessoas querem de volta no Excel, e ao lado de cada
um o que a planilha tem de ter (o .json). Tudo inventado.

Uso: python3 scripts/pdfs-de-planilha.py <pasta>   (LibreOffice, playwright com Chrome, openpyxl, reportlab, Pillow e poppler)
"""
import datetime as dt, json, os, random, subprocess, sys, tempfile
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from playwright.sync_api import sync_playwright
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

SAIDA = sys.argv[1]; os.makedirs(SAIDA, exist_ok=True); random.seed(7)
em = lambda n: os.path.join(SAIDA, n)

def br(v, casas=2): return f"{v:,.{casas}f}".replace(",", "_").replace(".", ",").replace("_", ".")
def data(d): return d.strftime("%d/%m/%Y")
def certo(nome, *tabelas):
    """Número vira número, data vira {"data": "2026-01-05"}, o resto é texto. null: vazia."""
    lim = lambda v: {"data": v.isoformat()} if isinstance(v, dt.date) else v
    json.dump([[[lim(c) for c in l] for l in t] for t in tabelas], open(em(nome + ".json"), "w"), ensure_ascii=False, indent=0)

# ---- Extrato do banco: nenhuma linha, três páginas, células vazias ----
def extrato():
    c = canvas.Canvas(em("extrato.pdf"), pagesize=A4, invariant=1); L, A = A4
    nomes = ["PIX RECEBIDO BIA NUNES", "PIX ENVIADO MERCADO DA PRAÇA", "COMPRA CARTÃO PADARIA DO LARGO", "TARIFA PACOTE DE SERVIÇOS", "DÉBITO AUT. LUZ E FORÇA SERRA CLARA", "TED RECEBIDA CONDOMÍNIO DAS ACÁCIAS", "SAQUE 24 HORAS", "PAGAMENTO DE BOLETO"]
    cab = ["Data", "Histórico", "Documento", "Valor (R$)", "Saldo (R$)"]; dia, saldo = dt.date(2026, 10, 1), 2480.35
    linhas = [[dia, "SALDO ANTERIOR", None, None, saldo]]
    for i in range(98):
        n = random.choice(nomes); v = round(random.uniform(8, 1900), 2) * (1 if "RECEB" in n else -1); saldo = round(saldo + v, 2)
        mudou = i % 3 == 2
        linhas.append([dia, n, f"{random.randint(0, 999999):06d}", v, saldo if mudou else None])
        if mudou: dia += dt.timedelta(days=random.choice([1, 1, 2]))
    def topo(p):
        c.setFont("Helvetica-Bold", 14); c.drawString(50, A - 60, "Banco da Serra")
        c.setFont("Helvetica", 9); c.drawString(50, A - 76, "Extrato de conta corrente, de 01/10/2026 a 30/11/2026"); c.drawString(50, A - 88, "Agência 0000   Conta 00000-0   Bia Nunes"); c.drawRightString(L - 50, A - 60, f"Página {p} de 3")
        c.setFont("Helvetica-Bold", 8.5); y = A - 118
        c.drawString(50, y, cab[0]); c.drawString(110, y, cab[1]); c.drawString(335, y, cab[2]); c.drawRightString(465, y, cab[3]); c.drawRightString(L - 50, y, cab[4]); return y - 16
    y = topo(1); p = 1; c.setFont("Helvetica", 8.5)
    for i, (d, h, doc, v, s) in enumerate(linhas):
        if y < 90:
            c.setFont("Helvetica", 7.5); c.drawString(50, 50, "Ouvidoria: 0800 000 0000. Este extrato não vale como recibo."); c.showPage(); p += 1; y = topo(p)
        c.setFont("Helvetica", 8.5); c.drawString(50, y, data(d)); c.drawString(110, y, h)
        if doc: c.drawString(335, y, doc)
        if v is not None: c.drawRightString(465, y, br(v))
        if s is not None: c.drawRightString(L - 50, y, br(s))
        y -= 15.5
    c.setFont("Helvetica", 7.5); c.drawString(50, 50, "Ouvidoria: 0800 000 0000. Este extrato não vale como recibo."); c.save()
    certo("extrato", [cab, *linhas])

# ---- Uma planilha impressa, com todas as linhas, em várias páginas ----
def do_calc(nome, montar, deitada=False, repetir=None, lingua="pt-BR"):
    w = Workbook(); montar(w)
    for f in w.worksheets:
        f.page_setup.paperSize = 9; f.page_setup.orientation = "landscape" if deitada else "portrait"; f.page_setup.fitToWidth, f.page_setup.fitToHeight = 1, 0; f.sheet_properties.pageSetUpPr.fitToPage = True
        if repetir: f.print_title_rows = repetir
    with tempfile.TemporaryDirectory() as t:
        os.makedirs(f"{t}/perfil/user"); open(f"{t}/perfil/user/registrymodifications.xcu", "w").write('<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item oor:path="/org.openoffice.Setup/L10N"><prop oor:name="ooSetupSystemLocale" oor:op="fuse"><value>' + lingua + '</value></prop></item></oor:items>')
        w.save(f"{t}/{nome}.xlsx"); subprocess.run(["soffice", f"-env:UserInstallation=file://{t}/perfil", "--headless", "--convert-to", "pdf", "--outdir", SAIDA, f"{t}/{nome}.xlsx"], check=True, capture_output=True)
fio = Side(style="thin", color="999999"); TODAS = Border(left=fio, right=fio, top=fio, bottom=fio)

def precos():
    cab = ["Código", "Produto", "CEP de origem", "Entrada", "Preço", "Desconto", "Estoque"]
    ps = ["Muda de alface", "Muda de rúcula", "Vaso de barro n. 3", "Vaso de barro n. 5", "Argila expandida, saco", "Húmus de minhoca, 2 kg", "Regador de 5 litros", "Tesoura de poda", "Semente de manjericão", "Composto orgânico, saco de 20 kg"]
    linhas = [[f"{i * 7:05d}", f"{ps[i % len(ps)]}{' (caixa com 12)' if i % 9 == 0 else ''}", f"{random.randint(0, 99999):05d}-000", dt.date(2026, 1, 5) + dt.timedelta(days=i * 3), round(random.uniform(2, 1500), 2), random.choice([0.05, 0.1, 0.125, 0]), random.randint(0, 4200)] for i in range(1, 121)]
    def montar(w):
        f = w.active; f.append(cab)
        for l in linhas: f.append(l)
        for l in f.iter_rows():
            for c in l: c.border = TODAS; c.font = Font(name="Liberation Sans", size=10, bold=c.row == 1)
        for l in f.iter_rows(min_row=2):
            l[3].number_format = "dd/mm/yyyy"; l[4].number_format = '"R$ "#,##0.00'; l[5].number_format = "0.0%"; l[6].number_format = "#,##0"
        for c in f[1]: c.fill = PatternFill("solid", fgColor="F4B92A")
        for k, n in zip("ABCDEFG", (9, 46, 15, 12, 14, 11, 10)): f.column_dimensions[k].width = n
    do_calc("precos", montar, repetir="1:1"); certo("precos", [cab, *linhas])

# ---- Balanço: só traços deitados, negativos entre parênteses, cabeçalho em dois andares ----
def balanco():
    c = canvas.Canvas(em("balanco.pdf"), pagesize=A4, invariant=1); L, A = A4
    c.setFont("Times-Bold", 14); c.drawString(70, A - 70, "Associação de Moradores da Serra Clara"); c.setFont("Times-Roman", 11)
    c.drawString(70, A - 90, "Demonstração do resultado. Valores em reais. As despesas estão entre parênteses, e o"); c.drawString(70, A - 104, "que não houve no ano está com um traço.")
    X = [300, 372, 444, 525]; cab1 = [None, None, 2026, None, 2025]; cab2 = ["Conta", "Previsto", "Feito", "Previsto", "Feito"]
    corpo = [["Receitas", None, None, None, None], ["Mensalidades", 48000, 46210.5, 45000, 44380], ["Aluguel do salão", 9600, 11250, 9000, 8100], ["Festa junina", 5000, 7315.4, None, None], ["Despesas", None, None, None, None], ["Luz e água", -14400, -15892.33, -13800, -13995.1], ["Conserto do telhado", -12000, -13480, None, None], ["Material de limpeza", -2400, -1988.75, -2400, -2210.6], ["Resultado do ano", 33800, 33414.82, 37800, 36274.3]]
    y = A - 140; c.setLineWidth(1); c.line(70, y + 14, L - 65, y + 14); c.setFont("Times-Bold", 10.5); c.drawCentredString(345, y, "2026"); c.drawCentredString(495, y, "2025"); c.setLineWidth(.5); c.line(262, y - 5, 375, y - 5); c.line(410, y - 5, L - 65, y - 5); y -= 18
    c.drawString(70, y, "Conta"); [c.drawRightString(x, y, t) for x, t in zip(X, cab2[1:])]; c.line(70, y - 6, L - 65, y - 6); y -= 20
    for l in corpo:
        forte = l[0] in ("Receitas", "Despesas", "Resultado do ano"); c.setFont("Times-Bold" if forte else "Times-Roman", 10.5)
        if l[0] == "Resultado do ano": c.line(70, y + 13, L - 65, y + 13)
        c.drawString(70 if forte else 84, y, l[0])
        for x, v in zip(X, l[1:]):
            if v is not None: c.drawRightString(x, y, f"({br(-v)})" if v < 0 else br(v))
            elif not (l[0] in ("Receitas", "Despesas")): c.drawRightString(x, y, "–")
        y -= 17
    c.setLineWidth(1); c.line(70, y + 11, L - 65, y + 11); c.setFont("Times-Roman", 11); c.drawString(70, y - 20, "O telhado do salão foi trocado em agosto, depois das chuvas."); c.save()
    certo("balanco", [cab1, cab2, *[[("–" if v is None and l[0] not in ("Receitas", "Despesas") else v) for v in l] for l in corpo]])

# ---- Relatório de um site: listras de cor, sem traço, duas tabelas na mesma página e texto que quebra ----
def relatorio():
    t1 = [["Mês", "Visitas", "Pedidos", "Conversão", "Faturamento"], *[[m, v, p, round(p / v, 4), f] for m, v, p, f in (("Janeiro", 12840, 312, 28110.9), ("Fevereiro", 11902, 287, 25904), ("Março", 15377, 401, 37250.45), ("Abril", 14010, 366, 33871.2), ("Maio", 16725, 452, 41980.75), ("Total", 70854, 1818, 167117.3))]]
    t2 = [["Loja", "Responsável", "O que combinamos", "Prazo"], ["Centro", "Bia Nunes", "Trocar a vitrine e conferir o estoque de vasos antes da chegada das mudas de outono", dt.date(2026, 6, 12)], ["Serra", "Caio Prado Lima", "Mandar as fotos novas dos produtos", dt.date(2026, 6, 5)], ["Praia", "Davi Rocha", "Refazer o cartaz da promoção, com os preços em letra maior e o endereço embaixo", dt.date(2026, 7, 1)]]
    f = [lambda v: v, lambda v: br(v, 0), lambda v: br(v, 0), lambda v: br(v * 100) + "%", lambda v: "R$ " + br(v)]
    tr = lambda cs, n="td": "<tr>" + "".join(f"<{n}>{c}</{n}>" for c in cs) + "</tr>"
    h = "<meta charset=utf-8><style>@page{size:A4;margin:2cm}body{font:10pt 'Liberation Sans'}table{border-collapse:collapse;width:100%;margin:12px 0 24px}td,th{padding:7px 9px;text-align:left;vertical-align:top}th{background:#2b4a3f;color:#fff}tr:nth-child(odd) td{background:#eef3ef}.n td:not(:first-child),.n th:not(:first-child){text-align:right}</style><h2>Loja da Horta: cinco primeiros meses</h2><p>As vendas cresceram em quatro dos cinco meses. A tabela mostra o total de cada mês, já sem as devoluções.</p><table class=n><thead>" + tr(t1[0], "th") + "</thead>" + "".join(tr(g(v) for g, v in zip(f, l)) for l in t1[1:]) + "</table><h3>Próximos passos</h3><p>O que ficou combinado na reunião de 28/05/2026, com o prazo de cada loja.</p><table style='table-layout:fixed'><colgroup><col width=12%><col width=20%><col width=50%><col width=18%></colgroup><thead>" + tr(t2[0], "th") + "</thead>" + "".join(tr([data(c) if isinstance(c, dt.date) else c for c in l]) for l in t2[1:]) + "</table><p>A próxima reunião é em 16/07/2026.</p>"
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); g = b.new_page(); g.set_content(h); g.pdf(path=em("relatorio.pdf"), prefer_css_page_size=True, print_background=True); b.close()
    certo("relatorio", t1, t2)

# ---- Uma escala larga, deitada, com a mesma tabela que continua sem repetir o cabeçalho ----
def escala():
    dias = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]; gente = ["Ana Sá", "Bia Nunes", "Caio Lima", "Davi Rocha", "Eva Prado", "Fábio Reis", "Gil Matos", "Helena Pires"]
    linhas = [[g + f" {k}", *[random.choice(["08:00", "14:30", "Folga", None, "22:15"]) for _ in dias], random.choice([36, 40, 44]) + random.choice([0, .5])] for k in range(1, 8) for g in gente]; cab = ["Nome", *dias, "Horas"]
    def montar(w):
        f = w.active; f.append(["Escala da semana de 05/10/2026", *[None] * 8]); f.merge_cells("A1:I1"); f.append(cab); [f.append(l) for l in linhas]
        for l in f.iter_rows():
            for c in l: c.border = TODAS; c.font = Font(name="Liberation Sans", size=10, bold=c.row <= 2); c.alignment = Alignment(horizontal="left" if c.column == 1 and c.row > 1 else "center")
        for l in f.iter_rows(min_row=3): l[8].number_format = "0.0"
        f.column_dimensions["A"].width = 26
    do_calc("escala", montar, deitada=True, lingua="en-US")
    certo("escala", [["Escala da semana de 05/10/2026", *[None] * 8], cab, *[[*([{"hora": x} if x and ":" in x else x for x in l[:-1]]), l[-1]] for l in linhas]])

# ---- Só texto: não tem tabela nenhuma ----
def carta():
    c = canvas.Canvas(em("sem-tabela.pdf"), pagesize=A4, invariant=1); t = c.beginText(80, 740); t.setFont("Helvetica", 11); t.setLeading(16)
    for l in ("Serra Clara, 3 de outubro de 2026", "", "Prezada Bia,", "", "Obrigado pelas mudas que você mandou na semana passada. As de lavanda pegaram bem, e", "as de alecrim ainda estão se acostumando com o vaso novo. Mando fotos assim que", "derem flor.", "", "1. Preciso de mais dois sacos de composto.", "2. O regador que você pediu chega na terça.", "3. A feira mudou para o dia 18.", "", "Um abraço,", "Caio"): t.textLine(l)
    c.drawText(t); c.save(); certo("sem-tabela")
# ---- A primeira página do extrato, como sai de um escâner: só a foto dela, um pouco torta ----
def escaneada():
    from PIL import Image
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["pdftoppm", "-r", "200", "-gray", "-l", "1", "-singlefile", em("extrato.pdf"), f"{t}/p"], check=True)
        Image.open(f"{t}/p.pgm").rotate(.6, resample=Image.BICUBIC, fillcolor=255).save(f"{t}/p.jpg", quality=60)
        c = canvas.Canvas(em("escaneada.pdf"), pagesize=A4, invariant=1); c.drawImage(f"{t}/p.jpg", 0, 0, *A4); c.save()
    linhas = json.load(open(em("extrato.json")))[0]; certo("escaneada", linhas[:41])
for f in (extrato, precos, balanco, relatorio, escala, carta, escaneada): f(); print(f.__name__)
