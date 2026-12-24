"""Faz a letra do texto reconhecido (src-tauri/caixas/oficina/letra/invisivel.ttf): um só desenho, sem nada para pintar,
que serve a todas as letras. Quem diz que letra é cada uma é o mapa que vai junto no PDF.

Uso: python3 scripts/letra-invisivel.py  (precisa de fonttools). O pronto fica guardado.
"""
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.tables._g_l_y_f import Glyph

SAIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src-tauri", "caixas", "oficina", "letra", "invisivel.ttf")

# Um risco sem grossura, de um canto ao outro: não há o que pintar, e quem mede a letra pelo desenho acha o tamanho certo.
risco = TTGlyphPen(None)
risco.moveTo((0, -220))
risco.lineTo((500, 900))
risco.lineTo((250, 340))
risco.closePath()

f = FontBuilder(1000, isTTF=True)
f.setupGlyphOrder([".notdef", "vazia"])
f.setupGlyf({".notdef": Glyph(), "vazia": risco.glyph()})
f.setupHorizontalMetrics({".notdef": (500, 0), "vazia": (500, 0)})
f.setupHorizontalHeader(ascent=900, descent=-220)
f.setupMaxp()
f.updateHead(created=0, modified=0)
letra = f.font
# Dentro de um PDF, só estas tabelas se leem.
for tabela in list(letra.keys()):
    if tabela not in ("GlyphOrder", "glyf", "head", "hhea", "hmtx", "loca", "maxp"):
        del letra[tabela]
letra.recalcTimestamp = False
letra.save(SAIDA)
