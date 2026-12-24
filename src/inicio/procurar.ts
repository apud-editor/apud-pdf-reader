// PROCURAR pelo nome e pelo texto. Sem ligar para maiúscula, acento e a ordem das palavras: "vaso horta" acha
// "Horta em vasos". No texto, as palavras têm de estar todas na mesma página.
import type { Trecho } from "../contratos/pdf.ts";
import { emendar } from "../leitura/texto/copiar.ts";

/** Tira o acento e a maiúscula, abre as letras emendadas ("ﬁ") e junta os espaços. */
export const simplificar = (texto: string) =>
  texto
    .normalize("NFKD")
    .replace(/[\p{M}\u00ad]/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");

export const palavrasDe = (busca: string): string[] => [...new Set(simplificar(busca).split(" ").filter(Boolean))];

/** `texto` já simplificado. */
export const temTodas = (texto: string, palavras: readonly string[]) => palavras.every((p) => texto.includes(p));

/** Separa as páginas no texto guardado. */
const PAGINA = "\f";
export const juntarPaginas = (paginas: readonly string[]) => paginas.map((p) => simplificar(p).trim()).join(PAGINA);

/** O texto de uma página, com a palavra cortada no fim da linha emendada. */
export function textoDosTrechos(trechos: readonly Trecho[]): string {
  let saida = "";
  let linha = "";
  for (const t of trechos) {
    linha += t.texto;
    if (!t.fimDaLinha) continue;
    saida = emendar(saida, linha);
    linha = "";
  }
  return emendar(saida, linha);
}

/** A primeira página com todas as palavras, a partir de 1; 0 se não há. */
export function paginaCom(texto: string, palavras: readonly string[]): number {
  if (!palavras.length || !temTodas(texto, palavras)) return 0;
  return texto.split(PAGINA).findIndex((p) => temTodas(p, palavras)) + 1;
}

export interface Achado {
  chave: string;
  pagina: number;
}

const POR_VEZ = 40;

/** Passa pelos textos guardados, na ordem dada, e conta o que achou a cada punhado. `vale` diz se ainda interessa. */
export async function procurarNosTextos(
  palavras: readonly string[],
  chaves: readonly string[],
  ler: (chaves: readonly string[]) => Promise<(string | undefined)[]>,
  achou: (achados: Achado[]) => void,
  vale: () => boolean,
) {
  for (let i = 0; i < chaves.length && vale(); i += POR_VEZ) {
    const estas = chaves.slice(i, i + POR_VEZ);
    const textos = await ler(estas);
    if (!vale()) return;
    const achados = estas.map((chave, k) => ({ chave, pagina: paginaCom(textos[k] ?? "", palavras) })).filter((a) => a.pagina);
    if (achados.length) achou(achados);
  }
}
