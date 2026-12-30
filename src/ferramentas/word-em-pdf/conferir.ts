// "VALE CONFERIR": o que não saiu igual ao Word, em frases curtas, com as páginas. Nenhuma se corta: o que falta no PDF
// não pode faltar calado.
import type { Folhas } from "../../conversor/word/index.ts";
import type { Conferir } from "../index.ts";

type Frase = [uma: string, varias: string];

/** O que mais atrapalha vem primeiro. */
const FALTAS: [Folhas["faltas"][number]["qual"], Frase][] = [
  ["anexo", ["O texto que veio de outro arquivo não apareceu", "Os textos que vieram de outros arquivos não apareceram"]],
  ["figura", ["A figura não apareceu", "As figuras não apareceram"]],
  ["grafico", ["O gráfico não apareceu", "Os gráficos não apareceram"]],
  ["formula", ["A fórmula não saiu como no Word", "As fórmulas não saíram como no Word"]],
  ["numero", ["O número automático não apareceu", "Os números automáticos não apareceram"]],
  ["desenho", ["O desenho não saiu como no Word", "Os desenhos não saíram como no Word"]],
];

export const PODE_SAIR_DIFERENTE = "O PDF pode sair um pouco diferente do que o Word mostra";
export const PODEM_SAIR_DIFERENTES = "Os PDFs podem sair um pouco diferentes do que o Word mostra";
export const BUSCAVA_FORA = "Uma figura que o arquivo busca na internet não apareceu";

const NO_MAXIMO = 4;

/** "A palavra “forno” não apareceu no PDF" */
export function dasPalavras(faltam: readonly string[]): Conferir[] {
  if (!faltam.length) return [];
  const entre = faltam.map((p) => `“${p}”`);
  if (faltam.length === 1) return [{ texto: `A palavra ${entre[0]} não apareceu no PDF` }];
  if (faltam.length <= NO_MAXIMO) return [{ texto: `As palavras ${emLista(entre)} não apareceram no PDF` }];
  return [{ texto: `${faltam.length} palavras não apareceram no PDF, como ${emLista(entre.slice(0, NO_MAXIMO - 1))}` }];
}

export const dasFaltas = (faltas: Folhas["faltas"]): Conferir[] =>
  FALTAS.flatMap(([qual, [uma, varias]]) => {
    const f = faltas.find((x) => x.qual === qual);
    return f ? [{ texto: f.quantas === 1 ? uma : varias, paginas: f.paginas }] : [];
  });

export function dasLetras(letras: readonly string[]): Conferir[] {
  if (!letras.length) return [];
  if (letras.length === 1) return [{ texto: `A letra ${letras[0]} foi trocada por uma parecida` }];
  if (letras.length > NO_MAXIMO) return [{ texto: `${letras.length} letras foram trocadas por parecidas, como ${emLista(letras.slice(0, NO_MAXIMO - 1))}` }];
  return [{ texto: `As letras ${emLista(letras)} foram trocadas por parecidas` }];
}

const emLista = (itens: readonly string[]) => (itens.length < 2 ? (itens[0] ?? "") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`);
