"""Faz os PDFs de testes/pdfs/pdf-a: os casos difíceis de converter em PDF/A. Tudo inventado.

Uso: python3 scripts/pdfs-para-pdf-a.py [nomes]  (precisa de LibreOffice, Chrome, pdflatex, xelatex, Ghostscript,
python-docx, pikepdf, reportlab, fonttools e Pillow)
Os PDFs prontos ficam guardados; só rode de novo para mudar algum, e então refaça também o juízo do veraPDF (ver o LEIA-ME).
"""
import io
import os
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

import pikepdf
from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw
from pikepdf import Array, Dictionary, Name, Stream, String

SAIDA = Path(__file__).resolve().parent.parent / "testes/pdfs/pdf-a"
LETRAS = Path("/usr/share/fonts/truetype")
TEXTO = ["A horta da vila abre cedo, e a água chega às seis.", "Ação, maçã, pão de ló e três chuchus à sombra.", "No fim do mês, a Marta anota quanto colheu."]
FEITOS = {}


def feito(f):
    FEITOS[f.__name__.replace("_", "-")] = f
    return f


# ---- As peças ----
def novo(titulo="A horta da vila"):
    pdf = pikepdf.new()
    pdf.docinfo["/Title"] = titulo
    pdf.docinfo["/Author"] = "Marta Ribeiro"
    pdf.docinfo["/CreationDate"] = "D:20260412093000-03'00'"
    return pdf


def pagina(pdf, desenho, recursos=None, tamanho=(595, 842), **mais):
    p = pdf.make_indirect(Dictionary(Type=Name.Page, MediaBox=Array([0, 0, *tamanho]), Resources=recursos or Dictionary(), Contents=pdf.make_stream(desenho if isinstance(desenho, bytes) else desenho.encode("latin-1"))))
    for k, v in mais.items():
        p[Name("/" + k)] = v
    pdf.pages.append(pikepdf.Page(p))
    return pdf.pages[-1].obj


def salvar(pdf, nome, **mais):
    pdf.save(SAIDA / f"{nome}.pdf", static_id=True, **({"object_stream_mode": pikepdf.ObjectStreamMode.preserve} | mais))


def pedaco(caminho, texto, **opcoes):
    """Só as letras do texto."""
    o = subset.Options()
    o.set(notdef_outline=True, hinting=False, layout_features=[], name_IDs=[1, 2, 6], legacy_cmap=True, symbol_cmap=True, glyph_names=False, retain_gids=False, recalc_timestamp=False)
    o.set(**opcoes)
    o.drop_tables += ["FFTM"]
    f = TTFont(caminho)
    s = subset.Subsetter(o)
    s.populate(text=texto)
    s.subset(f)
    f["head"].created = f["head"].modified = 3800000000
    b = io.BytesIO()
    f.save(b)
    return b.getvalue(), TTFont(io.BytesIO(b.getvalue()))


def descritor(pdf, nome, f, arquivo=None, chave="FontFile2", marcas=32, **mais):
    d = Dictionary(Type=Name.FontDescriptor, FontName=Name("/" + nome), Flags=marcas, ItalicAngle=0, StemV=80, CapHeight=700)
    if f is not None:
        k = 1000 / f["head"].unitsPerEm
        d.Ascent, d.Descent = round(f["hhea"].ascent * k), round(f["hhea"].descent * k)
        d.FontBBox = Array([round(getattr(f["head"], n) * k) for n in ("xMin", "yMin", "xMax", "yMax")])
    else:
        d.Ascent, d.Descent, d.FontBBox = 900, -200, Array([-200, -250, 1200, 950])
    if arquivo:
        d[Name("/" + chave)] = pdf.make_stream(arquivo, **mais)
    return pdf.make_indirect(d)


def simples(pdf, nome, caminho, texto, marcas=32, **mais):
    """TrueType de um byte por letra, na tabela do Windows."""
    dados, f = pedaco(caminho, texto)
    k, cmap = 1000 / f["head"].unitsPerEm, f.getBestCmap()
    larguras = [round(f["hmtx"][cmap[ord(bytes([c]).decode("cp1252", "replace"))]][0] * k) if ord(bytes([c]).decode("cp1252", "replace")) in cmap else 0 for c in range(32, 256)]
    return pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.TrueType, BaseFont=Name("/" + nome), Encoding=Name.WinAnsiEncoding, FirstChar=32, LastChar=255, Widths=Array(larguras), FontDescriptor=descritor(pdf, nome, f, dados, marcas=marcas, Length1=len(dados)), **mais))


def composta(pdf, nome, caminho, texto, mapa=True, **mais):
    """Dois bytes por letra: o número do desenho. Devolve a letra e quem escreve nela."""
    dados, f = pedaco(caminho, texto)
    k, cmap = 1000 / f["head"].unitsPerEm, f.getBestCmap()
    glifos = {c: f.getGlyphID(cmap[ord(c)]) for c in set(texto)}
    larguras = Array([])
    for c, g in sorted(glifos.items(), key=lambda x: x[1]):
        larguras.extend([g, Array([round(f["hmtx"][cmap[ord(c)]][0] * k)])])
    filha = Dictionary(Type=Name.Font, Subtype=Name.CIDFontType2, BaseFont=Name("/" + nome), CIDSystemInfo=Dictionary(Registry="Adobe", Ordering="Identity", Supplement=0), FontDescriptor=descritor(pdf, nome, f, dados, marcas=4, Length1=len(dados)), DW=1000, W=larguras, CIDToGIDMap=Name.Identity)
    mae = Dictionary(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name("/" + nome), Encoding=Name("/Identity-H"), DescendantFonts=Array([pdf.make_indirect(filha)]))
    if mapa:
        linhas = "\n".join(f"<{g:04X}> <{ord(c):04X}>" for c, g in sorted(glifos.items(), key=lambda x: x[1]))
        mae.ToUnicode = pdf.make_stream(f"/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n{len(glifos)} beginbfchar\n{linhas}\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend".encode())
    for k2, v in mais.items():
        mae[Name("/" + k2)] = v
    return pdf.make_indirect(mae), lambda s: "<" + "".join(f"{glifos[c]:04X}" for c in s) + ">"


def de_sempre(pdf, nome, tabela="WinAnsiEncoding"):
    d = Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name("/" + nome))
    if tabela:
        d.Encoding = Name("/" + tabela)
    return pdf.make_indirect(d)


def entre(s, tabela="cp1252"):
    b = s.encode(tabela)
    return "(" + "".join(chr(c) if 32 <= c < 127 and chr(c) not in "()\\" else f"\\{c:03o}" for c in b) + ")"


def linhas(textos, fonte="F1", corpo=13, x=72, y=760, passo=24):
    return "BT /%s %d Tf %d TL %d %d Td\n%s\nET\n" % (fonte, corpo, passo, x, y, "\n".join(f"{t} Tj T*" for t in textos))


def foto(tamanho=(320, 200)):
    im = Image.new("RGB", tamanho, (236, 224, 190))
    d = ImageDraw.Draw(im)
    l, a = tamanho
    for i in range(0, l, 4):
        d.line([(i, 0), (i, a)], fill=(120 + i * 90 // l, 150 + i * 60 // l, 70 + i * 40 // l), width=4)
    d.ellipse([l // 8, a // 5, l // 2, a - 20], fill=(196, 72, 40))
    d.rectangle([l * 5 // 8, a // 4, l - 30, a - 30], fill=(46, 92, 60))
    return im


def jpeg(im, **mais):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=70, **mais)
    return b.getvalue()


def figura(pdf, dados, im, cores, filtro=Name.DCTDecode, **mais):
    return pdf.make_stream(dados, Type=Name.XObject, Subtype=Name.Image, Width=im.width, Height=im.height, ColorSpace=cores, BitsPerComponent=8, Filter=filtro, **mais)


SERIFA, SEM = LETRAS / "liberation/LiberationSerif-Regular.ttf", LETRAS / "liberation/LiberationSans-Regular.ttf"
TODAS = "".join(sorted(set("".join(TEXTO))))


# ---- As letras ----
@feito
def letra_sem_mapa():
    """Letras que o PDF leva dentro, mas sem dizer que letra é cada desenho."""
    pdf = novo("Letra sem mapa")
    f1, e1 = composta(pdf, "AAAAAA+HortaSerifa", SERIFA, TODAS, mapa=False)
    f2, e2 = composta(pdf, "AAAAAB+HortaSem", SEM, TODAS, mapa=False)
    pagina(pdf, linhas([e1(t) for t in TEXTO]) + linhas([e2(t) for t in TEXTO], "F2", y=600), Dictionary(Font=Dictionary(F1=f1, F2=f2)))
    salvar(pdf, "letra-sem-mapa")


@feito
def letras_que_faltam():
    """Nenhuma letra vai dentro: as quatorze de sempre, as do Windows e uma que ninguém tem."""
    pdf = novo("Letras que faltam")
    d, r = "", Dictionary()
    y = 800
    for i, n in enumerate(["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic", "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"]):
        r[Name(f"/A{i}")] = de_sempre(pdf, n)
        d += linhas([entre(TEXTO[1] + " “Olá” € 10")], f"A{i}", 12, y=y)
        y -= 24
    r.S1, r.Z1 = de_sempre(pdf, "Symbol", None), de_sempre(pdf, "ZapfDingbats", None)
    d += linhas(["(abgdeSPW\\345\\362)"], "S1", 14, y=y) + linhas(["(abc4367\\244\\300)"], "Z1", 14, y=y - 24)
    y -= 60
    for i, (n, marcas) in enumerate([("Arial", 32), ("Arial,Bold", 32), ("ArialMT", 32), ("TimesNewRomanPS-BoldItalicMT", 98), ("CourierNew", 33), ("Calibri", 32), ("Verdana-Bold", 32), ("GardeniaVelha-Italic", 98)]):
        larguras = [500 + (c * 7) % 90 if n.startswith("Gard") else 600 if "Cour" in n else 560 for c in range(32, 256)]
        r[Name(f"/B{i}")] = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.TrueType, BaseFont=Name("/" + n), Encoding=Name.WinAnsiEncoding, FirstChar=32, LastChar=255, Widths=Array(larguras), FontDescriptor=descritor(pdf, n, None, marcas=marcas)))
        d += linhas([entre(TEXTO[1])], f"B{i}", 12, y=y)
        y -= 24
    pagina(pdf, d, Dictionary(Font=r))
    # Dois bytes por letra, sem a letra dentro, mas com o mapa.
    f, e = composta(pdf, "ArialMT", SEM, TODAS)
    del f.DescendantFonts[0].FontDescriptor.FontFile2
    pagina(pdf, linhas([e(t) for t in TEXTO]), Dictionary(Font=Dictionary(F1=f)))
    salvar(pdf, "letras-que-faltam")


@feito
def letra_do_japao():
    """Japonês sem a letra dentro: não há de onde tirar."""
    pdf = novo("Horta em japonês")
    filha = Dictionary(Type=Name.Font, Subtype=Name.CIDFontType0, BaseFont=Name("/HeiseiMin-W3"), CIDSystemInfo=Dictionary(Registry="Adobe", Ordering="Japan1", Supplement=2), DW=1000, FontDescriptor=descritor(pdf, "HeiseiMin-W3", None, marcas=6))
    f = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name("/HeiseiMin-W3-UniJIS-UTF16-H"), Encoding=Name("/UniJIS-UTF16-H"), DescendantFonts=Array([filha])))
    texto = "野菜の庭".encode("utf-16-be").hex().upper()
    pagina(pdf, linhas([f"<{texto}>"], corpo=24) + linhas([entre(t) for t in TEXTO], "F2", y=680), Dictionary(Font=Dictionary(F1=f, F2=de_sempre(pdf, "Helvetica"))))
    pagina(pdf, linhas([entre(t) for t in TEXTO], "F2"), Dictionary(Font=Dictionary(F2=de_sempre(pdf, "Helvetica"))))
    salvar(pdf, "letra-do-japao")


@feito
def letras_com_erro():
    """Larguras que não batem, índice errado, letra que não existe no arquivo dela, sinais soltos e tabelas trocadas."""
    pdf = novo("Letras com erro")
    r = Dictionary()
    r.F1 = simples(pdf, "AAAAAA+Larga", SEM, TODAS)
    r.F1.Widths = Array([int(w) + 40 if int(w) else 0 for w in r.F1.Widths])
    f2, e2 = composta(pdf, "AAAAAB+Trocada", SERIFA, TODAS)
    f2.DescendantFonts[0].DW = 777
    del f2.DescendantFonts[0].W
    f2.DescendantFonts[0].FontDescriptor.CIDSet = pdf.make_stream(b"\x80")
    del f2.DescendantFonts[0].CIDToGIDMap
    r.F2 = f2
    r.F3 = simples(pdf, "AAAAAC+Falta", SEM, "Ahortadvilbece,")  # faltam letras do texto
    r.F4 = simples(pdf, "AAAAAD+Simbolica", SEM, TODAS, marcas=4)  # diz que é de sinais e traz a tabela
    r.F5 = simples(pdf, "AAAAAE+Trocas", SEM, TODAS)
    r.F5.Encoding = Dictionary(Type=Name.Encoding, BaseEncoding=Name.WinAnsiEncoding, Differences=Array([65, Name.A, 97, Name.a, 200, Name("/g17"), Name("/inventada")]))
    r.F6 = simples(pdf, "AAAAAF+SemLarguras", SEM, TODAS)
    for c in ("Widths", "FirstChar", "LastChar"):
        del r.F6[Name("/" + c)]
    r.F7 = simples(pdf, "AAAAAG+SemTabela", SEM, TODAS)
    del r.F7.Encoding
    r.F8 = simples(pdf, "AAAAAH+Vazios", SEM, TODAS)
    d, y = "", 790
    for i in range(1, 9):
        texto = [e2(t) for t in TEXTO[:2]] if i == 2 else [entre(t if i not in (3,) else "A horta da vila abre cedo") for t in TEXTO[:2]]
        if i == 8:
            texto = [entre("A horta") [:-1] + "\\001\\002 da vila)"]  # códigos sem desenho
        d += linhas(texto, f"F{i}", 12, y=y, passo=20)
        y -= 62
    d += "BT 3 Tr /F3 12 Tf 72 120 Td (Chuva escondida) Tj ET\n"
    pagina(pdf, d, Dictionary(Font=r))
    salvar(pdf, "letras-com-erro")


@feito
def letra_de_tres_tipos():
    """Letras desenhadas dentro do próprio PDF, uma delas com cinza e com letra de outra dentro."""
    pdf = novo("Letras desenhadas")
    f1 = de_sempre(pdf, "Helvetica-Bold")
    folha = b"700 0 0 0 700 700 d1\n0 0 700 700 re f"
    gota = b"700 0 d0\n0.2 0.5 0.2 rg 350 0 m 700 350 l 350 700 l 0 350 l f\nBT /F1 300 Tf 1 g 250 240 Td (m) Tj ET"
    t3 = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type3, FontBBox=Array([0, 0, 700, 700]), FontMatrix=Array([0.001, 0, 0, 0.001, 0, 0]), CharProcs=Dictionary(folha=pdf.make_stream(folha), gota=pdf.make_stream(gota)), Encoding=Dictionary(Type=Name.Encoding, Differences=Array([97, Name.folha, Name.gota])), FirstChar=97, LastChar=98, Widths=Array([700, 700]), Resources=Dictionary(Font=Dictionary(F1=f1))))
    outro = pdf.make_indirect(Dictionary(t3))
    del outro.Resources  # os recursos ficam por conta da página
    pagina(pdf, linhas(["(ab)", "(ba)"], "T1", 40, passo=60) + linhas(["(ab)"], "T2", 40, y=600) + linhas([entre(TEXTO[0])], "F1", y=500), Dictionary(Font=Dictionary(F1=f1, T1=t3, T2=outro)))
    salvar(pdf, "letra-de-tres-tipos")


# ---- As cores ----
def de_quatro(im):
    return im.convert("CMYK")


@feito
def cores_de_impressao():
    """CMYK em texto, traço, foto do Photoshop, degradê e padrão; uma cor especial e tinta por cima de tinta."""
    pdf = novo("Cartaz para a gráfica")
    im = de_quatro(foto())
    crua = zlib.compress(im.tobytes())
    f1 = simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)
    r = Dictionary(Font=Dictionary(F1=f1))
    r.XObject = Dictionary(
        X1=figura(pdf, jpeg(im), im, Name.DeviceCMYK, Decode=Array([1, 0, 1, 0, 1, 0, 1, 0])),
        X2=figura(pdf, crua, im, Name.DeviceCMYK, Name.FlateDecode),
    )
    tinta = Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([0, 0, 0, 0]), C1=Array([0, 0.3, 0.9, 0.05]), N=1)
    especial = Array([Name.Separation, Name("/Mel 123"), Name.DeviceCMYK, tinta])
    duas = Array([Name.DeviceN, Array([Name.Cyan, Name("/Mel 123")]), Name.DeviceCMYK, pdf.make_stream(b"{ 0 exch dup 0.3 mul exch 0.9 mul 0.05 }", FunctionType=4, Domain=Array([0, 1, 0, 1]), Range=Array([0, 1] * 4))])
    r.ColorSpace = Dictionary(S1=especial, N1=duas)
    r.Shading = Dictionary(D1=Dictionary(ShadingType=2, ColorSpace=Name.DeviceCMYK, Coords=Array([72, 0, 500, 0]), Function=Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([0.7, 0, 0.6, 0]), C1=Array([0, 0.2, 0.8, 0]), N=1), Extend=Array([True, True])))
    r.Pattern = Dictionary(P1=pdf.make_stream(b"0.5 0 0.8 0.1 k 0 0 6 6 re f 0 0.6 0.6 0 k 6 6 6 6 re f", Type=Name.Pattern, PatternType=1, PaintType=1, TilingType=1, BBox=Array([0, 0, 12, 12]), XStep=12, YStep=12, Resources=Dictionary()))
    r.ExtGState = Dictionary(G1=Dictionary(Type=Name.ExtGState, OP=True, op=True, OPM=1), G2=Dictionary(Type=Name.ExtGState, OP=False, op=False, OPM=0))
    d = "0 0 0 1 k\n" + linhas([entre(t) for t in TEXTO]) + "q 200 0 0 125 72 540 cm /X1 Do Q\nq 200 0 0 125 300 540 cm /X2 Do Q\n"
    d += "q 72 480 428 40 re W n /D1 sh Q\n/Pattern cs /P1 scn 72 420 428 40 re f\n/S1 cs 0.8 scn 72 360 200 40 re f\n/N1 cs 0.5 0.6 scn 300 360 200 40 re f\n"
    d += "q /G1 gs 0.8 0 0 0 k 72 300 200 40 re f 0 0.7 0 0 k 120 290 100 60 re f Q\n1 0 0 rg 300 300 80 40 re f 0.5 g 400 300 80 40 re f\n"
    pagina(pdf, d, r)
    salvar(pdf, "cores-de-impressao")


@feito
def cores_ja_marcadas():
    """Cores que já dizem de que perfil são, tabela de cores, Lab, cinza calibrado e uma cor especial de duas caras."""
    pdf = novo("Cores marcadas")
    srgb, cmyk = perfis()
    rgb, tinta = pdf.make_stream(srgb, N=3, Alternate=Name.DeviceRGB), pdf.make_stream(cmyk, N=4, Alternate=Name.DeviceCMYK)
    im = foto((160, 100))
    paleta = im.quantize(16)
    cores = bytes(paleta.getpalette()[:48])
    f = Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([1, 1, 1]), C1=Array([0.9, 0.6, 0.1]), N=1)
    f2 = Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([1, 1, 1]), C1=Array([0.1, 0.4, 0.2]), N=1)
    r = Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)))
    r.ColorSpace = Dictionary(R=Array([Name.ICCBased, rgb]), K=Array([Name.ICCBased, tinta]), L=Array([Name.Lab, Dictionary(WhitePoint=Array([0.9505, 1, 1.089]), Range=Array([-100, 100, -100, 100]))]), C=Array([Name.CalGray, Dictionary(WhitePoint=Array([0.9505, 1, 1.089]), Gamma=2.2)]), M1=Array([Name.Separation, Name.Mel, Name.DeviceRGB, f]), M2=Array([Name.Separation, Name.Mel, Name.DeviceRGB, f2]))
    r.XObject = Dictionary(X1=figura(pdf, zlib.compress(paleta.tobytes()), im, Array([Name.Indexed, Name.DeviceRGB, 15, String(cores)]), Name.FlateDecode), X2=figura(pdf, zlib.compress(im.convert("L").tobytes()), im, Name.DeviceGray, Name.FlateDecode, Interpolate=True))
    d = "/R cs 0.2 0.3 0.1 sc\n" + linhas([entre(t) for t in TEXTO]) + "q 200 0 0 125 72 540 cm /X1 Do Q q 200 0 0 125 300 540 cm /X2 Do Q\n"
    for i, (n, v) in enumerate([("K", "0.1 0.5 0.8 0"), ("L", "60 40 30"), ("C", "0.4"), ("M1", "0.9"), ("M2", "0.9")]):
        d += f"/{n} cs {v} scn {72 + i * 90} 440 70 60 re f\n"
    pagina(pdf, d, r)
    salvar(pdf, "cores-ja-marcadas")


def perfis():
    from PIL import ImageCms
    pdfjs = Path(__file__).resolve().parent.parent / "node_modules/pdfjs-dist/iccs"
    b = bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    b[24:36] = bytes([7, 0xEA, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0])
    return bytes(b), (pdfjs / "CGATS001Compat-v2-micro.icc").read_bytes()


@feito
def transparencia():
    """Sombra macia, folha que se vê através, jeitos de misturar, máscara de foto e grupos de cores diferentes."""
    pdf = novo("Transparências")
    im = foto()
    mascara = Image.linear_gradient("L").resize(im.size)
    x1 = figura(pdf, jpeg(im), im, Name.DeviceRGB, SMask=figura(pdf, zlib.compress(mascara.tobytes()), mascara, Name.DeviceGray, Name.FlateDecode))
    grupo = lambda cores: Dictionary(S=Name.Transparency, CS=cores, I=True, K=False)
    luz = pdf.make_stream(b"/D1 sh", Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 595, 842]), Group=grupo(Name.DeviceGray), Resources=Dictionary(Shading=Dictionary(D1=Dictionary(ShadingType=2, ColorSpace=Name.DeviceGray, Coords=Array([72, 0, 500, 0]), Function=Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([0]), C1=Array([1]), N=1), Extend=Array([True, True])))))
    tinta = pdf.make_stream(b"/G2 gs 0.7 0 0.5 0 k 0 0 100 60 re f 0 0.6 0.6 0 k 50 20 100 60 re f", Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 160, 90]), Group=grupo(Name.DeviceCMYK), Resources=Dictionary(ExtGState=Dictionary(G2=Dictionary(ca=0.5, BM=Name.Normal))))
    gs = Dictionary(G1=Dictionary(ca=0.4, CA=0.4), G3=Dictionary(SMask=Dictionary(Type=Name.Mask, S=Name.Luminosity, G=luz)), G4=Dictionary(SMask=Name("/None")))
    d = linhas([entre(t) for t in TEXTO]) + "q 200 0 0 125 72 540 cm /X1 Do Q\nq 1 0 0 1 300 560 cm /X2 Do Q\n"
    d += "q /G3 gs 0.1 0.4 0.2 rg 72 460 428 50 re f Q\nq /G1 gs 0.9 0.2 0.1 rg 72 380 120 50 re f 0.1 0.2 0.9 rg 130 360 120 50 re f Q\n"
    for i, m in enumerate(["Multiply", "Screen", "Overlay", "Darken", "ColorDodge", "Difference", "Hue", "Luminosity"]):
        gs[Name(f"/B{i}")] = Dictionary(BM=Name("/" + m) if i % 2 else Array([Name("/" + m), Name("/Normal")]))
        d += f"q 0.8 0.7 0.3 rg {72 + i * 54} 290 40 40 re f /B{i} gs 0.3 0.5 0.7 rg {84 + i * 54} 275 40 40 re f Q\n"
    pagina(pdf, d, Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)), XObject=Dictionary(X1=x1, X2=tinta), ExtGState=gs))
    pagina(pdf, "q /G1 gs 0.9 0.2 0.1 rg 72 380 120 50 re f Q", Dictionary(ExtGState=Dictionary(G1=gs.G1)), Group=grupo(Name.DeviceCMYK))
    salvar(pdf, "transparencia")


# ---- O que sai e o que ganha aparência ----
def nota(pdf, tipo, onde, **mais):
    return pdf.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name("/" + tipo), Rect=Array(onde), **mais))


@feito
def anotacoes_de_fora():
    """Anotações de outros programas, de todo tipo, sem desenho próprio e sem dizer se vão para o papel."""
    pdf = novo("Anotado em outros programas")
    r = Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)))
    p = pagina(pdf, linhas([entre(t) for t in TEXTO]), r)
    q = lambda x1, y1, x2, y2: Array([x1, y2, x2, y2, x1, y1, x2, y1])
    dela = dict(T="Marta Ribeiro", M="D:20260412101500-03'00'")
    a = [
        nota(pdf, "Highlight", [72, 755, 200, 774], QuadPoints=q(72, 755, 200, 774), C=Array([1, 0.9, 0.3]), Contents="Conferir a hora", **dela),
        nota(pdf, "Underline", [72, 731, 200, 750], QuadPoints=q(72, 731, 200, 750), C=Array([0.2, 0.6, 0.3]), **dela),
        nota(pdf, "StrikeOut", [210, 731, 300, 750], QuadPoints=q(210, 731, 300, 750), C=Array([0.8, 0.2, 0.2]), **dela),
        nota(pdf, "Squiggly", [72, 707, 200, 726], QuadPoints=q(72, 707, 200, 726), C=Array([0.8, 0.2, 0.6]), **dela),
        nota(pdf, "Text", [520, 755, 540, 775], Contents="Trazer a mangueira nova", Name=Name.Comment, C=Array([1, 0.8, 0]), **dela),
        nota(pdf, "FreeText", [72, 600, 260, 640], Contents="Escrito na página: maçã e pão", DA="/Helv 12 Tf 0.1 0.2 0.6 rg", **dela),
        nota(pdf, "Line", [72, 560, 260, 580], L=Array([76, 570, 256, 570]), LE=Array([Name.OpenArrow, Name("/None")]), C=Array([0, 0, 0.8]), BS=Dictionary(W=2), **dela),
        nota(pdf, "Square", [300, 560, 380, 640], C=Array([0, 0.5, 0]), IC=Array([0.9, 1, 0.9]), BS=Dictionary(W=3), **dela),
        nota(pdf, "Circle", [400, 560, 480, 640], C=Array([0, 1, 1, 0]), **dela),
        nota(pdf, "Polygon", [72, 460, 172, 540], Vertices=Array([76, 464, 168, 464, 122, 536]), C=Array([0.5, 0, 0.5]), **dela),
        nota(pdf, "PolyLine", [200, 460, 300, 540], Vertices=Array([204, 464, 250, 536, 296, 464]), C=Array([0.5, 0, 0.5]), **dela),
        nota(pdf, "Ink", [320, 460, 480, 540], InkList=Array([Array([324, 464, 360, 530, 400, 470, 476, 536])]), C=Array([0.1, 0.1, 0.1]), BS=Dictionary(W=1.5), CA=0.6, **dela),
        nota(pdf, "Stamp", [72, 380, 220, 430], Name=Name.Approved, **dela),
        nota(pdf, "Caret", [300, 755, 310, 770], Contents="falta uma vírgula", **dela),
        nota(pdf, "Highlight", [72, 755, 90, 774], QuadPoints=q(72, 755, 90, 774), F=2, Contents="Escondida", **dela),
        nota(pdf, "Link", [210, 755, 300, 774], A=Dictionary(S=Name.URI, URI="https://exemplo.com.br/horta"), Border=Array([0, 0, 0])),
        nota(pdf, "Link", [210, 707, 300, 726], A=Dictionary(S=Name.Launch, F="regas.exe")),
    ]
    a[4].Popup = nota(pdf, "Popup", [400, 650, 560, 740], Parent=a[4])
    a += [a[4].Popup, nota(pdf, "Text", [520, 755, 540, 775], IRT=a[4], Contents="Já trouxe", T="João Prado", M="D:20260413080000-03'00'")]
    p.Annots = Array(a)
    salvar(pdf, "anotacoes-de-fora")


def pdf_a_pronto():
    """Um PDF/A-2b feito pelo Ghostscript."""
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        pdf = novo("Lista de sementes")
        pagina(pdf, "0 0 0 rg\n" + linhas([entre(x) for x in TEXTO]), Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS))))
        pdf.save(t / "a.pdf", static_id=True)
        (t / "srgb.icc").write_bytes(perfis()[0])
        (t / "def.ps").write_text("%!\n[/_objdef {icc} /type /stream /OBJ pdfmark\n[{icc} <</N 3>> /PUT pdfmark\n[{icc} (" + str(t / "srgb.icc") + ") (r) file /PUT pdfmark\n[/_objdef {oi} /type /dict /OBJ pdfmark\n[{oi} <</Type /OutputIntent /S /GTS_PDFA1 /DestOutputProfile {icc} /OutputConditionIdentifier (sRGB)>> /PUT pdfmark\n[{Catalog} <</OutputIntents [{oi}]>> /PUT pdfmark\n")
        subprocess.run(["gs", "-q", "-dPDFA=2", "-dBATCH", "-dNOPAUSE", "-dPDFACompatibilityPolicy=1", "-sColorConversionStrategy=RGB", "-sDEVICE=pdfwrite", f"--permit-file-read={t}/", f"-sOutputFile={t / 'b.pdf'}", str(t / "def.ps"), str(t / "a.pdf")], check=True)
        return (t / "b.pdf").read_bytes()


@feito
def do_ghostscript():
    """Já é PDF/A-2b, de verdade."""
    (SAIDA / "do-ghostscript.pdf").write_bytes(pdf_a_pronto())


@feito
def som_video_e_anexos():
    """JavaScript, som, vídeo, cena em 3D, um anexo que é PDF/A e outro que não é."""
    pdf = novo("Horta com som")
    r = Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)))
    p = pagina(pdf, linhas([entre(t) for t in TEXTO]), r, AA=Dictionary(O=Dictionary(S=Name.JavaScript, JS="app.alert('oi')")))
    arquivo = lambda nome, dados, tipo: pdf.make_indirect(Dictionary(Type=Name.Filespec, F=nome, EF=Dictionary(F=pdf.make_stream(dados, Type=Name.EmbeddedFile, Subtype=Name("/" + tipo)))))
    cara = pdf.make_stream(b"0.2 0.4 0.3 rg 0 0 120 80 re f 1 g 45 20 m 45 60 l 80 40 l f", Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 120, 80]), Resources=Dictionary())
    p.Annots = Array([
        nota(pdf, "Sound", [72, 640, 92, 660], F=4, Sound=pdf.make_stream(bytes(800), Type=Name.Sound, R=8000, B=8, C=1), Contents="Canto do sabiá", AP=Dictionary(N=cara)),
        nota(pdf, "Movie", [120, 600, 240, 680], F=4, Movie=Dictionary(F="rega.avi"), AP=Dictionary(N=cara)),
        nota(pdf, "Screen", [260, 600, 380, 680], F=4, AP=Dictionary(N=cara), A=Dictionary(S=Name.Rendition, OP=0)),
        nota(pdf, "3D", [400, 600, 520, 680], F=4, AP=Dictionary(N=cara)),
        nota(pdf, "FileAttachment", [72, 560, 92, 580], F=4, FS=arquivo("regas.csv", b"dia;litros\n1;30\n", "text#2Fcsv"), Contents="A planilha das regas"),
        nota(pdf, "Link", [72, 700, 200, 720], A=Dictionary(S=Name.JavaScript, JS="app.beep(0)", Next=Dictionary(S=Name.URI, URI="https://exemplo.com.br"))),
        nota(pdf, "Link", [210, 700, 300, 720], A=Dictionary(S=Name.Named, N=Name.Print)),
    ])
    pdf.Root.Names = Dictionary(EmbeddedFiles=Dictionary(Names=Array(["regas.txt", arquivo("regas.txt", b"Um balde por canteiro.", "text#2Fplain"), "sementes.pdf", arquivo("sementes.pdf", pdf_a_pronto(), "application#2Fpdf")])), JavaScript=Dictionary(Names=Array(["inicio", Dictionary(S=Name.JavaScript, JS="var a = 1;")])))
    pdf.Root.OpenAction = Dictionary(S=Name.JavaScript, JS="app.alert('bom dia')")
    pdf.Root.AA = Dictionary(WC=Dictionary(S=Name.JavaScript, JS="app.alert('tchau')"))
    salvar(pdf, "som-video-e-anexos")


@feito
def camadas():
    """Camadas sem nome na lista, uma apagada, outra que só aparece no papel."""
    pdf = novo("Planta da horta em camadas")
    camada = lambda n: pdf.make_indirect(Dictionary(Type=Name.OCG, Name=n))
    a, b, c = camada("Canteiros"), camada("Canos"), camada("Marca do papel")
    c.Usage = Dictionary(Print=Dictionary(PrintState=Name.ON), View=Dictionary(ViewState=Name.OFF))
    pdf.Root.OCProperties = Dictionary(OCGs=Array([a, b, c]), D=Dictionary(ON=Array([a]), OFF=Array([b, c]), Order=Array([a]), AS=Array([Dictionary(Event=Name.Print, OCGs=Array([c]), Category=Array([Name.Print]))])), Configs=Array([Dictionary(Name="Só os canos", OFF=Array([a])), Dictionary(Name="Só os canos")]))
    d = "/OC /A BDC 0.3 0.6 0.3 rg 72 500 200 150 re f EMC\n/OC /B BDC 0.2 0.3 0.9 rg 100 400 20 300 re f EMC\n/OC /C BDC 0.9 0.2 0.2 rg 300 500 100 50 re f EMC\n0 g\n" + linhas([entre(t) for t in TEXTO])
    pagina(pdf, d, Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)), Properties=Dictionary(A=a, B=b, C=c)))
    salvar(pdf, "camadas")


@feito
def de_antigamente():
    """Compressão LZW, fotos escritas dentro do desenho, ajustes de gráfica, PostScript e a tabela do Mac."""
    pdf = novo("Boletim antigo")
    im = foto((80, 50))
    r = Dictionary(Font=Dictionary(F1=de_sempre(pdf, "Times-Roman", "MacRomanEncoding"), F2=de_sempre(pdf, "Helvetica", "StandardEncoding"), F3=de_sempre(pdf, "Courier", None)))
    r.XObject = Dictionary(X1=pdf.make_stream(lzw(im.tobytes()), Type=Name.XObject, Subtype=Name.Image, Width=80, Height=50, ColorSpace=Name.DeviceRGB, BitsPerComponent=8, Filter=Name.LZWDecode, Interpolate=True, Alternates=Array([])), P1=pdf.make_stream(b"%!PS\n", Type=Name.XObject, Subtype=Name.PS))
    r.ExtGState = Dictionary(G1=Dictionary(TR=Name.Identity, HT=Dictionary(Type=Name.Halftone, HalftoneType=1, HalftoneName="Tela", Frequency=60, Angle=45, SpotFunction=Name.Round), RI=Name("/Inventado")), G2=Dictionary(TR2=Name.Identity, HTP=Array([0, 0])))
    dentro = lzw(im.convert("L").tobytes())
    d = ("/G1 gs /G2 gs /Inventado ri\n" + linhas([entre(t, "mac_roman") for t in TEXTO]) + linhas(["(The garden opens early)"], "F2", y=660) + linhas(["(1 2 3 4 5)"], "F3", y=630) + "q 160 0 0 100 72 500 cm /X1 Do Q /P1 Do\n").encode("latin-1")
    d += b"q 160 0 0 100 260 500 cm\nBI /W 80 /H 50 /CS /G /BPC 8 /F /LZW /I true ID " + dentro + b"\nEI Q\nBX 1 2 inventado EX\n"
    p = pagina(pdf, d, r)
    p.Contents = pdf.make_stream(lzw(d), Filter=Name.LZWDecode)
    salvar(pdf, "de-antigamente", object_stream_mode=pikepdf.ObjectStreamMode.disable, min_version="1.2", stream_decode_level=pikepdf.StreamDecodeLevel.none, compress_streams=False)


def lzw(dados):
    """A compressão dos anos 90, com o tamanho dos códigos mudando cedo."""
    tabela, saida, buffer, bits, largura = {bytes([i]): i for i in range(256)}, bytearray(), 0, 0, 9

    def por(codigo):
        nonlocal buffer, bits
        buffer, bits = buffer << largura | codigo, bits + largura
        while bits >= 8:
            bits -= 8
            saida.append(buffer >> bits & 255)
        buffer &= (1 << bits) - 1

    por(256)
    proximo, atual = 258, b""
    for x in dados:
        novo_ = atual + bytes([x])
        if novo_ in tabela:
            atual = novo_
            continue
        por(tabela[atual])
        tabela[novo_] = proximo
        proximo += 1
        if proximo + 1 > 1 << largura and largura < 12:
            largura += 1
        if proximo >= 4094:
            por(256)
            tabela, proximo, largura = {bytes([i]): i for i in range(256)}, 258, 9
        atual = bytes([x])
    if atual:
        por(tabela[atual])
    por(257)
    if bits:
        saida.append(buffer << 8 - bits & 255)
    return bytes(saida)


@feito
def folhas_estranhas():
    """Recursos que ficam na lista das páginas, "q" sem par, comando que não existe e uma página sem nada."""
    pdf = novo("Folhas estranhas")
    f1 = simples(pdf, "AAAAAA+HortaSem", SEM, TODAS)
    dentro = pdf.make_stream(linhas([entre(TEXTO[2])], y=20, x=0), Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 400, 60]))  # sem recursos
    a = pagina(pdf, "Q Q q q q 0 0 1 rg\n" + linhas([entre(t) for t in TEXTO]) + "1 0 0 1 72 600 cm /X1 Do\nfoo 1 2 bar\n")
    b = pagina(pdf, "q " * 40 + "0.3 g 72 600 100 100 re f " + "Q " * 40 + linhas([entre(t) for t in TEXTO]))
    c = pagina(pdf, "")
    del c.Contents
    for p in (a, b):
        del p.Resources
    pdf.Root.Pages.Resources = Dictionary(Font=Dictionary(F1=f1), XObject=Dictionary(X1=dentro))
    salvar(pdf, "folhas-estranhas")


@feito
def folha_enorme():
    """Um painel de mais de cinco metros: não cabe em PDF/A nenhum."""
    pdf = novo("Painel da feira")
    pagina(pdf, linhas([entre(t) for t in TEXTO], corpo=300, y=14000, passo=700), Dictionary(Font=Dictionary(F1=simples(pdf, "AAAAAA+HortaSem", SEM, TODAS))), tamanho=(15000, 15000))
    salvar(pdf, "folha-enorme")


@feito
def fotos_modernas():
    """JPEG 2000 em cores, em cinza e com transparência, e um preto e branco de fax."""
    pdf = novo("Fotos da horta")
    im = foto()
    guardar = lambda i, tipo, **m: (lambda b: (i.save(b, tipo, **m), b.getvalue())[1])(io.BytesIO())
    jpx = lambda i, **m: pdf.make_stream(guardar(i, "JPEG2000", **m), Type=Name.XObject, Subtype=Name.Image, Width=i.width, Height=i.height, Filter=Name.JPXDecode)
    transparente = im.convert("RGBA")
    transparente.putalpha(Image.linear_gradient("L").resize(im.size))
    x3 = jpx(transparente)
    x3.SMaskInData = 1
    fax = im.convert("1")
    tif = Image.open(io.BytesIO(guardar(fax, "TIFF", compression="group4")))
    b = io.BytesIO(guardar(fax, "TIFF", compression="group4"))
    b.seek(tif.tag_v2[273][0])
    x4 = pdf.make_stream(b.read(tif.tag_v2[279][0]), Type=Name.XObject, Subtype=Name.Image, Width=im.width, Height=im.height, ColorSpace=Name.DeviceGray, BitsPerComponent=1, Filter=Name.CCITTFaxDecode, DecodeParms=Dictionary(K=-1, Columns=im.width, Rows=im.height))
    d = "".join(f"q 200 0 0 125 {72 + i % 2 * 230} {640 - i // 2 * 160} cm /X{i + 1} Do Q\n" for i in range(4))
    pagina(pdf, d, Dictionary(XObject=Dictionary(X1=jpx(im), X2=jpx(im.convert("L")), X3=x3, X4=x4)))
    salvar(pdf, "fotos-modernas")


@feito
def so_diz_que_e():
    """A ficha diz que é PDF/A-2b, mas a letra não vai dentro."""
    pdf = novo("Edital da horta")
    pagina(pdf, linhas([entre(t) for t in TEXTO]), Dictionary(Font=Dictionary(F1=de_sempre(pdf, "Helvetica"))))
    with pdf.open_metadata() as m:
        m.register_xml_namespace("http://www.aiim.org/pdfa/ns/id/", "pdfaid")
        m["pdfaid:part"], m["pdfaid:conformance"] = "2", "B"
    salvar(pdf, "so-diz-que-e")


# ---- Dos programas ----
def documento():
    from docx import Document
    from docx.shared import Pt, RGBColor
    d = Document()
    d.core_properties.title, d.core_properties.author = "Regulamento da horta", "Marta Ribeiro"
    d.styles["Normal"].font.name = "Carlito"
    d.add_heading("Regulamento da horta", 1)
    for t in TEXTO:
        p = d.add_paragraph(t + " ")
        r = p.add_run("A chave fica com o vizinho.")
        r.bold, r.font.name, r.font.color.rgb = True, "Liberation Serif", RGBColor(0x2E, 0x5C, 0x3C)
    d.add_paragraph("Trazer luva", style="List Bullet")
    d.add_paragraph("Trazer chapéu", style="List Bullet")
    t = d.add_table(2, 3, style="Table Grid")
    for i, c in enumerate(["Canteiro", "Rega", "Colheita", "Alface", "2 baldes", "maio"]):
        t.cell(i // 3, i % 3).text = c
    b = io.BytesIO(jpeg(foto()))
    d.add_picture(b, width=Pt(200))
    return d


def do_office(nome, filtro):
    with tempfile.TemporaryDirectory() as t:
        documento().save(f"{t}/d.docx")
        subprocess.run(["soffice", "--headless", f"-env:UserInstallation=file://{t}/perfil", "--convert-to", filtro, "--outdir", t, f"{t}/d.docx"], check=True, capture_output=True)
        (SAIDA / f"{nome}.pdf").write_bytes(Path(t, "d.pdf").read_bytes())


@feito
def do_libreoffice():
    do_office("do-libreoffice", "pdf")


@feito
def do_libreoffice_a2():
    """O LibreOffice também faz PDF/A."""
    do_office("do-libreoffice-a2", 'pdf:writer_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"2"}}')


@feito
def do_libreoffice_a1():
    do_office("do-libreoffice-a1", 'pdf:writer_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"1"}}')


@feito
def do_libreoffice_a3():
    do_office("do-libreoffice-a3", 'pdf:writer_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"3"}}')


@feito
def do_word():
    """Escrito como o Word escreve: letra de um byte para o texto comum e de dois para os sinais, e a estrutura por dentro."""
    pdf = novo("Ata da reunião")
    pdf.docinfo["/Creator"] = pdf.docinfo["/Producer"] = "Microsoft® Word para Microsoft 365"
    todas = TODAS + "–•✓ReuniãoAta"
    calibri = LETRAS / "crosextra/Carlito-Regular.ttf"
    f1 = simples(pdf, "BCDEEE+Carlito", calibri, todas, Name=Name.F1)
    f1.FontDescriptor.AvgWidth, f1.FontDescriptor.MaxWidth, f1.FontDescriptor.FontWeight, f1.FontDescriptor.XHeight, f1.FontDescriptor.Leading, f1.FontDescriptor.StemV = 521, 1743, 400, 250, 0, 52
    f2, e2 = composta(pdf, "BCDFEE+DejaVuSans", LETRAS / "dejavu/DejaVuSans.ttf", "•✓– ")
    f3 = de_sempre(pdf, "Times-Roman")
    im = foto()
    gs = Dictionary(GS7=Dictionary(Type=Name.ExtGState, BM=Name.Normal, ca=1), GS8=Dictionary(Type=Name.ExtGState, BM=Name.Normal, CA=1))
    d = "/P <</MCID 0>> BDC q\n0.000008871 0 595.32 841.92 re\nW* n\nBT\n/F1 20.04 Tf\n1 0 0 1 72 760 Tm\n/GS7 gs\n0.18 0.33 0.59 rg\n/GS8 gs\n0.18 0.33 0.59 RG\n[" + entre("Ata da ")[:-1] + ")3(" + entre("reunião")[1:] + "] TJ\nET\nQ\n EMC\n"
    for i, t in enumerate(TEXTO):
        d += f"/P <</MCID {i + 1}>> BDC q\n0.000008871 0 595.32 841.92 re\nW* n\nBT\n/F2 11.04 Tf\n1 0 0 1 72 {700 - i * 24} Tm\n0 g\n0 G\n{e2('•')} Tj\nET\nQ\nq\n0.000008871 0 595.32 841.92 re\nW* n\nBT\n/F1 11.04 Tf\n1 0 0 1 90 {700 - i * 24} Tm\n0 g\n0 G\n[{entre(t)}] TJ\nET\nQ\nBT /F3 11.04 Tf 1 0 0 1 400 {700 - i * 24} Tm ( ) Tj ET\n EMC\n"
    d += "/Figure <</MCID 4>> BDC q\n240 0 0 150 72 460 cm\n/Image9 Do Q\n EMC\n"
    p = pagina(pdf, d, Dictionary(Font=Dictionary(F1=f1, F2=f2, F3=f3), ExtGState=gs, XObject=Dictionary(Image9=figura(pdf, jpeg(im), im, Name.DeviceRGB, Interpolate=True)), ProcSet=Array([Name.PDF, Name.Text])), Group=Dictionary(Type=Name.Group, S=Name.Transparency, CS=Name.DeviceRGB), Tabs=Name.S, StructParents=0)
    raiz = pdf.make_indirect(Dictionary(Type=Name.StructTreeRoot))
    doc = pdf.make_indirect(Dictionary(Type=Name.StructElem, S=Name.Document, P=raiz))
    filhos = [pdf.make_indirect(Dictionary(Type=Name.StructElem, S=Name.Figure if i == 4 else Name.P, P=doc, Pg=p, K=i)) for i in range(5)]
    filhos[4].Alt = "Canteiro visto de cima"
    doc.K, raiz.K = Array(filhos), Array([doc])
    raiz.ParentTree = pdf.make_indirect(Dictionary(Nums=Array([0, Array(filhos)])))
    raiz.RoleMap = Dictionary(Footnote=Name.Note, Chart=Name.Sect)
    pdf.Root.StructTreeRoot, pdf.Root.MarkInfo, pdf.Root.Lang = raiz, Dictionary(Marked=True), "pt-BR"
    salvar(pdf, "do-word", min_version="1.7")


LATEX = r"""\documentclass[12pt,a4paper]{article}
PREAMBULO
\usepackage{amsmath,graphicx}
\usepackage[colorlinks=true]{hyperref}
\hypersetup{pdftitle={Contas da horta},pdfauthor={Marta Ribeiro}}
\begin{document}
\section{As regas}\label{sec:regas}
A horta da vila abre cedo, e a água chega às seis. Ação, maçã, pão de ló e três chuchus à sombra.\footnote{Contados na sexta-feira.}
\begin{equation} V = \sum_{i=1}^{n} \frac{\pi r_i^2 h_i}{4} \le \sqrt{\int_0^1 f(x)\,dx} \end{equation}
O volume $V$ é a soma dos baldes, com \textit{oito} canteiros, \textbf{dois} canos e \texttt{um} registro. Ver a seção~\ref{sec:regas} e \url{https://exemplo.com.br}.
\begin{tabular}{|l|r|}\hline Alface & 12\\ Couve & 7\\ \hline\end{tabular}
\end{document}
"""


def do_tex(nome, programa, preambulo):
    with tempfile.TemporaryDirectory() as t:
        Path(t, "a.tex").write_text(LATEX.replace("PREAMBULO", preambulo))
        for _ in range(2):
            subprocess.run([programa, "-interaction=nonstopmode", "a.tex"], cwd=t, check=True, capture_output=True, env=os.environ | {"SOURCE_DATE_EPOCH": "1776000000", "FORCE_SOURCE_DATE": "1"})
        (SAIDA / f"{nome}.pdf").write_bytes(Path(t, "a.pdf").read_bytes())


@feito
def do_latex():
    do_tex("do-latex", "pdflatex", r"\usepackage[T1]{fontenc}\usepackage[utf8]{inputenc}\usepackage[brazil]{babel}\usepackage{lmodern}")


@feito
def do_latex_antigo():
    """As letras são as Computer Modern de antes, com o acento posto por cima."""
    do_tex("do-latex-antigo", "pdflatex", r"\usepackage[OT1]{fontenc}\usepackage[utf8]{inputenc}")


@feito
def do_latex_em_pontos():
    """As letras são desenhos de pontinhos (Type 3)."""
    do_tex("do-latex-em-pontos", "pdflatex", r"\pdfmapfile{}\usepackage[OT1]{fontenc}\usepackage[utf8]{inputenc}")


@feito
def do_xelatex():
    do_tex("do-xelatex", "xelatex", r"\usepackage{fontspec}\setmainfont{Latin Modern Roman}\setsansfont{Liberation Sans}\setmonofont{DejaVu Sans Mono}")


@feito
def do_chrome():
    html = """<!doctype html><html lang=pt-BR><title>Horta na internet</title><style>body{font:16px Carlito}h1{font-family:'Liberation Serif';color:#2e5c3c}
    .f{background:linear-gradient(90deg,#e8b33a88,#2e5c3c88);padding:20px;border-radius:12px;box-shadow:0 4px 12px #0004;opacity:.8}</style>
    <h1>A horta da vila</h1><p>%s</p><p class=f>%s <a href="https://exemplo.com.br">Ver a página</a></p><p>%s ✓ → 🌱</p><button>Reservar</button>
    <svg width=200 height=80><circle cx=40 cy=40 r=30 fill=#c44828 fill-opacity=.6 /><rect x=50 y=10 width=80 height=50 fill=none stroke=#222 stroke-dasharray="4 2"/></svg>""" % tuple(TEXTO)
    with tempfile.TemporaryDirectory() as t:
        Path(t, "a.html").write_text(html)
        subprocess.run([os.environ.get("CHROME", "/usr/bin/google-chrome"), "--headless", "--no-sandbox", f"--user-data-dir={t}/perfil", "--no-pdf-header-footer", f"--print-to-pdf={SAIDA / 'do-chrome.pdf'}", f"file://{t}/a.html"], check=True, capture_output=True)


@feito
def do_reportlab():
    """Um sistema que imprime relatórios: letras de sempre, links e sumário."""
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(str(SAIDA / "do-reportlab.pdf"), invariant=1)
    c.setTitle("Relatório da horta (junho)")
    c.setAuthor("João Prado")
    c.setSubject("Colheita & regas <2026>")
    c.setKeywords("horta, água")
    for n in range(3):
        c.bookmarkPage(f"p{n}")
        c.addOutlineEntry(f"Parte {n + 1}: ação", f"p{n}")
        c.setFont("Times-Bold", 18)
        c.drawString(72, 760, f"Parte {n + 1}")
        c.setFont("Helvetica", 11)
        for i, t in enumerate(TEXTO):
            c.drawString(72, 720 - i * 20, t)
        c.setFont("Courier", 10)
        c.drawString(72, 640, "2026-06-12  R$ 1.234,56  ç ã õ")
        c.linkURL("https://exemplo.com.br", (72, 700, 200, 712))
        c.showPage()
    c.save()


@feito
def cifrado():
    """O relatório trancado contra cópia, que abre sem pedir senha."""
    with pikepdf.open(SAIDA / "do-reportlab.pdf") as pdf:
        pdf.save(SAIDA / "cifrado.pdf", encryption=pikepdf.Encryption(owner="vaso", user="", R=6), static_id=True)


@feito
def com_erro_de_escrita():
    """Um arquivo mal escrito: texto antes do começo e depois do fim, linhas coladas, tamanho errado e números de casa ímpar."""
    corpo = b"0 0 0 rg BT /F1 14 Tf 72 700 Td (A horta da vila) Tj <41206D6163E3> Tj ET"
    objetos = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>", b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", b"<< /Length %d >>\nstream\r" % (len(corpo) + 3) + corpo + b"endstream", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", b"<< /Title <486F7274612> /Author (Marta) >>"]
    b, lugares = b"lixo\n%PDF-1.4\n", []
    for i, o in enumerate(objetos):
        lugares.append(len(b))
        b += b"%d  0 obj " % (i + 1) + o + b" endobj\n"
    x = len(b)
    b += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1) + b"".join(b"%010d 00000 n \n" % l for l in lugares) + b"trailer\n<< /Size %d /Root 1 0 R /Info 6 0 R >>\nstartxref\n%d\n%%%%EOF\nmais lixo depois do fim\n" % (len(objetos) + 1, x)
    (SAIDA / "com-erro-de-escrita.pdf").write_bytes(b)


if __name__ == "__main__":
    SAIDA.mkdir(parents=True, exist_ok=True)
    for nome in sys.argv[1:] or FEITOS:
        print(nome)
        FEITOS[nome]()
