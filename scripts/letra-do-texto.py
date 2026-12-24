"""Prepara a letra do que a pessoa escreve na página (Archivo, licença OFL): src-tauri/caixas/oficina/letra.

Uso: python3 scripts/letra-do-texto.py <Archivo_400Regular.ttf>  (precisa de fonttools)
O arquivo vem do pacote @expo-google-fonts/archivo, do npm. Os prontos ficam guardados; só rode de novo para trocar a letra.

A tela usa o arquivo e a oficina o põe dentro do PDF. As medidas são lidas pelas duas, para a linha acabar no mesmo lugar.
"""
import json
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

SAIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src-tauri", "caixas", "oficina", "letra")
# O que se copia de um site ou do Word traz espaços de vários tamanhos, que a Archivo não tem: valem o espaço comum.
ESPACOS = [*range(0x2000, 0x200B), 0x205F, 0x3000]
# O hífen que só aparece no fim da linha e outras marcas que não se veem.
SEM_LARGURA = [0xAD, 0x200B, 0x200C, 0x200D, 0x2060]

letra = TTFont(sys.argv[1])
assert letra["head"].unitsPerEm == 1000
for tabela in letra["cmap"].tables:
    if tabela.isUnicode():
        for codigo in ESPACOS:
            tabela.cmap.setdefault(codigo, tabela.cmap[0x20])
        for codigo in SEM_LARGURA:
            tabela.cmap[codigo] = tabela.cmap[0xFEFF]

opcoes = subset.Options()
# Sem juntar "fi" nem aproximar "AV": a conta de onde a linha acaba soma letra por letra.
opcoes.layout_features = []
opcoes.hinting = False
opcoes.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
opcoes.drop_tables += ["GSUB", "GPOS", "GDEF", "STAT", "gasp"]
corte = subset.Subsetter(opcoes)
corte.populate(unicodes=[c for c in letra.getBestCmap() if c >= 0x20])
corte.subset(letra)

# O Windows e o Linux leem o alto e o pé da letra em lugares diferentes do arquivo: aqui os três dizem o mesmo.
alto, pe, outra = letra["hhea"].ascent, letra["hhea"].descent, letra["OS/2"]
outra.sTypoAscender, outra.sTypoDescender, outra.sTypoLineGap = alto, pe, 0
outra.usWinAscent, outra.usWinDescent, letra["hhea"].lineGap = alto, -pe, 0
letra["head"].modified = letra["head"].created
letra.recalcTimestamp = False
letra.save(os.path.join(SAIDA, "archivo.ttf"))

numero = letra.getReverseGlyphMap()
medidas = {
    "alto": alto,
    "pe": pe,
    "maiuscula": outra.sCapHeight,
    "caixa": [letra["head"].xMin, letra["head"].yMin, letra["head"].xMax, letra["head"].yMax],
    # O número de cada letra dentro do arquivo e a largura dela, em milésimos do tamanho.
    "letras": {chr(c): [numero[g], letra["hmtx"][g][0]] for c, g in sorted(letra.getBestCmap().items())},
}
with open(os.path.join(SAIDA, "medidas.json"), "w", encoding="utf-8", newline="\n") as f:
    f.write(json.dumps(medidas, ensure_ascii=True, separators=(",", ":")).replace('"letras":{', '"letras":{\n').replace('],"', '],\n"') + "\n")
