// As folhas de antes do texto: a capa, a folha de rosto, a de aprovação. São poucas linhas, cada uma no seu lugar da
// folha, e cada folha destas continua sendo uma página só no Word.
import type { Caixa } from "../ler/tipos.ts";
import { largura } from "../ler/tipos.ts";
import { segmentar } from "./linhas.ts";
import type { Limites } from "./paragrafos.ts";
import type { FiguraPedida, PaginaSeparada } from "./separar.ts";

/** Com menos linhas que isto, uma página não diz sozinha onde é a margem do texto. */
export const LINHAS_DE_PAGINA = 8;

/** Quais páginas têm pouco texto, ao lado de uma página cheia do mesmo PDF. */
export function comPoucoTexto(paginas: PaginaSeparada[]): boolean[] {
  const quanto = paginas.map((pg) => (pg.ehImagem ? 0 : segmentar(pg.textos.filter((p) => !p.torto)).reduce((s, l) => s + largura(l), 0)));
  const cheia = [...quanto].sort((a, b) => a - b)[Math.round((quanto.length - 1) * 0.75)] ?? 0;
  return quanto.map((q) => q < cheia * 0.4);
}

/** As primeiras páginas, até a primeira cheia de texto. */
export function folhasDeAbertura(poucas: boolean[]): Set<number> {
  const ate = poucas.indexOf(false);
  return new Set(Array.from({ length: Math.max(0, ate) }, (_, i) => i));
}

/** Numa folha de abertura, o logotipo que passa da margem ou fica ao lado do nome se prende ao lugar dele na folha: no meio do texto, ele empurraria tudo. */
export function prenderLogotipos(pg: PaginaSeparada, limites: Limites): void {
  const linhas = segmentar(pg.textos.filter((p) => !p.torto));
  const daFolha = (f: FiguraPedida) => !f.solta && !f.formula;
  const aoLado = (a: Caixa, b: Caixa) => Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 2;
  const fora = pg.figuras.filter((f) => daFolha(f) && (f.x1 < limites.x1 - 3 || f.x2 > limites.x2 + 3 || linhas.some((l) => aoLado(l, f)) || pg.figuras.some((o) => o !== f && daFolha(o) && aoLado(o, f))));
  for (const f of fora) f.solta = "frente";
}
