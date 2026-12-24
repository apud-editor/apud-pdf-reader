import type { WordPronto } from "../contratos/conversor.ts";
import { acabar, type Resto } from "./acabar.ts";
import type { PaginaSeparada } from "./entender/separar.ts";

export type ParaAcabar = { pagina: PaginaSeparada } | { resto: Resto };
export type Acabado = { word: WordPronto } | { erro: string };

const paginas: PaginaSeparada[] = [];
const responder = (acabado: Acabado) => postMessage(acabado);

onmessage = ({ data }: MessageEvent<ParaAcabar>) => {
  if ("pagina" in data) paginas.push(data.pagina);
  else
    acabar(paginas, data.resto).then(
      (word) => responder({ word }),
      (erro: unknown) => responder({ erro: erro instanceof Error ? (erro.stack ?? erro.message) : String(erro) }),
    );
};
