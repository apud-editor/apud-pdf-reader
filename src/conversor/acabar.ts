// A SEGUNDA METADE DO CAMINHO: entender o conjunto das páginas e escrever o Word. Não usa nada da janela.
import type { ValeConferir, WordPronto } from "../contratos/conversor.ts";
import type { PaginaSeparada } from "./entender/separar.ts";
import { entender, semRepetir } from "./entender/index.ts";
import { escrever } from "./escrever/index.ts";
import type { Comentario, SobreOPdf } from "./ler/tipos.ts";

/** O que só se sabe depois da última página. */
export interface Resto {
  comentarios: Comentario[];
  sobre: SobreOPdf;
  totalDoPdf: number;
  conferir: ValeConferir[];
}

/** Recebe as páginas conforme são lidas e, no fim, devolve o Word. */
export interface Acabador {
  pagina(pagina: PaginaSeparada): void;
  acabar(resto: Resto): Promise<WordPronto>;
  /** Sempre chamado, também quando se cancela no meio. */
  fechar(): void;
}

export async function acabar(paginas: PaginaSeparada[], resto: Resto): Promise<WordPronto> {
  const documento = entender({ paginas, ...resto });
  const { arquivo, conferir } = await escrever(documento);
  return { arquivo, conferir: semRepetir([...documento.conferir, ...conferir]) };
}

/** Na mesma linha de execução de quem chama. */
export function acabadorDaqui(): Acabador {
  const paginas: PaginaSeparada[] = [];
  return { pagina: (p) => void paginas.push(p), acabar: (resto) => acabar(paginas, resto), fechar: () => {} };
}
