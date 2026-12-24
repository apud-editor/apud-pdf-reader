"""Faz os formulários de prova de testes/pdfs. Tudo inventado: nenhum documento de pessoa de verdade entra no repositório.

Uso: python3 scripts/pdfs-de-formulario.py  (precisa de pikepdf e reportlab)
Os PDFs prontos ficam guardados; só rode de novo para mudar algum.
"""
import io
import os

import pikepdf
from pikepdf import Array, Dictionary, Name, String
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "testes", "pdfs")
em = lambda nome: os.path.join(SAIDA, nome)
pdfmetrics.registerFont(TTFont("Archivo", os.path.join(AQUI, "..", "src-tauri", "caixas", "oficina", "letra", "archivo.ttf")))

ALTO, LARGO = 841.89, 595.28
# As medidas da tela aprovada (documentos/prototipo/fotos/ler-09-Formulario.webp), onde a folha tem 640 pontos.
E = LARGO / 640
SO_LEITURA, OBRIGATORIO, LINHAS, SENHA, NAO_DESMARCA, BOLINHAS, BOTAO = 1, 2, 1 << 12, 1 << 13, 1 << 14, 1 << 15, 1 << 16
SE_ABRE, SE_ESCREVE, VARIAS, CASAS = 1 << 17, 1 << 18, 1 << 21, 1 << 24


def na_folha(x, y, largo, alto):
    """Do lugar na tela aprovada para o lugar no PDF."""
    return [x * E, ALTO - (y + alto) * E, (x + largo) * E, ALTO - y * E]


class Ficha:
    def __init__(self, paginas):
        self.d = pikepdf.open(io.BytesIO(paginas))
        ind = self.d.make_indirect
        fonte = lambda **mais: ind(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica, **mais))
        # A segunda não tem nenhuma letra com acento.
        self.letras = Dictionary(Helv=fonte(Encoding=Name.WinAnsiEncoding), SemAcento=fonte())
        self.campos = []
        self.d.Root.AcroForm = ind(Dictionary(Fields=Array([]), DR=Dictionary(Font=self.letras), DA=String("/Helv 0 Tf 0 g")))

    def desenho(self, q, conteudo, cheio=True):
        l, a = q[2] - q[0], q[3] - q[1]
        fundo = f"0.945 0.961 0.973 rg 0 0 {l:.3f} {a:.3f} re f 0.788 0.824 0.855 RG 0.5 0.5 {l - 1:.3f} {a - 1:.3f} re S\n" if cheio else ""
        s = self.d.make_stream((fundo + conteudo).encode("cp1252"))
        s.Type, s.Subtype, s.BBox, s.Resources = Name.XObject, Name.Form, Array([0, 0, round(l, 3), round(a, 3)]), Dictionary(Font=self.letras)
        return s

    def por(self, pagina, q, **mais):
        """Um campo, ou mais um lugar de um campo que já existe (com Parent)."""
        pg = self.d.pages[pagina]
        if "/Annots" not in pg:
            pg.Annots = self.d.make_indirect(Array([]))
        mk = mais.pop("MK", Dictionary(BC=Array([0.788, 0.824, 0.855]), BG=Array([0.945, 0.961, 0.973])))
        w = self.d.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Widget, F=mais.pop("F", 4), P=pg.obj, Rect=Array([round(n, 3) for n in q]), MK=mk, **mais))
        if "/AP" not in w and w.get("/FT") != Name.Btn:
            valor = str(w.get("/V", "")) if not isinstance(w.get("/V"), pikepdf.Array) else ""
            w.AP = Dictionary(N=self.desenho(q, f"/Tx BMC q BT 0 g /Helv 11 Tf 4 {(q[3] - q[1]) / 2 - 4:.3f} Td ({valor}) Tj ET Q EMC"))
        pg.Annots.append(w)
        if "/Parent" in w:
            w.Parent.Kids.append(w)
        else:
            self.d.Root.AcroForm.Fields.append(w)
        return w

    def grupo(self, **mais):
        g = self.d.make_indirect(Dictionary(Kids=Array([]), **mais))
        self.d.Root.AcroForm.Fields.append(g)
        return g

    def marca(self, pagina, q, estado, redonda=False, ligada=False, **mais):
        l, a = q[2] - q[0], q[3] - q[1]
        sim = f"BT 0 g /Helv {a * 0.9:.2f} Tf {l * 0.2:.2f} {a * 0.18:.2f} Td ({'o' if redonda else 'x'}) Tj ET"
        ap = Dictionary({f"/{estado}": self.desenho(q, sim), "/Off": self.desenho(q, "")})
        return self.por(pagina, q, AP=Dictionary(N=ap), AS=Name(f"/{estado}") if ligada else Name.Off, **mais)

    def guardar(self, nome, **como):
        self.d.save(em(nome), static_id=True, deterministic_id=False, **como)


def folhas(titulo, desenhar):
    b = io.BytesIO()
    c = canvas.Canvas(b, pagesize=(LARGO, ALTO), invariant=1)
    c.setTitle(titulo)
    desenhar(c)
    c.save()
    return b.getvalue()


def rotulo(c, x, y, texto, tamanho=13, cor="#4c4c4c", letra="Archivo"):
    c.setFillColor(HexColor(cor))
    c.setFont(letra, tamanho * E)
    c.drawString(x * E, ALTO - y * E, texto)


def ficha():
    """Todos os tipos de campo: a primeira folha é a da tela aprovada; a terceira está girada."""
    def desenhar(c):
        rotulo(c, 64, 80, "Ficha de inscrição", 27, "#262626", "Helvetica-Bold")
        rotulo(c, 64, 106, "Oficina de marcenaria, turma de fevereiro", 15)
        for x, y, t in ((64, 152, "Nome completo"), (64, 227, "Data de nascimento"), (330, 227, "Telefone"), (64, 303, "Endereço"), (64, 379, "Bairro"), (330, 379, "Cidade"),
                        (64, 463, "Turno"), (64, 533, "Já usou"), (64, 603, "O que você quer construir?"), (64, 796, "Assinatura")):
            rotulo(c, x, y, t)
        for x, y, t in ((89, 492, "Manhã"), (186, 492, "Tarde"), (276, 492, "Noite"), (90, 562, "Serrote"), (192, 562, "Furadeira"), (307, 562, "Lixadeira")):
            rotulo(c, x, y, t, 14.5, "#262626")
        c.showPage()
        rotulo(c, 64, 80, "Para a secretaria", 27, "#262626", "Helvetica-Bold")
        for x, y, t in ((64, 130, "Nome completo"), (64, 206, "Documento"), (64, 282, "Mensalidade"), (330, 282, "Número da ficha"), (64, 358, "Forma de pagamento"), (330, 358, "Como soube da oficina"),
                        (64, 434, "Dias em que pode vir"), (330, 434, "Senha do armário")):
            rotulo(c, x, y, t)
        rotulo(c, 90, 632, "Li e aceito as regras", 14.5, "#262626")
        c.showPage()
        c.saveState()
        c.translate(LARGO, 0)
        c.rotate(90)
        c.setFont("Archivo", 13)
        c.drawString(60, LARGO - 70, "Recado para a turma")
        c.drawString(60, LARGO - 200, "Apelido")
        c.restoreState()
        c.showPage()

    f = Ficha(folhas("Ficha de inscrição", desenhar))
    tx = dict(FT=Name.Tx, DA=String("/Helv 11 Tf 0.1 g"))
    nome = f.grupo(FT=Name.Tx, T=String("nome"), TU=String("Nome completo"), Ff=OBRIGATORIO)
    f.por(0, na_folha(64, 161, 512, 36), DA=String("/Helv 11 Tf 0.1 g"), Parent=nome)
    f.por(0, na_folha(64, 237, 246, 36), T=String("nascimento"), TU=String("Data de nascimento"), MaxLen=10, **tx)
    f.por(0, na_folha(330, 237, 246, 36), T=String("telefone"), TU=String("Telefone"), **tx)
    f.por(0, na_folha(64, 313, 512, 36), T=String("endereco"), TU=String("Endereço"), **tx)
    f.por(0, na_folha(64, 389, 246, 36), T=String("bairro"), TU=String("Bairro"), FT=Name.Tx, DA=String("/SemAcento 11 Tf 0.1 g"))
    f.por(0, na_folha(330, 389, 246, 36), T=String("cidade"), TU=String("Cidade"), V=String("Itajaí"), **tx)
    turno = f.grupo(FT=Name.Btn, T=String("turno"), TU=String("Turno"), Ff=BOLINHAS, V=Name.Off)
    for x, estado, dito in ((64, "manha", "Manhã"), (161, "tarde", "Tarde"), (251, "noite", "Noite")):
        f.marca(0, na_folha(x, 478, 17, 17), estado, redonda=True, TU=String(dito), Parent=turno)
    for x, estado, dito in ((64, "serrote", "Serrote"), (166, "furadeira", "Furadeira"), (281, "lixadeira", "Lixadeira")):
        f.marca(0, na_folha(x, 548, 18, 18), "Sim", ligada=estado == "serrote", FT=Name.Btn, T=String(f"usou.{estado}"), TU=String(dito), V=Name.Sim if estado == "serrote" else Name.Off)
    f.por(0, na_folha(64, 612, 512, 76), T=String("obra"), TU=String("O que você quer construir?"), Ff=LINHAS, **tx)
    f.por(0, na_folha(64, 718, 300, 58), T=String("assinatura"), TU=String("Assinatura"), FT=Name.Sig)
    # A tecla Tab segue as linhas, e não a ordem em que os campos se guardam.
    p = f.d.pages[0]
    p.Tabs = Name.R
    p.Annots = f.d.make_indirect(Array(list(p.Annots)[::-1]))

    f.por(1, na_folha(64, 140, 512, 36), DA=String("/Helv 11 Tf 0.1 g"), Parent=nome)
    f.por(1, na_folha(64, 216, 330, 36), T=String("documento"), TU=String("Documento"), FT=Name.Tx, DA=String("/Helv 0 Tf 0.1 g"), Ff=CASAS, MaxLen=11)
    f.por(1, na_folha(64, 292, 246, 36), T=String("mensalidade"), TU=String("Mensalidade"), FT=Name.Tx, DA=String("/Helv 0 Tf 0.1 g"), Q=2)
    f.por(1, na_folha(330, 292, 246, 36), T=String("numero"), TU=String("Número da ficha"), V=String("0147/2026"), Ff=SO_LEITURA, **tx)
    par = lambda a, b: Array([String(a), String(b)])
    f.por(1, na_folha(64, 368, 246, 36), T=String("pagamento"), TU=String("Forma de pagamento"), FT=Name.Ch, Ff=SE_ABRE, DA=String("/Helv 11 Tf 0.1 g"), Opt=Array([par("b", "Boleto"), par("c", "Cartão"), par("p", "Pix")]))
    f.por(1, na_folha(330, 368, 246, 36), T=String("como"), TU=String("Como soube da oficina"), FT=Name.Ch, Ff=SE_ABRE | SE_ESCREVE, DA=String("/Helv 11 Tf 0.1 g"), Opt=Array([String("Cartaz"), String("Uma amiga"), String("Jornal do bairro")]))
    dias = ("Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo")
    f.por(1, na_folha(64, 444, 246, 120), T=String("dias"), TU=String("Dias em que pode vir"), FT=Name.Ch, Ff=VARIAS, DA=String("/Helv 11 Tf 0.1 g"), Opt=Array([String(d) for d in dias]), V=String("Terça"), I=Array([1]))
    f.por(1, na_folha(330, 444, 246, 36), T=String("senha"), TU=String("Senha do armário"), Ff=SENHA, **tx)
    # Veio sem o desenho da caixa.
    f.por(1, na_folha(64, 618, 18, 18), T=String("aceito"), TU=String("Li e aceito as regras"), FT=Name.Btn)
    enviar = lambda: Dictionary(S=Name.SubmitForm, F=Dictionary(FS=Name.URL, F=String("https://example.com/enviar")))
    for x, nome_, dito, acao in ((64, "enviar", "Enviar", enviar()), (200, "limpar", "Limpar", Dictionary(S=Name.ResetForm))):
        q = na_folha(x, 700, 120, 36)
        f.por(1, q, T=String(nome_), FT=Name.Btn, Ff=BOTAO, A=acao, MK=Dictionary(CA=String(dito), BG=Array([0.9, 0.9, 0.9])), AP=Dictionary(N=f.desenho(q, f"BT 0 g /Helv 12 Tf 36 12 Td ({dito}) Tj ET")))
    f.por(1, na_folha(400, 700, 100, 36), T=String("controle"), F=2, V=String("não aparece"), **tx)

    # Na folha girada, o campo diz quanto se gira para o texto ficar em pé.
    f.d.pages[2].Rotate = 90
    em_pe = Dictionary(R=90, BC=Array([0.788, 0.824, 0.855]), BG=Array([0.945, 0.961, 0.973]))
    f.por(2, [LARGO - (LARGO - 170) - 80, 60, LARGO - (LARGO - 170) + 0, 460], T=String("recado"), TU=String("Recado para a turma"), Ff=LINHAS, MK=em_pe, **tx)
    f.por(2, [210, 60, 240, 360], T=String("apelido"), TU=String("Apelido"), MK=em_pe, **tx)
    f.guardar("ficha.pdf")


def ficha_com_senha():
    with pikepdf.open(em("ficha.pdf")) as d:
        d.save(em("ficha-com-senha.pdf"), encryption=pikepdf.Encryption(user="vaso", owner="dono", R=6))


def ficha_com_contas():
    """O total e as máscaras são por JavaScript, que aqui não roda."""
    def desenhar(c):
        rotulo(c, 64, 80, "Pedido de material", 27, "#262626", "Helvetica-Bold")
        for x, y, t in ((64, 130, "Tábuas"), (64, 206, "Preço de cada uma"), (64, 282, "Total"), (64, 358, "Dia da entrega")):
            rotulo(c, x, y, t)
        c.showPage()

    f = Ficha(folhas("Pedido de material", desenhar))
    js = lambda s: Dictionary(S=Name.JavaScript, JS=String(s))
    tx = dict(FT=Name.Tx, DA=String("/Helv 11 Tf 0.1 g"))
    numero = lambda: dict(K=js('AFNumber_Keystroke(2, 2, 0, 0, "", true);'), F=js('AFNumber_Format(2, 2, 0, 0, "", true);'))
    f.por(0, na_folha(64, 140, 246, 36), T=String("tabuas"), TU=String("Tábuas"), AA=Dictionary(**numero()), **tx)
    f.por(0, na_folha(64, 216, 246, 36), T=String("preco"), TU=String("Preço de cada uma"), AA=Dictionary(**numero()), **tx)
    total = f.por(0, na_folha(64, 292, 246, 36), T=String("total"), TU=String("Total"), AA=Dictionary(C=js('AFSimple_Calculate("PRD", new Array("tabuas", "preco"));'), **numero()), **tx)
    f.por(0, na_folha(64, 368, 246, 36), T=String("dia"), TU=String("Dia da entrega"), AA=Dictionary(F=js('AFDate_FormatEx("dd/mm/yyyy");')), **tx)
    f.d.Root.AcroForm.CO = Array([total])
    f.guardar("ficha-com-contas.pdf")


for passo in (ficha, ficha_com_senha, ficha_com_contas):
    passo()
for n in sorted(os.listdir(SAIDA)):
    if n.startswith("ficha"):
        print(f"{os.path.getsize(em(n)) / 1000:8.0f} KB  {n}")
