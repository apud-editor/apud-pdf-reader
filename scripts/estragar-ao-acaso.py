"""Estraga PDF/A bons ao acaso, uma ou duas coisas em cada um, para comparar a nossa conferência com o veraPDF.

  python3 scripts/estragar-ao-acaso.py <pasta com cópias já em PDF/A> <saída> [quantos] [semente]     (precisa de pikepdf)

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
from pikepdf import Array, Dictionary, Name, Object, ObjectStreamMode, ObjectType, String

BASES, SAIDA = sorted(Path(sys.argv[1]).rglob("*.pdf")), Path(sys.argv[2])
QUANTOS, SEMENTE = (int(n) for n in (sys.argv[3:] + ["3000", "1"][len(sys.argv) - 3:]))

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


def estragar(k):
    r = random.Random(SEMENTE * 1000003 + k)
    base, nome = r.choice(BASES), f"{SEMENTE}-{k:05d}.pdf"
    warnings.filterwarnings("ignore")
    try:
        if r.random() < .15:
            b, que = nos_bytes(r, base.read_bytes())
            (SAIDA / nome).write_bytes(b)
        else:
            with pikepdf.open(base) as p:
                todos = [o for o in p.objects if o._type_code in DENTRO]
                que = "; ".join(num_objeto(r, p, todos) for _ in range(r.choice([1, 1, 1, 2])))
                p.save(SAIDA / nome, object_stream_mode=r.choice([ObjectStreamMode.disable, ObjectStreamMode.generate]), fix_metadata_version=False)
    except (ValueError, TypeError, KeyError, RuntimeError, IndexError, pikepdf.PdfError):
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
