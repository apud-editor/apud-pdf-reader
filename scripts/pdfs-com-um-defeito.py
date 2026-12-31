"""Faz testes/pdfs/pdf-a/um-defeito.zip: o mesmo PDF/A-2b, com um defeito só em cada arquivo. Uns são defeito mesmo, outros só
parecem. Quem decide é o veraPDF, e o que ele disse de cada um fica em veraPDF.json (scripts/o-que-o-verapdf-diz.py).

Uso: python3 scripts/pdfs-com-um-defeito.py [pasta [nomes]]  (precisa de pikepdf, fonttools e Pillow)
Com uma pasta, os PDFs ficam soltos nela, e o .zip não muda.
"""
import io
import re
import sys
import tempfile
import zipfile
import zlib
from decimal import Decimal
from importlib import util
from pathlib import Path

import pikepdf
from pikepdf import Array, Dictionary, Name, Object, String

AQUI = Path(__file__).resolve().parent
_ = util.spec_from_file_location("difíceis", AQUI / "pdfs-para-pdf-a.py")
m = util.module_from_spec(_)
_.loader.exec_module(m)
SAIDA = None
FEITOS = {}
FALA = "A horta"
D, N, A = Dictionary, Name, Array

IDENTIDADE = '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>'


def ficha(corpo=IDENTIDADE, mais="", abre='<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>', fecha='<?xpacket end="w"?>'):
    return f'{abre}\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">{corpo}{mais}</rdf:RDF></x:xmpmeta>\n{fecha}'


class Base:
    """O PDF são, com as peças à mão para se estragar uma."""

    def __init__(b):
        pdf = b.pdf = pikepdf.new()
        srgb, cmyk = m.perfis()
        b.srgb, b.cmyk = srgb, cmyk
        b.perfil = pdf.make_stream(srgb, N=3)
        b.tinta = pdf.make_stream(cmyk, N=4)
        b.intencao = pdf.make_indirect(D(Type=N.OutputIntent, S=N.GTS_PDFA1, OutputConditionIdentifier="sRGB", DestOutputProfile=b.perfil))
        pdf.Root.OutputIntents = A([b.intencao])
        b.ficha = pdf.make_stream(ficha().encode(), Type=N.Metadata, Subtype=N.XML)
        pdf.Root.Metadata = b.ficha
        b.f1 = m.simples(pdf, "AAAAAA+Horta", m.SEM, FALA)
        # Só até o "t": menos números no arquivo.
        b.f1.LastChar, b.f1.Widths = 116, A(list(b.f1.Widths)[: 116 - 32 + 1])
        b.desenho = f"0 g {m.linhas([m.entre(FALA)], y=100)}"
        b.r = D(Font=D(F1=b.f1))
        b.antes = b.depois = None
        b.pagina = m.pagina(pdf, "", b.r, tamanho=(300, 200))
        b.modo = {}

    # Peças que só alguns pedem
    def composta(b, **mais):
        b.f2, b.e2 = m.composta(b.pdf, "AAAAAB+Horta", m.SERIFA, FALA, **mais)
        b.filha = b.f2.DescendantFonts[0]
        b.r.Font.F2 = b.f2
        b.desenho += m.linhas([b.e2(FALA)], "F2", y=60)
        return b.f2

    def imagem(b, cores=N.DeviceRGB, por_ponto=3, usa=True, **mais):
        b.x = b.pdf.make_stream(zlib.compress(bytes([200, 120, 40, 0][:por_ponto] * 16)), Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ColorSpace=cores, BitsPerComponent=8, Filter=N.FlateDecode)
        for k, v in mais.items():
            b.x[N("/" + k)] = v
        b.r.XObject = D(X1=b.x)
        if usa:
            b.desenho += "q 40 0 0 40 200 100 cm /X1 Do Q\n"
        return b.x

    def forma(b, desenho="0 0 20 20 re f", usa=True, recursos=True, **mais):
        b.x = b.pdf.make_stream(desenho.encode(), Type=N.XObject, Subtype=N.Form, BBox=A([0, 0, 40, 40]))
        if recursos:
            b.x.Resources = D()
        for k, v in mais.items():
            b.x[N("/" + k)] = v
        b.r.XObject = D(X1=b.x)
        if usa:
            b.desenho += "q 1 0 0 1 200 20 cm /X1 Do Q\n"
        return b.x

    def estado(b, usa=True, **mais):
        b.g = D(Type=N.ExtGState, **mais)
        b.r.ExtGState = D(G1=b.g)
        if usa:
            b.desenho = "/G1 gs " + b.desenho
        return b.g

    def cor(b, espaco, valores="0.5", usa=True):
        b.r.ColorSpace = D(C1=espaco)
        if usa:
            b.desenho += f"/C1 cs {valores} scn 200 20 40 40 re f\n"

    def cara(b, desenho="1 0 0 rg 0 0 40 20 re f"):
        return b.pdf.make_stream(desenho.encode(), Type=N.XObject, Subtype=N.Form, BBox=A([0, 0, 40, 20]), Resources=D())

    def nota(b, tipo="Square", F=4, com=True, onde=(200, 150, 240, 170), **mais):
        n = m.nota(b.pdf, tipo, onde, **mais)
        if F is not None:
            n.F = F
        if com:
            n.AP = D(N=b.cara())
        b.pagina.Annots = A(list(b.pagina.get("/Annots", [])) + [n])
        return n

    def campo(b, tipo="Tx", **mais):
        n = b.nota("Widget", FT=N("/" + tipo), T="canteiro", **mais)
        b.pdf.Root.AcroForm = D(Fields=A([n]), DR=D(), DA="/Helv 0 Tf 0 g")
        return n

    def acao(b, **mais):
        return b.nota("Link", com=False, A=D(**mais))

    def camadas(b, **mais):
        b.c1, b.c2 = (b.pdf.make_indirect(D(Type=N.OCG, Name=n)) for n in ("Canteiros", "Canos"))
        b.pdf.Root.OCProperties = D(OCGs=A([b.c1, b.c2]), D=D(Name="Tudo", ON=A([b.c1, b.c2]), Order=A([b.c1, b.c2])))
        b.oc = b.pdf.Root.OCProperties
        b.r.Properties = D(M1=b.c1)
        b.desenho += "/OC /M1 BDC 10 10 20 20 re f EMC\n"

    def xmp(b, *a, **k):
        b.ficha.write(ficha(*a, **k).encode())

    def salvar(b, nome):
        (b.pagina.Contents if isinstance(b.pagina.Contents, pikepdf.Stream) else b.pagina.Contents[0]).write(b.desenho.encode("latin-1") if isinstance(b.desenho, str) else b.desenho)
        s = io.BytesIO()
        b.pdf.save(s, static_id=True, fix_metadata_version=False, object_stream_mode=b.modo.pop("juntos", pikepdf.ObjectStreamMode.disable), **b.modo)
        dados = s.getvalue()
        if b.depois:
            dados = arrumar(b.depois(dados))
        (SAIDA / f"{nome}.pdf").write_bytes(dados)


def arrumar(b):
    """Refaz o índice de um PDF escrito à moda antiga, depois de se mexer nos bytes."""
    if b"\nxref" not in b:
        return b
    x = b.rindex(b"\nxref") + 1
    fim = b.index(b"trailer", x)
    cab = re.match(rb"xref\s*?\r?\n?0 (\d+)\s*\n", b[x:fim])
    if not cab:
        return b
    lugares = {int(k[1]): k.start(1) for k in re.finditer(rb"(?:^|[\r\n ])(\d+)\s+0\s+obj\b", b[:x])}
    linhas = [b"0000000000 65535 f \n"] + [b"%010d 00000 n \n" % lugares[i] if i in lugares else b"0000000000 00001 f \n" for i in range(1, int(cab[1]))]
    corpo = b[:x] + cab[0] + b"".join(linhas) + b[fim:]
    return re.sub(rb"startxref\s+\d+", b"startxref\n%d" % x, corpo)


def caso(*nomes):
    def por(f):
        for n in nomes or [f.__name__.replace("_", "-")]:
            FEITOS[n] = f
        return f
    return por


def simples_casos(casos):
    for nome, f in casos.items():
        FEITOS[nome] = f


def bytes_(f):
    def g(b):
        b.depois = f
    return g


troca = lambda de, para, vezes=1: bytes_(lambda x: conferida(x, de, para, vezes))


def conferida(x, de, para, vezes):
    assert de in x, de
    return x.replace(de, para, vezes)


def por(alvo, **mais):
    """Põe (ou tira, com None) chaves num dicionário da base."""
    def g(b):
        d = alvo(b)
        for k, v in mais.items():
            v = v(b) if callable(v) else v
            if v is None:
                del d[N("/" + k)]
            else:
                d[N("/" + k)] = v
    return g


def tudo(*fs):
    def g(b):
        for f in fs:
            f(b)
    return g


def desenha(s, frente=False):
    def g(b):
        b.desenho = s + b.desenho if frente else b.desenho + s
    return g


def linha_de(x, i):
    """O i-ésimo objeto: onde começa e onde acaba."""
    k = re.search(rb"(?m)^%d 0 obj" % i, x)
    return k.start(), x.index(b"endobj", k.start()) + 6


def nome_da_letra(nome):
    return tudo(lambda b: setattr(b.f1, "BaseFont", N("/AAAAAA+Horta")), troca(b"/AAAAAA+Horta", nome))


def marcado(b):
    """A página com as marcas de quem lê em voz alta: um parágrafo de um tipo inventado."""
    pdf = b.pdf
    arvore = pdf.make_indirect(D(Type=N.StructTreeRoot, RoleMap=D(Horta=N.P)))
    arvore.K = pdf.make_indirect(D(Type=N.StructElem, S=N.Horta, P=arvore, Pg=b.pagina.obj if hasattr(b.pagina, "obj") else b.pagina, K=0))
    pdf.Root.StructTreeRoot = arvore
    pdf.Root.MarkInfo = D(Marked=True)
    b.pagina.StructParents = 0
    arvore.ParentTree = D(Nums=A([0, A([arvore.K])]))
    b.desenho = "/P <</MCID 0>> BDC " + b.desenho + " EMC"


raiz, pagina, f1 = (lambda b: b.pdf.Root), (lambda b: b.pagina), (lambda b: b.f1)

simples_casos({
    "sao": lambda b: None,
    "sao-moderno": lambda b: b.modo.update(juntos=pikepdf.ObjectStreamMode.generate),
    # O arquivo
    "cabecalho-1-7": troca(b"%PDF-1.", b"%PDF-1.7\n%PDF-1."),
    "cabecalho-2-0": bytes_(lambda x: re.sub(rb"^%PDF-1\.\d", b"%PDF-2.0", x)),
    "cabecalho-1-8": bytes_(lambda x: re.sub(rb"^%PDF-1\.\d", b"%PDF-1.8", x)),
    "lixo-antes": bytes_(lambda x: b"oi\n" + x),
    "quebra-antes": bytes_(lambda x: b"\n" + x),
    "sem-marca": bytes_(lambda x: re.sub(rb"^(%PDF-1\.\d\n)%[^\n]*\n", rb"\1", x)),
    "marca-curta": bytes_(lambda x: re.sub(rb"^(%PDF-1\.\d\n)%[^\n]*\n", rb"\1%" + b"\xe2\xe3\xcfA\n", x)),
    "cabecalho-com-espaco": bytes_(lambda x: re.sub(rb"^(%PDF-1\.\d)\n", rb"\1 \n", x)),
    "sem-id": bytes_(lambda x: re.sub(rb"/ID \[[^\]]*\]", b"", x)),
    "id-vazio": bytes_(lambda x: re.sub(rb"/ID \[[^\]]*\]", b"/ID [<><>]", x)),
    "lixo-depois": bytes_(lambda x: x + b"oi\n"),
    "quebra-depois": bytes_(lambda x: x.rstrip() + b"\r\n"),
    "duas-quebras-depois": bytes_(lambda x: x.rstrip() + b"\n\n"),
    "sem-quebra-no-fim": bytes_(lambda x: x.rstrip()),
    "espaco-no-fim": bytes_(lambda x: x.rstrip() + b" "),
    "indice-com-espaco": bytes_(lambda x: x.replace(b"\nxref\n", b"\nxref \n")),
    "indice-com-duas-quebras": bytes_(lambda x: x.replace(b"\nxref\n", b"\nxref\n\n")),
    "indice-com-dois-espacos": bytes_(lambda x: re.sub(rb"\nxref\n0 ", b"\nxref\n0  ", x)),
    "objeto-com-dois-espacos": troca(b"\n2 0 obj", b"\n2  0 obj"),
    "objeto-com-dois-espacos-b": troca(b"\n2 0 obj", b"\n2 0  obj"),
    "objeto-sem-quebra": troca(b"\n2 0 obj\n", b"\n2 0 obj "),
    "objeto-colado": troca(b"\n2 0 obj\n", b"\n2 0 obj"),
    "objeto-com-espaco-e-quebra": troca(b"\n2 0 obj\n", b"\n2 0 obj \n"),
    "objeto-depois-de-espaco": bytes_(lambda x: re.sub(rb"endobj\n+2 0 obj", b"endobj 2 0 obj", x)),
    "objeto-com-comentario": troca(b"\n2 0 obj\n", b"\n2 0 obj\n% canteiro\n"),
    "fim-do-objeto-colado": bytes_(lambda x: x.replace(b">>\nendobj", b">> endobj", 1)),
    "fim-do-objeto-sem-quebra": bytes_(lambda x: x.replace(b"endobj\n", b"endobj ", 1)),
    "fim-do-objeto-com-espaco": bytes_(lambda x: x.replace(b"endobj\n", b"endobj \n", 1)),
    "stream-so-volta": bytes_(lambda x: re.sub(rb"(BT.*?ET)", rb"\1", x).replace(b">>\nstream\n", b">>\nstream\r", 1)),
    "stream-com-espaco": bytes_(lambda x: x.replace(b">>\nstream\n", b">>\nstream \n", 1)),
    "stream-crlf": bytes_(lambda x: x.replace(b">>\nstream\n", b">>\nstream\r\n", 1)),
    "stream-comprido": bytes_(lambda x: re.sub(rb"/Length (\d+)", lambda k: b"/Length %d" % (int(k[1]) + 1), x, count=1)),
    "stream-curto": bytes_(lambda x: re.sub(rb"/Length (\d+)", lambda k: b"/Length %d" % (int(k[1]) - 1), x, count=1)),
    "stream-sem-quebra-no-fim": bytes_(lambda x: x.replace(b"\nendstream", b"endstream", 1)),
    "stream-com-crlf-no-fim": bytes_(lambda x: x.replace(b"\nendstream", b"\r\nendstream", 1)),
    "stream-acaba-em-volta": tudo(desenha("\n\r"), lambda b: b.modo.update(compress_streams=False)),
    "stream-com-cr-no-fim": bytes_(lambda x: x.replace(b"\nendstream", b"\rendstream", 1)),
    "stream-de-fora": por(lambda b: b.pagina.Contents, F="fora.txt"),
    "stream-de-fora-so-filtro": por(lambda b: b.pagina.Contents, FFilter=N.FlateDecode),
    "hexa-impar": tudo(por(raiz, Horta="x"), bytes_(lambda x: x.replace(b"/Horta (x)", b"/Horta <486F7>"))),
    "hexa-com-letra": tudo(por(raiz, Horta="x"), bytes_(lambda x: x.replace(b"/Horta (x)", b"/Horta <486G>"))),
    "hexa-com-espaco": tudo(por(raiz, Horta="x"), bytes_(lambda x: x.replace(b"/Horta (x)", b"/Horta <48 6F\n72>"))),
    "hexa-impar-no-desenho": desenha("BT /F1 12 Tf 10 180 Td <416> Tj ET\n"),
    "hexa-com-letra-no-desenho": desenha("BT /F1 12 Tf 10 180 Td <41ZZ> Tj ET\n"),
    "texto-comprido": por(raiz, Horta="a" * 32768),
    "texto-no-limite": por(raiz, Horta="a" * 32767),
    "texto-comprido-no-desenho": lambda b: setattr(b, "desenho", b.desenho + "/P <</A (" + "a" * 32768 + ")>> BDC EMC\n"),
    "nome-comprido": por(raiz, **{"A" * 128: 1}),
    "nome-comprido-valor": por(raiz, Horta=N("/" + "A" * 128)),
    "nome-no-limite": por(raiz, Horta=N("/" + "A" * 127)),
    "inteiro-grande": tudo(por(raiz, Horta="x"), bytes_(lambda x: x.replace(b"/Horta (x)", b"/Horta 2147483648"))),
    "inteiro-no-limite": por(raiz, Horta=-2147483648),
    "inteiro-grande-no-desenho": desenha("2147483648 w\n", True),
    "real-pequeno": tudo(por(raiz, Horta="x"), bytes_(lambda x: x.replace(b"/Horta (x)", b"/Horta 0." + b"0" * 39 + b"1"))),
    "real-grande": tudo(por(raiz, Horta="x"), bytes_(lambda x: x.replace(b"/Horta (x)", b"/Horta 4" + b"0" * 38 + b".5"))),
    "real-pequeno-no-desenho": desenha("0." + "0" * 39 + "1 w\n", True),
    "nome-de-letra-sem-utf8": lambda b: (setattr(b.f1, "BaseFont", N("/AAAAAA+Horta")), setattr(b, "depois", lambda x: x.replace(b"/AAAAAA+Horta", b"/AAAAAA+H#E9rta"))),
    "nome-de-letra-com-acento": nome_da_letra(b"/AAAAAA+H#C3#A9rta"),
    "nome-de-letra-em-grego": nome_da_letra(b"/AAAAAA+H#CE#B5rta"),
    "nome-de-letra-com-euro": nome_da_letra(b"/AAAAAA+H#E2#82#ACrta"),
    "nome-de-letra-euro-e-acento": nome_da_letra(b"/AAAAAA+H#E2#82#ACrt#C3#A3"),
    "nome-de-letra-dois-acentos": nome_da_letra(b"/AAAAAA+H#C3#83#C2#A9rta"),
    "nome-de-recurso-sem-utf8": bytes_(lambda x: x.replace(b"/F1 ", b"/F#E9 ")),
    "nome-de-cor-sem-utf8": tudo(lambda b: b.cor(A([N.Separation, N("/Mel"), N.DeviceRGB, D(FunctionType=2, Domain=A([0, 1]), C0=A([1, 1, 1]), C1=A([1, 0, 0]), N=1)])), bytes_(lambda x: x.replace(b"/Mel", b"/M#E9l"))),
    "nome-de-cor-com-acento": tudo(lambda b: b.cor(A([N.Separation, N("/Mel"), N.DeviceRGB, D(FunctionType=2, Domain=A([0, 1]), C0=A([1, 1, 1]), C1=A([1, 0, 0]), N=1)])), bytes_(lambda x: x.replace(b"/Mel", b"/M#C3#A9l"))),
    "nome-de-marca-sem-utf8": tudo(marcado, troca(b"/Horta", b"/H#E9rta", -1)),
    "nome-de-marca-com-acento": tudo(marcado, troca(b"/Horta", b"/H#C3#A9rta", -1)),
    "nome-de-marca": marcado,
    "nome-de-marca-sem-papel": tudo(marcado, lambda b: b.pdf.Root.StructTreeRoot.__delitem__("/RoleMap")),
    "nome-de-papel-sem-utf8": tudo(marcado, lambda b: b.pdf.Root.StructTreeRoot.RoleMap.__setitem__("/Abelha", N.P), troca(b"/Abelha", b"/Ab#E9lha")),
    "nome-solto-sem-utf8": tudo(lambda b: b.pdf.Root.__setitem__("/Horta", N("/Abelha")), troca(b"/Abelha", b"/Ab#E9lha")),
    "filtro-lzw": lambda b: b.pdf.Root.__setitem__("/Horta", b.pdf.make_stream(m.lzw(b"oi"), Filter=N.LZWDecode)),
    "filtro-inventado": lambda b: b.pdf.Root.__setitem__("/Horta", b.pdf.make_stream(b"oi", Filter=N.Inventado)),
    "filtro-crypt-identidade": lambda b: b.pdf.Root.__setitem__("/Horta", b.pdf.make_stream(b"oi", Filter=A([N.Crypt]), DecodeParms=A([D(Name=N.Identity)]))),
    "filtro-crypt-sem-nome": lambda b: b.pdf.Root.__setitem__("/Horta", b.pdf.make_stream(b"oi", Filter=N.Crypt)),
    "filtro-curto": lambda b: b.pdf.Root.__setitem__("/Horta", b.pdf.make_stream(b"6F69>", Filter=N.AHx)),
    # A página
    "28-q": desenha("q " * 28 + "Q " * 28),
    "29-q": desenha("q " * 29 + "Q " * 29),
    "29-q-na-forma": lambda b: b.forma("q " * 28 + "0 0 5 5 re f " + "Q " * 28),
    "q-sem-par": desenha("Q Q q q "),
    "folha-minuscula": por(pagina, MediaBox=A([0, 0, 2, 200])),
    "folha-enorme": por(pagina, MediaBox=A([0, 0, 14401, 200])),
    "folha-no-limite": por(pagina, MediaBox=A([0, 0, 14400, 3])),
    "folha-ao-contrario": por(pagina, MediaBox=A([300, 200, 0, 0])),
    "corte-minusculo": por(pagina, CropBox=A([0, 0, 2, 2])),
    "corte-enorme": por(pagina, TrimBox=A([0, 0, 15000, 2000])),
    "folha-herdada-enorme": lambda b: (b.pagina.__delitem__("/MediaBox"), b.pdf.Root.Pages.__setitem__("/MediaBox", A([0, 0, 15000, 200]))),
    "comando-inventado": desenha("1 2 inventado\n"),
    "comando-inventado-perdoado": desenha("BX 1 2 inventado EX\n"),
    "recursos-herdados": lambda b: (b.pagina.__delitem__("/Resources"), b.pdf.Root.Pages.__setitem__("/Resources", b.r)),
    "recursos-faltando-sem-usar": lambda b: (b.pagina.__delitem__("/Resources"), setattr(b, "desenho", "0 g 0 0 10 10 re f")),
    "recurso-que-nao-existe": desenha("/X9 Do\n"),
    "forma-usa-os-da-pagina": lambda b: b.forma(m.linhas([m.entre(FALA)], y=5, x=0), recursos=False),
    "forma-usa-os-da-pagina-vazios": lambda b: b.forma(m.linhas([m.entre(FALA)], y=5, x=0)),
    "forma-sem-recursos-nem-uso": lambda b: b.forma(recursos=False),
    "conteudo-em-pedacos": lambda b: b.pagina.__setitem__("/Contents", A([b.pagina.Contents, b.pdf.make_stream(b"q 0.5 g 10 10 20 20 re f Q")])),
    "acoes-na-folha": por(pagina, AA=lambda b: D(O=D(S=N.GoTo, D=A([b.pagina, N.Fit])))),
    "passos-na-folha": por(pagina, PresSteps=D(Type=N.NavNode)),
    "transicao-na-folha": por(pagina, Trans=D(S=N.Wipe)),
    # A saída de cor
    "sem-saida": lambda b: b.pdf.Root.__delitem__("/OutputIntents"),
    "saida-vazia": por(raiz, OutputIntents=A([])),
    "saida-sem-perfil": por(lambda b: b.intencao, DestOutputProfile=None),
    "saida-pdfx": por(lambda b: b.intencao, S=N.GTS_PDFX),
    "duas-saidas-iguais": lambda b: b.pdf.Root.OutputIntents.append(D(S=N.GTS_PDFX, OutputConditionIdentifier="x", DestOutputProfile=b.perfil)),
    "duas-saidas-diferentes": lambda b: b.pdf.Root.OutputIntents.append(D(S=N.GTS_PDFX, OutputConditionIdentifier="x", DestOutputProfile=b.tinta)),
    "duas-saidas-copia-do-perfil": lambda b: b.pdf.Root.OutputIntents.append(D(S=N.GTS_PDFX, OutputConditionIdentifier="x", DestOutputProfile=b.pdf.make_stream(b.srgb, N=3))),
    "saida-pdfx-com-referencia": lambda b: b.pdf.Root.OutputIntents.append(D(S=N.GTS_PDFX, OutputConditionIdentifier="x", DestOutputProfileRef=D())),
    "saida-de-tinta": lambda b: (b.intencao.__setitem__("/DestOutputProfile", b.tinta), setattr(b, "desenho", b.desenho + "0 1 0 0 k 0 0 9 9 re f ")),
    "saida-de-tinta-com-rgb": lambda b: (b.intencao.__setitem__("/DestOutputProfile", b.tinta), setattr(b, "desenho", b.desenho + "0 1 0 rg 0 0 9 9 re f ")),
    "saida-de-scanner": lambda b: b.perfil.write(b.srgb[:12] + b"scnr" + b.srgb[16:]),
    "saida-versao-5": lambda b: b.perfil.write(b.srgb[:8] + b"\x05" + b.srgb[9:]),
    "saida-perfil-estragado": lambda b: b.perfil.write(b"nada"),
    "saida-N-errado": por(lambda b: b.perfil, N=4),
    # As cores
    "rgb": desenha("1 0 0 rg 0 0 9 9 re f "),
    "cmyk": desenha("0 1 0 0 k 0 0 9 9 re f "),
    "cmyk-sem-pintar": desenha("0 1 0 0 k "),
    "cmyk-no-traco": desenha("0 1 0 0 K 0 0 9 9 re f "),
    "cmyk-por-nome": desenha("/DeviceCMYK cs 0 0 9 9 re f "),
    "cmyk-com-padrao": tudo(desenha("0 1 0 0 k 0 0 9 9 re f "), lambda b: b.r.__setitem__("/ColorSpace", D(DefaultCMYK=A([N.ICCBased, b.tinta])))),
    "rgb-com-padrao-sem-saida": tudo(lambda b: b.pdf.Root.__delitem__("/OutputIntents"), lambda b: setattr(b, "desenho", b.desenho.replace("0 g", "1 0 0 rg")), lambda b: b.r.__setitem__("/ColorSpace", D(DefaultRGB=A([N.ICCBased, b.perfil])))),
    "cinza-com-padrao-sem-saida": tudo(lambda b: b.pdf.Root.__delitem__("/OutputIntents"), lambda b: b.r.__setitem__("/ColorSpace", D(DefaultGray=A([N.CalGray, D(WhitePoint=A([0.95, 1, 1.09]))])))),
    "cmyk-na-forma-com-padrao-so-na-pagina": tudo(lambda b: b.forma("0 1 0 0 k 0 0 20 20 re f"), lambda b: b.r.__setitem__("/ColorSpace", D(DefaultCMYK=A([N.ICCBased, b.tinta])))),
    "foto-cmyk": lambda b: b.imagem(N.DeviceCMYK, 4),
    "foto-cmyk-sem-usar": lambda b: b.imagem(N.DeviceCMYK, 4, usa=False),
    "foto-cmyk-com-padrao": lambda b: (b.imagem(N.DeviceCMYK, 4), b.r.__setitem__("/ColorSpace", D(DefaultCMYK=A([N.ICCBased, b.tinta])))),
    "foto-icc-cmyk": lambda b: b.imagem(A([N.ICCBased, b.tinta]), 4),
    "foto-paleta-cmyk": lambda b: b.imagem(A([N.Indexed, N.DeviceCMYK, 255, String(bytes(1024))]), 1),
    "cor-cmyk-sem-usar": lambda b: b.cor(A([N.Indexed, N.DeviceCMYK, 0, String(bytes(4))]), usa=False),
    "cor-cmyk-escolhida": lambda b: b.cor(A([N.Indexed, N.DeviceCMYK, 0, String(bytes(4))]), "0"),
    "degrade-cmyk": lambda b: (b.r.__setitem__("/Shading", D(D1=D(ShadingType=2, ColorSpace=N.DeviceCMYK, Coords=A([0, 0, 9, 0]), Function=D(FunctionType=2, Domain=A([0, 1]), C0=A([0] * 4), C1=A([1] * 4), N=1)))), setattr(b, "desenho", b.desenho + "q 0 0 9 9 re W n /D1 sh Q ")),
    "padrao-com-cmyk": lambda b: (b.r.__setitem__("/Pattern", D(P1=b.pdf.make_stream(b"0 1 0 0 k 0 0 5 5 re f", Type=N.Pattern, PatternType=1, PaintType=1, TilingType=1, BBox=A([0, 0, 9, 9]), XStep=9, YStep=9, Resources=D()))), setattr(b, "desenho", b.desenho + "/Pattern cs /P1 scn 0 0 30 30 re f ")),
    "padrao-com-cmyk-sem-usar": lambda b: b.r.__setitem__("/Pattern", D(P1=b.pdf.make_stream(b"0 1 0 0 k 0 0 5 5 re f", Type=N.Pattern, PatternType=1, PaintType=1, TilingType=1, BBox=A([0, 0, 9, 9]), XStep=9, YStep=9, Resources=D()))),
    "icc-de-ligacao": lambda b: b.cor(A([N.ICCBased, b.pdf.make_stream(b.srgb[:12] + b"link" + b.srgb[16:], N=3)]), "1 0 0"),
    "icc-versao-5": lambda b: b.cor(A([N.ICCBased, b.pdf.make_stream(b.srgb[:8] + b"\x05" + b.srgb[9:], N=3)]), "1 0 0"),
    "icc-scanner": lambda b: b.cor(A([N.ICCBased, b.pdf.make_stream(b.srgb[:12] + b"scnr" + b.srgb[16:], N=3)]), "1 0 0"),
    "icc-n-trocado": lambda b: b.cor(A([N.ICCBased, b.pdf.make_stream(b.srgb, N=4)]), "1 0 0 0"),
    "icc-estragado": lambda b: b.cor(A([N.ICCBased, b.pdf.make_stream(b"nada", N=3, Alternate=N.DeviceRGB)]), "1 0 0"),
    "icc-ruim-sem-usar": lambda b: b.cor(A([N.ICCBased, b.pdf.make_stream(b.srgb[:12] + b"link" + b.srgb[16:], N=3)]), usa=False),
    "tinta-sobre-tinta": lambda b: (b.estado(op=True, OP=True, OPM=1), b.cor(A([N.ICCBased, b.tinta]), "0 1 0 0")),
    "tinta-sobre-tinta-opm-0": lambda b: (b.estado(op=True, OP=True, OPM=0), b.cor(A([N.ICCBased, b.tinta]), "0 1 0 0")),
    "tinta-sobre-tinta-so-traco": lambda b: (b.estado(OP=True, op=False, OPM=1), b.cor(A([N.ICCBased, b.tinta]), "0 1 0 0")),
    "tinta-sobre-tinta-OP-sozinho": lambda b: (b.estado(OP=True, OPM=1), b.cor(A([N.ICCBased, b.tinta]), "0 1 0 0")),
    "tinta-sobre-tinta-sem-tinta": lambda b: b.estado(op=True, OP=True, OPM=1),
    "tinta-sobre-tinta-na-foto": lambda b: (b.estado(op=True, OP=True, OPM=1), b.imagem(A([N.ICCBased, b.tinta]), 4)),
    "tinta-sobre-tinta-com-padrao": lambda b: (b.estado(op=True, OP=True, OPM=1), b.r.__setitem__("/ColorSpace", D(DefaultCMYK=A([N.ICCBased, b.tinta]))), setattr(b, "desenho", b.desenho + "0 1 0 0 k 0 0 9 9 re f ")),
})

tinta1 = lambda c=(1, 0, 0): D(FunctionType=2, Domain=A([0, 1]), C0=A([1, 1, 1]), C1=A(list(c)), N=1)
separada = lambda nome, c=(1, 0, 0), alt=N.DeviceRGB: A([N.Separation, N("/" + nome), alt, tinta1(c)])
duas_tintas = lambda b, *nomes, **mais: A([N.DeviceN, A([N("/" + n) for n in nomes]), N.DeviceRGB, b.pdf.make_stream(("{ " + "pop " * (len(nomes) - 1) + "0 0 }").encode(), FunctionType=4, Domain=A([0, 1] * len(nomes)), Range=A([0, 1] * 3))] + ([D(**mais)] if mais else []))


def duas_cores(x, y, usa=True):
    def g(b):
        b.r.ColorSpace = D(C1=x(b), C2=y(b))
        b.desenho += "/C1 cs 0.5 scn 200 20 40 40 re f " + ("/C2 cs 0.5 scn 200 60 40 40 re f\n" if usa else "")
    return g


simples_casos({
    "cor-especial": lambda b: b.cor(separada("Mel")),
    "cor-especial-de-duas-caras": duas_cores(lambda b: separada("Mel"), lambda b: separada("Mel", (0, 1, 0))),
    "cor-especial-de-duas-caras-uma-sem-usar": duas_cores(lambda b: separada("Mel"), lambda b: separada("Mel", (0, 1, 0)), usa=False),
    "cor-especial-repetida": duas_cores(lambda b: separada("Mel"), lambda b: separada("Mel")),
    "cor-especial-em-cmyk": lambda b: b.cor(A([N.Separation, N.Mel, N.DeviceCMYK, D(FunctionType=2, Domain=A([0, 1]), C0=A([0] * 4), C1=A([0, 0, 1, 0]), N=1)])),
    "cor-todas": lambda b: b.cor(separada("All")),
    "duas-tintas-sem-colorants": lambda b: b.cor(duas_tintas(b, "Mel", "Folha"), "0.5 0.5"),
    "duas-tintas-com-colorants": lambda b: b.cor(duas_tintas(b, "Mel", "Folha", Colorants=D(Mel=separada("Mel"), Folha=separada("Folha", (0, 1, 0)))), "0.5 0.5"),
    "duas-tintas-com-um-colorant": lambda b: b.cor(duas_tintas(b, "Mel", "Folha", Colorants=D(Mel=separada("Mel"))), "0.5 0.5"),
    "duas-tintas-de-processo": lambda b: b.cor(duas_tintas(b, "Cyan", "Black"), "0.5 0.5"),
    "duas-tintas-uma-nenhuma": lambda b: b.cor(duas_tintas(b, "Cyan", "None"), "0.5 0.5"),
    "33-tintas": lambda b: b.cor(duas_tintas(b, *["Cyan"] * 33), "0 " * 33),
    # O estado
    "estado-tr": lambda b: b.estado(TR=N.Identity),
    "estado-tr-sem-usar": lambda b: b.estado(False, TR=N.Identity),
    "estado-tr2-padrao": lambda b: b.estado(TR2=N.Default),
    "estado-tr2": lambda b: b.estado(TR2=N.Identity),
    "estado-htp": lambda b: b.estado(HTP=A([0, 0])),
    "estado-ht-1": lambda b: b.estado(HT=D(HalftoneType=1, Frequency=60, Angle=45, SpotFunction=N.Round)),
    "estado-ht-padrao": lambda b: b.estado(HT=N.Default),
    "estado-ht-6": lambda b: b.estado(HT=b.pdf.make_stream(b"", HalftoneType=6, Width=1, Height=1)),
    "estado-ht-com-nome": lambda b: b.estado(HT=D(HalftoneType=1, Frequency=60, Angle=45, SpotFunction=N.Round, HalftoneName="Tela")),
    "estado-ht-com-tf": lambda b: b.estado(HT=D(HalftoneType=1, Frequency=60, Angle=45, SpotFunction=N.Round, TransferFunction=N.Identity)),
    "estado-ht-5": lambda b: b.estado(HT=D(HalftoneType=5, Default=D(HalftoneType=1, Frequency=60, Angle=45, SpotFunction=N.Round), Mel=D(HalftoneType=1, Frequency=60, Angle=45, SpotFunction=N.Round))),
    "estado-ri-inventado": lambda b: b.estado(RI=N.Inventado),
    "ri-inventado": desenha("/Inventado ri\n"),
    "ri-bom": desenha("/Perceptual ri\n"),
    "foto-ri-inventado": lambda b: b.imagem(Intent=N.Inventado),
    "mistura-inventada": lambda b: b.estado(BM=N.Inventado),
    "mistura-em-lista": lambda b: b.estado(BM=A([N.Multiply])),
    "mistura-em-lista-ruim": lambda b: b.estado(BM=A([N.Inventado, N.Multiply])),
    "mistura-inventada-sem-usar": lambda b: b.estado(False, BM=N.Inventado),
    "transparencia-sem-saida": tudo(lambda b: b.pdf.Root.__delitem__("/OutputIntents"), lambda b: b.estado(ca=0.5), lambda b: b.r.__setitem__("/ColorSpace", D(DefaultGray=A([N.CalGray, D(WhitePoint=A([0.95, 1, 1.09]))])))),
    "transparencia": lambda b: b.estado(ca=0.5),
    "grupo-cmyk": por(pagina, Group=D(S=N.Transparency, CS=N.DeviceCMYK)),
    "grupo-rgb": por(pagina, Group=D(S=N.Transparency, CS=N.DeviceRGB)),
    "grupo-cmyk-na-forma": lambda b: b.forma(Group=D(S=N.Transparency, CS=N.DeviceCMYK)),
    "mascara-macia-com-cmyk": lambda b: b.estado(SMask=D(S=N.Luminosity, G=b.pdf.make_stream(b"0 0 0 0.5 k 0 0 300 200 re f", Type=N.XObject, Subtype=N.Form, BBox=A([0, 0, 300, 200]), Resources=D(), Group=D(S=N.Transparency, CS=N.DeviceGray)))),
    # Fotos e formas
    "foto-interpolate": lambda b: b.imagem(Interpolate=True),
    "foto-interpolate-falso": lambda b: b.imagem(Interpolate=False),
    "foto-interpolate-sem-usar": lambda b: b.imagem(usa=False, Interpolate=True),
    "foto-dentro-interpolate": desenha("q 40 0 0 40 200 100 cm BI /W 1 /H 1 /CS /G /BPC 8 /I true ID a\nEI Q\n"),
    "foto-dentro": desenha("q 40 0 0 40 200 100 cm BI /W 1 /H 1 /CS /G /BPC 8 ID a\nEI Q\n"),
    "foto-dentro-cmyk": desenha("q 40 0 0 40 200 100 cm BI /W 1 /H 1 /CS /CMYK /BPC 8 ID aaaa\nEI Q\n"),
    "foto-dentro-lzw": lambda b: setattr(b, "desenho", b.desenho.encode() + b"q 40 0 0 40 200 100 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /LZW ID " + m.lzw(b"a") + b"\nEI Q\n"),
    "foto-dentro-flate": lambda b: setattr(b, "desenho", b.desenho.encode() + b"q 40 0 0 40 200 100 cm BI /W 1 /H 1 /CS /G /BPC 8 /F [/Fl] ID " + zlib.compress(b"a") + b"\nEI Q\n"),
    "foto-alternativas": lambda b: b.imagem(Alternates=A([])),
    "foto-opi": lambda b: b.imagem(OPI=D()),
    "foto-12-bits": lambda b: b.imagem(BitsPerComponent=12),
    "foto-16-bits": lambda b: b.imagem(BitsPerComponent=16),
    "mascara-de-1": lambda b: b.imagem(Mask=b.pdf.make_stream(b"\xf0" * 4, Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ImageMask=True, BitsPerComponent=1)),
    "mascara-de-8": lambda b: b.imagem(Mask=b.pdf.make_stream(b"\xf0" * 16, Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ImageMask=True, BitsPerComponent=8)),
    "mascara-macia-interpolate": lambda b: b.imagem(SMask=b.pdf.make_stream(b"\xf0" * 16, Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ColorSpace=N.DeviceGray, BitsPerComponent=8, Interpolate=True)),
    "mascara-macia": lambda b: b.imagem(SMask=b.pdf.make_stream(b"\xf0" * 16, Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ColorSpace=N.DeviceGray, BitsPerComponent=8)),
    "forma-ps": lambda b: b.forma(Subtype2=N.PS),
    "forma-com-PS": lambda b: b.forma(PS=b.pdf.make_stream(b"")),
    "forma-opi": lambda b: b.forma(OPI=D()),
    "forma-ref": lambda b: b.forma(Ref=D(F="fora.pdf", Page=0)),
    "forma-ref-sem-usar": lambda b: b.forma(usa=False, Ref=D(F="fora.pdf", Page=0)),
    "xobject-ps": lambda b: b.forma(Subtype=N.PS),
    "xobject-ps-sem-usar": lambda b: b.forma(usa=False, Subtype=N.PS),
    "forma-com-cmyk-sem-usar": lambda b: b.forma("0 1 0 0 k 0 0 9 9 re f", usa=False),
    "forma-dentro-dela": lambda b: b.forma("/X1 Do", Resources=D(XObject=D(X1=b.x))) if hasattr(b, "x") else (b.forma("/X1 Do"), b.x.Resources.__setitem__("/XObject", D(X1=b.x))),
})


def jpx(b, **k):
    im = m.foto((160, 100)).resize((16, 12))
    if k.pop("cinza", False):
        im = im.convert("L")
    s = io.BytesIO()
    im.save(s, "JPEG2000", **k)
    b.x = b.pdf.make_stream(s.getvalue(), Type=N.XObject, Subtype=N.Image, Width=16, Height=12, Filter=N.JPXDecode)
    b.r.XObject = D(X1=b.x)
    b.desenho += "q 40 0 0 40 200 100 cm /X1 Do Q\n"
    return s.getvalue()


def jpx_mexida(de, para, **mais):
    def g(b):
        s = jpx(b)
        assert de in s
        b.x.write(s.replace(de, para, 1), filter=N.JPXDecode)
        for k, v in mais.items():
            b.x[N("/" + k)] = v
    return g


RGB_ = b"colr\x01\x00\x00\x00\x00\x00\x10"
simples_casos({
    "jpx": lambda b: jpx(b),
    "jpx-cinza": lambda b: jpx(b, cinza=True),
    "jpx-cru": lambda b: jpx(b, no_jp2=True),
    "jpx-cru-com-cor": lambda b: (jpx(b, no_jp2=True), b.x.__setitem__("/ColorSpace", N.DeviceRGB)),
    "jpx-cie-jab": jpx_mexida(RGB_, RGB_[:-1] + b"\x13"),
    "jpx-cie-jab-com-cor": jpx_mexida(RGB_, RGB_[:-1] + b"\x13", ColorSpace=N.DeviceRGB),
    "jpx-metodo-5": jpx_mexida(RGB_, b"colr\x05" + RGB_[5:]),
    "jpx-aprox-1": jpx_mexida(RGB_, b"colr\x01\x00\x01" + RGB_[7:]),
    "jpx-cmyk-por-dentro": jpx_mexida(RGB_, RGB_[:-1] + b"\x0c"),
    "jpx-bpc-variado": jpx_mexida(b"ihdr\x00\x00\x00\x0c\x00\x00\x00\x10\x00\x03\x07", b"ihdr\x00\x00\x00\x0c\x00\x00\x00\x10\x00\x03\xff"),
    "jpx-dois-canais": jpx_mexida(b"ihdr\x00\x00\x00\x0c\x00\x00\x00\x10\x00\x03\x07", b"ihdr\x00\x00\x00\x0c\x00\x00\x00\x10\x00\x02\x07"),
})


# As letras
def sem_letra(b, nome="Helvetica", visivel=True):
    b.r.Font.F3 = m.de_sempre(b.pdf, nome)
    b.desenho += f"BT {0 if visivel else 3} Tr /F3 12 Tf 10 180 Td (oi) Tj ET\n"


def codigo(c, modo=0, fonte="F1"):
    return desenha(f"BT {modo} Tr /{fonte} 12 Tf 10 180 Td ({c}) Tj ET\n")


def cff(b, **mais):
    """A letra em contornos do PostScript (Type1C)."""
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.t2CharStringPen import T2CharStringPen
    from fontTools.ttLib import TTFont
    f = TTFont(m.SEM)
    fb = FontBuilder(f["head"].unitsPerEm, isTTF=False)
    letras = {c: f.getBestCmap()[ord(c)] for c in sorted(set(FALA))}
    ordem = [".notdef"] + sorted(set(letras.values()))
    fb.setupGlyphOrder(ordem)
    fb.setupCharacterMap({ord(c): g for c, g in letras.items()})
    s, d = f.getGlyphSet(), {}
    for g in ordem:
        p = T2CharStringPen(s[g].width, s)
        s[g].draw(p)
        d[g] = p.getCharString()
    fb.setupCFF("HortaPS", {"FullName": "HortaPS"}, d, {})
    fb.font["CFF "].cff[0].FontMatrix = [1 / f["head"].unitsPerEm, 0, 0, 1 / f["head"].unitsPerEm, 0, 0]
    dados = fb.font["CFF "].compile(fb.font)
    k = 1000 / f["head"].unitsPerEm
    larguras = [round(f["hmtx"][letras[chr(c)]][0] * k) if chr(c) in letras else 0 for c in range(32, 117)]
    b.f4 = b.pdf.make_indirect(D(Type=N.Font, Subtype=N.Type1, BaseFont=N("/AAAAAC+HortaPS"), Encoding=N.WinAnsiEncoding, FirstChar=32, LastChar=116, Widths=A(larguras), FontDescriptor=m.descritor(b.pdf, "AAAAAC+HortaPS", f, dados, "FontFile3", Subtype=N.Type1C)))
    for c, v in mais.items():
        b.f4[N("/" + c)] = v
    b.r.Font.F4 = b.f4
    b.desenho += m.linhas([m.entre(FALA)], "F4", y=140)
    return b.f4


def largura(alvo, i, quanto):
    def g(b):
        f = alvo(b)
        w = list(f.Widths)
        w[i - int(f.FirstChar)] = int(w[i - int(f.FirstChar)]) + quanto
        f.Widths = A(w)
    return g


def com_tabelas(b, tabelas, marcas):
    """Troca as tabelas de letras de dentro do arquivo da F1."""
    from fontTools.ttLib import TTFont
    from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
    f = TTFont(io.BytesIO(b.f1.FontDescriptor.FontFile2.read_bytes()))
    cmap = f.getBestCmap()
    f["cmap"].tables = []
    for plataforma, qual, formato, soma in tabelas:
        t = CmapSubtable.newSubtable(formato)
        t.platformID, t.platEncID, t.language = plataforma, qual, 0
        t.cmap = {c + soma: g for c, g in cmap.items() if c < 256}
        f["cmap"].tables.append(t)
    s = io.BytesIO()
    f.save(s)
    b.f1.FontDescriptor.FontFile2.write(s.getvalue())
    b.f1.FontDescriptor.Flags = marcas
    if marcas & 4:
        del b.f1.Encoding


def cmap_de_dentro(b, wmode=0, wmode_dic=0, usa=None, nome="HortaMapa", maior=None):
    b.composta()
    usa_ = f"/{usa} usecmap\n" if usa else ""
    mais = f"1 begincidrange\n<8000> <8001> {maior}\nendcidrange\n" if maior else ""
    c = b.pdf.make_stream(f"/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n{usa_}/CIDSystemInfo 3 dict dup begin /Registry (Adobe) def /Ordering (Identity) def /Supplement 0 def end def\n/CMapName /{nome} def\n/CMapType 1 def\n/WMode {wmode} def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 begincidrange\n<0000> <00FF> 0\nendcidrange\n{mais}endcmap\nend\nend".encode(), Type=N.CMap, CMapName=N("/" + nome), CIDSystemInfo=D(Registry="Adobe", Ordering="Identity", Supplement=0), WMode=wmode_dic)
    if usa:
        c.UseCMap = N("/" + usa)
    b.f2.Encoding = c


def tres(b, largura_=500, **mais):
    b.r.Font.F5 = b.pdf.make_indirect(D(Type=N.Font, Subtype=N.Type3, FontBBox=A([0, 0, 500, 500]), FontMatrix=A([0.001, 0, 0, 0.001, 0, 0]), CharProcs=D(a=b.pdf.make_stream(b"500 0 0 0 500 500 d1 0 0 400 400 re f")), Encoding=D(Differences=A([97, N.a])), FirstChar=97, LastChar=97, Widths=A([largura_]), Resources=D()))
    for k, v in mais.items():
        b.r.Font.F5[N("/" + k)] = v
    b.desenho += "BT 0 Tr /F5 12 Tf 10 180 Td (a) Tj ET\n"


def dicionario(chave, valor):
    return lambda b: b.f1.__setitem__("/" + chave, valor)


simples_casos({
    "letra-sem-Type": lambda b: b.f1.__delitem__("/Type"),
    "letra-sem-nome": lambda b: b.f1.__delitem__("/BaseFont"),
    "letra-sem-FirstChar": lambda b: b.f1.__delitem__("/FirstChar"),
    "letra-sem-LastChar": lambda b: b.f1.__delitem__("/LastChar"),
    "letra-com-largura-a-menos": lambda b: b.f1.__setitem__("/Widths", A(list(b.f1.Widths)[:-1])),
    "letra-com-largura-a-mais": lambda b: b.f1.__setitem__("/Widths", A(list(b.f1.Widths) + [0])),
    "letra-de-fora": lambda b: sem_letra(b),
    "letra-de-fora-escondida": lambda b: sem_letra(b, visivel=False),
    "letra-de-fora-sem-usar": lambda b: b.r.Font.__setitem__("/F3", m.de_sempre(b.pdf, "Helvetica")),
    "letra-de-fora-escolhida-sem-escrever": lambda b: (b.r.Font.__setitem__("/F3", m.de_sempre(b.pdf, "Helvetica")), desenha("BT /F3 12 Tf ET\n")(b)),
    "letra-de-fora-so-espaco": lambda b: (b.r.Font.__setitem__("/F3", m.de_sempre(b.pdf, "Helvetica")), desenha("BT /F3 12 Tf ( ) Tj ET\n")(b)),
    "letra-de-fora-texto-vazio": lambda b: (b.r.Font.__setitem__("/F3", m.de_sempre(b.pdf, "Helvetica")), desenha("BT /F3 12 Tf () Tj ET\n")(b)),
    "letra-sem-o-desenho": codigo("Z"),
    "letra-sem-o-desenho-escondida": codigo("Z", 3),
    "letra-largura-mais-1": largura(f1, 65, 1),
    "letra-largura-mais-2": largura(f1, 65, 2),
    "letra-largura-menos-2": largura(f1, 65, -2),
    "letra-largura-errada-sem-usar": largura(f1, 66, 50),
    "letra-largura-errada-escondida": tudo(largura(f1, 65, 50), lambda b: setattr(b, "desenho", "BT 3 Tr ET " + b.desenho)),
    "letra-larguras-de-fora": codigo("\\377"),
    "letra-tabela-do-mac": dicionario("Encoding", N.MacRomanEncoding),
    "letra-tabela-padrao": dicionario("Encoding", N.StandardEncoding),
    "letra-sem-tabela": lambda b: b.f1.__delitem__("/Encoding"),
    "letra-trocas-boas": dicionario("Encoding", D(Type=N.Encoding, BaseEncoding=N.WinAnsiEncoding, Differences=A([66, N.A]))),
    "letra-trocas-ruins": dicionario("Encoding", D(Type=N.Encoding, BaseEncoding=N.WinAnsiEncoding, Differences=A([66, N.g12]))),
    "letra-trocas-uni": dicionario("Encoding", D(Type=N.Encoding, BaseEncoding=N.WinAnsiEncoding, Differences=A([66, N.uni0041]))),
    "letra-trocas-sem-base": dicionario("Encoding", D(Type=N.Encoding, Differences=A([66, N.A]))),
    "letra-de-sinais-com-tabela": por(lambda b: b.f1.FontDescriptor, Flags=4),
    "letra-de-sinais": lambda b: com_tabelas(b, [(3, 0, 4, 0xF000)], 4),
    "letra-de-sinais-mac": lambda b: com_tabelas(b, [(1, 0, 0, 0)], 4),
    "letra-de-sinais-duas-tabelas": lambda b: com_tabelas(b, [(1, 0, 0, 0), (3, 1, 4, 0)], 4),
    "letra-de-sinais-duas-com-a-30": lambda b: com_tabelas(b, [(1, 0, 0, 0), (3, 0, 4, 0xF000)], 4),
    "letra-comum-so-com-a-30": lambda b: com_tabelas(b, [(3, 0, 4, 0xF000)], 32),
    "letra-comum-so-mac": lambda b: com_tabelas(b, [(1, 0, 0, 0)], 32),
    "letra-comum-sem-tabela-nenhuma": lambda b: com_tabelas(b, [], 32),
    "letra-comum-e-de-sinais": lambda b: b.f1.FontDescriptor.__setitem__("/Flags", 36),
    "letra-nem-comum-nem-de-sinais": lambda b: b.f1.FontDescriptor.__setitem__("/Flags", 0),
    "letra-arquivo-estragado": lambda b: b.f1.FontDescriptor.FontFile2.write(b"nada"),
    "letra-arquivo-cortado": lambda b: b.f1.FontDescriptor.FontFile2.write(b.f1.FontDescriptor.FontFile2.read_bytes()[:900]),
    "letra-escreve-notdef": lambda b: (cff(b), codigo("\\001", 0, "F4")(b)),
    "letra-escreve-sem-nome": codigo("\\001", 0),
    "letra-escreve-sem-nome-escondida": codigo("\\001", 3),
    "letra-escreve-notdef-escondida": lambda b: (cff(b), codigo("\\001", 3, "F4")(b)),
    "letra-escreve-sem-desenho-ps": lambda b: (cff(b), codigo("Z", 0, "F4")(b)),
    "letra-ps": lambda b: cff(b),
    "letra-ps-largura-errada": lambda b: largura(lambda _: cff(b), 65, 20)(b),
    "letra-ps-charset-certo": lambda b: cff(b).FontDescriptor.__setitem__("/CharSet", "/A/a/h/o/r/space/t"),
    "letra-ps-charset-errado": lambda b: cff(b).FontDescriptor.__setitem__("/CharSet", "/A/a/h/o/r"),
    "letra-ps-charset-errado-inteira": lambda b: (cff(b), b.f4.__setitem__("/BaseFont", N.HortaPS), b.f4.FontDescriptor.__setitem__("/CharSet", "/A/a/h/o/r")),
    "letra-ps-subtype-errado": lambda b: cff(b).FontDescriptor.FontFile3.__setitem__("/Subtype", N.Inventado),
    "letra-ps-sem-subtype": lambda b: cff(b).FontDescriptor.FontFile3.__delitem__("/Subtype"),
    "letra-ps-sem-tabela": lambda b: cff(b).__delitem__("/Encoding"),
    "composta": lambda b: b.composta(),
    "composta-sem-mapa": lambda b: b.composta(mapa=False),
    "composta-sem-CIDToGIDMap": lambda b: (b.composta(), b.filha.__delitem__("/CIDToGIDMap")),
    "composta-CIDToGIDMap-trocado": lambda b: (b.composta(), b.filha.__setitem__("/CIDToGIDMap", b.pdf.make_stream(bytes(200)))),
    "composta-largura-errada": lambda b: (b.composta(), b.filha.__setitem__("/W", A([])), b.filha.__setitem__("/DW", 333)),
    "composta-cidset-certo": lambda b: (b.composta(), b.filha.FontDescriptor.__setitem__("/CIDSet", b.pdf.make_stream(b"\xff"))),
    "composta-cidset-errado": lambda b: (b.composta(), b.filha.FontDescriptor.__setitem__("/CIDSet", b.pdf.make_stream(b"\xc0"))),
    "composta-sem-o-desenho": lambda b: (b.composta(), desenha("BT /F2 12 Tf 10 180 Td <0200> Tj ET\n")(b)),
    "composta-notdef": lambda b: (b.composta(), desenha("BT /F2 12 Tf 10 180 Td <0000> Tj ET\n")(b)),
    "composta-notdef-escondida": lambda b: (b.composta(), desenha("BT 3 Tr /F2 12 Tf 10 180 Td <0000> Tj ET\n")(b)),
    "composta-byte-sobrando": lambda b: (b.composta(), desenha("BT /F2 12 Tf 10 180 Td <000100> Tj ET\n")(b)),
    "composta-de-fora": lambda b: (b.composta(), b.filha.FontDescriptor.__delitem__("/FontFile2")),
    "composta-mapa-do-japao": lambda b: (b.composta(), b.f2.__setitem__("/Encoding", N("/UniJIS-UTF16-H"))),
    "composta-mapa-inventado": lambda b: (b.composta(), b.f2.__setitem__("/Encoding", N.Inventado)),
    "composta-mapa-dentro": lambda b: cmap_de_dentro(b),
    "composta-mapa-dentro-wmode": lambda b: cmap_de_dentro(b, 1, 0),
    "composta-mapa-dentro-usa": lambda b: cmap_de_dentro(b, usa="Identity-H"),
    "composta-mapa-dentro-usa-inventado": lambda b: cmap_de_dentro(b, usa="Inventado"),
    "composta-mapa-dentro-grande": lambda b: cmap_de_dentro(b, maior=70000),
    "composta-mapa-dentro-de-outra-ordem": lambda b: (cmap_de_dentro(b), b.f2.Encoding.CIDSystemInfo.__setitem__("/Ordering", "Japan1")),
    "tres": lambda b: tres(b),
    "tres-largura-errada": lambda b: tres(b, 400),
    "tres-largura-errada-por-1": lambda b: tres(b, 501),
    "tres-sem-desenho": lambda b: (tres(b), codigo("b", 0, "F5")(b)),
    "tres-com-cmyk": lambda b: tres(b, CharProcs=D(a=b.pdf.make_stream(b"500 0 d0 0 1 0 0 k 0 0 400 400 re f"))),
    "tres-sem-recursos": lambda b: (tres(b, CharProcs=D(a=b.pdf.make_stream(b"500 0 d0 BT /F1 400 Tf (A) Tj ET"))), b.r.Font.F5.__delitem__("/Resources")),
    "mapa-para-o-zero": lambda b: (b.composta(), b.f2.ToUnicode.write(b.f2.ToUnicode.read_bytes().replace(b"<0041>", b"<0000>"))),
    # Anotações e campos
    "nota": lambda b: b.nota(),
    "nota-sem-F": lambda b: b.nota(F=None),
    **{f"nota-F-{f}": (lambda f: lambda b: b.nota(F=f))(f) for f in (0, 5, 6, 12, 28, 36, 68, 132, 260, 516)},
    "nota-inventada": lambda b: b.nota("Inventada"),
    "nota-3d": lambda b: b.nota("3D"),
    "nota-som": lambda b: b.nota("Sound"),
    "nota-tela": lambda b: b.nota("Screen"),
    "nota-sem-tipo": lambda b: b.nota().__delitem__("/Subtype"),
    "nota-redact": lambda b: b.nota("Redact"),
    "nota-sem-desenho": lambda b: b.nota(com=False),
    "nota-sem-desenho-e-sem-tamanho": lambda b: b.nota(com=False, onde=(5, 5, 5, 5)),
    "nota-sem-desenho-so-largura-zero": lambda b: b.nota(com=False, onde=(5, 5, 5, 50)),
    "nota-link": lambda b: b.nota("Link", com=False),
    "nota-popup": lambda b: b.nota("Popup", F=None, com=False),
    "nota-popup-escondida": lambda b: b.nota("Popup", F=2, com=False),
    "nota-com-R": lambda b: b.nota().AP.__setitem__("/R", b.cara()),
    "nota-desenho-em-lista": lambda b: b.nota().AP.__setitem__("/N", D(A=b.cara())),
    "nota-desenho-vazio": lambda b: b.nota().__setitem__("/AP", D()),
    "nota-desenho-com-cmyk": lambda b: b.nota().AP.__setitem__("/N", b.cara("0 1 0 0 k 0 0 9 9 re f")),
    "nota-cor-cmyk": lambda b: b.nota(C=A([0, 1, 0, 0])),
    "nota-cor-rgb-sem-saida": tudo(lambda b: b.pdf.Root.__delitem__("/OutputIntents"), lambda b: b.nota(com=False, F=4, C=A([0, 1, 0]), AP=D(N=b.cara("0 0 9 9 re W n"))), lambda b: b.r.__setitem__("/ColorSpace", D(DefaultGray=A([N.CalGray, D(WhitePoint=A([0.95, 1, 1.09]))])))),
    "nota-transparente": lambda b: b.nota(CA=0.5),
    "campo": lambda b: b.campo(),
    "campo-com-A": lambda b: b.campo(A=D(S=N.URI, URI="https://exemplo.com.br")),
    "campo-com-AA": lambda b: b.campo(AA=D()),
    "campo-pai-com-AA": lambda b: (b.campo(), b.pdf.Root.AcroForm.__setitem__("/Fields", A([b.pdf.make_indirect(D(T="pai", AA=D(K=D(S=N.GoTo)), Kids=A(list(b.pdf.Root.AcroForm.Fields))))]))),
    "campo-botao": lambda b: b.campo("Btn").AP.__setitem__("/N", D(Sim=b.cara(), Off=b.cara(""))),
    "campo-botao-com-AS": lambda b: b.campo("Btn", AS=N.Off).AP.__setitem__("/N", D(Sim=b.cara(), Off=b.cara(""))),
    "campo-botao-so-stream": lambda b: b.campo("Btn"),
    "campo-botao-vazio": lambda b: b.campo("Btn").AP.__setitem__("/N", D()),
    "campo-botao-lista-com-stream-no-pai": lambda b: b.campo("Btn").AP.__setitem__("/N", D(Sim=b.cara())),
    "campo-botao-tipo-no-pai": lambda b: (lambda n: (n.__delitem__("/FT"), n.__setitem__("/Parent", b.pdf.make_indirect(D(FT=N.Btn, T="pai", Kids=A([n]))))))(b.campo("Btn")),
    "campo-texto-em-lista": lambda b: b.campo().AP.__setitem__("/N", D(Sim=b.cara())),
    "fazer-desenhos": lambda b: (b.campo(), b.pdf.Root.AcroForm.__setitem__("/NeedAppearances", True)),
    "fazer-desenhos-falso": lambda b: (b.campo(), b.pdf.Root.AcroForm.__setitem__("/NeedAppearances", False)),
    "xfa": lambda b: (b.campo(), b.pdf.Root.AcroForm.__setitem__("/XFA", A([]))),
    "precisa-desenhar": por(raiz, NeedsRendering=True),
    # Ações
    "acao-uri": lambda b: b.acao(S=N.URI, URI="https://exemplo.com.br"),
    "acao-js": lambda b: b.acao(S=N.JavaScript, JS="1"),
    "acao-launch": lambda b: b.acao(S=N.Launch, F="x"),
    "acao-hide": lambda b: b.acao(S=N.Hide, T="x"),
    "acao-reset": lambda b: b.acao(S=N.ResetForm),
    "acao-submit": lambda b: b.acao(S=N.SubmitForm, F="https://exemplo.com.br"),
    "acao-camadas": lambda b: b.acao(S=N.SetOCGState, State=A([])),
    "acao-imprimir": lambda b: b.acao(S=N.Named, N=N.Print),
    "acao-seguinte": lambda b: b.acao(S=N.Named, N=N.NextPage),
    "acao-seguinte-e-js": lambda b: b.acao(S=N.Named, N=N.NextPage, Next=D(S=N.JavaScript, JS="1")),
    "acao-lista-de-seguintes": lambda b: b.acao(S=N.URI, URI="x", Next=A([D(S=N.URI, URI="x"), D(S=N.Hide, T="x")])),
    "acao-sem-S": lambda b: b.acao(URI="x"),
    "abrir-js": por(raiz, OpenAction=D(S=N.JavaScript, JS="1")),
    "abrir-lugar": por(raiz, OpenAction=lambda b: A([b.pagina, N.Fit])),
    "sumario-js": lambda b: b.pdf.Root.__setitem__("/Outlines", (lambda i: (lambda o: (i.__setitem__("/Parent", o), o)[1])(b.pdf.make_indirect(D(First=i, Last=i, Count=1))))(b.pdf.make_indirect(D(Title="Um", A=D(S=N.JavaScript, JS="1"))))),
    "nomes-js": por(raiz, Names=D(JavaScript=D(Names=A(["a", D(S=N.JavaScript, JS="1")])))),
    "acoes-no-catalogo": por(raiz, AA=D()),
    "nota-com-AA": lambda b: b.nota(AA=D(E=D(S=N.JavaScript, JS="1"))),
    "apresentacoes": por(raiz, Names=D(AlternatePresentations=D(Names=A([])))),
    "exigencias": por(raiz, Requirements=A([])),
    "colecao": por(raiz, Collection=D()),
    "versao-no-catalogo": por(raiz, Version=N("/1.7")),
    "permissoes-inventadas": por(raiz, Perms=D(UR=D())),
    "permissoes-ur3": por(raiz, Perms=D(UR3=D())),
})


# Anexos
def anexo(b, dados, f=True, uf=True, onde="nomes", tipo=None):
    e = b.pdf.make_stream(dados, Type=N.EmbeddedFile)
    if tipo:
        e.Subtype = N("/" + tipo)
    s = b.pdf.make_indirect(D(Type=N.Filespec, EF=D(F=e)))
    if f:
        s.F = "a.pdf"
    if uf:
        s.UF = "a.pdf"
    if onde == "nomes":
        b.pdf.Root.Names = D(EmbeddedFiles=D(Names=A(["a", s])))
    elif onde == "nota":
        b.nota("FileAttachment", FS=s)
    else:
        b.pdf.Root.Horta = s


def pequeno():
    b = Base()
    b.pagina.Contents.write(b"0 g 0 0 9 9 re f")
    b.pagina.Resources = D()
    s = io.BytesIO()
    b.pdf.save(s, static_id=True)
    return s.getvalue()


simples_casos({
    "anexo-pdf-a": lambda b: anexo(b, pequeno()),
    "anexo-texto": lambda b: anexo(b, b"oi"),
    "anexo-sem-UF": lambda b: anexo(b, pequeno(), uf=False),
    "anexo-sem-F": lambda b: anexo(b, pequeno(), f=False),
    "anexo-na-nota": lambda b: anexo(b, pequeno(), onde="nota"),
    "anexo-na-nota-texto": lambda b: anexo(b, b"oi", onde="nota"),
    "anexo-solto-texto": lambda b: anexo(b, b"oi", onde="solto"),
    # Camadas
    "camadas": lambda b: b.camadas(),
    "camadas-sem-nome": lambda b: (b.camadas(), b.oc.D.__delitem__("/Name")),
    "camadas-nome-vazio": lambda b: (b.camadas(), b.oc.D.__setitem__("/Name", "")),
    "camadas-nome-repetido": lambda b: (b.camadas(), b.oc.__setitem__("/Configs", A([D(Name="Tudo")]))),
    "camadas-config-sem-nome": lambda b: (b.camadas(), b.oc.__setitem__("/Configs", A([D()]))),
    "camadas-ordem-incompleta": lambda b: (b.camadas(), b.oc.D.__setitem__("/Order", A([b.c1]))),
    "camadas-ordem-em-arvore": lambda b: (b.camadas(), b.oc.D.__setitem__("/Order", A([b.c1, A(["Outras", b.c2])]))),
    "camadas-sem-ordem": lambda b: (b.camadas(), b.oc.D.__delitem__("/Order")),
    "camadas-as": lambda b: (b.camadas(), b.oc.D.__setitem__("/AS", A([]))),
    "camadas-apagada": lambda b: (b.camadas(), b.oc.D.__setitem__("/OFF", A([b.c1]))),
    # A ficha
    "ficha-nenhuma": lambda b: b.pdf.Root.__delitem__("/Metadata"),
    "ficha-vazia": lambda b: b.ficha.write(b""),
    "ficha-sem-identidade": lambda b: b.xmp(""),
    "ficha-parte-1": lambda b: b.xmp(IDENTIDADE.replace(">2<", ">1<")),
    "ficha-parte-3": lambda b: b.xmp(IDENTIDADE.replace(">2<", ">3<")),
    "ficha-conforme-u": lambda b: b.xmp(IDENTIDADE.replace(">B<", ">U<")),
    "ficha-conforme-minusculo": lambda b: b.xmp(IDENTIDADE.replace(">B<", ">b<")),
    "ficha-sem-conforme": lambda b: b.xmp(IDENTIDADE.replace("<pdfaid:conformance>B</pdfaid:conformance>", "")),
    "ficha-em-atributos": lambda b: b.xmp('<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/>'),
    "ficha-outro-prefixo": lambda b: b.xmp(IDENTIDADE.replace("pdfaid", "outro")),
    "ficha-sem-pacote": lambda b: b.xmp(abre="", fecha=""),
    "ficha-pacote-com-bytes": lambda b: b.xmp(abre='<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d" bytes="10"?>'),
    "ficha-pacote-com-encoding": lambda b: b.xmp(abre='<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d" encoding="UTF-8"?>'),
    "ficha-pacote-so-leitura": lambda b: b.xmp(fecha='<?xpacket end="r"?>'),
    "ficha-pacote-begin-vazio": lambda b: b.xmp(abre='<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>'),
    "ficha-sem-fechar": lambda b: b.ficha.write(ficha().replace("</rdf:RDF>", "").encode()),
    "ficha-utf-16": lambda b: b.ficha.write(ficha().encode("utf-16")),
    "ficha-latin-1": lambda b: b.ficha.write(ficha(mais='<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">maçã</rdf:li></rdf:Alt></dc:title></rdf:Description>', abre='<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>').encode("latin-1")),
    "ficha-em-flate": lambda b: b.ficha.write(zlib.compress(ficha().encode()), filter=N.FlateDecode),
    "ficha-sem-xmpmeta": lambda b: b.ficha.write(ficha().replace('<x:xmpmeta xmlns:x="adobe:ns:meta/">', "").replace("</x:xmpmeta>", "").encode()),
    "ficha-stream-sem-tipo": lambda b: (b.ficha.__delitem__("/Type"), b.ficha.__delitem__("/Subtype")),
})


def descr(ns, prefixo, corpo):
    return f'<rdf:Description rdf:about="" xmlns:{prefixo}="{ns}">{corpo}</rdf:Description>'


DC, PDF_, XMP_, XMPMM = "http://purl.org/dc/elements/1.1/", "http://ns.adobe.com/pdf/1.3/", "http://ns.adobe.com/xap/1.0/", "http://ns.adobe.com/xap/1.0/mm/"
alt = lambda t: f'<rdf:Alt><rdf:li xml:lang="x-default">{t}</rdf:li></rdf:Alt>'
com = lambda *a: lambda b: b.xmp(mais="".join(a))
EXT = '''<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Horta</pdfaSchema:schema><pdfaSchema:namespaceURI>https://exemplo.com.br/horta#</pdfaSchema:namespaceURI><pdfaSchema:prefix>horta</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq><rdf:li rdf:parseType="Resource"><pdfaProperty:name>canteiro</pdfaProperty:name><pdfaProperty:valueType>TIPO</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Qual canteiro</pdfaProperty:description></rdf:li></rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>'''
HORTA = descr("https://exemplo.com.br/horta#", "horta", "<horta:canteiro>5</horta:canteiro>")

simples_casos({
    "ficha-completa": com(descr(DC, "dc", f"<dc:format>application/pdf</dc:format><dc:title>{alt('Horta')}</dc:title><dc:creator><rdf:Seq><rdf:li>Marta</rdf:li></rdf:Seq></dc:creator><dc:description>{alt('Regas')}</dc:description><dc:subject><rdf:Bag><rdf:li>horta</rdf:li></rdf:Bag></dc:subject>"), descr(PDF_, "pdf", "<pdf:Producer>x</pdf:Producer><pdf:Keywords>horta, água</pdf:Keywords>"), descr(XMP_, "xmp", "<xmp:CreateDate>2026-04-12T09:30:00-03:00</xmp:CreateDate><xmp:ModifyDate>2026-04-12</xmp:ModifyDate><xmp:MetadataDate>2026-04-12T09:30:00Z</xmp:MetadataDate><xmp:CreatorTool>x</xmp:CreatorTool>"), descr(XMPMM, "xmpMM", "<xmpMM:DocumentID>uuid:1</xmpMM:DocumentID><xmpMM:InstanceID>uuid:2</xmpMM:InstanceID>")),
    "ficha-prefixo-xap": com(descr(XMP_, "xap", "<xap:CreateDate>2026-04-12T09:30:00-03:00</xap:CreateDate>")),
    "ficha-titulo-simples": com(descr(DC, "dc", "<dc:title>Horta</dc:title>")),
    "ficha-titulo-sem-lingua": com(descr(DC, "dc", "<dc:title><rdf:Alt><rdf:li>Horta</rdf:li></rdf:Alt></dc:title>")),
    "ficha-autor-em-bag": com(descr(DC, "dc", "<dc:creator><rdf:Bag><rdf:li>Marta</rdf:li></rdf:Bag></dc:creator>")),
    "ficha-autor-simples": com(descr(DC, "dc", "<dc:creator>Marta</dc:creator>")),
    "ficha-data-ruim": com(descr(XMP_, "xmp", "<xmp:CreateDate>12/04/2026</xmp:CreateDate>")),
    "ficha-data-vazia": com(descr(XMP_, "xmp", "<xmp:CreateDate></xmp:CreateDate>")),
    "ficha-propriedade-inventada": com(descr(PDF_, "pdf", "<pdf:Canteiro>5</pdf:Canteiro>")),
    "ficha-trapped": com(descr(PDF_, "pdf", "<pdf:Trapped>False</pdf:Trapped>")),
    "ficha-de-fora": com(HORTA),
    "ficha-extensao": com(EXT.replace("TIPO", "Text"), HORTA),
    "ficha-extensao-inteiro": com(EXT.replace("TIPO", "Integer"), HORTA),
    "ficha-extensao-inteiro-errado": com(EXT.replace("TIPO", "Integer"), HORTA.replace(">5<", ">cinco<")),
    "ficha-extensao-tipo-inventado": com(EXT.replace("TIPO", "Legume"), HORTA),
    "ficha-extensao-sem-usar": com(EXT.replace("TIPO", "Text")),
    "ficha-extensao-incompleta": com(EXT.replace("TIPO", "Text").replace("<pdfaProperty:category>external</pdfaProperty:category>", ""), HORTA),
    "ficha-titulo-duas-vezes": com(descr(DC, "dc", f"<dc:title>{alt('Horta')}</dc:title>"), descr(DC, "dc", f"<dc:title>{alt('Outra')}</dc:title>")),
    "ficha-na-pagina-boa": lambda b: b.pagina.__setitem__("/Metadata", b.pdf.make_stream(ficha("").encode(), Type=N.Metadata, Subtype=N.XML)),
    "ficha-na-pagina-inventada": lambda b: b.pagina.__setitem__("/Metadata", b.pdf.make_stream(ficha("", HORTA).encode(), Type=N.Metadata, Subtype=N.XML)),
    "ficha-na-pagina-estragada": lambda b: b.pagina.__setitem__("/Metadata", b.pdf.make_stream(b"<x", Type=N.Metadata, Subtype=N.XML)),
    "ficha-solta-estragada": lambda b: b.pdf.Root.__setitem__("/Horta", b.pdf.make_stream(b"<x", Type=N.Metadata, Subtype=N.XML)),
    "ficha-na-foto-inventada": lambda b: b.imagem(Metadata=b.pdf.make_stream(ficha("", HORTA).encode(), Type=N.Metadata, Subtype=N.XML)),
    "info-diferente": lambda b: (com(descr(DC, "dc", f"<dc:title>{alt('Horta')}</dc:title>"))(b), b.pdf.docinfo.__setitem__("/Title", "Outra")),
})


def moderno(b):
    """O índice e os objetos miúdos comprimidos."""
    b.modo = dict(juntos=pikepdf.ObjectStreamMode.generate, compress_streams=True)


def no_fluxo(tipo, onde=-3):
    """Troca um byte dentro do fluxo comprimido que se anuncia assim."""
    def g(x):
        k = x.index(b"stream", x.index(tipo)) + 7
        fim = x.index(b"endstream", k)
        i = fim + onde if onde < 0 else k + onde
        return x[:i] + bytes([x[i] ^ 0x5A]) + x[i + 1:]
    return g


def marcas_do_desenho(antes):
    return lambda b: (tres(b), b.r.Font.F5.CharProcs.a.write(antes))


def na_letra(de, para):
    """Troca bytes dentro do arquivo da letra."""
    def g(b):
        x = cff(b).FontDescriptor.FontFile3
        x.write(conferida(x.read_bytes(), de, para, 1))
    return g


# Achados estragando PDF/A ao acaso (scripts/estragar-ao-acaso.py), e que a nossa conferência deixava passar.
simples_casos({
    "acaso-indice-moderno": moderno,
    "acaso-indice-sem-tipo": tudo(moderno, troca(b"/Type /XRef", b"/Type /1Ref")),
    "acaso-pacote-estragado": tudo(moderno, bytes_(no_fluxo(b"/ObjStm", 30))),
    "acaso-ficha-so-com-tipo": lambda b: b.ficha.__delitem__("/Subtype"),
    "acaso-ficha-de-outro-tipo": lambda b: b.ficha.__setitem__("/Type", N.XObject),
    "acaso-paginas-com-numero": lambda b: b.pdf.Root.Pages.Kids.append(5),
    "acaso-paginas-com-lista": lambda b: b.pdf.Root.Pages.Kids.append(A([])),
    "acaso-paginas-com-outra-coisa": lambda b: b.pdf.Root.Pages.Kids.append(b.pdf.make_indirect(D(Type=N.Font))),
    "acaso-paginas-com-nada": lambda b: b.pdf.Root.Pages.Kids.append(None),
    "acaso-mapa-de-sinais-com-numero": lambda b: (b.composta(), b.filha.__setitem__("/CIDToGIDMap", 0.5)),
    "acaso-mapa-de-sinais-com-outro-nome": lambda b: (b.composta(), b.filha.__setitem__("/CIDToGIDMap", N.Horta)),
    "acaso-trocas-de-numero-enorme": lambda b: cff(b, Encoding=D(Type=N.Encoding, BaseEncoding=N.WinAnsiEncoding, Differences=A([-2147483649, N.a]))),
    "acaso-letra-desenhada-com-texto": marcas_do_desenho(b"500 0 0 0 500 500 d1 (x) Tj 0 0 400 400 re f"),
    "acaso-letra-desenhada-com-ordem-antes": marcas_do_desenho(b"/DeviceRGB cs 500 0 0 0 500 500 d1 0 0 400 400 re f"),
    "acaso-precisa-desenhar-com-lista": por(lambda b: b.pdf.Root, NeedsRendering=D()),
    "acaso-fazer-desenhos-com-lista": lambda b: (b.campo(), b.pdf.Root.AcroForm.__setitem__("/NeedAppearances", D())),
    "acaso-camada-sem-nome": lambda b: (b.camadas(), b.c1.__delitem__("/Name")),
    "acaso-camada-com-outro-nome": lambda b: (b.camadas(), b.c1.__setitem__("/Name", A([]))),
    "acaso-letra-da-pagina-no-campo": lambda b: (b.campo(), b.pagina.Annots[0].AP.N.write(b"BT /F1 12 Tf 2 2 Td (A) Tj ET")),
    "acaso-campo-sem-recursos": lambda b: (b.campo(), b.pagina.Annots[0].AP.N.write(b"BT /F1 12 Tf 2 2 Td (A) Tj ET"), b.pagina.Annots[0].AP.N.__delitem__("/Resources")),
    "acaso-letra-que-nao-e-opentype": lambda b: cff(b).FontDescriptor.FontFile3.__setitem__("/Subtype", N.OpenType),
    "acaso-ficha-prefixo-com-numero": lambda b: b.xmp(IDENTIDADE.replace("xmlns:pdfaid", 'xmlns:3="u" xmlns:pdfaid')),
    "acaso-ficha-sobre-errado": lambda b: b.xmp(IDENTIDADE.replace("rdf:about", "rdf:sobre")),
    "acaso-ficha-instrucao-estragada": lambda b: b.xmp(abre='<?< begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>'),
    "acaso-ficha-com-texto-solto": lambda b: b.xmp(mais="canteiro"),
    "acaso-paginas-mae-delas-mesmas": lambda b: b.pdf.Root.Pages.__setitem__("/Parent", b.pdf.Root.Pages),
    "acaso-lista-de-desenhos-com-outra-coisa": lambda b: (tres(b), b.r.Font.F5.CharProcs.__setitem__("/horta", A([0, 0]))),
    "acaso-numero-enorme-no-fim": troca(b"trailer <<", b"trailer << /Horta -2147483649"),
    "acaso-letra-que-e-um-numero": lambda b: (b.forma("BT /F1 12 Tf 2 2 Td (A) Tj ET", Resources=D(Font=D(F1=5)))),
    "acaso-cinza-sem-letra-e-sem-saida": lambda b: (b.pdf.Root.__delitem__("/OutputIntents"), b.pagina.__setitem__("/Resources", D())),
    "acaso-mapa-de-sinais-que-passa-do-fim": lambda b: (b.composta(), b.filha.__setitem__("/CIDToGIDMap", b.pdf.make_stream(b"\xe1\x22" * 4000)), b.__setattr__("desenho", b.desenho.replace("BT ", "BT 3 Tr "))),
    "acaso-larguras-uma-por-cima-da-outra": lambda b: (b.composta(), b.filha.__setitem__("/W", A([0, 40000.5, 777] + list(b.filha.W)))),
    "acaso-larguras-com-sobra": lambda b: (b.composta(), b.filha.W.append(D())),
    "acaso-perfil-com-parte-de-fora": lambda b: (lambda x: x.write(x.read_bytes()[:136] + b"\x98\0\0\0" + x.read_bytes()[140:]))(b.pdf.Root.OutputIntents[0].DestOutputProfile),
    "acaso-letra-com-tabela-de-fora": lambda b: (lambda x: x.write(conferida(x.read_bytes(), b"\0\x03\0\0\0\x14\0\x03", b"\0\x03\0\x5f\0\x14\0\x03", 1)))(b.f1.FontDescriptor.FontFile2),
    "acaso-letra-ordem-sem-numero": na_letra(b"\xd6\x0f", b"\x04\x0f"),
    "acaso-letra-desenho-sem-nome": na_letra(b"\0\0\0\0\"\0B", b"\0\0\0\xe1\"\0B"),
})


def invisivel(dito, nome="Helvetica", **mais):
    """Texto que não se vê, numa letra que não vem no arquivo: pode. Mas ela tem de ter cada sinal dele."""
    def g(b):
        b.r.Font.F3 = m.de_sempre(b.pdf, nome)
        for k, v in mais.items():
            b.r.Font.F3[N("/" + k)] = v
        b.desenho += f"BT 3 Tr /F3 12 Tf 10 180 Td ({dito}) Tj ET\n"
    return g


def camada_de_fora(b, desenho="/OC /M1 BDC 0 0 20 20 re f EMC"):
    """O nome da camada só se acha nos recursos da página, e não nos do desenho."""
    b.camadas()
    b.forma(desenho)


def degrade_no_estampado(b, com_reserva=True):
    b.r.ColorSpace = D(DefaultCMYK=A([N.ICCBased, b.tinta])) if com_reserva else D()
    cinza = D(FunctionType=2, Domain=A([0, 1]), C0=A([0, 0, 0, 0]), C1=A([0, 0, 0, 1]), N=1)
    b.r.Pattern = D(P1=D(Type=N.Pattern, PatternType=2, Shading=D(ShadingType=2, ColorSpace=N.DeviceCMYK, Coords=A([200, 0, 240, 0]), Function=cinza)))
    b.desenho += "/Pattern cs /P1 scn 200 20 40 40 re f\n"


def cff_com_numero_estragado(b):
    """O primeiro número com vírgula do dicionário da letra (1e…) fica com duas vírgulas seguidas."""
    x = cff(b).FontDescriptor.FontFile3
    dados = x.read_bytes()
    i = dados.index(b"\x1e") + 1
    x.write(dados[:i] + b"\xaa" + dados[i + 1 :])


def cff_mexida(antes, depois):
    """Troca uns poucos bytes do arquivo da letra moderna (CFF), sem mudar o tamanho."""
    def g(b):
        x = cff(b).FontDescriptor.FontFile3
        dados = x.read_bytes()
        assert antes in dados and len(antes) == len(depois)
        x.write(dados.replace(antes, depois, 1))
    return g


def mapa_mexido(antes, depois):
    def g(b):
        cmap_de_dentro(b)
        x = b.f2.Encoding
        assert antes in x.read_bytes()
        x.write(x.read_bytes().replace(antes, depois))
    return g


def tipo1(b, dita, conta=(4380, 7), estragar=False, claro=None, a_mais=()):
    """Uma letra antiga (Type1) com um "A" só, de largura escrita como conta de dividir: 4380 / 7 = 625,71."""
    from fontTools.misc import eexec
    n = lambda v: bytes([v + 139]) if -107 <= v <= 107 else b"\xff" + v.to_bytes(4, "big", signed=True)
    ordens = lambda *v: b"".join(n(x) if isinstance(x, int) else x for x in v)
    divide, comeca, fim = b"\x0c\x0c", b"\x0d", b"\x0e"
    letras = {".notdef": ordens(0, 250, comeca, fim), "A": ordens(0, *conta, divide, *a_mais, comeca, 100, 100, b"\x15", 400, b"\x06", 500, b"\x07", -400, b"\x06", b"\x09", fim)}
    dentro = b"dup /Private 8 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/ND {noaccess def} executeonly def\n/NP {noaccess put} executeonly def\n/BlueValues [] def\n/MinFeature {16 16} def\n/password 5839 def\n/lenIV 4 def\n2 index /CharStrings 2 dict dup begin\n"
    for nome, d in letras.items():
        c = eexec.encrypt(b"\0\0\0\0" + d, 4330)[0]
        dentro += b"/%s %d RD %s ND\n" % (nome.encode(), len(c), c)
    dentro += b"end\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n"
    antes = b"%!PS-AdobeFont-1.0: HortaUm\n11 dict begin\n/FontInfo 1 dict dup begin\nend readonly def\n/FontName /HortaUm def\n/PaintType 0 def\n/FontType 1 def\n/FontMatrix [0.001 0 0 0.001 0 0] readonly def\n/Encoding StandardEncoding def\n/FontBBox {0 0 700 700} readonly def\ncurrentdict end\ncurrentfile eexec\n"
    if claro:
        assert claro[0] in antes and len(claro[0]) == len(claro[1])
        antes = antes.replace(*claro)
    fechado = eexec.encrypt(b"hort" + dentro, 55665)[0]
    if estragar:
        # Perto do fim do desenho do "A": daí para a frente nada mais se lê.
        i = 4 + dentro.rindex(b" ND")
        fechado = fechado[: i - 5] + bytes([fechado[i - 5] ^ 0x40]) + fechado[i - 4 :]
    dentro = fechado
    depois = b"\n" + (b"0" * 64 + b"\n") * 8 + b"cleartomark\n"
    d = D(Type=N.FontDescriptor, FontName=N("/AAAAAD+HortaUm"), Flags=32, FontBBox=A([0, 0, 700, 700]), ItalicAngle=0, Ascent=700, Descent=0, CapHeight=700, StemV=80)
    d.FontFile = b.pdf.make_stream(antes + dentro + depois, Length1=len(antes), Length2=len(dentro), Length3=len(depois))
    b.r.Font.F6 = b.pdf.make_indirect(D(Type=N.Font, Subtype=N.Type1, BaseFont=N("/AAAAAD+HortaUm"), Encoding=N.WinAnsiEncoding, FirstChar=65, LastChar=65, Widths=A([Decimal(dita)]), FontDescriptor=b.pdf.make_indirect(d)))
    b.desenho += "BT 0 Tr /F6 12 Tf 10 180 Td (A) Tj ET\n"


def contagem_errada(b):
    """O arquivo da F2 passa a dizer que tem menos desenhos do que tem."""
    b.composta()
    x = b.filha.FontDescriptor.FontFile2
    d = bytearray(x.read_bytes())
    n32 = lambda i: int.from_bytes(d[i : i + 4], "big")
    onde = next(n32(20 + 16 * i) for i in range(int.from_bytes(d[4:6], "big")) if d[12 + 16 * i : 16 + 16 * i] == b"maxp") + 4
    d[onde : onde + 2] = b"\0\2"
    x.write(bytes(d))


def lista_de_desenhos(b, trecho, pulo):
    """Na tabela de letras do arquivo da F2, faz um trecho apontar para uma lista que não existe."""
    b.composta()
    x = b.filha.FontDescriptor.FontFile2
    d = bytearray(x.read_bytes())
    n16 = lambda i: int.from_bytes(d[i : i + 2], "big")
    n32 = lambda i: int.from_bytes(d[i : i + 4], "big")
    cmap = next(n32(20 + 16 * i) for i in range(n16(4)) if d[12 + 16 * i : 16 + 16 * i] == b"cmap")
    for i in range(n16(cmap + 2)):
        t = cmap + n32(cmap + 8 + 8 * i)
        assert n16(t) == 4
        onde = t + 16 + 3 * n16(t + 6) + 2 * (trecho % (n16(t + 6) // 2))
        d[onde : onde + 2] = pulo.to_bytes(2, "big")
    x.write(bytes(d))


# A segunda leva: PDFs comuns estragados ao acaso, e inventados do nada (scripts/inventar-ao-acaso.py).
simples_casos({
    "acaso-invisivel-de-sempre": invisivel("oi"),
    "acaso-invisivel-com-tabulacao": invisivel("o\ti"),
    "acaso-invisivel-com-linha": invisivel("o\\ni", "Times-Roman"),
    "acaso-invisivel-com-zero": invisivel("o\\000i", "Courier"),
    "acaso-invisivel-com-um": invisivel("o\\001i"),
    "acaso-invisivel-arial": invisivel("oi", "Arial"),
    "acaso-invisivel-arial-com-tabulacao": invisivel("o\ti", "Arial"),
    "acaso-invisivel-de-perito": invisivel("A", Encoding=N.MacExpertEncoding),
    "acaso-ordem-com-numero-a-mais": desenha("BT /F1 14 14 Tf 10 180 Td (A) Tj ET\n"),
    "acaso-letra-desenhada-com-numero-a-mais": marcas_do_desenho(b"500.5\r5 0 d0 0 0 400 400 re f"),
    "acaso-letra-desenhada-sem-largura": marcas_do_desenho(b"d0 0 0 400 400 re f"),
    "acaso-bits-como-texto": lambda b: b.imagem(BitsPerComponent=String("8")),
    "acaso-comentario-colado": desenha("BT /F1 12 Tf 10 180 Td (A) Tj%horta\nET\n"),
    "acaso-cor-vazia-sem-uso": lambda b: b.cor(A([]), usa=False),
    "acaso-recorte-que-nao-e-recorte": lambda b: b.imagem(Mask=b.pdf.make_stream(bytes(16), Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ColorSpace=N.DeviceGray, BitsPerComponent=8)),
    "acaso-recorte-certo": lambda b: b.imagem(Mask=b.pdf.make_stream(bytes(4), Type=N.XObject, Subtype=N.Image, Width=4, Height=4, ImageMask=True, BitsPerComponent=1)),
    "acaso-camada-da-pagina-no-desenho": camada_de_fora,
    "acaso-camada-que-nao-existe": lambda b: camada_de_fora(b, "/OC /M9 BDC 0 0 20 20 re f EMC"),
    "acaso-degrade-estampado-com-reserva": degrade_no_estampado,
    "acaso-degrade-estampado-sem-reserva": lambda b: degrade_no_estampado(b, False),
    "acaso-anexo-que-e-um-numero": lambda b: b.nota("FileAttachment", FS=D(Type=N.Filespec, EF=0)),
    "acaso-anexo-que-e-um-numero-com-nome": lambda b: b.nota("FileAttachment", FS=D(Type=N.Filespec, F="horta.pdf", UF="horta.pdf", EF=0)),
    "acaso-letra-numero-estragado": cff_com_numero_estragado,
    "acaso-letra-antiga-largura-certa": lambda b: tipo1(b, "625.7"),
    "acaso-letra-antiga-largura-so-perto": lambda b: tipo1(b, "626.2"),
    "acaso-letra-antiga-estragada": lambda b: tipo1(b, "625.7", estragar=True),
    "acaso-letra-antiga-texto-sem-fim": lambda b: tipo1(b, "625.7", claro=(b"/PaintType 0 def", b"/PaintType(0 def")),
    "acaso-letra-antiga-numero-a-mais": lambda b: tipo1(b, "625.7", a_mais=(92,)),
    "acaso-letra-contagem-errada": contagem_errada,
    "acaso-letra-moderna-nome-que-nao-existe": cff_mexida(b"\xf8\x1b\x02", b"\xf8\xff\x04"),
    "acaso-letra-moderna-nome-negativo": cff_mexida(b"\xf8\x1b\x02", b"\x8b\x72\x04"),
    "acaso-letra-moderna-desenho-sem-nome": cff_mexida(b"\0\0\x22\0\x42\0\x49", b"\0\0\x22\xea\x42\0\x49"),
    "acaso-mapa-com-palavra-errada": mapa_mexido(b"begincidrange", b"becincidrange"),
    "acaso-mapa-que-nao-aceita-os-codigos": mapa_mexido(b"<0000> <FFFF>", b"<0000> <0001>"),
    "acaso-jpx-assinatura-errada": jpx_mexida(b"\r\n\x87\n", b"\r\n\x87\x0b"),
    "acaso-figura-com-sobra": desenha("q 20 0 0 20 200 20 cm (x) BI /W 1 /H 1 /IM true /BPC 1 ID \0 EI Q\n"),
    "acaso-letra-lista-de-fora": lambda b: lista_de_desenhos(b, 0, 0xFF00),
    "acaso-letra-lista-de-fora-no-fim": lambda b: lista_de_desenhos(b, -1, 0xFFFF),
})


def fechar(destino):
    """São centenas, quase iguais: um .zip sem apertar dentro de outro apertado cabe em 250 KB."""
    def guardado(z, nome, dados):
        z.writestr(zipfile.ZipInfo(nome, (2026, 1, 1, 0, 0, 0)), dados, compress_type=z.compression, compresslevel=9)
    dentro = io.BytesIO()
    with zipfile.ZipFile(dentro, "w", zipfile.ZIP_STORED) as z:
        for p in sorted(SAIDA.glob("*.pdf")):
            guardado(z, p.name, p.read_bytes())
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        guardado(z, "um-defeito.zip", dentro.getvalue())


if __name__ == "__main__":
    pasta, *nomes = sys.argv[1:] or [None]
    with tempfile.TemporaryDirectory() as passageira:
        SAIDA = Path(pasta or passageira)
        SAIDA.mkdir(parents=True, exist_ok=True)
        for nome in nomes or FEITOS:
            b = Base()
            FEITOS[nome](b)
            b.salvar(nome)
        if not pasta:
            fechar(m.SAIDA / "um-defeito.zip")
        print(len(nomes or FEITOS), "PDFs")
