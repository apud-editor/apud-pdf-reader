// A busca pelo texto, fora da tela: passar por milhares de PDFs não trava nada. O que já leu fica com ela até ela fechar.
import { armarioSoParaLer } from "./armario.ts";
import { procurarNosTextos } from "./procurar.ts";
import type { Pedido, Resposta } from "./textos.ts";

const lidos = new Map<string, string | undefined>();
const armario = armarioSoParaLer();
/** Só a última busca interessa. */
let ultima = 0;

self.onmessage = async ({ data }: MessageEvent<Pedido>) => {
  const { busca, vez, palavras, pdfs } = data;
  ultima = busca;
  const responde = (r: Omit<Resposta, "vez">) => self.postMessage({ vez, ...r } satisfies Resposta);
  const marca = new Map(pdfs);
  try {
    const { pegar } = await armario;
    const ler = async (chave: string) => {
      const qual = `${chave}|${marca.get(chave)}`;
      if (!lidos.has(qual)) lidos.set(qual, await pegar("texto", chave));
      return lidos.get(qual);
    };
    await procurarNosTextos(palavras, [...marca.keys()], (cs) => Promise.all(cs.map(ler)), (achados) => responde({ achados }), () => ultima === busca);
  } catch (erro) {
    console.warn("a busca pelo texto:", erro);
  }
  responde({ achados: [], fim: true });
};
