// O TRECHO QUE SE MARCA: a seleção, com as palavras das pontas inteiras e sem o branco em volta, uma parte por página.
import type { Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { copiarPagina } from "../../leitura/texto/copiar.ts";
import { emVolta, faixas, letraNoPonto, type Linha, type TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { regua } from "../../leitura/texto/regua.ts";
import { paragrafoDe, selecaoDe } from "../../leitura/texto/selecao.ts";
import { arredondar, tocam, uniao } from "./quadros.ts";

export interface ParteDoTrecho {
  pagina: number;
  texto: string;
  /** Um por linha. */
  quadros: Quadro[];
}

/** De uma letra até a outra, tirando o branco das pontas e completando a palavra cortada, sem passar da linha dela. */
export function palavrasInteiras(t: TextoDaPagina, de: number, ate: number): [number, number] {
  const texto = t.linhas.map((l) => l.texto).join("");
  while (de < ate && /\s/.test(texto[de]!)) de++;
  while (ate > de && /\s/.test(texto[ate - 1]!)) ate--;
  if (de === ate) return [de, ate];
  const linhaDe = (letra: number) => t.linhas.findLast((l) => l.desvio <= letra)!;
  const inicio = linhaDe(de).desvio;
  const ultima = linhaDe(ate - 1);
  while (de > inicio && /\S/.test(texto[de - 1]!)) de--;
  while (ate < ultima.desvio + ultima.tamanho && /[^\s.,;:!?]/.test(texto[ate]!)) ate++;
  return [de, ate];
}

/**
 * O que a pessoa selecionou, pronto para virar anotação. Uma página sem letra nenhuma no meio não conta. Para saber só
 * onde o trecho começa e acaba, `soAsPontas` não lê as páginas do meio, que podem ser centenas.
 */
export async function trechoSelecionado(leitura: Pick<Leitura, "pdf">, { soAsPontas = false } = {}): Promise<ParteDoTrecho[]> {
  const selecao = selecaoDe(leitura.pdf);
  const s = selecao.atual();
  if (!s) return [];
  const partes: ParteDoTrecho[] = [];
  for (let pagina = s.de.pagina; pagina <= s.ate.pagina; pagina = soAsPontas ? Math.max(pagina + 1, s.ate.pagina) : pagina + 1) {
    const t = await selecao.texto(pagina).catch(() => null);
    if (!t) continue;
    const [de, ate] = palavrasInteiras(t, pagina === s.de.pagina ? s.de.letra : 0, pagina === s.ate.pagina ? s.ate.letra : t.tamanho);
    const quadros = faixas(t, de, ate, regua).map((f) => arredondar(emVolta(f)));
    const texto = copiarPagina(t, de, ate).trim();
    if (texto && quadros.length) partes.push({ pagina, texto, quadros });
  }
  return partes;
}

/** O retângulo reto em volta de uma linha, na medida da página. */
export function caixaDaLinha({ angulo, de, ate, baixo, alto }: Linha): Quadro {
  const [cos, sen] = [Math.cos(angulo), Math.sin(angulo)];
  return emVolta({ x: de * cos - baixo * sen, y: de * sen + baixo * cos, comprimento: ate - de, altura: alto - baixo, angulo: (angulo * 180) / Math.PI });
}

/** O parágrafo em que um trecho está, em volta de todas as linhas dele. Sem texto ali, o próprio trecho. */
export function paragrafoDoTrecho(t: TextoDaPagina | null, quadros: readonly Quadro[]): Quadro {
  const dele: Quadro[] = [];
  let ate = -1;
  for (const l of t?.linhas ?? []) {
    if (l.desvio < ate) continue;
    if (!tocam(quadros, [caixaDaLinha(l)])) continue;
    const paragrafo = paragrafoDe(t!, l);
    ate = paragrafo[1];
    dele.push(...faixas(t!, ...paragrafo, regua).map(emVolta));
  }
  return uniao(dele.length ? dele : quadros);
}

/** O texto que está embaixo de uns quadros: um grifo de outro programa não traz o dele. */
export function textoEmbaixo(t: TextoDaPagina, quadros: readonly Quadro[]): string {
  return quadros
    .flatMap((q) => {
      const l = t.linhas.find((l) => tocam([q], [caixaDaLinha(l)]));
      if (!l) return [];
      // As pontas do quadro na direção da linha, que pode estar deitada.
      const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
      const longe = [q.x1, q.x2].flatMap((x) => [q.y1, q.y2].map((y) => x * cos + y * sen));
      const meio = (l.baixo + l.alto) / 2;
      const letra = (x: number) => letraNoPonto(t, { x: x * cos - meio * sen, y: x * sen + meio * cos }, regua)!;
      return [copiarPagina(t, letra(Math.min(...longe)), letra(Math.max(...longe))).trim()];
    })
    .filter(Boolean)
    .join(" ");
}
