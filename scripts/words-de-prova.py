"""Faz os arquivos do Word de testes/words: papéis com cara de verdade, todos inventados, com as peças que o Word usa.

Uso: python3 scripts/words-de-prova.py <pasta> [nomes]   (Pillow; LibreOffice para o do LibreOffice e o .doc; msoffcrypto-tool para o de senha)
Sem nomes, faz todos. Com nomes ("oficio ata"), só esses. O XML é escrito aqui mesmo, do jeito que o Word e o Google Docs escrevem.
"""
import io, os, random, re, shutil, subprocess, sys, tempfile, zipfile
from xml.sax.saxutils import escape
from PIL import Image, ImageDraw

SAIDA = sys.argv[1]; os.makedirs(SAIDA, exist_ok=True)
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"; R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
ESPACOS = f'xmlns:w="{W}" xmlns:r="{R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"'
CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
tw = lambda pt: round(pt * 20)
emu = lambda pt: round(pt * 12700)

# ---- As peças ----
def rpr(b=0, i=0, u=None, tam=None, cor=None, fonte=None, alto=None, estilo=None, caps=0, realce=None, versalete=0, oculto=0, corte=0, fundo=None):
    s = ""
    if estilo: s += f'<w:rStyle w:val="{estilo}"/>'
    if fonte: s += f'<w:rFonts w:ascii="{fonte}" w:hAnsi="{fonte}" w:cs="{fonte}"/>'
    if b: s += "<w:b/><w:bCs/>"
    if i: s += "<w:i/><w:iCs/>"
    if caps: s += "<w:caps/>"
    if versalete: s += "<w:smallCaps/>"
    if corte: s += "<w:strike/>"
    if oculto: s += "<w:vanish/>"
    if cor: s += f'<w:color w:val="{cor}"/>'
    if tam: s += f'<w:sz w:val="{round(tam * 2)}"/><w:szCs w:val="{round(tam * 2)}"/>'
    if realce: s += f'<w:highlight w:val="{realce}"/>'
    if u: s += f'<w:u w:val="{u}"/>'
    if fundo: s += f'<w:shd w:val="clear" w:color="auto" w:fill="{fundo}"/>'
    if alto: s += f'<w:vertAlign w:val="{alto}"/>'
    return f"<w:rPr>{s}</w:rPr>" if s else ""
def t(texto, **k):
    """Uma corrida. "\\t" é a tecla Tab e "\\n", a quebra de linha."""
    partes = re.split(r"([\t\n])", texto)
    return f"<w:r>{rpr(**k)}" + "".join("<w:tab/>" if p == "\t" else "<w:br/>" if p == "\n" else f'<w:t xml:space="preserve">{escape(p)}</w:t>' for p in partes if p) + "</w:r>"
def frase(texto, **k):
    """**negrito** e ~~itálico~~ no meio do texto."""
    saida = ""
    for p in re.split(r"(\*\*.+?\*\*|~~.+?~~)", texto):
        saida += t(p[2:-2], **{**k, "b": 1}) if p.startswith("**") else t(p[2:-2], **{**k, "i": 1}) if p.startswith("~~") else t(p, **k) if p else ""
    return saida
def p(dentro="", estilo=None, jc=None, antes=None, depois=None, linha=None, esq=None, dir=None, primeira=None, lista=None, junto=0, quebra=0, abas=None, borda=None, fundo=None, sec=None, marca=None, mais="", regra="auto", nivel=None):
    if dentro and not dentro.lstrip().startswith("<"): dentro = frase(dentro)
    s = ""
    if estilo: s += f'<w:pStyle w:val="{estilo}"/>'
    if junto: s += "<w:keepNext/>"
    if quebra: s += "<w:pageBreakBefore/>"
    s += mais
    if lista: s += f'<w:numPr><w:ilvl w:val="{lista[1]}"/><w:numId w:val="{lista[0]}"/></w:numPr>'
    if borda: s += f"<w:pBdr>{borda}</w:pBdr>"
    if fundo: s += f'<w:shd w:val="clear" w:color="auto" w:fill="{fundo}"/>'
    if abas: s += "<w:tabs>" + "".join(f'<w:tab w:val="{a[0]}"' + (f' w:leader="{a[2]}"' if len(a) > 2 else "") + f' w:pos="{tw(a[1])}"/>' for a in abas) + "</w:tabs>"
    e = "".join(f' w:{n}="{v}"' for n, v in (("before", None if antes is None else tw(antes)), ("after", None if depois is None else tw(depois)), ("line", None if linha is None else round(linha * 240) if regra == "auto" else tw(linha)), ("lineRule", None if linha is None else regra)) if v is not None)
    if e: s += f"<w:spacing{e}/>"
    d = "".join(f' w:{n}="{v}"' for n, v in (("left", None if esq is None else tw(esq)), ("right", None if dir is None else tw(dir)), ("hanging" if (primeira or 0) < 0 else "firstLine", None if primeira is None else abs(tw(primeira)))) if v is not None)
    if d: s += f"<w:ind{d}/>"
    if jc: s += f'<w:jc w:val="{jc}"/>'
    if nivel is not None: s += f'<w:outlineLvl w:val="{nivel}"/>'
    if marca: s += marca
    if sec: s += sec
    return f"<w:p>{f'<w:pPr>{s}</w:pPr>' if s else ''}{dentro}</w:p>"
def secao(l=595.3, a=841.9, m=(85.05, 56.7, 56.7, 85.05), cab=35.4, pe=35.4, tipo=None, colunas=1, vao=35.4, refs="", primeira=0, num="", sep=0, valign=None):
    s = f'<w:type w:val="{tipo}"/>' if tipo else ""
    o = ' w:orient="landscape"' if l > a else ""
    s += f'<w:pgSz w:w="{tw(l)}" w:h="{tw(a)}"{o}/><w:pgMar w:top="{tw(m[0])}" w:right="{tw(m[1])}" w:bottom="{tw(m[2])}" w:left="{tw(m[3])}" w:header="{tw(cab)}" w:footer="{tw(pe)}" w:gutter="0"/>{num}'
    s += f'<w:cols w:num="{colunas}" w:space="{tw(vao)}"{" w:sep=" + chr(34) + "1" + chr(34) if sep else ""}/>' if colunas > 1 else f'<w:cols w:space="{tw(vao)}"/>'
    if valign: s += f'<w:vAlign w:val="{valign}"/>'
    if primeira: s += "<w:titlePg/>"
    return f'<w:sectPr>{refs}{s}<w:docGrid w:linePitch="360"/></w:sectPr>'
def campo(instr, resultado, **k):
    x = rpr(**k)
    return f'<w:r>{x}<w:fldChar w:fldCharType="begin"/></w:r><w:r>{x}<w:instrText xml:space="preserve"> {instr} </w:instrText></w:r><w:r>{x}<w:fldChar w:fldCharType="separate"/></w:r><w:r>{x}<w:t>{resultado}</w:t></w:r><w:r>{x}<w:fldChar w:fldCharType="end"/></w:r>'
def bordas(tipo="single", sz=4, cor="auto", lados=("top", "left", "bottom", "right", "insideH", "insideV")):
    return "".join(f'<w:{l} w:val="{tipo}" w:sz="{sz}" w:space="0" w:color="{cor}"/>' for l in lados)
def casa(dentro, l, fundo=None, junta=1, desce=None, valign=None, b=None, virado=None, mar=None):
    if not dentro.lstrip().startswith(("<w:p", "<w:tbl")): dentro = p(dentro, depois=0, linha=1)
    s = f'<w:tcW w:w="{tw(l)}" w:type="dxa"/>'
    if junta > 1: s += f'<w:gridSpan w:val="{junta}"/>'
    if desce: s += f'<w:vMerge w:val="restart"/>' if desce == "comeca" else "<w:vMerge/>"
    if b: s += f"<w:tcBorders>{b}</w:tcBorders>"
    if fundo: s += f'<w:shd w:val="clear" w:color="auto" w:fill="{fundo}"/>'
    if mar: s += "<w:tcMar>" + "".join(f'<w:{q} w:w="{tw(v)}" w:type="dxa"/>' for q, v in mar.items()) + "</w:tcMar>"
    if virado: s += f'<w:textDirection w:val="{virado}"/>'
    if valign: s += f'<w:vAlign w:val="{valign}"/>'
    return f"<w:tc><w:tcPr>{s}</w:tcPr>{dentro}</w:tc>"
def linha(*casas, alta=None, regra=None, cabeca=0, inteira=0):
    s = ("<w:cantSplit/>" if inteira else "") + (f'<w:trHeight w:val="{tw(alta)}"' + (f' w:hRule="{regra}"' if regra else "") + "/>" if alta else "") + ("<w:tblHeader/>" if cabeca else "")
    return f"<w:tr>{f'<w:trPr>{s}</w:trPr>' if s else ''}{''.join(casas)}</w:tr>"
def tabela(larguras, *linhas, estilo="TableGrid", b=None, jc=None, olhar="04A0", fixa=0, recuo=None, mar=None):
    s = f'<w:tblStyle w:val="{estilo}"/>' if estilo else ""
    s += f'<w:tblW w:w="{tw(sum(larguras))}" w:type="dxa"/>'
    if jc: s += f'<w:jc w:val="{jc}"/>'
    if recuo is not None: s += f'<w:tblInd w:w="{tw(recuo)}" w:type="dxa"/>'
    # O esquema pede as bordas nesta ordem.
    if b: s += "<w:tblBorders>" + "".join(x for l in ("top", "left", "bottom", "right", "insideH", "insideV") for x in re.findall(f"<w:{l} [^>]*/>", b)) + "</w:tblBorders>"
    if fixa: s += '<w:tblLayout w:type="fixed"/>'
    if mar: s += "<w:tblCellMar>" + "".join(f'<w:{q} w:w="{tw(v)}" w:type="dxa"/>' for q, v in mar.items()) + "</w:tblCellMar>"
    s += f'<w:tblLook w:val="{olhar}"/>'
    return f"<w:tbl><w:tblPr>{s}</w:tblPr><w:tblGrid>{''.join(f'<w:gridCol w:w={chr(34)}{tw(x)}{chr(34)}/>' for x in larguras)}</w:tblGrid>{''.join(linhas)}</w:tbl>"

# ---- As figuras ----
def png(l, a, faz):
    im = Image.new("RGBA", (l, a), (0, 0, 0, 0)); faz(ImageDraw.Draw(im)); b = io.BytesIO(); im.save(b, "PNG", optimize=True); return b.getvalue()
def foto(l=600, a=400, semente=1, tipo="JPEG"):
    """Um campo, um morro e o sol: feita de conta, de nenhum lugar."""
    im = Image.new("RGB", (l, a)); q = ImageDraw.Draw(im); g = random.Random(semente)
    for y in range(a): q.line([(0, y), (l, y)], fill=(140 + y * 80 // a, 190 + y * 40 // a, 235))
    q.ellipse([l * 0.7, a * 0.1, l * 0.7 + a * 0.2, a * 0.3], fill=(255, 225, 120))
    for k, cor in ((0.55, (96, 140, 96)), (0.72, (70, 115, 66)), (0.86, (48, 88, 44))):
        x, pts = 0, [(0, a)]
        while x <= l: pts.append((x, a * k + g.uniform(-a * 0.07, a * 0.07))); x += l / 7
        q.polygon(pts + [(l, a)], fill=cor)
    b = io.BytesIO(); im.save(b, tipo, quality=80); return b.getvalue()
def _pic(rid, l, a, nome): return f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="{nome}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{emu(l)}" cy="{emu(a)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
_id = [100]
def naLinha(rid, l, a, descr="", grafico=None):
    _id[0] += 1
    return f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{emu(l)}" cy="{emu(a)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="{_id[0]}" name="Figura {_id[0]}" descr="{escape(descr)}"/><wp:cNvGraphicFramePr/>{grafico or _pic(rid, l, a, "figura")}</wp:inline></w:drawing></w:r>'
def solta(dentro, l, a, h, v, volta="<wp:wrapNone/>", atras=0, longe=9, ordem=1):
    """`h` e `v`: (de quê, quanto em pontos) ou (de quê, "center")."""
    _id[0] += 1
    onde = lambda q, x: f'<wp:position{q} relativeFrom="{x[0]}">' + (f"<wp:align>{x[1]}</wp:align>" if isinstance(x[1], str) else f"<wp:posOffset>{emu(x[1])}</wp:posOffset>") + f"</wp:position{q}>"
    return f'<wp:anchor distT="0" distB="0" distL="{emu(longe)}" distR="{emu(longe)}" simplePos="0" relativeHeight="{ordem}" behindDoc="{atras}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>{onde("H", h)}{onde("V", v)}<wp:extent cx="{emu(l)}" cy="{emu(a)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{volta}<wp:docPr id="{_id[0]}" name="Solta {_id[0]}"/><wp:cNvGraphicFramePr/>{dentro}</wp:anchor>'
QUADRADO = '<wp:wrapSquare wrapText="bothSides"/>'; EMBAIXO = "<wp:wrapTopAndBottom/>"
def fotoSolta(rid, l, a, h, v, volta=QUADRADO, **k): return f"<w:r><w:drawing>{solta(_pic(rid, l, a, 'foto'), l, a, h, v, volta, **k)}</w:drawing></w:r>"
def _vml(l, a, h, v, texto, cor, risco): return f'<w:pict><v:shape type="#_x0000_t202" style="position:absolute;margin-left:{h[1] if not isinstance(h[1], str) else 0}pt;margin-top:{v[1] if not isinstance(v[1], str) else 0}pt;width:{l}pt;height:{a}pt" fillcolor="#{cor or "ffffff"}"{"" if risco else " stroked=" + chr(34) + "f" + chr(34)}><v:textbox><w:txbxContent>{texto}</w:txbxContent></v:textbox></v:shape></w:pict>'
def forma(l, a, h, v, texto="", forma="rect", cor=None, risco=None, volta="<wp:wrapNone/>", ancora="t", atras=0, grossa=0.75, ordem=2, giro=0):
    fundo = f'<a:solidFill><a:srgbClr val="{cor}"/></a:solidFill>' if cor else "<a:noFill/>"
    ln = f'<a:ln w="{emu(grossa)}"><a:solidFill><a:srgbClr val="{risco}"/></a:solidFill></a:ln>' if risco else "<a:ln><a:noFill/></a:ln>"
    g = f' rot="{giro * 60000}"' if giro else ""
    corpo = f"<wps:txbx><w:txbxContent>{texto}</w:txbxContent></wps:txbx>" if texto else ""
    dentro = f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm{g}><a:off x="0" y="0"/><a:ext cx="{emu(l)}" cy="{emu(a)}"/></a:xfrm><a:prstGeom prst="{forma}"><a:avLst/></a:prstGeom>{fundo}{ln}</wps:spPr>{corpo}<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="{ancora}"/></wps:wsp></a:graphicData></a:graphic>'
    return f'<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>{solta(dentro, l, a, h, v, volta, atras, ordem=ordem)}</w:drawing></mc:Choice><mc:Fallback>{_vml(l, a, h, v, texto, cor, risco)}</mc:Fallback></mc:AlternateContent></w:r>'

# ---- O arquivo ----
TEMA = CAB + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
def st(id, nome, ppr="", rp="", base="Normal", tipo="paragraph", mais="", padrao=0): return f'<w:style w:type="{tipo}"{" w:default=" + chr(34) + "1" + chr(34) if padrao else ""} w:styleId="{id}"><w:name w:val="{nome}"/>{f"<w:basedOn w:val={chr(34)}{base}{chr(34)}/>" if base else ""}{f"<w:pPr>{ppr}</w:pPr>" if ppr else ""}{f"<w:rPr>{rp}</w:rPr>" if rp else ""}{mais}</w:style>'
def estilos(fonte=None, tam=11, depois=8, entre=1.0792, jc=None, extra="", titulos=True):
    """Os do Word de hoje. Sem `fonte`, a do tema (Calibri)."""
    f = f'<w:rFonts w:ascii="{fonte}" w:hAnsi="{fonte}" w:eastAsia="{fonte}" w:cs="{fonte}"/>' if fonte else '<w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"/>'
    s = CAB + f'<w:styles {ESPACOS}><w:docDefaults><w:rPrDefault><w:rPr>{f}<w:sz w:val="{round(tam * 2)}"/><w:szCs w:val="{round(tam * 2)}"/><w:lang w:val="pt-BR" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="{tw(depois)}" w:line="{round(entre * 240)}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    s += st("Normal", "Normal", f'<w:jc w:val="{jc}"/>' if jc else "", base=None, padrao=1) + st("Fontepargpadro", "Default Paragraph Font", base=None, tipo="character", padrao=1)
    s += st("Tabelanormal", "Normal Table", base=None, tipo="table", padrao=1, mais='<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>')
    s += st("TableGrid", "Table Grid", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', base="Tabelanormal", tipo="table", mais=f"<w:tblPr><w:tblBorders>{bordas()}</w:tblBorders></w:tblPr>")
    s += st("Faixas", "Grid Table 4 Accent 1", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', base="Tabelanormal", tipo="table", mais=f'<w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblStyleColBandSize w:val="1"/><w:tblBorders>{bordas(cor="8EAADB")}</w:tblBorders></w:tblPr><w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:bCs/><w:color w:val="FFFFFF" w:themeColor="background1"/></w:rPr><w:tcPr><w:tcBorders>{bordas(cor="4472C4", lados=("top", "left", "bottom", "right"))}</w:tcBorders><w:shd w:val="clear" w:color="auto" w:fill="4472C4" w:themeFill="accent1"/></w:tcPr></w:tblStylePr><w:tblStylePr w:type="lastRow"><w:rPr><w:b/><w:bCs/></w:rPr></w:tblStylePr><w:tblStylePr w:type="firstCol"><w:rPr><w:b/><w:bCs/></w:rPr></w:tblStylePr><w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3" w:themeFill="accent1" w:themeFillTint="33"/></w:tcPr></w:tblStylePr>')
    if titulos:
        s += st("Ttulo1", "heading 1", '<w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="0"/><w:outlineLvl w:val="0"/>', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:color w:val="2F5496" w:themeColor="accent1" w:themeShade="BF"/><w:sz w:val="32"/><w:szCs w:val="32"/>')
        s += st("Ttulo2", "heading 2", '<w:keepNext/><w:keepLines/><w:spacing w:before="40" w:after="0"/><w:outlineLvl w:val="1"/>', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:color w:val="2F5496" w:themeColor="accent1" w:themeShade="BF"/><w:sz w:val="26"/><w:szCs w:val="26"/>')
        s += st("Ttulo", "Title", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:contextualSpacing/>', '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:spacing w:val="-10"/><w:kern w:val="28"/><w:sz w:val="56"/><w:szCs w:val="56"/>')
    s += st("PargrafodaLista", "List Paragraph", '<w:ind w:left="720"/><w:contextualSpacing/>') + st("Hyperlink", "Hyperlink", rp='<w:color w:val="0563C1" w:themeColor="hyperlink"/><w:u w:val="single"/>', base="Fontepargpadro", tipo="character")
    s += st("Cabealho", "header", '<w:tabs><w:tab w:val="center" w:pos="4252"/><w:tab w:val="right" w:pos="8504"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>') + st("Rodap", "footer", '<w:tabs><w:tab w:val="center" w:pos="4252"/><w:tab w:val="right" w:pos="8504"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>')
    s += st("Textodenotaderodap", "footnote text", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="20"/><w:szCs w:val="20"/>') + st("Refdenotaderodap", "footnote reference", rp='<w:vertAlign w:val="superscript"/>', base="Fontepargpadro", tipo="character")
    return s + extra + "</w:styles>"
def nivel(i, fmt, texto, esq, pend, inicio=1, estilo=None, jc="left", rp="", suf=None): return f'<w:lvl w:ilvl="{i}"><w:start w:val="{inicio}"/><w:numFmt w:val="{fmt}"/>{f"<w:pStyle w:val={chr(34)}{estilo}{chr(34)}/>" if estilo else ""}{f"<w:suff w:val={chr(34)}{suf}{chr(34)}/>" if suf else ""}<w:lvlText w:val="{texto}"/><w:lvlJc w:val="{jc}"/><w:pPr><w:ind w:left="{tw(esq)}" w:hanging="{tw(pend)}"/></w:pPr>{f"<w:rPr>{rp}</w:rPr>" if rp else ""}</w:lvl>'
BOLINHAS = lambda: "".join(nivel(i, "bullet", c, 36 * (i + 1), 18, rp=f'<w:rFonts w:ascii="{f}" w:hAnsi="{f}" w:hint="default"/>') for i, (c, f) in enumerate([("\uf0b7", "Symbol"), ("o", "Courier New"), ("\uf0a7", "Wingdings")]))
def numeros(*listas):
    s = "".join(f'<w:abstractNum w:abstractNumId="{i}"><w:multiLevelType w:val="hybridMultilevel"/>{l}</w:abstractNum>' for i, l in enumerate(listas))
    return CAB + f"<w:numbering {ESPACOS}>{s}" + "".join(f'<w:num w:numId="{i + 1}"><w:abstractNumId w:val="{i}"/></w:num>' for i in range(len(listas))) + "</w:numbering>"
TIPOS = {"styles": "styles", "numbering": "numbering", "settings": "settings", "theme": "theme", "footnotes": "footnotes", "endnotes": "endnotes", "fontTable": "fontTable", "header": "header", "footer": "footer"}
def ajustes(compat=15, mais="", dentro=""): return CAB + f'<w:settings {ESPACOS}>{mais}<w:defaultTabStop w:val="708"/><w:compat>{dentro}<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="{compat}"/></w:compat></w:settings>'
def gravar(nome, corpo, *, folha=None, partes=None, figuras=None, numeracao=None, notas=None, config=None, de_fora=None, tema=True, por="Microsoft Office Word", fontes=None, mais_tipos=""):
    """`partes`: {"header1": (xml de dentro, {rid: figura})}. As relações são "r" + nome."""
    figuras, partes, de_fora = figuras or {}, partes or {}, de_fora or {}
    arq, rel = {}, []
    arq["word/document.xml"] = CAB + f"<w:document {ESPACOS}><w:body>{corpo}</w:body></w:document>"
    def liga(id, tipo, alvo, fora=0): rel.append(f'<Relationship Id="{id}" Type="{R}/{tipo}" Target="{escape(alvo)}"{" TargetMode=" + chr(34) + "External" + chr(34) if fora else ""}/>')
    arq["word/styles.xml"] = folha or estilos(); liga("rE", "styles", "styles.xml")
    arq["word/settings.xml"] = config or ajustes(); liga("rA", "settings", "settings.xml")
    if tema: arq["word/theme/theme1.xml"] = TEMA; liga("rT", "theme", "theme/theme1.xml")
    if numeracao: arq["word/numbering.xml"] = numeracao; liga("rN", "numbering", "numbering.xml")
    if fontes: arq["word/fontTable.xml"] = fontes; liga("rF", "fontTable", "fontTable.xml")
    if notas:
        sep = '<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'
        arq["word/footnotes.xml"] = CAB + f"<w:footnotes {ESPACOS}>{sep}" + "".join(f'<w:footnote w:id="{i + 1}">{p(t("", estilo="Refdenotaderodap").replace("</w:r>", "<w:footnoteRef/></w:r>") + t(" ") + frase(n), "Textodenotaderodap")}</w:footnote>' for i, n in enumerate(notas)) + "</w:footnotes>"; liga("rP", "footnotes", "footnotes.xml")
    finais = {}
    for id, dados in figuras.items():
        fim = "png" if dados[:4] == b"\x89PNG" else "jpeg" if dados[:2] == b"\xff\xd8" else "emf"
        finais[id] = f"media/{id}.{fim}"; arq["word/" + finais[id]] = dados; liga(id, "image", finais[id])
    for id, (dentro, usa) in partes.items():
        tipo = re.sub(r"\d+$", "", id)
        arq[f"word/{id}.xml"] = CAB + f'<w:{"hdr" if tipo == "header" else "ftr"} {ESPACOS}>{dentro}</w:{"hdr" if tipo == "header" else "ftr"}>'; liga("r" + id, tipo, id + ".xml")
        if usa: arq[f"word/_rels/{id}.xml.rels"] = CAB + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(f'<Relationship Id="{u}" Type="{R}/image" Target="{finais[u]}"/>' for u in usa) + "</Relationships>"
    for id, (tipo, alvo) in de_fora.items(): liga(id, tipo, alvo, not alvo.startswith("charts/"))
    for n, dados in list(arq.items()): pass
    arq["word/_rels/document.xml.rels"] = CAB + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(rel) + "</Relationships>"
    arq["_rels/.rels"] = CAB + f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="{R}/officeDocument" Target="word/document.xml"/><Relationship Id="r2" Type="{R}/extended-properties" Target="docProps/app.xml"/></Relationships>'
    arq["docProps/app.xml"] = CAB + f'<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>{por}</Application></Properties>'
    ct = "application/vnd.openxmlformats-officedocument.wordprocessingml."
    arq["[Content_Types].xml"] = CAB + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="emf" ContentType="image/x-emf"/>' + f'<Override PartName="/word/document.xml" ContentType="{ct}document.main+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' + "".join(f'<Override PartName="/{n}" ContentType="{"application/vnd.openxmlformats-officedocument.theme+xml" if "theme" in n else ct + TIPOS[re.sub(r"[0-9]+$", "", n[5:-4])] + "+xml"}"/>' for n in arq if n.startswith("word/") and n.endswith(".xml") and n != "word/document.xml" and "/charts/" not in n) + mais_tipos + "</Types>"
    extra = gravar.extra; gravar.extra = {}
    with zipfile.ZipFile(os.path.join(SAIDA, nome + ".docx"), "w", zipfile.ZIP_DEFLATED) as z:
        for n in ["[Content_Types].xml", *[k for k in arq if k != "[Content_Types].xml"], *extra]:
            i = zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; z.writestr(i, arq[n] if n in arq else extra[n])
gravar.extra = {}

# ---- O que se escreve ----
FEITOS = {}
def word(f): FEITOS[f.__name__.replace("_", "-")] = f; return f
PALAVRAS = "a regra vale para todos os moradores que usam o salão da associação e as reuniões acontecem no primeiro sábado de cada mês quando há assunto importante que deve ser avisado com antecedência pela diretoria eleita conforme o artigo anterior e nenhum pagamento é devolvido sem recibo assinado pelo tesoureiro".split()
def texto(g, n):
    s = " ".join(g.choice(PALAVRAS) for _ in range(n)); return s[0].upper() + s[1:] + "."
CIDADE = "Curitiba"

@word
def oficio():
    logo = png(300, 120, lambda q: (q.ellipse([10, 10, 110, 110], fill=(31, 95, 63)), q.polygon([(60, 25), (90, 85), (30, 85)], fill=(255, 220, 90)), q.rectangle([130, 30, 290, 48], fill=(31, 95, 63)), q.rectangle([130, 62, 240, 74], fill=(120, 160, 130))))
    cab = p(naLinha("logo", 105, 42, "Brasão da escola"), jc="center", depois=0) + p(t("ESCOLA MUNICIPAL MARIA DA SERRA", b=1, tam=12), jc="center", depois=0, linha=1) + p(t("Rua das Palmeiras, 120, Curitiba, PR", tam=9), jc="center", depois=6, linha=1, borda='<w:bottom w:val="single" w:sz="6" w:space="4" w:color="1F5F3F"/>')
    pe = p(t("Telefone (41) 0000-0000   |   escola@exemplo.org", tam=8.5, cor="595959"), jc="center", depois=0)
    c = p("Ofício nº 034/2026", depois=0) + p(f"{CIDADE}, 3 de março de 2026.", jc="right", depois=24)
    c += p("À Senhora", depois=0) + p("**Helena Prado Nunes**", depois=0) + p("Secretária Municipal de Educação", depois=0) + p("Curitiba, PR", depois=18)
    c += p("**Assunto:** pedido de conserto do telhado do pátio", depois=18) + p("Senhora Secretária,", depois=12, primeira=70.9)
    for x in ["Informo que, nas chuvas de fevereiro, o telhado do pátio coberto cedeu em dois pontos, e a água alcançou a sala da biblioteca. Nenhum aluno se feriu, e o pátio está fechado desde o dia 20 de fevereiro.",
              "O engenheiro da Prefeitura, em visita no dia 25, calculou o conserto em R$ 18.400,00 (dezoito mil e quatrocentos reais), como mostra o laudo em anexo. A escola não tem esse valor em caixa, e o recesso das aulas, em abril, seria a melhor época para a obra.",
              "Peço, por isso, que a Secretaria autorize a compra do material e mande a equipe de obras entre os dias 6 e 17 de abril. Os livros da biblioteca já foram guardados na sala dos professores, onde podem ficar até o fim do conserto."]: c += p(x, jc="both", primeira=70.9, linha=1.5, depois=6)
    c += p("Atenciosamente,", primeira=70.9, antes=12, depois=42) + p("_" * 34, jc="center", depois=0) + p("**Otávio Reis Lima**", jc="center", depois=0) + p("Diretor", jc="center", depois=0)
    gravar("oficio", c + secao(m=(113.4, 56.7, 70.9, 85.05), refs='<w:headerReference w:type="default" r:id="rheader1"/><w:footerReference w:type="default" r:id="rfooter1"/>'), folha=estilos("Arial", 12, depois=0, entre=1), figuras={"logo": logo}, partes={"header1": (cab, ["logo"]), "footer1": (pe, [])})

@word
def curriculo():
    retrato = png(240, 300, lambda q: (q.rectangle([0, 0, 240, 300], fill=(214, 226, 214)), q.ellipse([70, 50, 170, 165], fill=(196, 150, 120)), q.pieslice([20, 175, 220, 420], 180, 360, fill=(52, 88, 120))))
    esc, clara = "2F4B3C", "EEF3EE"
    def tit(x): return p(t(x.upper(), b=1, tam=11, cor=esc), antes=10, depois=3, linha=1, borda=f'<w:bottom w:val="single" w:sz="8" w:space="1" w:color="{esc}"/>')
    esquerda = p(naLinha("retrato", 92, 115, "Retrato"), jc="center", depois=8) + p(t("CONTATO", b=1, cor="FFFFFF", tam=10), depois=3) + "".join(p(t(chr(0xf000 + a), fonte="Wingdings", cor="FFFFFF") + t("  " + x, cor="FFFFFF", tam=9), depois=2, linha=1) for a, x in ((0x28, "(31) 00000-0000"), (0x2a, "bia@exemplo.org"))) + p(t("CURSOS", b=1, cor="FFFFFF", tam=10), antes=10, depois=3) + "".join(p(t(x, cor="FFFFFF", tam=9), lista=(1, 0), esq=10, primeira=-10, depois=1, linha=1) for x in ("Primeiros socorros, 40 h", "Planilhas, 60 h", "Atendimento ao público, 20 h"))
    direita = p(t("Bia Nunes Castro", b=1, tam=22, cor=esc), depois=0, linha=1) + p(t("Auxiliar administrativa", tam=12, cor="595959"), depois=6) + p("Oito anos de experiência em secretaria de escola e recepção de clínica. Gosto de organizar arquivo, atender gente e deixar a conta fechada no fim do dia.", jc="both", depois=4, linha=1.08)
    direita += tit("Experiência")
    for cargo, onde, quando, faz in (("Secretária escolar", "Colégio Vale Verde, Belo Horizonte", "2021 a 2026", ["Matrícula de 420 alunos por ano, com a documentação conferida.", "Folha de ponto de 32 funcionários."]), ("Recepcionista", "Clínica Santa Clara, Contagem", "2018 a 2021", ["Agenda de seis médicos e controle do caixa.", "Atendimento por telefone e no balcão."])):
        direita += p(t(cargo, b=1) + t("\t" + quando, cor="595959"), abas=[("right", 345)], depois=0, linha=1, junto=1) + p(t(onde, i=1), depois=2, linha=1) + "".join(p(x, lista=(1, 0), depois=1, linha=1.05) for x in faz)
    direita += tit("Estudos") + p(t("Técnico em administração", b=1) + t("\t2017", cor="595959"), abas=[("right", 345)], depois=0, linha=1) + p("Escola Técnica do Horto, Belo Horizonte", depois=6) + tit("Línguas")
    direita += tabela([120, 220], *[linha(casa(a, 120), casa(p(t("■" * n, cor=esc) + t("■" * (5 - n), cor="C9D5CC"), depois=0), 220)) for a, n in (("Português", 5), ("Espanhol", 3), ("Inglês", 2))], b=bordas("nil"), estilo="Tabelanormal") + p("", depois=0)
    c = tabela([153, 358], linha(casa(esquerda, 153, fundo=esc, mar={"top": 10, "left": 10, "right": 10}), casa(direita, 358, mar={"top": 10, "left": 14, "right": 6}), alta=720), estilo="Tabelanormal", fixa=1) + p("", depois=0, marca="<w:rPr><w:sz w:val=\"2\"/></w:rPr>")
    gravar("curriculo", c + secao(m=(42.5, 42.5, 42.5, 42.5)), folha=estilos(tam=10), figuras={"retrato": retrato}, numeracao=numeros(nivel(0, "bullet", "\uf0a7", 14, 14, rp='<w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings" w:hint="default"/><w:color w:val="7FA08C"/>')))

@word
def contrato():
    g = random.Random(3)
    lista = nivel(0, "ordinal", "Cláusula %1", 0, 0, jc="left", rp="<w:b/>", suf="space") + nivel(1, "decimal", "%1.%2.", 28.35, 28.35) + nivel(2, "lowerLetter", "%3)", 56.7, 21.3)
    c = p(t("CONTRATO DE PRESTAÇÃO DE SERVIÇOS", b=1, tam=13), jc="center", depois=18)
    c += p("**CONTRATANTE:** Rui Campos Leal, brasileiro, casado, comerciante, inscrito no CPF sob o nº 000.000.000-00, morador da Rua das Flores, 12, em Campinas, SP.", jc="both") + p("**CONTRATADA:** Joana Dias Melo, brasileira, solteira, jardineira, inscrita no CPF sob o nº 111.111.111-11, moradora da Rua do Campo, 88, em Valinhos, SP.", jc="both") + p("As partes combinam o que segue:", jc="both", depois=12)
    temas = [("Do serviço", ["A CONTRATADA cuidará do jardim da casa do CONTRATANTE, no endereço acima, com:", ["poda das árvores e dos arbustos, duas vezes por ano;", "corte da grama a cada quinze dias, de outubro a março, e uma vez por mês no resto do ano; e", "adubação e controle de pragas, com produtos liberados para jardim de casa."], "As ferramentas são da CONTRATADA. A terra, as mudas e o adubo são pagos pelo CONTRATANTE, com nota."]), ("Do prazo", ["O contrato vale por doze meses, de 1º de abril de 2026 a 31 de março de 2027, e pode ser renovado por escrito."]), ("Do preço", ["O CONTRATANTE pagará R$ 480,00 (quatrocentos e oitenta reais) por mês, até o dia 10, por transferência.", "O atraso gera multa de 2% e juros de 1% ao mês.", texto(g, 46)]), ("Das faltas", ["Se chover no dia marcado, o serviço passa para o dia útil seguinte.", texto(g, 60), texto(g, 38)]), ("Do fim do contrato", ["Qualquer das partes pode encerrar o contrato, avisando com trinta dias de antecedência.", texto(g, 52)]), ("Do foro", ["As partes escolhem o foro de Campinas, SP."])]
    for tit, itens in temas:
        c += p(t(" – " + tit, b=1), lista=(1, 0), junto=1, antes=6, depois=4)
        for x in itens: c += "".join(p(y, lista=(1, 2), jc="both", depois=3) for y in x) if isinstance(x, list) else p(x, lista=(1, 1), jc="both", depois=5)
    c += p("E, por estarem de acordo, assinam duas vias iguais, com duas testemunhas.", jc="both", antes=10) + p("Campinas, ____ de ______________ de 2026.", antes=10, depois=30, junto=1)
    a = lambda x, y: p("_" * 32, jc="center", depois=0) + p(f"**{x}**", jc="center", depois=0) + p(y, jc="center", depois=20)
    c += tabela([232, 232], linha(casa(a("Rui Campos Leal", "Contratante"), 232), casa(a("Joana Dias Melo", "Contratada"), 232), inteira=1), linha(casa(a("Testemunha", "CPF:"), 232), casa(a("Testemunha", "CPF:"), 232), inteira=1), estilo="Tabelanormal", jc="center") + p("", depois=0)
    pe = p(t("Contrato de prestação de serviços\t\tPágina ", tam=9) + campo("PAGE", "1", tam=9) + t(" de ", tam=9) + campo("NUMPAGES", "9", tam=9), "Rodap", borda='<w:top w:val="single" w:sz="4" w:space="4" w:color="808080"/>', abas=[("center", 226.8), ("right", 453.5)])
    gravar("contrato", c + secao(m=(70.9, 70.9, 70.9, 70.9), refs='<w:footerReference w:type="default" r:id="rfooter1"/>'), folha=estilos(tam=11, depois=6, entre=1.15), numeracao=numeros(lista), partes={"footer1": (pe, [])})

@word
def trabalho():
    g = random.Random(5); T = "Times New Roman"; mapa = foto(700, 420, 4)
    f = estilos(T, 12, depois=0, entre=1.5, jc="both", titulos=False, extra=st("Ttulo1", "heading 1", '<w:keepNext/><w:numPr><w:numId w:val="1"/></w:numPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="left"/><w:outlineLvl w:val="0"/>', '<w:b/><w:caps/>') + st("Ttulo2", "heading 2", '<w:keepNext/><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="left"/><w:outlineLvl w:val="1"/>', '<w:b/>') + st("Sumrio1", "toc 1", '<w:tabs><w:tab w:val="left" w:pos="440"/><w:tab w:val="right" w:leader="dot" w:pos="9061"/></w:tabs><w:spacing w:line="360" w:lineRule="auto"/><w:jc w:val="left"/>', "<w:b/>") + st("Sumrio2", "toc 2", '<w:tabs><w:tab w:val="left" w:pos="660"/><w:tab w:val="right" w:leader="dot" w:pos="9061"/></w:tabs><w:jc w:val="left"/>') + st("Citao", "Quote", '<w:spacing w:before="120" w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="2268"/>', '<w:sz w:val="20"/>'))
    centro = lambda x, **k: p(x, jc="center", **k)
    c = centro("**COLÉGIO ESTADUAL DOM PEDRO**") + centro("ANA LÍVIA ROCHA", antes=60) + centro("**A FEIRA DA PRAÇA E QUEM VIVE DELA**", antes=150) + centro("Londrina", antes=280) + centro("2026", sec=secao(m=(85.05, 56.7, 56.7, 85.05)))
    c += p("Trabalho apresentado à disciplina de Geografia do 3º ano do ensino médio, como parte da nota do segundo bimestre.", antes=200, esq=226.8, linha=1) + p("Professor: Caio Vidal Moura", esq=226.8, antes=12) + p(t("AGRADECIMENTOS", b=1), jc="center", quebra=1, depois=18) + p("Aos feirantes da praça, que pararam o trabalho para conversar, e à minha avó, que me levou lá pela primeira vez.", primeira=35.4)
    caps = [("Introdução", []), ("Como a feira começou", ["As primeiras barracas", "A mudança para a praça"]), ("Quem vende e quem compra", ["Os feirantes", "Os fregueses", "O que mudou com o mercado"]), ("A conta da feira", []), ("Conclusão", []), ("Referências", [])]
    ind, k = "", 0
    for i, (tit, subs) in enumerate(caps, 1):
        ind += p(f'<w:hyperlink w:anchor="_Toc{100 + k}">' + t(f"{i}\t{tit.upper()}\t") + campo(f"PAGEREF _Toc{100 + k} \\h", str(3 + i)) + "</w:hyperlink>", "Sumrio1"); k += 1
        for j, x in enumerate(subs, 1): ind += p(f'<w:hyperlink w:anchor="_Toc{100 + k}">' + t(f"{i}.{j}\t{x}\t") + campo(f"PAGEREF _Toc{100 + k} \\h", str(3 + i)) + "</w:hyperlink>", "Sumrio2"); k += 1
    c += p(t("SUMÁRIO", b=1), jc="center", quebra=1, depois=18) + f'<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p>' + ind + '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    c += p("", sec=secao(m=(85.05, 56.7, 56.7, 85.05), refs='<w:headerReference w:type="default" r:id="rheader1"/>', num='<w:pgNumType w:fmt="lowerRoman" w:start="2"/>'))
    notas, k = [], 0
    def titulo(x, e): nonlocal k; s = p(f'<w:bookmarkStart w:id="{k}" w:name="_Toc{100 + k}"/>' + t(x) + f'<w:bookmarkEnd w:id="{k}"/>', e); k += 1; return s
    def nota(x): notas.append(x); return f'<w:r><w:rPr><w:rStyle w:val="Refdenotaderodap"/></w:rPr><w:footnoteReference w:id="{len(notas)}"/></w:r>'
    par = lambda x: p(x, primeira=35.4)
    for i, (tit, subs) in enumerate(caps, 1):
        c += titulo(tit, "Ttulo1")
        if tit == "Referências":
            for r in ("MOURA, Caio Vidal. ~~Praças do norte do Paraná~~. Londrina: Editora do Largo, 2019.", "NUNES, Bia Castro; LEAL, Rui Campos. As feiras de rua e o preço da verdura. ~~Revista da Cidade~~, Maringá, v. 4, n. 2, p. 31-48, 2022.", "PRADO, Helena. ~~Comer na rua~~: barracas, pastéis e caldo de cana. 2. ed. Curitiba: Serra, 2021."): c += p(r, jc="left", linha=1, depois=12)
            continue
        for _ in range(2): c += par(texto(g, 70))
        c += par(t(texto(g, 30)[:-1]) + nota(texto(g, 14 + i * 3)) + t(". " + texto(g, 40)))
        if i == 2: c += p("A barraca é da família desde o tempo do meu avô. No começo eram só ovos e couve, num caixote. Hoje são três lonas e a gente chega às quatro da manhã.", "Citao") + par(texto(g, 55))
        if i == 3: c += p(naLinha("mapa", 330, 198, "Morros e o sol sobre o campo"), jc="center", junto=1, linha=1, antes=6) + p(t("Figura 1 – A vista da praça", b=1, tam=10), jc="center", junto=1, linha=1) + p(t("Fonte: a autora (2026).", tam=10), jc="center", depois=12, linha=1)
        for x in subs: c += titulo(x, "Ttulo2") + par(texto(g, 90)) + par(t(texto(g, 24)[:-1]) + nota(texto(g, 30)) + t(". " + texto(g, 60)))
        if i == 4:
            c += p("", sec=secao(m=(85.05, 56.7, 56.7, 85.05), refs='<w:headerReference w:type="default" r:id="rheader1"/>', num='<w:pgNumType w:fmt="decimal" w:start="5"/>'))
            cab = ["Barraca", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Total"]; L = [130] + [78] * 7
            c += p(t("Tabela 1 – O que cada barraca vendeu, em reais", b=1, tam=10), jc="center", linha=1, depois=4, junto=1)
            ls = [linha(*[casa(p(t(x, b=1, tam=10), jc="center", linha=1), l) for x, l in zip(cab, L)], cabeca=1)]
            for b in ("Verduras da Neusa", "Pastel do Beto", "Queijos da Serra", "Flores da Lia", "Caldo de cana"):
                v = [g.randint(900, 4200) for _ in range(6)]; ls.append(linha(*[casa(p(t(x, tam=10), jc="left" if q == 0 else "right", linha=1), l) for q, (x, l) in enumerate(zip([b] + [f"{y:,}".replace(",", ".") for y in v + [sum(v)]], L))]))
            c += tabela(L, *ls, jc="center", b=bordas("nil", lados=("left", "right", "insideV")) + bordas(sz=8, lados=("top", "bottom")) + bordas(sz=4, lados=("insideH",))) + p(t("Fonte: a autora, com os cadernos dos feirantes (2026).", tam=10), jc="center", linha=1)
            c += p("", sec=secao(841.9, 595.3, (85.05, 56.7, 56.7, 85.05), refs='<w:headerReference w:type="default" r:id="rheader1"/>'))
    gravar("trabalho", c + secao(m=(85.05, 56.7, 56.7, 85.05), refs='<w:headerReference w:type="default" r:id="rheader1"/>'), folha=f, notas=notas, figuras={"mapa": mapa}, numeracao=numeros(nivel(0, "decimal", "%1", 21.6, 21.6, estilo="Ttulo1") + nivel(1, "decimal", "%1.%2", 28.8, 28.8, estilo="Ttulo2")), partes={"header1": (p(campo("PAGE", "1", tam=10), "Cabealho", jc="right"), [])})

@word
def ata():
    c = p(t("ATA DA ASSEMBLEIA GERAL DO CONDOMÍNIO RESIDENCIAL DAS ACÁCIAS", b=1), jc="center", depois=14)
    c += p("Aos quatorze dias do mês de março de dois mil e vinte e seis, às dezenove horas e trinta minutos, em segunda chamada, reuniram-se no salão de festas os moradores do Condomínio Residencial das Acácias, na Avenida dos Ipês, 900, em Goiânia, Goiás, para tratar da seguinte pauta: **1)** contas de 2025; **2)** conserto da bomba d’água; **3)** eleição do síndico; e **4)** assuntos gerais. Presentes vinte e três apartamentos, como mostra a lista de presença em anexo. Assumiu a mesa o Sr. **Otávio Reis Lima**, que convidou a Sra. **Clara Nunes Prado** para secretária. **Item 1.** A administradora leu o balanço de 2025, com receita de R$ 312.480,00 e despesa de R$ 298.115,40, e a sobra de R$ 14.364,60 foi para o fundo de reserva. Depois das perguntas do apartamento 402 sobre a conta de luz, as contas foram aprovadas por todos. **Item 2.** O zelador explicou que a bomba parou três vezes em fevereiro. Foram lidos três orçamentos, e venceu o da Hidráulica Cerrado, de R$ 6.900,00, em três parcelas, por dezenove votos a quatro. **Item 3.** Candidataram-se o Sr. Otávio e a Sra. Helena Castro. Por quinze votos a oito, foi eleita síndica, por dois anos, a Sra. **Helena Castro**, que agradeceu e pediu ajuda para refazer as regras da garagem. **Item 4.** O apartamento 101 pediu que o portão da rua feche mais devagar, e o 305, que as crianças possam usar a quadra até as vinte e uma horas; os dois pedidos ficaram para a próxima reunião. Nada mais havendo a tratar, o presidente encerrou a assembleia às vinte e uma horas e dez minutos, e eu, Clara Nunes Prado, secretária, escrevi esta ata, que vai assinada por mim e pelo presidente.", jc="both", linha=2, depois=24)
    for n, q in (("Otávio Reis Lima", "Presidente"), ("Clara Nunes Prado", "Secretária")): c += p(t("\t", u="single"), abas=[("left", 250)], depois=0, junto=1) + p(f"{n}, {q}", depois=24)
    gravar("ata", c + secao(num='<w:lnNumType w:countBy="1"/>' if 0 else ""), folha=estilos("Times New Roman", 12, depois=0, entre=1))

@word
def folheto():
    g = random.Random(8); verde = "2E7D4F"
    tit = lambda x: p(t(x, b=1, tam=14, cor=verde), depois=3, antes=6, junto=1, linha=1)
    corpo = lambda n: p(texto(g, n), jc="both", depois=6, linha=1.05)
    c = p(t("Semana da Horta", b=1, tam=30, cor="FFFFFF"), jc="center", fundo=verde, antes=0, depois=0, linha=1) + p(t("De 5 a 11 de outubro, na Praça das Mangueiras, em Belém", tam=13, cor="FFFFFF"), jc="center", fundo=verde, depois=10, sec=secao(841.9, 595.3, (34, 34, 34, 34)))
    c += p(t("P", tam=52, b=1, cor=verde), linha=39, regra="exact", mais='<w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>') + p("ouca terra e muita vontade: é o que basta para plantar em casa. Durante a semana, quem já planta ensina quem quer começar, com mudas de graça para levar.", jc="both", depois=6)
    c += tit("O que levar") + "".join(p(x, lista=(1, 0), depois=2) for x in ("Um vaso ou uma caixa de leite vazia", "Luvas, se tiver", "Garrafa com água")) + corpo(45)
    c += p(fotoSolta("campo", 110, 74, ("column", 0), ("paragraph", 4)) + t(texto(g, 60)), jc="both", depois=6) + tit("Oficinas") + corpo(40)
    c += tabela([80, 145], linha(casa("**Dia**", 80, fundo="DCEBDF"), casa("**Oficina**", 145, fundo="DCEBDF")), *[linha(casa(a, 80), casa(b, 145)) for a, b in (("Segunda", "Terra e adubo"), ("Terça", "Mudas"), ("Quarta", "Pragas sem veneno"), ("Quinta", "Horta na escola"))]) + p("", depois=4)
    c += p(forma(225, 78, ("column", 0), ("paragraph", 6), p(t("Inscrição de graça", b=1, tam=12, cor=verde), jc="center", depois=2) + p(t("Na Biblioteca do Bairro, das 9h às 17h. Vagas: 30 por oficina.", tam=10), jc="center", depois=0), forma="roundRect", cor="F6EFD2", risco=verde, volta=EMBAIXO, ancora="ctr") + t(texto(g, 34)), jc="both", depois=6)
    c += tit("Receita: molho de manjericão") + corpo(52) + p(fotoSolta("campo2", 90, 90, ("column", "right"), ("paragraph", 2)) + t(texto(g, 66)), jc="both", depois=6) + tit("Quem faz") + corpo(48)
    c += p(t("Papel usado não vai para o lixo: passe adiante.", i=1, tam=9), jc="center", depois=0)
    gravar("folheto", c + secao(841.9, 595.3, (34, 34, 34, 34), tipo="continuous", colunas=3, vao=24, sep=1), folha=estilos(tam=11, depois=6), figuras={"campo": foto(440, 296, 2), "campo2": foto(300, 300, 9)}, numeracao=numeros(BOLINHAS()))

@word
def formulario():
    cinza = "E7E6E6"; L = [120, 130, 90, 141]
    def caixa(marcada=0): return f'<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="{marcada}"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/><w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr><w:sdtContent>{t("☒" if marcada else "☐", fonte="MS Gothic")}</w:sdtContent></w:sdt>'
    velha = lambda m: f'<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="Sel"/><w:enabled/><w:checkBox><w:sizeAuto/><w:default w:val="{m}"/></w:checkBox></w:ffData></w:fldChar></w:r><w:r><w:instrText xml:space="preserve"> FORMCHECKBOX </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
    q = lambda x, l, j=1, **k: casa(p(t(x, tam=8, cor="595959"), depois=0, linha=1) + p(k.pop("v", ""), depois=0, linha=1), l, junta=j, **k)
    c = p(t("FICHA DE INSCRIÇÃO", b=1, tam=15), jc="center", depois=0) + p("Colônia de férias de janeiro, Florianópolis", jc="center", depois=10)
    c += tabela(L, linha(casa("**1. Dados da criança**", 481, junta=4, fundo=cinza)), linha(q("Nome inteiro", 340, 3, v="Téo Castro Vidal"), q("Nascimento", 141, v="12/08/2017")), linha(q("Rua e número", 250, 2), q("Bairro", 90), q("Cidade", 141), alta=30), linha(casa(p("**Saúde**", jc="center", depois=0), 120, desce="comeca", valign="center"), casa(p(caixa(1) + t(" Tem alergia. Qual? ") + t("\t", u="single"), abas=[("right", 345)], depois=0), 361, junta=3)), linha(casa("", 120, desce="segue"), casa(p(caixa() + t(" Toma remédio todo dia"), depois=0), 361, junta=3)), linha(casa("", 120, desce="segue"), casa(p(velha(1) + t(" Sabe nadar   ") + velha(0) + t(" Ainda não sabe"), depois=0), 361, junta=3)), b=bordas(sz=6))
    c += p("", depois=4) + tabela([24, 152, 61, 61, 61, 61, 61], linha(casa(p("**Semana**", jc="center", depois=0), 24, desce="comeca", virado="btLr", fundo=cinza, valign="center"), casa("**Atividade**", 152, fundo=cinza), *[casa(p(f"**{d}**", jc="center", depois=0), 61, fundo=cinza) for d in ("Seg", "Ter", "Qua", "Qui", "Sex")]), *[linha(casa("", 24, desce="segue", virado="btLr"), casa(a, 152), *[casa(p("X" if x in dias else "", jc="center", depois=0), 61, valign="center") for x in range(5)], alta=20) for a, dias in (("Natação", (0, 2)), ("Pintura", (1, 3)), ("Futebol", (2, 4)), ("Teatro", ()))], b=bordas(sz=6))
    c += p("", depois=4) + p(t("Autorizo minha filha ou meu filho a participar dos passeios.", versalete=1)) + p(t("Nome do responsável: ") + t("\t", u="single"), abas=[("left", 480)], depois=8) + p(t("Assinatura: ") + t("\t", u="single") + t("  Data: ____/____/______"), abas=[("left", 330)], depois=8)
    c += p(t("Uso da secretaria. ", b=1) + t("Recebido por ") + t(" " * 40, u="single") + t(" em ") + t(" " * 18, u="single") + t("."), fundo="F2F2F2", borda=bordas(sz=4, lados=("top", "left", "bottom", "right")).replace('w:space="0"', 'w:space="4"'))
    gravar("formulario", c + secao(m=(56.7, 56.7, 56.7, 56.7)), folha=estilos(tam=11, depois=6))

# As fórmulas, do jeito que o Word guarda
mr = lambda x, reta=0: f'<m:r>{"<m:rPr><m:sty m:val=" + chr(34) + "p" + chr(34) + "/></m:rPr>" if reta else ""}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">{escape(x)}</m:t></m:r>'
frac = lambda a, b: f"<m:f><m:num>{a}</m:num><m:den>{b}</m:den></m:f>"
elev = lambda a, b: f"<m:sSup><m:e>{a}</m:e><m:sup>{b}</m:sup></m:sSup>"
desc = lambda a, b: f"<m:sSub><m:e>{a}</m:e><m:sub>{b}</m:sub></m:sSub>"
raiz = lambda a: f'<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>{a}</m:e></m:rad>'
par_ = lambda a, x="(", y=")": f'<m:d><m:dPr><m:begChr m:val="{x}"/><m:endChr m:val="{y}"/></m:dPr><m:e>{a}</m:e></m:d>'
nary = lambda s, a, b, e: f'<m:nary><m:naryPr><m:chr m:val="{s}"/><m:limLoc m:val="undOvr"/></m:naryPr><m:sub>{a}</m:sub><m:sup>{b}</m:sup><m:e>{e}</m:e></m:nary>'
conta = lambda x: f"<m:oMath>{x}</m:oMath>"
solo = lambda x: f"<w:p><m:oMathPara><m:oMath>{x}</m:oMath></m:oMathPara></w:p>"

@word
def prova():
    g = random.Random(11); bask = mr("x=") + frac(mr("-b±") + raiz(elev(mr("b"), mr("2")) + mr("-4ac")), mr("2a"))
    cab = tabela([350, 131], linha(casa(p("**Colégio Vale Verde**", depois=0) + p("Aluno(a): ______________________________________", antes=6, depois=2), 350), casa(p("**Nota**", jc="center", depois=0), 131)), b=bordas(sz=8)) + p("", depois=2)
    c = p(t("Prova de Matemática e Física, 1º ano", b=1, tam=14), jc="center", depois=8)
    q = lambda x: p(x, lista=(1, 0), jc="both", depois=4, antes=6, junto=1)
    op = lambda *xs: "".join(p(x if x.startswith("<") else x, lista=(2 + op.n, 1), depois=1) for x in xs)
    op.n = 0
    c += q(t("As raízes da equação ") + conta(elev(mr("x"), mr("2")) + mr("-5x+6=0")) + t(" são dadas por:")) + solo(bask) + t("") .replace(t(""), "")
    c += op("2 e 3", "1 e 6", "−2 e −3", "não há raiz real")
    c += q(t("Um carro sai do repouso com aceleração de 2 m/s") + t("2", alto="superscript") + t(". A distância depois de 5 s, por ") + conta(mr("d=") + frac(mr("a") + elev(mr("t"), mr("2")), mr("2"))) + t(", é de:")) + op("10 m", "25 m", "50 m", "100 m")
    c += q(t("Calcule a soma:")) + solo(nary("∑", mr("k=1"), mr("n"), mr("k")) + mr("=") + frac(mr("n") + par_(mr("n+1")), mr("2"))) + p("Mostre a conta para n = 100.", esq=18, depois=30)
    c += q(t("O gás H") + t("2", alto="subscript") + t("O(g) ocupa o volume ") + conta(mr("V=") + frac(mr("nRT"), mr("p"))) + t(". Se a temperatura dobra e a pressão fica igual, o volume:")) + op("dobra", "cai pela metade", "fica igual", "quadruplica")
    c += q(t("Ache o determinante e a área:")) + solo(mr("det") + mr(" A=") + f'<m:d><m:dPr><m:begChr m:val="|"/><m:endChr m:val="|"/></m:dPr><m:e><m:m><m:mr><m:e>{mr("a")}</m:e><m:e>{mr("b")}</m:e></m:mr><m:mr><m:e>{mr("c")}</m:e><m:e>{mr("d")}</m:e></m:mr></m:m></m:e></m:d>' + mr("=ad-bc")) + solo(f'<m:nary><m:naryPr><m:chr m:val="∫"/></m:naryPr><m:sub>{mr("0")}</m:sub><m:sup>{mr("1")}</m:sup><m:e>{elev(mr("x"), mr("2"))}{mr("dx=")}{frac(mr("1"), mr("3"))}</m:e></m:nary>')
    c += p(naLinha("morro", 190, 120, "Um morro"), jc="center", junto=1, antes=6, depois=2) + p(t("Figura da questão 6", tam=9, i=1), jc="center", depois=4) + q("Na figura, o sol faz com o chão um ângulo de 30º. Se a sombra do morro mede 600 m, a altura dele é de cerca de:") + op("200 m", "346 m", "520 m", "600 m")
    c += q("Explique, com as suas palavras, por que a água da panela de barro fica mais fria.") + "".join(p(t("\t", u="single"), abas=[("right", 225)], depois=4) for _ in range(6))
    listas = nivel(0, "decimal", "%1.", 18, 18, rp="<w:b/>") + nivel(1, "lowerLetter", "%2)", 36, 18)
    # Cada questão recomeça as letras porque o nível de cima andou.
    gravar("prova", c.replace('<w:numId w:val="2"/>', '<w:numId w:val="1"/>') .replace("<w:body>", "") + secao(m=(113.4, 42.5, 42.5, 42.5), colunas=2, vao=28, sep=1, refs='<w:headerReference w:type="default" r:id="rheader1"/>', cab=28), folha=estilos("Cambria", 11, depois=4, entre=1), figuras={"morro": foto(420, 265, 6)}, numeracao=numeros(listas), partes={"header1": (cab, [])})

@word
def do_google_docs():
    """O Google Docs escreve tudo em cada parágrafo, sem tema, e guarda as listas do jeito dele."""
    g = random.Random(13)
    rt = lambda x, extra="": f'<w:r><w:rPr>{extra}<w:rtl w:val="0"/></w:rPr><w:t xml:space="preserve">{escape(x)}</w:t></w:r>'
    pg = lambda dentro, ppr="": f"<w:p><w:pPr>{ppr}<w:rPr/></w:pPr>{dentro}</w:p>"
    f = CAB + f'<w:styles {ESPACOS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:cs="Arial" w:eastAsia="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' + st("Normal", "normal", base=None, padrao=1) + st("TableNormal", "Table Normal", base=None, tipo="table", padrao=1) + st("Title", "Title", '<w:keepNext w:val="1"/><w:keepLines w:val="1"/><w:spacing w:after="60" w:lineRule="auto"/>', '<w:sz w:val="52"/><w:szCs w:val="52"/>') + st("Heading1", "heading 1", '<w:keepNext w:val="1"/><w:keepLines w:val="1"/><w:spacing w:after="120" w:before="400" w:lineRule="auto"/>', '<w:sz w:val="40"/><w:szCs w:val="40"/>') + st("Heading2", "heading 2", '<w:keepNext w:val="1"/><w:keepLines w:val="1"/><w:spacing w:after="120" w:before="360" w:lineRule="auto"/>', '<w:sz w:val="32"/><w:szCs w:val="32"/>') + st("Table1", "Table1", base="TableNormal", tipo="table", mais='<w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblStyleColBandSize w:val="1"/><w:tblCellMar><w:top w:w="100.0" w:type="dxa"/><w:left w:w="100.0" w:type="dxa"/><w:bottom w:w="100.0" w:type="dxa"/><w:right w:w="100.0" w:type="dxa"/></w:tblCellMar></w:tblPr>') + "</w:styles>"
    c = pg(rt("Viagem da turma a Paraty"), '<w:pStyle w:val="Title"/>') + pg(rt("De 10 a 13 de julho. ", "<w:b w:val=\"1\"/>") + rt(texto(g, 40))) + pg(rt("O que levar"), '<w:pStyle w:val="Heading1"/>')
    for x in ("Roupa para quatro dias e um agasalho", "Documento com foto", "Protetor solar e repelente", "Remédio de uso diário, com a receita"): c += pg(rt(x), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:ind w:left="720" w:hanging="360"/>')
    c += pg(rt("Dia a dia"), '<w:pStyle w:val="Heading1"/>')
    for i, d in enumerate(("Quinta: a chegada", "Sexta: o centro histórico", "Sábado: o passeio de barco")): c += pg(rt(d), '<w:pStyle w:val="Heading2"/>') + pg(rt(texto(g, 60))) + pg(rt("")) + pg(rt(texto(g, 45)))
    cel = lambda x, l, f=None: f'<w:tc><w:tcPr><w:tcW w:w="{l}" w:type="dxa"/>{f"<w:shd w:fill={chr(34)}{f}{chr(34)} w:val={chr(34)}clear{chr(34)}/>" if f else ""}<w:tcMar><w:top w:w="100.0" w:type="dxa"/><w:left w:w="100.0" w:type="dxa"/><w:bottom w:w="100.0" w:type="dxa"/><w:right w:w="100.0" w:type="dxa"/></w:tcMar><w:vAlign w:val="top"/></w:tcPr>{pg(rt(x), "<w:keepNext w:val=" + chr(34) + "0" + chr(34) + "/><w:widowControl w:val=" + chr(34) + "0" + chr(34) + "/><w:spacing w:line=" + chr(34) + "240" + chr(34) + " w:lineRule=" + chr(34) + "auto" + chr(34) + "/>")}</w:tc>'
    L = [4500, 2263, 2263]
    c += pg(rt("Quanto custa"), '<w:pStyle w:val="Heading1"/>') + f'<w:tbl><w:tblPr><w:tblStyle w:val="Table1"/><w:tblW w:w="9026.0" w:type="dxa"/><w:jc w:val="left"/><w:tblBorders>{bordas(sz=8, cor="000000")}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblLook w:val="0600"/></w:tblPr><w:tblGrid>{"".join(f"<w:gridCol w:w={chr(34)}{x}{chr(34)}/>" for x in L)}</w:tblGrid>' + "".join("<w:tr>" + "".join(cel(x, l, "efefef" if i == 0 else None) for x, l in zip(ls, L)) + "</w:tr>" for i, ls in enumerate([("O quê", "Por pessoa", "Até quando"), ("Ônibus de ida e volta", "R$ 180,00", "10/05"), ("Pousada com café", "R$ 540,00", "10/06"), ("Passeio de barco", "R$ 95,00", "no dia")])) + "</w:tbl>"
    c += pg("") + pg(rt("Dúvidas com a Clara, na secretaria, ou em ") + '<w:hyperlink r:id="rL1">' + rt("exemplo.org/paraty", '<w:color w:val="1155cc"/><w:u w:val="single"/>') + "</w:hyperlink>" + rt("."))
    gravar("do-google-docs", c + '<w:sectPr><w:pgSz w:h="16834" w:w="11909" w:orient="portrait"/><w:pgMar w:bottom="1440" w:top="1440" w:left="1440" w:right="1440" w:header="720" w:footer="720" w:gutter="0"/><w:pgNumType w:start="1"/></w:sectPr>', folha=f, tema=False, por="Google Docs", de_fora={"rL1": ("hyperlink", "https://exemplo.org/paraty")}, numeracao=numeros(nivel(0, "bullet", "●", 36, 18, rp='<w:u w:val="none"/>') + nivel(1, "bullet", "○", 72, 18)))

@word
def do_libreoffice():
    """Escrito numa página, aberto e gravado pelo LibreOffice."""
    g = random.Random(17); it = "".join(f"<li>{x}</li>" for x in ("Conferir a mangueira do gás", "Deixar a torneira do tanque fechada", "Pôr o lixo na rua às terças e sextas"))
    h = f'<html><head><meta charset="utf-8"><style>@page{{size:A4;margin:2cm}}body{{font-family:"Liberation Serif";font-size:12pt}}h1{{font-family:"Liberation Sans";font-size:18pt}}p{{margin:0 0 .25cm;text-align:justify}}td,th{{border:1px solid #000;padding:.1cm}}</style></head><body><h1>Regras da casa de praia</h1><p>{texto(g, 70)}</p><p>{texto(g, 50)}</p><h2>Antes de sair</h2><ol>{it}</ol><h2>Contas do mês</h2><table width="100%" cellspacing="0"><tr><th>Conta</th><th>Vence</th><th>Valor</th></tr><tr><td>Luz</td><td>10/02</td><td align="right">R$ 210,40</td></tr><tr><td>Água</td><td>15/02</td><td align="right">R$ 98,75</td></tr></table>' + "".join(f"<p>{texto(g, 80)}</p>" for _ in range(6)) + "</body></html>"
    with tempfile.TemporaryDirectory() as d:
        open(d + "/do-libreoffice.html", "w").write(h); subprocess.run(["soffice", "--headless", "--convert-to", "odt:writer8", "--infilter=HTML (StarWriter)", "--outdir", d, d + "/do-libreoffice.html"], check=True, capture_output=True); subprocess.run(["soffice", "--headless", "--convert-to", "docx:MS Word 2007 XML", "--outdir", d, d + "/do-libreoffice.odt"], check=True, capture_output=True); limpo(d + "/do-libreoffice.docx", "do-libreoffice.docx")
def limpo(de, para):
    """O mesmo arquivo, sem a hora e sem o nome de quem fez."""
    with zipfile.ZipFile(de) as a, zipfile.ZipFile(os.path.join(SAIDA, para), "w", zipfile.ZIP_DEFLATED) as b:
        for n in a.namelist():
            dados = a.read(n)
            if n == "docProps/core.xml": dados = re.sub(rb"(<dcterms:\w+[^>]*>)[^<]*", rb"\g<1>2026-01-01T00:00:00Z", dados)
            i = zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; b.writestr(i, dados)

@word
def cardapio():
    """Caixas de texto, marca d'água no cabeçalho, moldura na página e fundo colorido."""
    c = p(forma(300, 70, ("margin", "center"), ("paragraph", 0), p(t("Cantina da Praça", b=1, tam=26, cor="7A2E1D"), jc="center", depois=0), forma="flowChartTerminator", cor="FBE9D0", risco="7A2E1D", volta=EMBAIXO, ancora="ctr", grossa=2)) + p(t("Almoço de segunda a sábado, em Salvador", i=1), jc="center", depois=14)
    for tit, ps in (("Entradas", (("Caldo de feijão", "12,00"), ("Bolinho de aipim", "18,00"))), ("Pratos", (("Moqueca de peixe, com arroz e pirão", "46,00"), ("Frango ensopado com quiabo", "34,00"), ("Bobó de abóbora", "31,00"))), ("Doces", (("Cocada de forno", "14,00"), ("Pudim", "12,00")))):
        c += p(t(tit, b=1, tam=15, cor="7A2E1D", versalete=1), antes=12, depois=4, junto=1) + "".join(p(t(a) + t("\t" + v), abas=[("decimal", 440, "dot")], depois=3) for a, v in ps)
    c += p(forma(150, 90, ("margin", "right"), ("margin", "bottom"), p(t("Peça para levar", b=1), jc="center", depois=2) + p("(71) 0000-0000", jc="center", depois=0), cor="FFF2CC", risco="BF9000", forma="wedgeRoundRectCallout", ancora="ctr") + forma(90, 12, ("margin", 0), ("paragraph", 20), forma="rightArrow", cor="7A2E1D", ordem=5) + t("O cardápio muda todo dia. Pergunte ao garçom."), antes=20)
    marca = f'<w:r><w:pict><v:shape id="WordPictureWatermark1" o:spid="_x0000_s2049" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:400pt;height:100pt;rotation:315;z-index:-251658752;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" fillcolor="silver" stroked="f"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="AMOSTRA"/><w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict></w:r>'
    s = secao(420, 595.3, (56.7, 42.5, 42.5, 42.5), refs='<w:headerReference w:type="default" r:id="rheader1"/>').replace("<w:cols", '<w:pgBorders w:offsetFrom="page">' + bordas("double", 6, "7A2E1D", ("top", "left", "bottom", "right")).replace('w:space="0"', 'w:space="24"') + "</w:pgBorders><w:cols", 1)
    gravar("cardapio", c.replace('w:pos="8800"', 'w:pos="6400"') + s, folha=estilos("Georgia", 11), partes={"header1": (p(marca, "Cabealho"), [])})

@word
def jornal():
    """Caixas de texto na linha e ligadas umas às outras, e as fórmulas de antes do editor de equações, num campo."""
    g = random.Random(31); azul = "1F4E79"; WPS = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
    def wsp(l, a, dentro, cor="EAF1F8"): return f'<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{emu(l)}" cy="{emu(a)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="{cor}"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="{azul}"/></a:solidFill></a:ln></wps:spPr>{dentro}<wps:bodyPr lIns="91440" tIns="45720" rIns="91440" bIns="45720"/></wps:wsp>'
    caixa = lambda l, a, dentro, **k: f'<a:graphic><a:graphicData uri="{WPS}">{wsp(l, a, dentro, **k)}</a:graphicData></a:graphic>'
    cheia = lambda x, id="": f'<wps:txbx{id}><w:txbxContent>{x}</w:txbxContent></wps:txbx>'
    def ligada(dentro, x, ordem): return f'<w:r><w:drawing>{solta(caixa(150, 190, dentro), 150, 190, ("margin", x), ("paragraph", 20), ordem=ordem)}</w:drawing></w:r>'
    eq = lambda x: "".join(f"<w:r>{y}</w:r>" for y in ('<w:fldChar w:fldCharType="begin"/>', f'<w:instrText xml:space="preserve"> EQ {escape(x)} </w:instrText>', '<w:fldChar w:fldCharType="end"/>'))
    c = p(t("Jornal da Rua das Laranjeiras", b=1, tam=24, cor=azul), jc="center", depois=2) + p("Número 7, julho, Aracaju", jc="center", depois=10)
    c += p(t("Aviso: ") + naLinha(None, 230, 52, "", caixa(230, 52, cheia(p(t("Sábado não tem feira.", b=1), depois=0, linha=1) + p("A praça vai estar em obras.", depois=0, linha=1)), cor="FFF2CC")) + t(" e volta no outro."), depois=10)
    conta_ = "".join(p(f"Trecho {i}. " + texto(g, 24), depois=4, linha=1) for i in range(1, 7))
    c += p("A história da feira", "Ttulo1") + p(ligada(cheia(conta_, ' id="1"'), 0, 3) + ligada('<wps:linkedTxbx id="1" seq="1"/>', 166, 4) + ligada('<wps:linkedTxbx id="1" seq="2"/>', 332, 5) + t("O senhor Raimundo conta como tudo começou."), depois=218)
    c += p("A conta do bolo", "Ttulo1") + p(t("Para meia receita, use ") + eq(r"\f(1;2)") + t(" quilo de farinha. O lado da forma é ") + eq(r"\r(900) = 30") + t(" centímetros."))
    c += tabela([200, 281], linha(casa(p(naLinha(None, 150, 40, "", caixa(150, 40, cheia(p("Vende-se bicicleta", depois=0, linha=1))))), 200), casa("Aro 26, com cesta. Falar com a Dona Zilda.", 281)))
    gravar("jornal", c + secao(m=(56.7, 56.7, 56.7, 56.7)), folha=estilos(tam=11, depois=6))

@word
def relatorio():
    """Tabela comprida com o estilo do Word, título que se repete, e o que o leitor não sabe desenhar: gráfico, SmartArt e figura antiga."""
    g = random.Random(19); L = [60, 190, 70, 70, 92]
    chart = f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rC1"/></a:graphicData></a:graphic>'
    c = p("Compras do ano", "Ttulo") + p("Relatório da cozinha comunitária do Recife", depois=10) + p("O que se comprou", "Ttulo1") + p(texto(g, 50), jc="both")
    c += p(naLinha(None, 300, 150, "Gastos por mês", chart), jc="center") + p("A tabela inteira", "Ttulo1") + p(texto(g, 24))
    ls = [linha(*[casa(x, l) for x, l in zip(("Data", "Compra", "Quantos", "Preço", "Total"), L)], cabeca=1)]; soma = 0
    for i in range(78):
        q, v = g.randint(1, 40), g.randint(200, 3000) / 100; soma += q * v; b = lambda x: f"{x:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
        ls.append(linha(casa(f"{i % 28 + 1:02d}/{i // 7 + 1:02d}", L[0]), casa(g.choice(("Arroz, 5 kg", "Feijão carioca, 1 kg", "Óleo de soja", "Macarrão espaguete", "Frango inteiro, resfriado, do mercado da esquina", "Farinha de mandioca", "Tomate", "Cebola")), L[1]), *[casa(p(x, jc="right", depois=0), l) for x, l in zip((str(q), b(v), b(q * v)), L[2:])]))
    ls.append(linha(casa("Soma", sum(L[:4]), junta=4), casa(p(b(soma), jc="right", depois=0), L[4])))
    c += tabela(L, *ls, estilo="Faixas", olhar="04E0") + p("Fotos", "Ttulo1", antes=18) + p(naLinha("velha", 120, 80, "Desenho antigo") + t("  Esta figura veio de um programa antigo."))
    gravar.extra = {"word/charts/chart1.xml": CAB + '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:cat><c:strLit><c:ptCount val="3"/><c:pt idx="0"><c:v>Jan</c:v></c:pt><c:pt idx="1"><c:v>Fev</c:v></c:pt><c:pt idx="2"><c:v>Mar</c:v></c:pt></c:strLit></c:cat><c:val><c:numLit><c:ptCount val="3"/><c:pt idx="0"><c:v>420</c:v></c:pt><c:pt idx="1"><c:v>380</c:v></c:pt><c:pt idx="2"><c:v>510</c:v></c:pt></c:numLit></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>'}
    gravar("relatorio", c + secao(m=(56.7, 56.7, 56.7, 56.7)), de_fora={"rC1": ("chart", "charts/chart1.xml")}, figuras={"velha": emf()}, mais_tipos='<Override PartName="/word/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>')
def emf(l=120, a=80):
    """O menor desenho no formato antigo do Windows: um retângulo e uma elipse."""
    import struct
    I = struct.pack; recs = [I("<IIiiii", 43, 24, 5, 5, l - 5, a - 5), I("<IIiiii", 42, 24, 20, 15, l - 20, a - 15), I("<IIIII", 14, 20, 0, 0, 20)]
    corpo = b"".join(recs); return I("<IIiiiiiiiiIIIIHHIIIiiii", 1, 88, 0, 0, l, a, 0, 0, l * 35, a * 35, 0x464D4520, 0x10000, 88 + len(corpo), len(recs) + 1, 1, 0, 0, 0, 0, 1024, 768, 320, 240) + corpo

@word
def busca_fora():
    """Um arquivo que tenta avisar quem o mandou: figura, modelo e objeto noutro endereço, e um campo que busca uma figura."""
    E_ = "http://espia.exemplo.org/"
    lig = f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="x"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:link="rX1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{emu(80)}" cy="{emu(50)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
    c = p("Convite para a festa junina", "Ttulo1") + p("A festa é no sábado, dia 20 de junho, na quadra do bairro, em Aracaju. Traga um prato.") + p(naLinha(None, 80, 50, "", lig)) + p(campo(f'INCLUDEPICTURE "{E_}campo.png" \\d', "Figura do campo")) + p(f'<w:r><w:pict><v:shape style="width:60pt;height:40pt"><v:imagedata r:id="rX2" o:title=""/></v:shape></w:pict></w:r>')
    c += p(t("Mais em ") + '<w:hyperlink r:id="rX4">' + t("exemplo.org/festa", estilo="Hyperlink") + "</w:hyperlink>" + t("."))
    gravar("busca-fora", c + secao(), de_fora={"rX1": ("image", E_ + "ligada.png"), "rX2": ("image", E_ + "antiga.png"), "rX4": ("hyperlink", "https://exemplo.org/festa")})
    # O modelo mora nos ajustes, e a relação dele também.
    arq = os.path.join(SAIDA, "busca-fora.docx")
    with zipfile.ZipFile(arq) as z: tudo = {n: z.read(n) for n in z.namelist()}
    tudo["word/settings.xml"] = tudo["word/settings.xml"].replace(b"<w:defaultTabStop", b'<w:attachedTemplate r:id="rM1"/><w:defaultTabStop')
    tudo["word/_rels/settings.xml.rels"] = (CAB + f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rM1" Type="{R}/attachedTemplate" Target="{E_}modelo.dotm" TargetMode="External"/></Relationships>').encode()
    with zipfile.ZipFile(arq, "w", zipfile.ZIP_DEFLATED) as z:
        for n, d in tudo.items(): i = zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; z.writestr(i, d)

@word
def letra_que_falta():
    f = CAB + f'<w:fonts {ESPACOS}><w:font w:name="Garamond"><w:panose1 w:val="02020404030301010803"/><w:charset w:val="00"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font><w:font w:name="Montserrat"><w:charset w:val="00"/><w:family w:val="auto"/><w:pitch w:val="variable"/></w:font></w:fonts>'
    g = random.Random(23)
    gravar("letra-que-falta", p(t("Livro de receitas da tia Neusa", fonte="Montserrat", b=1, tam=20), depois=12) + "".join(p(t(texto(g, 70), fonte="Garamond", tam=12), jc="both") for _ in range(5)) + secao(), fontes=f)

@word
def antigo():
    """O .doc, de antes de 2007: feito pelo LibreOffice a partir da ata."""
    with tempfile.TemporaryDirectory() as d:
        ata_ = os.path.join(SAIDA, "ata.docx")
        if not os.path.exists(ata_): FEITOS["ata"]()
        shutil.copy(ata_, d + "/antigo.docx"); subprocess.run(["soffice", "--headless", "--convert-to", "doc:MS Word 97", "--outdir", d, d + "/antigo.docx"], check=True, capture_output=True); shutil.copy(d + "/antigo.doc", os.path.join(SAIDA, "antigo.doc"))

@word
def com_senha():
    """Pede senha para abrir: "vaso"."""
    from msoffcrypto.format.ooxml import OOXMLFile
    ata_ = os.path.join(SAIDA, "ata.docx")
    if not os.path.exists(ata_): FEITOS["ata"]()
    with open(ata_, "rb") as a, open(os.path.join(SAIDA, "com-senha.docx"), "wb") as b: OOXMLFile(a).encrypt("vaso", b)

@word
def pao_da_tia_neusa():
    """A receita da tela aprovada (Ferramentas 17)."""
    tit = lambda x, tam: p(t(x, b=1, tam=tam, fonte="Arial"), antes=0 if tam > 15 else 16, depois=6 if tam < 16 else 14, junto=1)
    c = tit("Pão da tia Neusa", 24) + p("Rende dois pães médios. A massa é mole mesmo, não ponha mais farinha.", depois=10)
    c += tit("Ingredientes", 14) + p("<w:r><w:br/></w:r>".join(t(x) for x in ("1 kg de farinha de trigo", "600 ml de água morna", "10 g de fermento seco", "20 g de sal", "3 colheres de óleo")), depois=10)
    c += tit("Preparo", 14) + p("Misture a farinha com o fermento, junte a água aos poucos e deixe descansar por vinte minutos. Acrescente o sal e o óleo e sove até a massa desgrudar da mão.", depois=10)
    c += p("Cubra com um pano e espere dobrar de tamanho. Divida em dois, modele e deixe crescer de novo na forma.", depois=10) + p("Asse em forno bem quente por uns quarenta minutos, até a casca dourar.", depois=10)
    c += p(t("Para guardar", b=1, tam=14, fonte="Arial"), depois=6, quebra=1) + p("Depois de frio, embrulhe num pano limpo. Dura quatro dias fora da geladeira, e fatiado pode ir para o congelador.", depois=12) + p(naLinha("sitio", 420, 280, "O sítio da tia Neusa"))
    gravar("pao-da-tia-neusa", c + secao(), folha=estilos("Georgia", 13), figuras={"sitio": foto(700, 466, 7)})

@word
def comprido():
    """Duzentas páginas, para medir: não fica no repositório. Só sai quando se pede pelo nome."""
    g = random.Random(29); c, n = "", 0; notas = []
    for i in range(1, 61):
        c += p(f"Capítulo {i}: {texto(g, 5)[:-1]}", "Ttulo1", quebra=i % 5 == 1)
        for j in range(3):
            c += p(texto(g, 6)[:-1], "Ttulo2")
            for _ in range(4): c += p(frase(texto(g, 60)) + t(" ") + t(texto(g, 12), b=1) + t(" " + texto(g, 40)), jc="both")
            if j == 1:
                notas.append(texto(g, 25)); c += p(t(texto(g, 30)[:-1]) + f'<w:r><w:rPr><w:rStyle w:val="Refdenotaderodap"/></w:rPr><w:footnoteReference w:id="{len(notas)}"/></w:r>' + t("."), jc="both") + "".join(p(texto(g, 12), lista=(1, 0)) for _ in range(6))
            if j == 2: c += tabela([150, 150, 150], *[linha(*[casa(texto(g, 5), 150) for _ in range(3)]) for _ in range(10)], estilo="Faixas", olhar="0420") + p("")
        if i % 4 == 0: c += p(naLinha("vista", 300, 200, "A vista"), jc="center")
    gravar("comprido", c + secao(refs='<w:headerReference w:type="default" r:id="rheader1"/><w:footerReference w:type="default" r:id="rfooter1"/>'), notas=notas, numeracao=numeros(BOLINHAS()), figuras={"vista": foto(900, 600, 31)}, partes={"header1": (p(t("Regulamento da associação\t\t") + campo('STYLEREF "heading 1"', "Capítulo"), "Cabealho"), []), "footer1": (p(t("\tPágina ") + campo("PAGE", "1") + t(" de ") + campo("NUMPAGES", "1"), "Rodap"), [])})

quais = sys.argv[2:] or [n for n in FEITOS if n != "comprido"]
for n in quais: FEITOS[n](); print(n)
