import type { Folha } from "./documento.ts";
import { abrirNoNavegador } from "./figuras.ts";
import type { Qual } from "./tipos.ts";
import { compararFolhas, type Comparado, type ParaComparar } from "./trabalho.ts";

const folhas: Record<Qual, Folha[]> = { antigo: [], novo: [] };
const responder = (c: Comparado) => postMessage(c);

onmessage = ({ data }: MessageEvent<ParaComparar>) => {
  if (data !== "acabou") folhas[data.qual].push(data.folha);
  else
    compararFolhas(folhas, abrirNoNavegador).then(
      (pronto) => responder({ pronto }),
      (erro: unknown) => responder({ erro: erro instanceof Error ? (erro.stack ?? erro.message) : String(erro) }),
    );
};
