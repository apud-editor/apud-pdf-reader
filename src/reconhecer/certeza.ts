// NÃO INVENTAR PALAVRAS. Numa mancha, num rabisco ou numa letra de mão, o reconhecimento devolve letras assim mesmo, com a
// certeza baixa. Um texto impresso, mesmo sujo ou torto, passa de 90 na média da linha; um rabisco não chega a 40.
import type { Bloco, Linha } from "../contratos/reconhecer.ts";
import { CERTEZA_NA_TABELA } from "./ordem.ts";

/** Abaixo disto, a linha toda é de adivinhação. */
const LINHA_ADIVINHADA = 60;
/** Daqui para cima a linha é boa, e uma palavra duvidosa no meio dela quase sempre está certa. */
const LINHA_BOA = 85;

function vale(linha: Linha): Linha {
  const certezas = linha.palavras.map((p) => p.certeza);
  // Numa tabela a certeza de toda palavra boa é a mesma, porque a ordem é que não é certa (ver ordem.ts).
  const boas = certezas.filter((c) => c === CERTEZA_NA_TABELA).length;
  const naTabela = certezas.every((c) => c <= CERTEZA_NA_TABELA) && boas >= certezas.length / 2;
  const media = certezas.reduce((a, b) => a + b, 0) / certezas.length;
  const minima = naTabela ? CERTEZA_NA_TABELA : media >= LINHA_BOA ? 30 : media >= LINHA_ADIVINHADA ? 65 : Infinity;
  return { palavras: linha.palavras.filter((p) => p.certeza >= minima) };
}

/** Só o que se leu de verdade. */
export function soOQueSeLeu(blocos: readonly Bloco[]): Bloco[] {
  return blocos.map((b) => ({ linhas: b.linhas.map(vale).filter((l) => l.palavras.length) })).filter((b) => b.linhas.length);
}
