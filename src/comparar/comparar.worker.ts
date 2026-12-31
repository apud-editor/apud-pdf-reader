import type { Folha } from "./documento.ts";
import { abrirNoNavegador } from "./figuras.ts";
import { apertar } from "./foto.ts";
import type { Qual } from "./tipos.ts";
import { compararLidos, type Comparado, type ParaComparar, type PdfLido } from "./trabalho.ts";

const lidos: Record<Qual, PdfLido> = { antigo: { folhas: [], anexos: [] }, novo: { folhas: [], anexos: [] } };
const responder = (c: Comparado) => postMessage(c);

const apertando: Promise<void>[] = [];
function guardar(qual: Qual, folha: Folha) {
  lidos[qual].folhas.push(folha);
  if (folha.foto && "pontos" in folha.foto) apertando.push(apertar(folha.foto).then((foto) => void (folha.foto = foto)));
}

onmessage = ({ data }: MessageEvent<ParaComparar>) => {
  if (data !== "acabou") {
    if ("folha" in data) guardar(data.qual, data.folha);
    else lidos[data.qual].anexos = data.anexos;
  } else
    Promise.all(apertando).then(() => compararLidos(lidos, abrirNoNavegador, () => responder("andou"))).then(
      (pronto) => responder({ pronto }),
      (erro: unknown) => responder({ erro: erro instanceof Error ? (erro.stack ?? erro.message) : String(erro) }),
    );
};
