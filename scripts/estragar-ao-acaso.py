"""Estraga PDFs ao acaso, uma ou duas coisas em cada um, para comparar a nossa conferência com o veraPDF.

  python3 scripts/estragar-ao-acaso.py <pasta de PDFs> <saída> [quantos] [semente] [dentro]     (precisa de pikepdf e fonttools)

Rode com duas pastas: uma de cópias já em PDF/A, para provar a conferência, e outra de PDFs comuns, para provar a conversão.
Cada uma acha defeitos que a outra não acha. Com `dentro`, o defeito é um só, e sempre no arquivo de uma letra, de uma foto, de
um perfil de cor ou de um mapa de letras. Para PDFs feitos do nada, há scripts/inventar-ao-acaso.py.

Depois, com a lista deles na variável CONVERTER, o teste `converter_estes` (caixas/oficina/src/pdf_a/testes.rs) diz quais "já
eram" PDF/A e converte os outros. Os que "já eram" e as cópias vão a scripts/o-que-o-verapdf-diz.py: ele não pode recusar nenhum.
O que ele recusar vira um caso em scripts/pdfs-com-um-defeito.py. A mesma semente faz sempre os mesmos; `o-que.tsv` diz o que
mudou em cada um.
"""
import random
import re
import sys
import warnings
from multiprocessing import Pool
from pathlib import Path

import pikepdf
from fontTools.misc import eexec
from pikepdf import Array, Dictionary, Name, Object, ObjectStreamMode, ObjectType, String

# Os grandes só demoram.
BASES, SAIDA = sorted(p for p in Path(sys.argv[1]).rglob("*.pdf") if p.stat().st_size < 150_000), Path(sys.argv[2])
QUANTOS, SEMENTE = (int(n) for n in (sys.argv[3:5] + ["3000", "1"][len(sys.argv[:5]) - 3:]))
DENTRO_DELES = sys.argv[5:] == ["dentro"]
FOTOS = ("/DCTDecode", "/JPXDecode", "/JBIG2Decode", "/CCITTFaxDecode")

ACOES = "JavaScript Launch Sound Movie ResetForm ImportData Hide SetOCGState Rendition Trans GoTo3DView GoTo GoToR URI Named SubmitForm".split()
NOMES = ACOES + """Horta DeviceRGB DeviceCMYK DeviceGray LZWDecode Crypt FlateDecode Multiply Normal Default Identity Identity-H
    Identity-V WinAnsiEncoding MacRomanEncoding StandardEncoding MacExpertEncoding Type1C CIDFontType0C OpenType Perceptual Image Form
    PS All None Widget Screen 3D FileAttachment GTS_PDFA1 GTS_PDFX JPXDecode CCITTFaxDecode JBIG2Decode CalRGB Lab Pattern Separation
    ICCBased Alternate Type3 TrueType Type1 MMType1 Type0""".split()
CHAVES = """A AA OpenAction Names JavaScript EmbeddedFiles AF EF Metadata OutputIntents OCProperties D Configs AS Order Requirements
    NeedsRendering AcroForm NeedAppearances XFA Perms Collection PresSteps Group S CS I K BM SMask CA ca TR TR2 HTP HT HalftoneType
    TransferFunction HalftoneName RI Interpolate Alternates OPI Ref PS Subtype2 Intent F FFilter FDecodeParms Filter Length Encrypt ID
    Type Subtype FT AP N R Flags Rect CharSet CIDSet CIDToGIDMap CIDSystemInfo Registry Ordering Supplement W DW Widths FirstChar
    LastChar Encoding BaseEncoding Differences ToUnicode UseCMap WMode CMapName FontFile FontFile2 FontFile3 FontName BaseFont
    FontDescriptor Resources ColorSpace DefaultRGB DefaultCMYK DefaultGray DestOutputProfile DestOutputProfileRef Alternate Colorants
    Process BitsPerComponent ImageMask Decode SMaskInData MediaBox CropBox BleedBox TrimBox ArtBox Contents Annots Parent Kids Count
    Version Extensions Lang MarkInfo Title Author CreationDate ModDate Producer Creator Keywords Subject OP op OPM Font Usage""".split()
ORDENS = ["q " * 30 + "Q " * 30, "q", "Q", "/Perceptual ri", "/Horta ri", "/DeviceRGB cs 1 0 0 sc", "/DeviceCMYK cs", "0 0 0 1 k", "1 0 0 rg", "0.5 g",
          "BX horta EX", "horta", "1 2 3 bar", "/Horta gs", "/Horta Do", "BI /W 1 /H 1 /BPC 8 /CS /G ID a EI", "BI /W 1 /H 1 /BPC 8 /CS /CMYK ID abcd EI",
          "BI /W 1 /H 1 /BPC 8 /CS /G /I true ID a EI", "BI /W 1 /H 1 /BPC 8 /CS /G /F /LZW ID a EI", "/P <</MCID 0>> BDC EMC", "/OC /Horta BDC EMC",
          "40000 0 m", "99999999999 0 m", "(x) Tj", "BT /F1 12 Tf (\\377\\001) Tj ET", "BT /Helv 12 Tf (abc) Tj ET", "3 Tr", "0 0 m 1 1 l S", "<a> Tj",
          "/Pattern cs /Horta scn 0 0 5 5 re f", "/Cs1 cs", "/Horta sh", "500 0 d0", '"', "%canteiro"]
COM_CHAVES, DENTRO = (ObjectType.dictionary, ObjectType.stream), (ObjectType.dictionary, ObjectType.array, ObjectType.stream)


def valor(r):
    nome = lambda: Name("/" + r.choice(NOMES))
    return r.choice([
        *[lambda v=v: v for v in (True, False, None, 0, 1, -1, 2147483648, -2147483649, 0.5, 40000.5, 1e-9)],
        lambda: r.randint(-5, 400), nome, nome, nome, lambda: Name("/" + "a" * r.choice([127, 128, 130])), lambda: Name("/é"),
        lambda: String("x" * r.choice([0, 3, 200, 33000])), lambda: Array([]), lambda: Array([1, 2, 3]), lambda: Array([0, 0, 0, 0]), Dictionary,
        lambda: Dictionary(S=Name("/" + r.choice(ACOES)), JS=String("1")), lambda: Array([nome() for _ in range(r.randint(1, 3))]),
    ])()


def nos_bytes(r, b):
    d, t = bytearray(b), r.random()
    if t < .55:
        d[r.randrange(len(d) if t < .35 else 30)] = r.randrange(256)
        return d, "um byte"
    if t < .75:
        d[r.randrange(max(0, len(d) - 600), len(d))] = r.choice(b" \n\r0123456789/<>")
        return d, "um byte no fim"
    if t < .85:
        return d + r.choice([b"\n", b"\r\n", b"canteiro", b" ", b"\n%%EOF\n"]), "algo depois do fim"
    onde = r.choice(list(re.finditer(rb"endobj|endstream|stream\r?\n| obj|xref|trailer|/Length \d+", d)))
    i = r.choice([onde.start(), onde.end()])
    d[i:i] = r.choice([b" ", b"\n", b"\r", b"\r\n", b"%x\n"])
    return d, "um espaço"


def no_fluxo(r, o):
    s = o.read_bytes()
    if o.get("/Subtype") == "/XML":
        onde = r.choice(list(re.finditer(rb'[<>"/:]|\w+', s)))
        o.write(s[:onde.start()] + r.choice([b"", b"x", b"<", b"3", b"1", b" "]) + s[onde.end():])
        return "a ficha"
    if s[:1] in b"qB/0123456789 ." and o.get("/Subtype") in (None, Name.Form) and "/Length1" not in o and "/N" not in o:
        linhas, ordem = s.split(b"\n"), r.choice(ORDENS)
        linhas.insert(r.randrange(len(linhas) + 1), ordem.encode())
        o.write(b"\n".join(linhas))
        return "a ordem " + ordem[:40]
    s = bytearray(s or b"x")
    s[r.randrange(len(s) if r.random() < .6 else min(len(s), 200))] = r.randrange(256)
    o.write(bytes(s))
    return "um byte dentro de um fluxo"


PEDACO = re.compile(rb"\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]*>|<<|>>|[\[\]]|/[^\s/\[\]()<>%{}]*|[^\s/\[\]()<>%{}]+")
SOLTOS = [b"0", b"1", b"-3", b"700", b"0.5", b".", b"-", b"/F1", b"/Horta", b"(x)", b"(a\\tb)", b"<00>", b"[]", b"[(a) 5]", b"<<>>", b"true", b"null", b"3 Tr", b"7 Tr", b"0 Tr", b"q", b"Q", b"BT", b"ET"]
VAOS = [b" ", b"\n", b"\r", b"\r\n", b"\0", b"\f", b"\t", b"", b"%x\n", b"  "]
SINAIS = [b"\0", b"\1", b"\t", b"\n", b"\\r", b"\\000", b"\\237", b"\x7f", b"\xa0", b"\xad", b"\xff", b"\\", b"()", b" ", b"A"]


def nos_pedacos(r, s):
    """Uma ordem do desenho que perde, ganha ou troca um pedaço."""
    todos = list(PEDACO.finditer(s))
    if not todos:
        return s, "nada"
    i, j = r.choice(todos), r.choice(todos)
    textos = [t for t in todos if t.group()[:1] == b"("]
    t = r.random()
    if t < .2 and textos:
        i = r.choice(textos)
        onde, novo = r.randrange(i.start() + 1, i.end()), r.choice(SINAIS)
        return s[:onde] + novo + s[onde:], f"no texto: {novo}"
    if t < .35:
        return s[:i.start()] + s[i.end():], f"sem {i.group()[:20]}"
    if t < .5:
        novo = r.choice(SOLTOS)
        return s[:i.start()] + novo + b" " + s[i.start():], f"{novo} antes de {i.group()[:20]}"
    if t < .65:
        novo = r.choice(SOLTOS)
        return s[:i.start()] + novo + s[i.end():], f"{novo} no lugar de {i.group()[:20]}"
    if t < .8:
        return s[:i.start()] + j.group() + s[i.end():], f"{j.group()[:20]} no lugar de {i.group()[:20]}"
    if t < .9:
        return s[:i.end()] + b" " + i.group() + s[i.end():], f"dois {i.group()[:20]}"
    vao, onde = r.choice(VAOS), r.choice([i.start(), i.end(), r.randrange(i.start(), i.end())])
    return s[:onde] + vao + s[onde:], f"{vao} em {i.group()[:20]}"


def torcido(r, v):
    """O mesmo valor, de outro tipo ou de outro jeito."""
    if isinstance(v, bool) or v is None:
        return r.choice([1, 0, Name("/true"), String("true"), Array([v])])
    if isinstance(v, Object) and v._type_code == ObjectType.name_:
        n = str(v)
        return r.choice([String(n[1:]), Array([v]), Array([v, v]), Name(n + "x"), Name(n.swapcase()) if len(n) > 1 else 0, 0, None, Dictionary()])
    if isinstance(v, Object) and v._type_code == ObjectType.string:
        return r.choice([Name("/Horta"), Array([v]), 5, String(""), String(bytes(v) + b"\0"), String(bytes(v)[:-1])])
    if isinstance(v, Object) and v._type_code == ObjectType.array:
        w = list(v)
        return r.choice([Array(w[1:]), Array(w[:-1]), Array(w + w), Array(w + [0]), Array([None] + w), Array([v]), w[0] if w else 0, Dictionary(), Array([String("x")] + w[1:]), Array(w[::-1])])
    if isinstance(v, Object):
        return r.choice([None, 0, Array([]), Dictionary(), Name("/Horta"), String("x")])
    return r.choice([String(str(v)), Name("/" + str(v)), v + 1, -v, v * 1000, float(v) + .5, Array([v]), 0, None, v + 32, 2 * v])


def num_valor(r, p, todos):
    """Um valor que já estava lá, torcido."""
    o = r.choice([r.choice(todos)] * 3 + [r.choice(list(p.pages)).obj])
    if o._type_code == ObjectType.array:
        if not len(o):
            return "nada"
        i = r.randrange(len(o))
        o[i] = v = torcido(r, o[i])
        return f"[{i}] torcido: {str(v)[:40]}"
    chaves = [k for k in o.keys() if k != "/Length"]
    if not chaves:
        return "nada"
    c = r.choice(chaves)
    o[c] = v = torcido(r, o[c])
    return f"{c} torcido: {str(v)[:40]}"


def num_desenho(r, p, todos):
    paginas = [f for q in p.pages if "/Contents" in q for f in (q.Contents if q.Contents._type_code == ObjectType.array else [q.Contents])]
    outros = [o for o in todos if o._type_code == ObjectType.stream and (o.get("/Subtype") == "/Form" or o.get("/PatternType") == 1)]
    letras = [o[k] for o in todos if o._type_code in COM_CHAVES and o.get("/Subtype") is None and o.get("/Type") is None for k in o.keys() if isinstance(o[k], Object) and o[k]._type_code == ObjectType.stream and o[k].get("/Subtype") is None and "/Length1" not in o[k]]
    o = r.choice(paginas * 3 + outros + letras or todos)
    if o._type_code != ObjectType.stream:
        return "nada"
    novo, que = nos_pedacos(r, o.read_bytes())
    o.write(novo)
    return que


def num_objeto(r, p, todos):
    o = r.choice([r.choice(todos)] * 8 + [p.Root, r.choice(list(p.pages)).obj])
    for _ in range(r.randint(0, 4)):
        filhos = [v for v in ([o[k] for k in o.keys()] if o._type_code in COM_CHAVES else list(o)) if isinstance(v, Object) and v._type_code in DENTRO]
        if not filhos or r.random() < .25:
            break
        o = r.choice(filhos)
    v = valor(r)
    if o._type_code == ObjectType.array:
        if len(o) and r.random() < .7:
            o[i := r.randrange(len(o))] = v
            return f"[{i}] = {str(v)[:40]}"
        o.append(v)
        return f"[] + {str(v)[:40]}"
    if o._type_code == ObjectType.stream and r.random() < .5:
        return no_fluxo(r, o)
    tem, t = list(o.keys()), r.random()
    if tem and t < .3:
        del o[c := r.choice(tem)]
        return "sem " + c
    c = r.choice(tem) if tem and t < .6 else "/" + r.choice(CHAVES)
    o[c] = v if t < .85 else r.choice(todos)
    return f"{c} = {str(v)[:40] if t < .85 else 'outro objeto'}"


def uns_bytes(r, b, de=0):
    """Um estrago pequeno, quase sempre perto do começo, onde ficam os números que mandam no resto."""
    b, perto = bytearray(b), r.random() < .5
    i, t = r.randrange(de, min(len(b), de + 400) if perto else len(b)), r.random()
    if t < .55:
        antes, b[i] = b[i], r.randrange(256) if t < .4 else b[i] ^ 1 << r.randrange(8)
        return bytes(b), f"[{i}] {antes:02x} vira {b[i]:02x}"
    if t < .65:
        del b[i]
        return bytes(b), f"sem [{i}]"
    if t < .75:
        b.insert(i, r.randrange(256))
        return bytes(b), f"mais um em [{i}]"
    if t < .85:
        fim = min(len(b), i + r.choice([2, 4, 8]))
        b[i:fim] = bytes([r.choice([0, 255, 127])]) * (fim - i)
        return bytes(b), f"[{i}:{fim}] vira {b[i]:02x}"
    if t < .93:
        return bytes(b[:max(i, 1)]), f"cortado em {i}"
    j = r.randrange(de, len(b))
    b[i:i + 4], b[j:j + 4] = b[j:j + 4], b[i:i + 4]
    return bytes(b), f"[{i}] e [{j}] trocados"


def na_letra_antiga(r, o):
    """A letra Type1 vai embaralhada: abre, estraga e fecha de novo, ora no texto, ora no desenho de uma letra."""
    d = o.read_bytes()
    i = d.index(b"eexec") + 6
    n = int(o.get("/Length2", len(d) - i))
    c = eexec.decrypt(d[i:i + n], 55665)[0]
    desenhos = list(re.finditer(rb"/(\S+) (\d+) (RD|-\|) ", c))
    if desenhos and r.random() < .6:
        m = r.choice(desenhos)
        fim = m.end() + int(m[2])
        novo, que = uns_bytes(r, eexec.decrypt(c[m.end():fim], 4330)[0], 4)
        novo = eexec.encrypt(novo, 4330)[0]
        c, que = c[:m.start(2)] + b"%d " % len(novo) + m[3] + b" " + novo + c[fim:], f"desenho {m[1][:12]} {que}"
    else:
        c, que = uns_bytes(r, c, 4)
    c = eexec.encrypt(c, 55665)[0]
    o.write(d[:i] + c + d[i + n:])
    o.Length2 = len(c)
    return que


def num_arquivo_de_dentro(r, p, todos):
    alvos = []
    for o in todos:
        if o._type_code == ObjectType.stream:
            alvos += [("perfil", o)] * ("/N" in o and o.get("/Type") != "/ObjStm") + [("mapa", o)] * ("/CMapName" in o)
            alvos += [("foto", o)] * (o.get("/Subtype") == "/Image" and str(o.get("/Filter")) in FOTOS)
        elif o._type_code == ObjectType.dictionary:
            alvos += [(k, o[k]) for k in ("/FontFile", "/FontFile2", "/FontFile3", "/FontFile", "/FontFile2", "/FontFile3", "/ToUnicode") if k in o]
    tipo, o = r.choice(alvos)
    if tipo == "/FontFile" and r.random() < .8:
        return "letra antiga: " + na_letra_antiga(r, o)
    if tipo == "foto":
        novo, que = uns_bytes(r, o.read_raw_bytes())
        o.write(novo, filter=o.Filter, decode_parms=o.get("/DecodeParms"))
    else:
        novo, que = uns_bytes(r, o.read_bytes())
        o.write(novo)
    return f"{tipo}: {que}"


def estragar(k):
    r = random.Random(SEMENTE * 1000003 + k)
    base, nome = r.choice(BASES), f"{SEMENTE}-{k:05d}.pdf"
    warnings.filterwarnings("ignore")
    try:
        if not DENTRO_DELES and r.random() < .15:
            b, que = nos_bytes(r, base.read_bytes())
            (SAIDA / nome).write_bytes(b)
        else:
            with pikepdf.open(base) as p:
                todos = [o for o in p.objects if isinstance(o, Object) and o._type_code in DENTRO]
                jeitos, vezes = ([num_arquivo_de_dentro], 1) if DENTRO_DELES else ([num_objeto, num_valor, num_desenho], r.choice([1, 1, 1, 2]))
                que = "; ".join(r.choice(jeitos)(r, p, todos) for _ in range(vezes))
                p.save(SAIDA / nome, object_stream_mode=r.choice([ObjectStreamMode.disable, ObjectStreamMode.generate]), fix_metadata_version=False)
    except (ValueError, TypeError, KeyError, RuntimeError, IndexError, NotImplementedError, AttributeError, pikepdf.PdfError, pikepdf.PasswordError):
        # Há estragos que nem a biblioteca grava.
        (SAIDA / nome).unlink(missing_ok=True)
        return None
    return "\t".join((nome, base.name, que.replace("\n", " ")))


if __name__ == "__main__":
    SAIDA.mkdir(parents=True, exist_ok=True)
    with Pool() as gente:
        feitos = [f for f in gente.imap(estragar, range(QUANTOS), 20) if f]
    (SAIDA / "o-que.tsv").write_text("\n".join(feitos) + "\n")
    print(len(feitos), "PDFs")
