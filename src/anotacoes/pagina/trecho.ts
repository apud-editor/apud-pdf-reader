// O TRECHO QUE SE MARCA: a seleção, com as palavras das pontas inteiras e sem o branco em volta, uma parte por página.
import type { Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { copiarPagina } from "../../leitura/texto/copiar.ts";
import { emVolta, faixas, letraNoPonto, naLinha, type Linha, type TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { regua } from "../../leitura/texto/regua.ts";
import { paragrafoDe, selecaoDe, type Selecionado } from "../../leitura/texto/selecao.ts";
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
  const s = selecaoDe(leitura.pdf).atual();
  return s ? trechoEntre(leitura, s, soAsPontas) : [];
}

/** O mesmo, entre duas posições quaisquer. */
export async function trechoEntre(leitura: Pick<Leitura, "pdf">, s: Selecionado, soAsPontas = false): Promise<ParteDoTrecho[]> {
  const selecao = selecaoDe(leitura.pdf);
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

/**
 * De que letra até que letra vai um trecho marcado, pelos quadros dele: a conta de `faixas` e `emVolta` ao contrário, também
 * no texto inclinado. Nulo se não há texto ali.
 */
export function letrasDoTrecho(t: TextoDaPagina, quadros: readonly Quadro[]): [number, number] | null {
  let [de, ate] = [Infinity, -Infinity];
  for (const q of quadros) {
    const [x, y] = [(q.x1 + q.x2) / 2, (q.y1 + q.y2) / 2];
    let menor = Infinity;
    let dela: [number, number] | null = null;
    for (const l of t.linhas) {
      const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
      const meio = x * cos + y * sen;
      const longe = Math.abs(y * cos - x * sen - (l.baixo + l.alto) / 2);
      if (meio < l.de || meio > l.ate || longe > 0.7 * (l.alto - l.baixo)) continue;
      const inteira = faixas(t, l.desvio, l.desvio + l.tamanho, regua)[0];
      if (!inteira) continue;
      const [c, s] = [Math.abs(cos), Math.abs(sen)];
      const comprimento = c > s ? (q.x2 - q.x1 - inteira.altura * s) / c : (q.y2 - q.y1 - inteira.altura * c) / s;
      const [a, b] = [naLinha(l, meio - comprimento / 2, regua), naLinha(l, meio + comprimento / 2, regua)];
      if (!l.texto.slice(a, b).trim()) continue;
      // Numa tabela, o branco do fim de uma célula pode passar por cima da outra: vale a linha em que as letras cabem melhor.
      const sobra = Math.abs(faixas(t, l.desvio + a, l.desvio + b, regua)[0]!.comprimento - comprimento);
      if (longe + sobra < menor) [menor, dela] = [longe + sobra, [l.desvio + a, l.desvio + b]];
    }
    if (dela) [de, ate] = [Math.min(de, dela[0]), Math.max(ate, dela[1])];
  }
  return ate > de ? [de, ate] : null;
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
