// O texto como a pessoa o cola: sem as quebras de linha do PDF, com a palavra cortada no fim da linha emendada, e com
// uma quebra só onde começa outro parágrafo.
import type { Linha, TextoDaPagina } from "./linhas.ts";

/** Os hífens que cortam palavra: o comum, o tipográfico e o que só aparece no corte. */
const CORTE = /[\p{L}\p{N}][-\u2010\u00ad]$/u;
const SO_NO_CORTE = /\u00ad$/;
const FIM_DE_FRASE = /[.!?:;…]["'”’»)\]]*$/;

export function juntar(linhas: readonly { texto: string; linha: Linha }[], blocos: TextoDaPagina["blocos"]): string {
  let saida = "";
  let antes: Linha | null = null;
  for (const { texto, linha } of linhas) {
    const limpo = texto.replace(/\s+/g, " ");
    if (!antes) saida = limpo.trimStart();
    else if (outroParagrafo(antes, linha, blocos)) saida = `${saida.trimEnd()}\n${limpo.trimStart()}`;
    else saida = emendar(saida, limpo);
    antes = linha;
  }
  return saida.trimEnd().replaceAll("\u00ad", "");
}

/** Emenda uma linha na outra. "ma-" e "nhã" viram "manhã"; "guarda-" e "-chuva", "guarda-chuva". */
export function emendar(antes: string, depois: string): string {
  const [a, d] = [antes.trimEnd(), depois.trimStart()];
  if (!a || !d) return a + d;
  if (CORTE.test(a)) {
    if (/^[-\u2010]\p{L}/u.test(d)) return a.slice(0, -1) + "-" + d.slice(1);
    if (/^\p{Ll}/u.test(d)) return a.slice(0, -1) + d;
    // "Rio-" e "Santos", "2025-" e "2026": o hífen é da palavra.
    if (/^[\p{L}\p{N}]/u.test(d)) return SO_NO_CORTE.test(a) ? a.slice(0, -1) + d : a + d;
  }
  return `${a} ${d}`;
}

/** Olha a página como quem lê: um vão maior, uma letra de outro tamanho, um recuo, uma linha que acabou antes. */
export function outroParagrafo(antes: Linha, l: Linha, blocos: TextoDaPagina["blocos"]): boolean {
  const altura = antes.alto - antes.baixo;
  const razao = (l.alto - l.baixo) / altura;
  const acabou = FIM_DE_FRASE.test(antes.texto.trimEnd());
  if (razao < 0.85 || razao > 1.18 || Math.abs(antes.angulo - l.angulo) > 0.02) return true;

  const bloco = blocos[antes.bloco]!;
  const curta = bloco.ate - antes.ate > 0.12 * (bloco.ate - bloco.de);
  // Subiu: é o alto de outra coluna, e a frase que ficou no meio continua lá.
  if (l.alto >= antes.alto) return acabou || curta;
  if (l.bloco !== antes.bloco) return true;
  const passo = passoDoBloco(bloco.linhas);
  const desceu = antes.baixo - l.baixo;
  if (desceu > passo * 1.25) return true;
  const recuou = l.de - antes.de > altura * 0.6 && l.de - bloco.de > altura * 0.6;
  if (acabou && (curta || recuou)) return true;
  // A primeira palavra desta linha cabia na de cima: quem quebrou ali foi o autor (uma lista, um endereço, um verso).
  // No texto centralizado isso não diz nada.
  const centralizado = Math.abs(antes.de + antes.ate - l.de - l.ate) < altura && Math.abs(antes.de - l.de) > altura * 0.5;
  return !centralizado && bloco.ate - antes.ate > larguraDaPrimeiraPalavra(l) * 1.1 + altura * 0.5;
}

function larguraDaPrimeiraPalavra(l: Linha): number {
  const palavra = l.texto.trimStart().split(/\s/, 1)[0]!;
  return ((l.ate - l.de) * palavra.length) / Math.max(1, l.texto.trim().length);
}

/** A distância mais comum entre as linhas do bloco (a do meio, contando da menor para a maior). */
function passoDoBloco(linhas: readonly Linha[]): number {
  const passos = linhas.slice(1).map((l, i) => linhas[i]!.baixo - l.baixo).filter((p) => p > 0).sort((a, b) => a - b);
  return passos[(passos.length - 1) >> 1] ?? Infinity;
}

/** O texto de `de` até `ate` de uma página, pronto para colar. */
export function copiarPagina(t: TextoDaPagina, de = 0, ate = t.tamanho): string {
  const linhas = t.linhas
    .filter((l) => l.desvio < ate && l.desvio + l.tamanho > de)
    .map((linha) => ({ linha, texto: linha.texto.slice(Math.max(0, de - linha.desvio), ate - linha.desvio) }));
  return juntar(linhas, t.blocos);
}
