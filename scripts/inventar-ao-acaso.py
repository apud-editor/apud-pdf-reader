"""Inventa PDFs do nada, com peças sorteadas: letras de todo tipo, texto à vista e sem tinta, sinais que não existem, cores,
figuras, formas, anotações, campos, ações e camadas. É a outra prova do PDF em PDF/A: ver scripts/estragar-ao-acaso.py.

  python3 scripts/inventar-ao-acaso.py <saída> [quantos] [semente]     (precisa de pikepdf, fonttools e Pillow)

Todos abrem num leitor. A mesma semente faz sempre os mesmos.
"""
import io
import random
import sys
import warnings
import zlib
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path

import pikepdf
from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image, ImageCms
from pikepdf import Array, Dictionary, Name, String

SAIDA = Path(sys.argv[1])
QUANTOS, SEMENTE = (int(n) for n in (sys.argv[2:] + ["3000", "1"][len(sys.argv) - 2:]))
RAIZ = Path(__file__).resolve().parent.parent
LETRAS = sorted((RAIZ / "src/leitura/motor/letras").glob("*.ttf"))
TIPO1 = sorted((RAIZ / "src-tauri/caixas/oficina/letra/foxit").glob("*.pfb"))
DE_SEMPRE = "Helvetica Helvetica-Bold Helvetica-Oblique Times-Roman Times-BoldItalic Courier Courier-Bold Symbol ZapfDingbats".split()
OUTRAS = "Arial ArialMT Arial,Bold TimesNewRoman TimesNewRomanPSMT CourierNew Verdana Garamond Calibri Horta ABCDEF+Horta MinhaLetra-Itálica".split()
SINAIS = """space exclam quotedbl A B C a b c ccedilla Ccedilla aacute atilde Aacute one two bullet Euro quoteright quotedblleft fi endash minus
    nbspace sfthyphen .notdef g20 uni00E7 u1F600 afii10017 alpha summation horta""".split()
FRASES = ["A horta da vila abre cedo", "Ação, maçã e pão de ló", "antes\tdepois", "linha\noutra", "zero\0aqui", "um\x01dois", "fim\r", "\xa0\xad\x7f\x80\x81", "R$ 5,00 (€)", "", " ", "***", "\\()"]


@lru_cache(None)
def recorte(i, tabela):
    """Uma letra TrueType pequena, com uma tabela ou outra."""
    o = subset.Options()
    o.set(notdef_outline=True, hinting=False, layout_features=[], legacy_cmap=True, symbol_cmap=True, glyph_names=False, recalc_timestamp=False)
    o.drop_tables += ["FFTM"]
    f = TTFont(LETRAS[i])
    s = subset.Subsetter(o)
    s.populate(text="".join(FRASES) + "0123456789")
    s.subset(f)
    if tabela == "nenhuma":
        del f["cmap"]
    elif tabela == "simbolo":
        for t in f["cmap"].tables:
            t.platformID, t.platEncID = 3, 0
            if t.format == 4:
                t.cmap = {0xF000 + (c & 255): g for c, g in t.cmap.items() if c < 256}
        f["cmap"].tables = [t for t in f["cmap"].tables if t.format == 4][:1]
    b = io.BytesIO()
    f.save(b)
    f = TTFont(io.BytesIO(b.getvalue()))
    ordem = f.getGlyphOrder()
    cmap = TTFont(LETRAS[i]).getBestCmap() if tabela != "certa" else f.getBestCmap()
    return b.getvalue(), [round(f["hmtx"][g][0] * 1000 / f["head"].unitsPerEm) for g in ordem], {c: ordem.index(g) for c, g in cmap.items() if g in ordem}


@lru_cache(None)
def tipo1(i):
    b = TIPO1[i].read_bytes()
    partes, onde = [], 0
    while b[onde:onde + 1] == b"\x80" and b[onde + 1] in (1, 2):
        n = int.from_bytes(b[onde + 2:onde + 6], "little")
        partes.append(b[onde + 6:onde + 6 + n])
        onde += 6 + n
    return partes


@lru_cache(None)
def srgb():
    return ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()


class Um:
    def __init__(self, r):
        self.r, self.p, self.peca = r, pikepdf.new(), 0
        self.n = lambda *v: r.choice(v)
        self.as_vezes = lambda f: r.random() < f

    def nome(self, o):
        self.peca += 1
        return f"{o}{self.peca}"

    # ---- As letras ----
    def codigos(self, e_tabela):
        r = self.r
        if self.as_vezes(.2):
            return bytes(r.randrange(256) for _ in range(r.randint(1, 8)))
        t = self.n(*FRASES)
        return t.encode({"WinAnsiEncoding": "cp1252", "MacRomanEncoding": "mac-roman"}.get(e_tabela, "latin-1"), "replace")

    def tabela(self):
        e = self.n("WinAnsiEncoding", "WinAnsiEncoding", "MacRomanEncoding", None, "StandardEncoding", "MacExpertEncoding")
        if self.as_vezes(.3):
            d = Dictionary(Type=Name.Encoding)
            if e:
                d.BaseEncoding = Name("/" + e)
            v = []
            for _ in range(self.r.randint(1, 4)):
                v += [self.r.randrange(256)] + [Name("/" + self.n(*SINAIS)) for _ in range(self.r.randint(0, 5))]
            d.Differences = Array(v)
            return d, e
        return (Name("/" + e) if e else None), e

    def descritor(self, nome, marcas=None):
        d = Dictionary(Type=Name.FontDescriptor, FontName=Name("/" + nome), Flags=marcas or self.n(32, 32, 4, 34, 0, 36), FontBBox=Array([-200, -250, 1200, 950]), ItalicAngle=0, Ascent=900, Descent=-200, CapHeight=700, StemV=80)
        if self.as_vezes(.1):
            del d[self.n("/FontBBox", "/StemV", "/Ascent", "/Flags")]
        if self.as_vezes(.2):
            d.MissingWidth = self.n(0, 500, 278)
        if self.as_vezes(.1):
            d.CharSet = String("/A/B/horta")
        if self.as_vezes(.1):
            d.CIDSet = self.p.make_stream(b"\xff\xff\xf0")
        return d

    def simples(self):
        r, p = self.r, self.p
        nome, enc = self.n(*DE_SEMPRE, *OUTRAS), self.tabela()
        f = Dictionary(Type=Name.Font, Subtype=self.n(Name.Type1, Name.TrueType, Name.Type1, Name.MMType1), BaseFont=Name("/" + nome))
        if enc[0] is not None:
            f.Encoding = enc[0]
        larguras = {}
        t = r.random()
        if t < .3:
            tabela = self.n("certa", "certa", "nenhuma", "simbolo")
            b, w, m = recorte(r.randrange(len(LETRAS)), tabela)
            f.Subtype, d = Name.TrueType, self.descritor(nome)
            d.FontFile2 = p.make_stream(b, Length1=len(b))
            larguras = {c: w[m[ord(u)]] for c in range(256) if (u := bytes([c]).decode("mac-roman" if enc[1] == "MacRomanEncoding" else "cp1252", "replace")) and ord(u) in m}
            f.FontDescriptor = p.make_indirect(d)
        elif t < .5:
            a, b, c = (tipo1(r.randrange(len(TIPO1))) + [b"", b"", b""])[:3]
            f.Subtype, d = Name.Type1, self.descritor(nome)
            d.FontFile = p.make_stream(a + b + c, Length1=len(a), Length2=len(b), Length3=len(c))
            f.FontDescriptor = p.make_indirect(d)
        elif self.as_vezes(.5):
            f.FontDescriptor = p.make_indirect(self.descritor(nome))
        if larguras or self.as_vezes(.7):
            de, ate = self.n((0, 255), (32, 255), (32, 126), (65, 67), (0, 31))
            f.FirstChar, f.LastChar = de, ate + self.n(0, 0, 0, 0, 1, -1)
            f.Widths = Array([larguras.get(c, self.n(0, 500, 556)) for c in range(de, ate + 1)])
            if self.as_vezes(.1):
                del f[self.n("/FirstChar", "/LastChar", "/Widths")]
        self.para_copiar(f, 1)
        return f, lambda: self.codigos(enc[1])

    def composta(self):
        r, p = self.r, self.p
        nome, dentro = self.n(*OUTRAS), self.as_vezes(.7)
        b, w, m = recorte(r.randrange(len(LETRAS)), self.n("certa", "nenhuma"))
        ordem = self.n("Identity", "Identity", "Identity", "Japan1", "Korea1")
        filha = Dictionary(Type=Name.Font, Subtype=self.n(Name.CIDFontType2, Name.CIDFontType2, Name.CIDFontType0), BaseFont=Name("/" + nome), CIDSystemInfo=Dictionary(Registry=String("Adobe"), Ordering=String(ordem), Supplement=self.n(0, 0, 6)))
        d = self.descritor(nome)
        if dentro:
            filha.Subtype = Name.CIDFontType2
            d.FontFile2 = p.make_stream(b, Length1=len(b))
        filha.FontDescriptor = p.make_indirect(d)
        if self.as_vezes(.8):
            filha.CIDToGIDMap = self.n(Name.Identity, Name.Identity, Name.Identity, p.make_stream(b"".join(i.to_bytes(2, "big") for i in range(r.choice([len(w), 5, 400])))))
        filha.DW = self.n(1000, 500, 0)
        if self.as_vezes(.85):
            filha.W = self.n(Array([0, Array(w)]), Array([0, Array(w)]), Array([0, len(w), 500]), Array([5, Array(w[5:]), 0, Array(w[:5])]))
        em = self.n("Identity-H", "Identity-H", "Identity-H", "Identity-V", "UniJIS-UTF16-H", "KSCms-UHC-H", "90ms-RKSJ-H")
        f = Dictionary(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name("/" + nome), Encoding=Name("/" + em), DescendantFonts=Array([p.make_indirect(filha)]))
        if self.as_vezes(.15):
            f.Encoding = p.make_stream(b"/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Horta def\n/CMapType 1 def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n1 begincidrange\n<20> <7e> %d\nendcidrange\nendcmap\nend\nend\n" % self.n(0, 1, 3),
                                       Type=Name.CMap, CMapName=Name.Horta, CIDSystemInfo=Dictionary(Registry=String("Adobe"), Ordering=String(ordem), Supplement=0), WMode=0)
        self.para_copiar(f, 2, {i: c for c, i in m.items()})

        def codigos():
            if self.as_vezes(.2):
                return bytes(r.randrange(256) for _ in range(r.randint(1, 7)))
            return b"".join(m.get(ord(c), self.n(0, 1, 2)).to_bytes(2, "big") for c in self.n(*FRASES))
        return f, codigos

    def desenhada(self):
        r, p, nomes = self.r, self.p, self.n(["A", "B"], ["A", "horta"], ["g1", "g2"])
        f = Dictionary(Type=Name.Font, Subtype=Name.Type3, FontBBox=Array([0, 0, 750, 750]), FontMatrix=Array([.001, 0, 0, .001, 0, 0]), FirstChar=65, LastChar=66, Widths=Array([600, self.n(600, 612.5)]), Encoding=Dictionary(Differences=Array([65] + [Name("/" + n) for n in nomes])))
        f.CharProcs = Dictionary()
        for n in nomes:
            f.CharProcs[Name("/" + n)] = p.make_stream(self.n(b"600 0 0 0 600 600 d1 0 0 600 600 re f", b"600 0 d0 1 0 0 rg 0 0 600 600 re f", b"612.5 0 d0 0 0 300 300 re f", b"600 0 0 0 600 600 d1 q 600 0 0 600 0 0 cm BI /W 2 /H 2 /IM true ID \x80\x40 EI Q", b"0 0 600 600 re f"))
        if self.as_vezes(.7):
            f.Resources = Dictionary()
        self.para_copiar(f, 1)
        return f, lambda: self.n(b"A", b"AB", b"ABC", b"\t", b"BA ")

    def para_copiar(self, f, largo, m=None):
        if self.as_vezes(.5):
            m = m or {c: c for c in range(32, 127)}
            linhas = [b"<%0*x> <%04x>" % (largo * 2, c, u) for c, u in sorted(m.items())[:90]]
            f.ToUnicode = self.p.make_stream(b"/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /H def\n/CMapType 2 def\n1 begincodespacerange\n<%s> <%s>\nendcodespacerange\n%d beginbfchar\n%s\nendbfchar\nendcmap\nend\nend\n" % (b"00" * largo, b"ff" * largo, len(linhas), b"\n".join(linhas)))

    # ---- As cores e as figuras ----
    def cor(self, fundo=0):
        p, t = self.p, self.r.randrange(10)
        if t < 3:
            return self.n((Name.DeviceRGB, 3), (Name.DeviceGray, 1), (Name.DeviceCMYK, 4))
        if t == 3:
            perfil = srgb() if self.as_vezes(.8) else srgb()[:self.n(100, 200)] + b"x" * 50
            s = p.make_stream(perfil, N=self.n(3, 3, 3, 4))
            if self.as_vezes(.5):
                s.Alternate = Name.DeviceRGB
            return Array([Name.ICCBased, s]), 3
        if t == 4:
            return self.n((Array([Name.CalRGB, Dictionary(WhitePoint=Array([.95, 1, 1.09]))]), 3), (Array([Name.CalGray, Dictionary(WhitePoint=Array([.95, 1, 1.09]))]), 1), (Array([Name.Lab, Dictionary(WhitePoint=Array([.95, 1, 1.09]), Range=Array([-100, 100, -100, 100]))]), 3))
        base, n = self.cor(fundo + 1) if fundo < 2 else (Name.DeviceRGB, 3)
        if isinstance(base, pikepdf.Object) and base._type_code == pikepdf.ObjectType.array and base[0] in ("/Indexed", "/Separation", "/DeviceN"):
            base, n = Name.DeviceCMYK, 4
        if t == 5:
            return Array([Name.Indexed, base, 1, String(bytes(self.r.randrange(256) for _ in range(2 * n)))]), 1
        funcao = Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([0] * n), C1=Array([1] * n), N=1)
        if t < 8:
            return Array([Name.Separation, Name("/" + self.n("Verde", "All", "None", "Black", "Tinta#20Ç")), base, funcao]), 1
        nomes = self.n(["Cyan", "Verde"], ["Black", "None"], ["Cyan", "Magenta"])
        ps = p.make_stream(b"{pop " + b"dup " * (n - 1) + b"}", FunctionType=4, Domain=Array([0, 1, 0, 1]), Range=Array([0, 1] * n))
        v = Array([Name.DeviceN, Array([Name("/" + x) for x in nomes]), base, ps])
        if self.as_vezes(.4):
            v.append(Dictionary(Subtype=self.n(Name.DeviceN, Name.NChannel), Colorants=Dictionary(Verde=Array([Name.Separation, Name.Verde, base, funcao]))))
        return v, 2

    def figura(self, fundo=0):
        p, r = self.p, self.r
        if self.as_vezes(.2):
            b = io.BytesIO()
            modo = self.n("RGB", "L", "CMYK")
            Image.new(modo, (8, 8), 90).save(b, "JPEG")
            s = p.make_stream(b.getvalue(), Type=Name.XObject, Subtype=Name.Image, Width=8, Height=8, BitsPerComponent=8, ColorSpace=Name("/" + {"RGB": "DeviceRGB", "L": "DeviceGray", "CMYK": "DeviceCMYK"}[modo]))
            s.stream_dict[Name.Filter] = Name.DCTDecode
        elif self.as_vezes(.15):
            b = io.BytesIO()
            Image.new(self.n("RGB", "L", "RGBA"), (8, 8), 90).save(b, "JPEG2000")
            s = p.make_stream(b.getvalue(), Type=Name.XObject, Subtype=Name.Image, Width=8, Height=8)
            s.stream_dict[Name.Filter] = Name.JPXDecode
            if self.as_vezes(.4):
                s.ColorSpace = Name.DeviceRGB
        elif self.as_vezes(.2):
            s = p.make_stream(b"\xaa\x55", Type=Name.XObject, Subtype=Name.Image, Width=8, Height=2, ImageMask=True)
            if self.as_vezes(.8):
                s.BitsPerComponent = self.n(1, 1, 8)
        else:
            cs, n = self.cor()
            bits = self.n(1, 2, 4, 8, 8, 8, 16)
            s = p.make_stream(bytes(r.randrange(256) for _ in range((4 * n * bits + 7) // 8 * 4)), Type=Name.XObject, Subtype=Name.Image, Width=4, Height=4, BitsPerComponent=bits, ColorSpace=cs)
        for k, v in {"Interpolate": True, "Intent": self.n(Name.Perceptual, Name.Horta), "Alternates": Array([]), "Decode": Array([1, 0]), "Mask": Array([0, 1]), "OPI": Dictionary(), "SMaskInData": 1}.items():
            if self.as_vezes(.08):
                s[Name("/" + k)] = v
        if fundo == 0 and self.as_vezes(.2):
            s[self.n(Name.SMask, Name.Mask)] = self.figura(1)
        return s

    def estado(self):
        d = Dictionary(Type=Name.ExtGState)
        for k, v in {"ca": .5, "CA": .5, "BM": self.n(Name.Multiply, Name.Normal, Name.Horta, Array([Name.Horta, Name.Screen])), "OP": True, "op": True, "OPM": 1, "TR": Name.Identity, "TR2": Name.Default, "HT": Dictionary(HalftoneType=1, Frequency=60, Angle=45, SpotFunction=Name.Round), "RI": Name.Horta, "LW": 2, "SMask": Name("/None"), "AIS": False, "UCR2": Name.Default, "BG": 5}.items():
            if self.as_vezes(.2):
                d[Name("/" + k)] = v
        if self.as_vezes(.15):
            d.SMask = Dictionary(S=self.n(Name.Luminosity, Name.Alpha), G=self.forma(3, grupo=True))
        return d

    # ---- Os desenhos ----
    def desenho(self, rec, fundo=0):
        """Ordens sorteadas, com os recursos que elas usam."""
        r, linhas = self.r, []

        def por(grupo, o, prefixo):
            if Name("/" + grupo) not in rec:
                rec[Name("/" + grupo)] = Dictionary()
            n = self.nome(prefixo)
            rec[Name("/" + grupo)][Name("/" + n)] = o
            return n.encode()
        for _ in range(r.randint(1, 5)):
            t = r.random()
            x, y = r.randint(40, 400), r.randint(60, 760)
            if t < .5:
                f, codigos = self.n(self.simples, self.simples, self.composta, self.desenhada)()
                n = por("Font", self.p.make_indirect(f), "F")
                s = codigos()
                modo = self.n(0, 0, 0, 3, 3, 1, 2, 7, 4)
                corpo = self.n(b"<%s> Tj" % s.hex().encode(), b"[<%s> -200 <%s>] TJ" % (s[:2].hex().encode(), s[2:].hex().encode()), b"14 TL <%s> '" % s.hex().encode(), b"1 0 <%s> \"" % s.hex().encode())
                linhas.append(b"q BT /%s %d Tf %d Tr %s %d %d Td %s ET Q" % (n, self.n(12, 14, 0, -10), modo, self.n(b"", b"", b"80 Tz", b"2 Tc 3 Tw", b"4 Ts"), x, y, corpo))
            elif t < .62:
                cs, n = self.cor()
                c = por("ColorSpace", cs, "C")
                linhas.append(b"q /%s cs %s %s %d %d 50 30 re f Q" % (c, b" ".join(self.n(b"0", b".5", b"1") for _ in range(n)), self.n(b"sc", b"scn"), x, y))
            elif t < .72:
                linhas.append(b"q 40 0 0 40 %d %d cm /%s Do Q" % (x, y, por("XObject", self.figura(), "I")))
            elif t < .82 and fundo < 3:
                linhas.append(b"q 1 0 0 1 %d %d cm /%s Do Q" % (x // 4, y // 4, por("XObject", self.forma(fundo + 1), "X")))
            elif t < .88:
                linhas.append(b"q /%s gs %s %d %d 60 60 re %s Q" % (por("ExtGState", self.estado(), "G"), self.n(b"1 0 0 rg", b"0 0 1 0 k", b"0 1 0 1 K", b"", b".5 g"), x, y, self.n(b"f", b"S", b"B")))
            elif t < .93:
                linhas.append(self.n(b"q /Perceptual ri /Horta ri Q", b"BX horta EX", b"/P <</MCID 0>> BDC EMC", b"/OC /Horta BDC EMC", b"q 20 0 0 20 %d %d cm BI /W 1 /H 1 /BPC 8 /CS /RGB ID abc EI Q" % (x, y), b"q 20 0 0 20 9 9 cm BI /W 2 /H 1 /BPC 8 /CS /G /I true ID ab EI Q", b"0 0 m 100 100 l S", b"[3 2] 0 d 0 0 m 99 9 l S", b"q " * 30 + b"Q " * 30, b"1 0 0 rg 5 5 20 20 re f*"))
            elif fundo < 3:
                rp = Dictionary()
                d = self.desenho(rp, 3)
                if self.as_vezes(.5):
                    pa = self.p.make_stream(d, Type=Name.Pattern, PatternType=1, PaintType=1, TilingType=1, BBox=Array([0, 0, 50, 50]), XStep=50, YStep=50, Resources=rp)
                else:
                    cs, n = self.cor()
                    pa = Dictionary(Type=Name.Pattern, PatternType=2, Shading=Dictionary(ShadingType=2, ColorSpace=cs if cs != Name.Pattern and not (isinstance(cs, Array) and cs[0] == "/Indexed") else Name.DeviceRGB, Coords=Array([0, 0, 200, 200]), Function=Dictionary(FunctionType=2, Domain=Array([0, 1]), C0=Array([0] * n), C1=Array([1] * n), N=1)))
                linhas.append(b"q /Pattern cs /%s scn %d %d 80 80 re f Q" % (por("Pattern", pa, "P"), x, y))
        return b"\n".join(linhas)

    def forma(self, fundo, grupo=False):
        rec = Dictionary()
        d = self.desenho(rec, fundo)
        s = self.p.make_stream(d, Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 600, 800]))
        if self.as_vezes(.85):
            s.Resources = rec
        if grupo or self.as_vezes(.2):
            s.Group = Dictionary(S=Name.Transparency, CS=self.n(Name.DeviceRGB, Name.DeviceCMYK, Name.DeviceGray))
        for k, v in {"PS": self.p.make_stream(b"horta"), "OPI": Dictionary(), "Ref": Dictionary(), "Subtype2": Name.PS}.items():
            if self.as_vezes(.03):
                s[Name("/" + k)] = v
        return s

    # ---- O que não é desenho ----
    def acao(self):
        a = self.n(Dictionary(S=Name.URI, URI=String("https://exemplo.com.br")), Dictionary(S=Name.JavaScript, JS=String("app.beep()")), Dictionary(S=Name.Launch, F=String("horta.exe")), Dictionary(S=Name.Named, N=self.n(Name.NextPage, Name.Print)), Dictionary(S=Name.Hide, T=String("a")), Dictionary(S=Name.ResetForm), Dictionary(S=Name.GoToR, F=String("b.pdf"), D=Array([0, Name.Fit])))
        if self.as_vezes(.2):
            a.Next = self.acao()
        return a

    def anotacao(self):
        p = self.p
        tipo = self.n(*"Text Link FreeText Line Square Circle Highlight Underline StrikeOut Stamp Ink Popup FileAttachment Widget Widget Widget Caret Polygon Sound Movie Screen Watermark Redact Horta 3D".split())
        x, y = self.r.randint(20, 400), self.r.randint(20, 700)
        a = Dictionary(Type=Name.Annot, Subtype=Name("/" + tipo), Rect=Array([x, y, x + 90, y + 30]))
        if self.as_vezes(.2):
            a.Rect = self.n(Array([x + 90, y + 30, x, y]), Array([x + 90, y + 30, x, y]), Array([x, y, x, y]))
        if self.as_vezes(.8):
            a.F = self.n(4, 4, 4, 0, 2, 6, 32, 36, 1, 28, 30, 256)
        for k, v in {"Contents": String("Regar cedo"), "C": Array([1, 0, 0]), "CA": .5, "Border": Array([0, 0, 2]), "M": String("D:2026"), "T": String("Marta"), "BS": Dictionary(W=2, S=Name.S), "IC": Array([0, 1, 0])}.items():
            if self.as_vezes(.4):
                a[Name("/" + k)] = v
        for k, v in {"QuadPoints": [x, y + 30, x + 90, y + 30, x, y, x + 90, y], "L": [x, y, x + 80, y + 20], "Vertices": [x, y, x + 50, y + 20, x + 80, y]}.items():
            a[Name("/" + k)] = Array(v)
        a.InkList = Array([Array([x, y, x + 20, y + 20, x + 60, y])])
        if tipo in ("Link", "Widget", "Screen") and self.as_vezes(.6) or self.as_vezes(.05):
            a.A = self.acao()
        if self.as_vezes(.1):
            a.AA = Dictionary(E=self.acao())
        if tipo == "Widget":
            a.FT, a.T = self.n(Name.Tx, Name.Btn, Name.Ch, Name.Sig), String(self.nome("campo"))
            a.V = String("cenoura") if a.FT != Name.Btn else self.n(Name.Off, Name.Sim)
            if a.FT == Name.Btn:
                a.Ff, a.AS = self.n(0, 1 << 15, 1 << 16), self.n(Name.Off, Name.Sim)
            if self.as_vezes(.7):
                a.DA = String(self.n("/Helv 12 Tf 0 g", "/Horta 0 Tf", "", "0 0 0 1 k /Helv 9 Tf"))
        if tipo == "FileAttachment":
            a.FS = Dictionary(Type=Name.Filespec, F=String("regas.txt"), UF=String("regas.txt"), EF=Dictionary(F=p.make_stream(b"segunda", Type=Name.EmbeddedFile)))
        t = self.r.random()
        if t < .5:
            a.AP = Dictionary(N=self.forma(2))
        elif t < .7:
            a.AP = Dictionary(N=Dictionary(Sim=self.forma(2), Off=self.forma(3)))
        elif t < .75:
            a.AP = Dictionary(N=self.forma(2), D=self.forma(3), R=self.forma(3))
        elif t < .78:
            a.AP = Dictionary()
        return p.make_indirect(a)

    def fazer(self, caminho):
        p, r = self.p, self.r
        campos = []
        for _ in range(r.choice([1, 1, 1, 2, 3])):
            rec = Dictionary()
            q = p.make_indirect(Dictionary(Type=Name.Page, MediaBox=Array([0, 0, 595, 842]), Contents=p.make_stream(self.desenho(rec)), Resources=rec))
            for k, v in {"Rotate": self.n(90, 180, -90), "CropBox": Array([20, 20, 500, 800]), "UserUnit": 2, "AA": Dictionary(O=self.acao()), "Group": Dictionary(S=Name.Transparency, CS=self.n(Name.DeviceRGB, Name.DeviceCMYK)), "Trans": Dictionary(S=Name.Fade), "PresSteps": Dictionary(), "TrimBox": Array([0, 0, 1, 1]), "Metadata": p.make_stream(b"x"), "Tabs": Name.S}.items():
                if self.as_vezes(.06):
                    q[Name("/" + k)] = v
            if self.as_vezes(.5):
                q.Annots = Array([self.anotacao() for _ in range(r.randint(1, 4))])
                campos += [a for a in q.Annots if a.Subtype == Name.Widget]
            p.pages.append(pikepdf.Page(q))
        c = p.Root
        if campos and self.as_vezes(.85):
            c.AcroForm = Dictionary(Fields=Array(campos), DA=String("/Helv 0 Tf 0 g"), DR=Dictionary(Font=Dictionary(Helv=self.simples()[0])))
            for k, v in {"NeedAppearances": True, "XFA": p.make_stream(b"<x/>"), "SigFlags": 3, "CO": Array([])}.items():
                if self.as_vezes(.2):
                    c.AcroForm[Name("/" + k)] = v
        for k, v in {"OpenAction": self.acao(), "AA": Dictionary(WC=self.acao()), "Lang": String("pt-BR"), "Requirements": Array([]), "Version": self.n(Name("/1.7"), Name("/2.0")), "PageLayout": Name.OneColumn, "MarkInfo": Dictionary(Marked=True), "Extensions": Dictionary(), "NeedsRendering": True,
                     "OutputIntents": Array([Dictionary(Type=Name.OutputIntent, S=self.n(Name.GTS_PDFA1, Name.GTS_PDFX), OutputConditionIdentifier=String("x"), DestOutputProfile=p.make_stream(srgb(), N=3))]),
                     "Metadata": p.make_stream(self.n(b"<x", b"<x:xmpmeta xmlns:x='adobe:ns:meta/'><rdf:RDF xmlns:rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#'/></x:xmpmeta>"), Type=Name.Metadata, Subtype=Name.XML)}.items():
            if self.as_vezes(.12):
                c[Name("/" + k)] = v
        nomes = Dictionary()
        if self.as_vezes(.12):
            nomes.JavaScript = Dictionary(Names=Array([String("a"), Dictionary(S=Name.JavaScript, JS=String("1"))]))
        if self.as_vezes(.12):
            nomes.EmbeddedFiles = Dictionary(Names=Array([String("a"), p.make_indirect(Dictionary(Type=Name.Filespec, F=String("a.txt"), UF=String("a.txt"), EF=Dictionary(F=p.make_stream(b"a", Type=Name.EmbeddedFile))))]))
        if len(nomes.keys()):
            c.Names = nomes
        if self.as_vezes(.15):
            g = p.make_indirect(Dictionary(Type=Name.OCG, Name=String("Regas"), Usage=Dictionary(Print=Dictionary(PrintState=Name.OFF))))
            c.OCProperties = Dictionary(OCGs=Array([g]), D=Dictionary(Order=Array([g]), AS=Array([Dictionary(Event=Name.Print, OCGs=Array([g]), Category=Array([Name.Print]))])))
            p.pages[0].obj.Resources.Properties = Dictionary(Horta=g)
        if self.as_vezes(.15):
            c.Outlines = p.make_indirect(Dictionary(Type=Name.Outlines, Count=1))
            t = p.make_indirect(Dictionary(Title=String("Horta"), Parent=c.Outlines, A=self.acao()))
            c.Outlines.First = c.Outlines.Last = t
        if self.as_vezes(.6):
            p.trailer.Info = p.make_indirect(Dictionary(Title=String(self.n("Horta", "Ação", "", "\u6f22", "a\x01b")), CreationDate=String(self.n("D:20260412093000-03'00'", "D:2026", "ontem", "D:20260412093000Z"))))
        p.save(caminho, static_id=True, object_stream_mode=self.n(pikepdf.ObjectStreamMode.disable, pikepdf.ObjectStreamMode.generate), compress_streams=self.as_vezes(.7), force_version=self.n("1.4", "1.7", "2.0", "1.3"))


def inventar(k):
    warnings.filterwarnings("ignore")
    nome = f"{SEMENTE}-{k:05d}.pdf"
    Um(random.Random(SEMENTE * 1000003 + k)).fazer(SAIDA / nome)
    return nome


if __name__ == "__main__":
    SAIDA.mkdir(parents=True, exist_ok=True)
    with Pool() as gente:
        print(len(list(gente.imap(inventar, range(QUANTOS), 20))), "PDFs")
