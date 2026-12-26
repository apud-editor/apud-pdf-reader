"""Faz os PDFs em que o dado de uma pessoa está escondido em todo lugar que um PDF permite, para os testes de Cobrir dados.
As pessoas são inventadas, e os CPFs são números de exemplo. Os PDFs prontos ficam em `pdfs/cobrir/`.

Cada um se faz duas vezes, com duas pessoas, e nada mais muda de um para o outro. As duas têm dados de tamanho parecido, em
que a tarja sai igual: depois de cobertos, os dois PDFs têm de ser o mesmo, byte por byte. O que sobrasse da pessoa
apareceria aí, mesmo num lugar em que ninguém pensou.

Uso: python3 src-tauri/caixas/oficina/tests/fazer_maldosos.py
(precisa de fonttools, pikepdf, reportlab e pillow, e do libtiff do pillow para o fax)
"""
import io
import os
import zlib

import pikepdf
from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.basePen import BasePen
from fontTools.pens.qu2cuPen import Qu2CuPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib import TTFont
from pikepdf import Array, Dictionary, Name, String
from PIL import Image, ImageDraw, ImageFont, TiffImagePlugin
from reportlab.pdfbase.pdfmetrics import stringWidth

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "pdfs", "cobrir")
ARCHIVO = os.path.join(AQUI, "..", "letra", "archivo.ttf")

PESSOAS = {
    "marta": ("Marta Freire", "529.982.247-25", "(51) 94444-0192", "Rua das Pitangueiras, 72", "nina.prado@exemplo.com.br"),
    "diana": ("Diana Costa", "168.995.350-09", "(48) 95555-0147", "Rua das Laranjeiras, 128", "vera.braga@exemplo.com.br"),
}


def e(pessoa):
    """A pessoa dos próximos PDFs."""
    global QUEM, NOME, CPF, FONE, CASA, EMAIL, LINHAS
    QUEM, (NOME, CPF, FONE, CASA, EMAIL) = pessoa, PESSOAS[pessoa]
    LINHAS = [(50, 340, 14, "Termo de entrega"), (50, 310, 11, f"Entregue a {NOME}, CPF {CPF},"), (50, 292, 11, f"moradora da {CASA}. Telefone {FONE},"),
              (50, 274, 11, f"e-mail {EMAIL}."), (50, 240, 11, "O caderno fica com a turma da manhã.")]


e("marta")


def junto():
    return NOME.replace(" ", "")


def so_numeros(t):
    return "".join(c for c in t if c.isdigit())


def latino(t):
    return t.encode("cp1252")


def escrito(t):
    return "(" + t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ")"


class Folha:
    """Um PDF que se escreve à mão."""

    def __init__(self, linhas=None):
        linhas = LINHAS if linhas is None else linhas
        self.d = pikepdf.new()
        self.ind = self.d.make_indirect
        self.letra = self.ind(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica, Encoding=Name.WinAnsiEncoding))
        self.recursos = Dictionary(Font=Dictionary(F1=self.letra))
        self.desenho = latino("".join(f"BT /F1 {c} Tf {x} {y} Td {escrito(t)} Tj ET\n" for x, y, c, t in linhas))
        self.mais = {}
        self.paginas = []

    def fluxo(self, conteudo, **como):
        return self.d.make_stream(conteudo, **como)

    def pagina(self, desenho=None, **mais):
        p = self.ind(Dictionary(Type=Name.Page, MediaBox=[0, 0, 400, 380], Resources=self.recursos, Contents=self.fluxo(self.desenho if desenho is None else desenho), **mais))
        self.d.pages.append(pikepdf.Page(p))
        p = self.d.pages[-1].obj
        self.paginas.append(p)
        return p

    def guardar(self, nome, **como):
        b = io.BytesIO()
        self.d.save(b, static_id=True, **como)
        guardar(nome, b.getvalue())


def guardar(nome, b):
    pasta = os.path.join(SAIDA, QUEM)
    os.makedirs(pasta, exist_ok=True)
    with open(os.path.join(pasta, nome + ".pdf"), "wb") as f:
        f.write(b)


def no_arquivo():
    """Em tudo o que não é a página: autor, sumário, anexo, comentários, campos, links, estrutura, JavaScript…"""
    f = Folha()
    d, ind = f.d, f.ind
    t = String
    f.desenho = b"/P <</MCID 0 /ActualText %s /Lang (pt)>> BDC\n%sEMC\n%% %s\n/%s MP /Dado <</Nome (%s)>> DP\n" % (t(NOME).unparse(), f.desenho, CPF.encode(), junto().encode(), NOME.encode())
    p = f.pagina()
    outra = f.pagina(latino("BT /F1 11 Tf 50 340 Td (Aqui não há nome nenhum.) Tj ET"))
    d.docinfo["/Author"], d.docinfo["/Title"], d.docinfo["/Subject"], d.docinfo["/Keywords"] = NOME, f"Termo de {NOME}", CPF, FONE
    d.docinfo["/" + junto()] = EMAIL
    r = d.Root
    r.Metadata = f.fluxo(f'<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>{NOME}</rdf:li></rdf:Seq></dc:creator><dc:description>{CPF}</dc:description></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'.encode(), Type=Name.Metadata, Subtype=Name.XML)
    r.Lang = t(NOME)
    r.PieceInfo = Dictionary(Editor=Dictionary(Private=Dictionary(Quem=t(NOME), Numero=t(CPF)), LastModified=t("D:20260101")))
    p.PieceInfo = Dictionary(Editor=Dictionary(Private=t(CPF)))
    p.Thumb = f.fluxo(foto(f"{NOME}", 80, 40).tobytes(), Width=80, Height=40, BitsPerComponent=8, ColorSpace=Name.DeviceGray)
    r.OpenAction = Dictionary(S=Name.JavaScript, JS=t(f'app.alert("{NOME} {CPF}")'))
    p.AA = Dictionary(O=Dictionary(S=Name.JavaScript, JS=t(f'var quem = "{NOME}"')))
    anexo = ind(Dictionary(Type=Name.Filespec, F=t(f"{NOME}.txt"), UF=t(f"{NOME}.txt"), Desc=t(CPF), EF=Dictionary(F=f.fluxo(f"{NOME}\n{CPF}\n{FONE}\n{CASA}\n{EMAIL}".encode(), Type=Name.EmbeddedFile))))
    r.Names = Dictionary(
        Dests=Dictionary(Names=Array([t(NOME.lower()), Array([outra, Name.XYZ, 0, 300, 0])])),
        EmbeddedFiles=Dictionary(Names=Array([t(NOME), anexo])),
        JavaScript=Dictionary(Names=Array([t(NOME), Dictionary(S=Name.JavaScript, JS=f.fluxo(f'quem("{CPF}")'.encode()))])),
    )
    r.AF = Array([anexo])
    r.OCProperties = Dictionary(OCGs=Array([ind(Dictionary(Type=Name.OCG, Name=t(NOME)))]), D=Dictionary(Name=t(CPF)))
    r.PageLabels = Dictionary(Nums=Array([0, Dictionary(S=Name.D, P=t(f"{NOME} ")), 1, Dictionary(S=Name.D)]))
    r.Threads = Array([ind(Dictionary(Type=Name.Thread, I=Dictionary(Title=t(NOME))))])
    r["/" + junto()] = t(CPF)
    # O sumário diz o nome num título, num endereço e no nome de um destino.
    s = ind(Dictionary(Type=Name.Outlines, Count=3))
    itens = [ind(Dictionary(Title=t(titulo), Parent=s, **mais)) for titulo, mais in (
        (f"Termo de {NOME} (CPF {so_numeros(CPF)})", dict(Dest=t(NOME.lower()))),
        ("Ficha", dict(A=Dictionary(S=Name.URI, URI=t(f"https://exemplo.com.br/fichas?nome={NOME.replace(' ', '%20')}&cpf={so_numeros(CPF)}")))),
        ("A folha sem nome", dict(Dest=Array([outra, Name.Fit]))))]
    for a, b in zip(itens, itens[1:]):
        a.Next, b.Prev = b, a
    s.First, s.Last = itens[0], itens[-1]
    r.Outlines = s
    # Comentários de todos os jeitos, um campo, e links que levam o dado.
    aparencia = lambda texto, l, a: f.fluxo(latino(f"/Tx BMC BT /F1 11 Tf 2 6 Td {escrito(texto)} Tj ET EMC"), Type=Name.XObject, Subtype=Name.Form, BBox=[0, 0, l, a], Resources=Dictionary(Font=Dictionary(F1=f.letra)))
    marca = lambda tipo, quadro, **mais: ind(Dictionary(Type=Name.Annot, Subtype=Name("/" + tipo), Rect=quadro, F=4, **mais))
    campo = marca("Widget", [50, 180, 250, 200], FT=Name.Tx, T=t(NOME.lower()), TU=t(NOME), V=t(NOME), DV=t(CPF), DA=t("/F1 11 Tf 0 g"), AP=Dictionary(N=aparencia(NOME, 200, 20)))
    lista = marca("Widget", [260, 180, 380, 200], FT=Name.Ch, Ff=131072, T=t("quem"), Opt=Array([t("Outra pessoa"), t(NOME)]), V=t("Outra pessoa"), DA=t("/F1 11 Tf 0 g"), AP=Dictionary(N=aparencia("Outra pessoa", 120, 20)))
    r.AcroForm = Dictionary(Fields=Array([campo, lista]), DR=Dictionary(Font=Dictionary(F1=f.letra)), DA=t("/F1 0 Tf 0 g"), XFA=t(f"<nome>{NOME}</nome>"))
    # O grifo é do tamanho do nome.
    de = 50 + stringWidth("Entregue a ", "Helvetica", 11)
    ate = de + stringWidth(NOME, "Helvetica", 11)
    p.Annots = Array([
        campo, lista,
        marca("Text", [350, 330, 370, 350], Contents=t(f"Falar com {NOME}"), T=t(NOME), RC=t(f"<p>{CPF}</p>"), Subj=t(FONE)),
        marca("Highlight", [de, 305, ate, 322], QuadPoints=[de, 322, ate, 322, de, 305, ate, 305], C=[1, 1, 0], Contents=t(NOME), T=t(NOME),
              AP=Dictionary(N=f.fluxo(latino(f"1 1 0 rg 0 0 {ate - de} 17 re f"), Type=Name.XObject, Subtype=Name.Form, BBox=[0, 0, ate - de, 17]))),
        marca("FreeText", [50, 140, 250, 160], Contents=t(f"{NOME} confirmou"), DA=t("/F1 11 Tf 0 g"), AP=Dictionary(N=aparencia(f"{NOME} confirmou", 200, 20))),
        marca("FileAttachment", [370, 330, 390, 350], FS=anexo, Contents=t(CPF)),
        marca("Popup", [300, 100, 390, 140], Contents=t(NOME)),
        ind(Dictionary(Type=Name.Annot, Subtype=Name.FreeText, Rect=[50, 100, 250, 120], F=2, Contents=t(CPF), AP=Dictionary(N=aparencia(CPF, 200, 20)))),
        marca("Link", [80, 270, 230, 285], A=Dictionary(S=Name.URI, URI=t(f"mailto:{EMAIL}"))),
        marca("Link", [50, 236, 120, 252], A=Dictionary(S=Name.URI, URI=t("https://exemplo.com.br/" + "".join(f"%{ord(c):02x}" for c in NOME)))),
        marca("Link", [150, 236, 220, 252], A=Dictionary(S=Name.URI, URI=t("https://escola.com.br/caderno"))),
        marca("Link", [230, 236, 260, 252], A=Dictionary(S=Name.Launch, F=t(f"{NOME}.exe"))),
    ])
    # A estrutura para leitor de tela.
    arvore = ind(Dictionary(Type=Name.StructTreeRoot, RoleMap=Dictionary({"/" + junto(): Name.P})))
    elemento = ind(Dictionary(Type=Name.StructElem, S=Name.P, P=arvore, Pg=p, K=0, Alt=t(f"Foto de {NOME}"), ActualText=t(CPF), E=t(EMAIL), T=t(NOME), ID=t(NOME.lower())))
    arvore.K = elemento
    arvore.ParentTree = Dictionary(Nums=Array([0, Array([elemento])]))
    r.StructTreeRoot, r.MarkInfo, p.StructParents = arvore, Dictionary(Marked=True), 0
    # Um objeto que ninguém usa.
    sobra = ind(Dictionary(Nome=t(NOME), Texto=f.fluxo(CPF.encode())))
    r.Sobra = sobra
    f.guardar("no-arquivo", object_stream_mode=pikepdf.ObjectStreamMode.generate)


def versao_antiga():
    """O dado também está na versão de antes, que fica no arquivo quando alguém só acrescenta, e depois do fim dele."""
    f = Folha(LINHAS + [(50, 200, 11, f"Conta de {NOME}: {CPF}")])
    f.pagina()
    b = io.BytesIO()
    f.d.save(b, static_id=True, object_stream_mode=pikepdf.ObjectStreamMode.disable, compress_streams=False)
    antes = b.getvalue()
    d = pikepdf.open(io.BytesIO(antes))
    n = d.pages[0].Contents.objgen[0]
    comeco = int(antes[antes.rindex(b"startxref") + 9:].split()[0])
    novo = latino("".join(f"BT /F1 {c} Tf {x} {y} Td {escrito(t)} Tj ET\n" for x, y, c, t in LINHAS))
    # O zero diz ao git que isto não é texto: no Windows, ele trocaria os fins de linha.
    corpo = b"\n%%\0\n%d 0 obj\n<< /Length %d >>\nstream\n%s\nendstream\nendobj\n" % (n, len(novo), novo)
    onde = len(antes) + 4
    tabela = b"xref\n%d 1\n%010d 00000 n \ntrailer\n<< /Size %d /Root %d 0 R /Prev %d >>\nstartxref\n%d\n%%%%EOF\n" % (n, onde, len(d.objects) + 1, d.Root.objgen[0], comeco, len(antes) + len(corpo))
    guardar("versao-antiga", antes + corpo + tabela + latino(f"{NOME} {CPF}\n"))


def em_pedacos():
    """O dado partido em dez pedaços, fora de ordem, em quatro letras de tamanhos diferentes, e escrito em hexadecimal."""
    f = Folha([LINHAS[0], LINHAS[-1]])
    b = "BT /F1 11 Tf 1 0 0 1 50 310 Tm (Entregue a ) Tj ET\n"
    pedacos, x = [], 110.0
    for c in NOME + " " + CPF:
        pedacos.append((c, x))
        x += stringWidth(c, "Helvetica", 11)
    for c, x in pedacos[1::2] + pedacos[::2]:
        b += f"BT /F1 11 Tf 1 0 0 1 {x:.2f} 310 Tm <{ord(c):02X}> Tj ET\n"
    # E uma vez com cada par numa comando só, com o espaço escrito em números.
    b += f"BT /F1 11 Tf 1 0 0 1 50 200 Tm [(CP) -30 (F: ) 20 ({CPF[:3]}) -10 ({CPF[3:5]}) ({CPF[5]}) 5 ({CPF[6:8]}) ({CPF[8]}) ({CPF[9:12]}) 40 ({CPF[12]}) ({CPF[13]})] TJ T* ET\n"
    b += "BT /F1 11 Tf 14 TL 1 0 0 1 50 180 Tm (de {}) ' ({}) ' ET\n".format(*NOME.split())
    f.desenho += latino(b)
    f.pagina()
    f.guardar("em-pedacos")


def invisivel():
    """O texto que não se vê: sem tinta, branco, fora da folha, fora do recorte, embaixo de um quadro, numa camada apagada."""
    f = Folha()
    camada = f.ind(Dictionary(Type=Name.OCG, Name=String("Rascunho")))
    f.d.Root.OCProperties = Dictionary(OCGs=Array([camada]), D=Dictionary(OFF=Array([camada])))
    f.recursos.Properties = Dictionary(MC0=camada)
    f.desenho += latino(f"""BT 3 Tr /F1 11 Tf 50 200 Td ({NOME} {CPF}) Tj ET
BT 0 Tr 1 g /F1 11 Tf 50 180 Td ({NOME}) Tj ET 0 g
BT /F1 11 Tf 50 -40 Td ({NOME} {CPF}) Tj ET
q 0 0 10 10 re W n BT /F1 11 Tf 50 160 Td ({NOME} {CPF}) Tj ET Q
BT /F1 11 Tf 50 140 Td ({NOME}) Tj ET 0.8 g 40 135 100 18 re f 0 g
/OC /MC0 BDC BT /F1 11 Tf 50 120 Td ({NOME} {CPF}) Tj ET EMC
BT /F1 11 Tf 7 Tr 50 100 Td ({CPF}) Tj ET
""")
    f.pagina()
    f.guardar("invisivel")


def repetido():
    """O dado num cabeçalho que é um desenho só, usado em todas as páginas, e que tem outro dentro."""
    f = Folha([(50, 240, 11, "O caderno fica com a turma da manhã.")])
    dentro = f.fluxo(latino(f"BT /F1 9 Tf 0 0 Td (CPF {CPF}) Tj ET"), Type=Name.XObject, Subtype=Name.Form, BBox=[0, -5, 300, 20], Resources=Dictionary(Font=Dictionary(F1=f.letra)))
    cabeca = f.fluxo(latino(f"BT /F1 9 Tf 0 0 Td (Ficha de {NOME}) Tj ET q 1 0 0 1 0 -14 cm /Dentro Do Q"), Type=Name.XObject, Subtype=Name.Form, BBox=[0, -30, 300, 20], Matrix=[1, 0, 0, 1, 50, 340], Resources=Dictionary(Font=Dictionary(F1=f.letra), XObject=Dictionary(Dentro=dentro)))
    f.recursos.XObject = Dictionary(Cabeca=f.ind(cabeca))
    for i in range(4):
        f.pagina(f.desenho + b"/Cabeca Do\n" + (b"q 0.5 0 0 0.5 150 -60 cm /Cabeca Do Q" if i == 2 else b""), **(dict(Rotate=90) if i == 3 else {}))
    f.guardar("repetido")


def giradas():
    for giro in (90, 180, 270):
        f = Folha()
        f.desenho += latino(f"BT /F1 11 Tf 0 1 -1 0 380 43.267 Tm ({NOME}, de pé) Tj ET BT /F1 11 Tf 0.9 0.43 -0.43 0.9 200 60 Tm ({CPF} torto) Tj ET")
        p = f.pagina(Rotate=giro)
        p.CropBox = Array([20, 10, 395, 370])
        f.guardar(f"girada-{giro}")


# ---- as fotos

def foto(texto, l=300, a=60, fundo=255):
    im = Image.new("L", (l, a), fundo)
    ImageDraw.Draw(im).text((a // 6, a // 6), texto, fill=0, font=ImageFont.truetype(ARCHIVO, a // 2))
    return im


def fotos():
    """O nome dentro de uma foto, em cada jeito de guardar uma, e escrito também nos dados que a foto traz."""
    im = foto(NOME, 320, 64)
    cor = Image.merge("RGB", (im, im.point(lambda v: min(255, v + 40)), im.point(lambda v: min(255, v + 90))))
    jpg = io.BytesIO()
    cor.save(jpg, "JPEG", quality=92, comment=f"{NOME} {CPF}".encode(), exif=b"Exif\0\0" + CPF.encode())
    jp2 = io.BytesIO()
    cor.save(jp2, "JPEG2000")
    fax = io.BytesIO()
    im.convert("1").save(fax, "TIFF", compression="group4")
    tif = TiffImagePlugin.TiffImageFile(io.BytesIO(fax.getvalue()))
    pedaco = lambda n: tif.tag_v2[n][0]
    fax = fax.getvalue()[pedaco(273):][:pedaco(279)]
    paleta = cor.quantize(16)
    pontos = paleta.tobytes()
    quatro = bytes(pontos[i] << 4 | pontos[i + 1] for i in range(0, len(pontos), 2))
    cores = bytes(paleta.getpalette()[:48]).ljust(48, b"\0")
    dezesseis = b"".join(bytes([v, v]) for v in im.tobytes())
    base = dict(Type=Name.XObject, Subtype=Name.Image, Width=320, Height=64)
    escondido = latino(f"{NOME} {CPF}")
    casos = {
        "jpg": lambda f: f.fluxo(jpg.getvalue() + escondido, Filter=Name.DCTDecode, ColorSpace=Name.DeviceRGB, BitsPerComponent=8, **base),
        "jp2": lambda f: f.fluxo(jp2.getvalue(), Filter=Name.JPXDecode, **base),
        "fax": lambda f: f.fluxo(fax, Filter=Name.CCITTFaxDecode, DecodeParms=Dictionary(K=-1, Columns=320, Rows=64, BlackIs1=True), Decode=[1, 0], ColorSpace=Name.DeviceGray, BitsPerComponent=1, **base),
        "molde": lambda f: f.fluxo(fax, Filter=Name.CCITTFaxDecode, DecodeParms=Dictionary(K=-1, Columns=320, Rows=64), ImageMask=True, BitsPerComponent=1, **base),
        "paleta": lambda f: f.fluxo(quatro, ColorSpace=Array([Name.Indexed, Name.DeviceRGB, 15, String(cores + escondido)]), BitsPerComponent=4, **base),
        "dezesseis": lambda f: f.fluxo(zlib.compress(dezesseis + escondido) + escondido, Filter=Name.FlateDecode, ColorSpace=Name.DeviceGray, BitsPerComponent=16, **base),
        "mascara": lambda f: f.fluxo(b"\x10\x30\x80" * (320 * 64), ColorSpace=Name.DeviceRGB, BitsPerComponent=8, SMask=f.fluxo(im.point(lambda v: 255 - v).tobytes(), ColorSpace=Name.DeviceGray, BitsPerComponent=8, **base), **base),
    }
    for nome, fazer in casos.items():
        f = Folha([LINHAS[0]])
        f.recursos.XObject = Dictionary(Im=f.ind(fazer(f)))
        # Uma vez direita e outra torta e menor.
        f.pagina(f.desenho + b"0.1 0.3 0.6 rg q 240 0 0 48 50 200 cm /Im Do Q\nq 116 31 -6 23 60 90 cm /Im Do Q")
        f.guardar(f"foto-{nome}")
    # O nome também no sumário e num link: quem cobre a foto não sabe o que ela dizia.
    f = Folha([LINHAS[0]])
    f.recursos.XObject = Dictionary(Im=f.ind(casos["jpg"](f)))
    p = f.pagina(f.desenho + b"q 240 0 0 48 50 200 cm /Im Do Q")
    p.Annots = Array([f.ind(Dictionary(Type=Name.Annot, Subtype=Name.Link, Rect=[50, 40, 120, 60], Border=[0, 0, 0], A=Dictionary(S=Name.URI, URI=String(f"https://exemplo.com.br/{junto()}"))))])
    with f.d.open_outline() as sumario:
        sumario.root.append(pikepdf.OutlineItem(f"Termo de entrega de {NOME}", 0))
    f.guardar("foto-com-sumario")
    # A mesma foto escrita no meio do desenho da página.
    f = Folha([LINHAS[0]])
    pequena = foto(NOME, 160, 32).tobytes()
    f.pagina(f.desenho + b"q 240 0 0 48 50 200 cm BI /W 160 /H 32 /CS /G /BPC 8 ID " + pequena + b"\nEI Q")
    f.guardar("foto-no-meio")


def escaneado():
    """Uma página que é foto, com o texto que o reconhecimento deixa atrás dela, um pouco fora do lugar."""
    im = Image.new("L", (1000, 950), 250)
    pincel, letra = ImageDraw.Draw(im), ImageFont.truetype(ARCHIVO, 27)
    texto = ""
    for x, y, c, t in LINHAS:
        pincel.text((x * 2.5, 950 - y * 2.5), t, fill=20, font=letra, anchor="ls")
        largo = pincel.textlength(t, font=letra) / 2.5
        texto += f"BT 3 Tr /F1 11 Tf {x + 0.7} {y - 0.6} Td {100 * largo / stringWidth(t, "Helvetica", 11):.2f} Tz {escrito(t)} Tj ET\n"
    jpg = io.BytesIO()
    im.save(jpg, "JPEG", quality=80)
    f = Folha([])
    f.recursos.XObject = Dictionary(Im=f.fluxo(jpg.getvalue(), Type=Name.XObject, Subtype=Name.Image, Width=1000, Height=950, Filter=Name.DCTDecode, ColorSpace=Name.DeviceGray, BitsPerComponent=8))
    f.pagina(latino(texto) + b"q 400 0 0 380 0 0 cm /Im Do Q")
    f.guardar("escaneado-com-texto")


# ---- as letras

def recorte(texto):
    """A Archivo só com os sinais do texto."""
    letra = TTFont(ARCHIVO)
    o = subset.Options(notdef_outline=True, name_IDs=[], glyph_names=True, layout_features=[])
    s = subset.Subsetter(o)
    s.populate(text=texto)
    s.subset(letra)
    return letra


def com_nome(letra):
    """O dado também nos nomes que o arquivo da letra traz."""
    for n in (1, 4, 6, 9):
        letra["name"].setName(f"{NOME} {CPF}", n, 3, 1, 0x409)
    b = io.BytesIO()
    letra.save(b)
    return b.getvalue()


def larguras(letra, ordem):
    return [round(letra["hmtx"][g][0] * 1000 / letra["head"].unitsPerEm) for g in ordem]


def em_cff(letra):
    """A mesma letra com os traços escritos no outro formato."""
    glifos, ordem = letra.getGlyphSet(), letra.getGlyphOrder()
    novos = {}
    for g in ordem:
        p = T2CharStringPen(round(glifos[g].width), None)
        glifos[g].draw(Qu2CuPen(p, 1.0, all_cubic=True))
        novos[g] = p.getCharString()
    fb = FontBuilder(letra["head"].unitsPerEm, isTTF=False)
    fb.setupGlyphOrder(ordem)
    fb.setupCharacterMap(letra.getBestCmap())
    escala = 1 / letra["head"].unitsPerEm
    fb.setupCFF(junto(), {"FullName": NOME, "Notice": CPF, "FontMatrix": [escala, 0, 0, escala, 0, 0]}, novos, {})
    fb.setupHorizontalMetrics({g: letra["hmtx"][g] for g in ordem})
    fb.setupPost()
    return fb.font["CFF "].compile(fb.font)


class Tipo1(BasePen):
    """Os traços na língua das letras mais antigas (Type 1)."""

    def __init__(self, glifos, largura, escala):
        super().__init__(glifos)
        self.b, self.p, self.escala = b"", (0, 0), escala
        self.b += numero(0) + numero(round(largura * escala)) + b"\x0d"

    def _ir(self, *pontos):
        for x, y in pontos:
            x, y = round(x * self.escala), round(y * self.escala)
            self.b += numero(x - self.p[0]) + numero(y - self.p[1])
            self.p = (x, y)

    def _moveTo(self, p):
        self._ir(p)
        self.b += b"\x15"

    def _lineTo(self, p):
        self._ir(p)
        self.b += b"\x05"

    def _curveToOne(self, a, b, c):
        self._ir(a, b, c)
        self.b += b"\x08"

    def _closePath(self):
        self.b += b"\x09"


class NoPdf(BasePen):
    """Os traços como a página os escreve."""

    def __init__(self, glifos):
        super().__init__(glifos)
        self.s = ""

    def _moveTo(self, p):
        self.s += "%d %d m " % p

    def _lineTo(self, p):
        self.s += "%d %d l " % p

    def _curveToOne(self, a, b, c):
        self.s += "%d %d %d %d %d %d c " % (*a, *b, *c)

    def _closePath(self):
        self.s += "h "


def numero(n):
    if -107 <= n <= 107:
        return bytes([n + 139])
    return b"\xff" + n.to_bytes(4, "big", signed=True)


def cifrar(b, r):
    saida = bytearray()
    for c in b"\0\0\0\0" + b:
        c ^= r >> 8
        saida.append(c)
        r = ((c + r) * 52845 + 22719) & 0xFFFF
    return bytes(saida)


def em_tipo1(letra):
    glifos, escala = letra.getGlyphSet(), 1000 / letra["head"].unitsPerEm
    traços = b""
    for g in letra.getGlyphOrder():
        p = Tipo1(glifos, glifos[g].width, escala)
        glifos[g].draw(p)
        c = cifrar(p.b + b"\x0e", 4330)
        traços += b"/%s %d RD " % (g.encode(), len(c)) + c + b" ND\n"
    claro = b"%%!PS-AdobeFont-1.0: %s\n%% %s\n11 dict begin\n/FontInfo 2 dict dup begin /Notice (%s) def /FullName (%s) def end def\n/FontName /%s def\n/PaintType 0 def\n/FontType 1 def\n/FontMatrix [0.001 0 0 0.001 0 0] def\n/Encoding StandardEncoding def\n/FontBBox {-200 -300 1200 1000} def\ncurrentdict end\ncurrentfile eexec\n" % tuple(t.encode() for t in (junto(), CPF, CPF, NOME, junto()))
    dentro = b"dup /Private 6 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/ND {noaccess def} executeonly def\n/NP {noaccess put} executeonly def\n/BlueValues [] def\n/password 5839 def\n%% %s\n2 index /CharStrings %d dict dup begin\n" % (NOME.encode(), len(letra.getGlyphOrder())) + traços + b"end\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n"
    fim = b"\n" + (b"0" * 64 + b"\n") * 8 + b"cleartomark\n"
    return claro, cifrar(dentro, 55665), fim


def letras():
    """Cada formato de letra, sem dizer nada de que letra é qual, e com uma tabela que diz."""
    texto = "".join(t for *_, t in LINHAS)
    pequena = recorte(texto)
    ordem, tabela, mapa = pequena.getGlyphOrder(), pequena["cmap"].tables, pequena.getBestCmap()
    medidas = lambda f, chave, arquivo, bandeiras=4: f.ind(Dictionary({"/Type": Name.FontDescriptor, "/FontName": Name("/ABCDEF+" + junto()), "/Flags": bandeiras, "/FontBBox": Array([-200, -300, 1200, 1000]), "/ItalicAngle": 0, "/Ascent": 878, "/Descent": -210, "/CapHeight": 686, "/StemV": 80, "/" + chave: arquivo}))
    unicode = lambda pares, largo: latino("/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /" + junto() + " def %% " + NOME + "\n1 begincodespacerange <" + "00" * largo + "> <" + "ff" * largo + "> endcodespacerange\n" + str(len(pares)) + " beginbfchar\n" + "".join(f"<{c:0{2 * largo}x}> <{ord(t):04x}>\n" for c, t in pares) + "endbfchar endcmap end end")

    def larga(f, arquivo, chave, tipo, com_tabela):
        """Dois bytes por letra, pelo número do desenho."""
        b = "".join(f"BT /F2 {c} Tf {x} {y} Td <{''.join(f'{ordem.index(mapa[ord(s)]):04x}' for s in t)}> Tj ET\n" for x, y, c, t in LINHAS)
        filha = Dictionary(Type=Name.Font, Subtype=Name("/" + tipo), BaseFont=Name("/ABCDEF+" + junto()), CIDSystemInfo=Dictionary(Registry=String("Adobe"), Ordering=String("Identity"), Supplement=0), DW=1000, W=Array([0, Array(larguras(pequena, ordem))]), FontDescriptor=medidas(f, chave, arquivo))
        if tipo == "CIDFontType2":
            filha.CIDToGIDMap = Name.Identity
        f.recursos.Font = Dictionary(F2=f.ind(Dictionary(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name("/ABCDEF+" + junto()), Encoding=Name("/Identity-H"), DescendantFonts=Array([f.ind(filha)]))))
        if com_tabela:
            f.recursos.Font.F2.ToUnicode = f.fluxo(unicode([(ordem.index(mapa[ord(s)]), s) for s in sorted(set(texto))], 2))
        f.pagina(latino(b))

    def simples(f, arquivo, chave, tipo, bandeiras=32):
        """Um byte por letra, com os nomes delas em ordem de aparecer: a própria ordem conta o texto."""
        sinais = list(dict.fromkeys(texto))
        b = "".join(f"BT /F2 {c} Tf {x} {y} Td <{''.join(f'{sinais.index(s) + 33:02x}' for s in t)}> Tj ET\n" for x, y, c, t in LINHAS)
        f.recursos.Font = Dictionary(F2=f.ind(Dictionary(Type=Name.Font, Subtype=Name("/" + tipo), BaseFont=Name("/ABCDEF+" + junto()), FirstChar=33, LastChar=32 + len(sinais), Widths=Array(larguras(pequena, [mapa[ord(s)] for s in sinais])), Encoding=Dictionary(Type=Name.Encoding, Differences=Array([33] + [Name("/" + mapa[ord(s)]) for s in sinais])), FontDescriptor=medidas(f, chave, arquivo, bandeiras))))
        f.pagina(latino(b))

    ttf, cff = com_nome(pequena), em_cff(pequena)
    for nome, com_tabela in (("com-tabela", True), ("sem-tabela", False)):
        f = Folha()
        larga(f, f.fluxo(ttf, Length1=len(ttf)), "FontFile2", "CIDFontType2", com_tabela)
        f.guardar(f"letra-ttf-{nome}")
    f = Folha()
    larga(f, f.fluxo(cff, Subtype=Name.CIDFontType0C), "FontFile3", "CIDFontType0", True)
    f.guardar("letra-cff")
    f = Folha()
    simples(f, f.fluxo(cff, Subtype=Name.Type1C), "FontFile3", "Type1")
    f.guardar("letra-cff-simples")
    f = Folha()
    simples(f, f.fluxo(ttf, Length1=len(ttf)), "FontFile2", "TrueType")
    f.guardar("letra-ttf-simples")
    f = Folha()
    claro, dentro, fim = em_tipo1(pequena)
    simples(f, f.fluxo(claro + dentro + fim, Length1=len(claro), Length2=len(dentro), Length3=len(fim)), "FontFile", "Type1")
    f.guardar("letra-tipo1")
    # Uma que não vem no arquivo. Depois do ponto, o nome de um sinal pode dizer qualquer coisa: aqui, em que ordem ele veio.
    f = Folha()
    sinais = list(dict.fromkeys(texto))
    nomes = Array([33] + [Name(f"/{mapa[ord(s)]}.{i}") for i, s in enumerate(sinais)])
    f.recursos.Font = Dictionary(F2=f.ind(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica, FirstChar=33, LastChar=32 + len(sinais), Widths=Array([round(stringWidth(s, "Helvetica", 1000)) for s in sinais]), Encoding=Dictionary(Type=Name.Encoding, Differences=nomes))))
    f.pagina(latino("".join(f"BT /F2 {c} Tf {x} {y} Td <{''.join(f'{sinais.index(s) + 33:02x}' for s in t)}> Tj ET\n" for x, y, c, t in LINHAS)))
    f.guardar("letra-de-fora")

    def desenhada(inicio):
        """Cada letra é um desenho, e um deles é o nome inteiro, escrito com outra letra."""
        f = Folha()
        sinais = list(dict.fromkeys(texto))
        glifos, desenhos = pequena.getGlyphSet(), Dictionary()
        for i, s in enumerate(sinais):
            p = NoPdf(glifos)
            glifos[mapa[ord(s)]].draw(p)
            desenhos[f"/{junto()}{i}"] = f.fluxo(latino(f"{glifos[mapa[ord(s)]].width} 0 {inicio} % {NOME}\n{p.s}f"))
        desenhos["/inteiro"] = f.fluxo(latino(f"6000 0 0 -300 6000 1000 d1 BT /F1 1000 Tf ({NOME}) Tj ET"))
        escala = 1 / pequena["head"].unitsPerEm
        larg = [glifos[mapa[ord(s)]].width for s in sinais]
        f.recursos.Font = Dictionary(F1=f.letra, F3=f.ind(Dictionary(Type=Name.Font, Subtype=Name.Type3, FontBBox=[-200, -300, 1200, 1000], FontMatrix=[escala, 0, 0, escala, 0, 0], CharProcs=desenhos, Encoding=Dictionary(Type=Name.Encoding, Differences=Array([33] + [Name(f"/{junto()}{i}") for i in range(len(sinais))] + [Name.inteiro])), FirstChar=33, LastChar=33 + len(sinais), Widths=Array([*larg, 6000]), Resources=Dictionary(Font=Dictionary(F1=f.letra)), ToUnicode=f.fluxo(unicode([(i + 33, s) for i, s in enumerate(sinais)], 1)))))
        return f, latino("".join(f"BT /F3 {c} Tf {x} {y} Td <{''.join(f'{sinais.index(s) + 33:02x}' for s in t)}> Tj ET\n" for x, y, c, t in LINHAS))

    f, b = desenhada("-200 -300 1200 1000 d1")
    f.pagina(b)
    f.guardar("letra-desenhada")
    # Com cor própria. Na segunda página, escrita de lado, um texto que recorta: ela só pode virar imagem.
    f, b = desenhada("d0 0.1 0.2 0.5 rg")
    f.pagina(b)
    f.pagina(b"q 0 1 -1 0 400 0 cm\n" + b + b"BT 7 Tr /F3 11 Tf 50 60 Td <21> Tj ET Q\n", Rotate=90)
    f.guardar("letra-colorida")


def disfarces():
    """Nomes que contam o dado: de uma cor, de uma letra, de um recurso, e o dado escrito com traços e num fundo repetido."""
    f = Folha()
    cor = Array([Name.Separation, Name("/" + NOME), Name.DeviceRGB, Dictionary(FunctionType=2, Domain=[0, 1], C0=[1, 1, 1], C1=[0.8, 0.2, 0.1], N=1)])
    f.recursos.ColorSpace = Dictionary({"/" + junto(): cor})
    fundo = f.fluxo(latino(f"BT /F1 8 Tf 2 4 Td ({NOME}) Tj ET"), Type=Name.Pattern, PatternType=1, PaintType=1, TilingType=1, BBox=[0, 0, 60, 14], XStep=60, YStep=14, Resources=Dictionary(Font=Dictionary(F1=f.letra)))
    f.recursos.Pattern = Dictionary(Fundo=f.ind(fundo))
    f.desenho += latino(f"/{junto()} cs 1 scn 300 330 40 20 re f /Pattern cs /Fundo scn 50 60 180 42 re f 0 g\n")
    f.pagina()
    f.pagina(latino(f"BT /F1 11 Tf 50 340 Td (Aqui não há nome nenhum.) Tj ET /{junto()} cs 1 scn 300 330 40 20 re f"))
    f.guardar("disfarces")

    # A assinatura desenhada à mão, por cima da linha dela.
    f = Folha()
    traço = "0 0 0.6 RG 1.2 w 120 150 m 130 175 140 120 150 150 c 160 175 170 125 180 150 c 190 170 205 130 220 152 c S\n"
    f.desenho += latino(f"0.5 w 100 140 m 260 140 l S\nBT /F1 9 Tf 100 128 Td (Assinatura) Tj ET\n{traço}")
    f.pagina()
    f.guardar("tracos")


if __name__ == "__main__":
    for pessoa in PESSOAS:
        e(pessoa)
        for fazer in (no_arquivo, versao_antiga, em_pedacos, invisivel, repetido, giradas, fotos, escaneado, letras, disfarces):
            fazer()
