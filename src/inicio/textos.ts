// QUEM PEDE A BUSCA PELO TEXTO: liga a linha de trabalho separada na primeira busca e a desliga depois de um tempo parada.
import type { Armario } from "./armario.ts";
import { procurarNosTextos, type Achado } from "./procurar.ts";

/** Um PDF que tem texto guardado: a chave e a marca dele. */
export type ComTexto = readonly [chave: string, marca: string];
export interface Pedido {
  /** As voltas de uma mesma busca (o índice cresceu) têm o mesmo número. */
  busca: number;
  vez: number;
  palavras: readonly string[];
  pdfs: readonly ComTexto[];
}
export interface Resposta {
  vez: number;
  achados: Achado[];
  fim?: boolean;
}

const PARADA = 60_000;

export interface Textos {
  /** Um número novo para cada busca: o pedido novo larga o antigo. */
  nova(): number;
  procurar(busca: number, palavras: readonly string[], pdfs: readonly ComTexto[], achou: (achados: Achado[], fim: boolean) => void): void;
}

export function criarTextos(armario: Armario): Textos {
  let linha: Worker | null = null;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  let buscas = 0;
  let vezes = 0;
  const esperando = new Map<number, (achados: Achado[], fim: boolean) => void>();

  const fechar = () => {
    linha?.terminate();
    linha = null;
    for (const achou of esperando.values()) achou([], true);
    esperando.clear();
  };
  function ligar() {
    clearTimeout(relogio);
    relogio = setTimeout(fechar, PARADA);
    if (linha) return linha;
    linha = new Worker(new URL("./procurar.worker.ts", import.meta.url), { type: "module" });
    linha.onmessage = ({ data: { vez, achados, fim = false } }: MessageEvent<Resposta>) => {
      esperando.get(vez)?.(achados, fim);
      if (fim) esperando.delete(vez);
    };
    linha.onerror = (erro) => {
      console.warn("a busca pelo texto:", erro.message);
      fechar();
    };
    return linha;
  }

  return {
    nova: () => ++buscas,
    async procurar(busca, palavras, pdfs, achou) {
      if (typeof Worker === "undefined" || (await armario.soNaMemoria?.())) {
        const ler = (cs: readonly string[]) => Promise.all(cs.map((c) => armario.pegar("texto", c)));
        await procurarNosTextos(palavras, pdfs.map(([c]) => c), ler, (a) => achou(a, false), () => buscas === busca).catch((erro) => console.warn(erro));
        return achou([], true);
      }
      const vez = ++vezes;
      esperando.set(vez, achou);
      ligar().postMessage({ busca, vez, palavras, pdfs } satisfies Pedido);
    },
  };
}
