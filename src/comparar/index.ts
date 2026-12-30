// COMPARAR DOIS PDFS. Quem usa chama `comparar`; o resto da pasta só é carregado nessa hora. Nada sai do computador.
import type { ParaLer } from "./ler.ts";
import type { Resultado } from "./tipos.ts";
import type { Comparado, ParaComparar } from "./trabalho.ts";

export type * from "./tipos.ts";
export type { ParaLer } from "./ler.ts";

export interface Pedido {
  antigo: ParaLer;
  novo: ParaLer;
  parar?: AbortSignal;
  /** Quantas páginas já se leram, dos dois juntos. */
  aoAndar?(feitas: number, total: number): void;
}

export async function comparar({ antigo, novo, parar, aoAndar }: Pedido): Promise<Resultado> {
  const [{ lerParaComparar }, { motorDoPrograma }, { default: Trabalhador }] = await Promise.all([import("./ler.ts"), import("../conversor/motor.ts"), import("./comparar.worker.ts?worker")]);
  parar?.throwIfAborted();
  const trabalhador = new Trabalhador();
  // Se um dos dois falha, o outro para de ler.
  const juntos = new AbortController();
  const parou = () => juntos.abort(parar!.reason);
  parar?.addEventListener("abort", parou, { once: true });
  try {
    const pronto = new Promise<Resultado>((certo, errado) => {
      trabalhador.onmessage = ({ data }: MessageEvent<Comparado>) => ("pronto" in data ? certo(data.pronto) : errado(new Error(data.erro)));
      trabalhador.onerror = (e) => errado(new Error(e.message || "O trabalhador da comparação não abriu"));
      juntos.signal.addEventListener("abort", () => errado(juntos.signal.reason as Error), { once: true });
    });
    pronto.catch(() => {});
    const mandar = (m: ParaComparar, levar: Transferable[] = []) => trabalhador.postMessage(m, levar);
    const totais: number[] = [];
    let feitas = 0;
    const ler = (qual: "antigo" | "novo", para: ParaLer) =>
      lerParaComparar(motorDoPrograma, para, {
        parar: juntos.signal,
        comFiguras: true,
        aoAbrir: (paginas) => totais.push(paginas),
        receber(folha) {
          mandar({ qual, folha }, folha.figuras?.map((f) => f.imagem.dados.buffer as ArrayBuffer));
          feitas++;
          if (totais.length === 2) aoAndar?.(feitas, totais[0]! + totais[1]!);
        },
      });
    const lendo = Promise.all([ler("antigo", antigo), ler("novo", novo)]);
    lendo.catch((erro: unknown) => juntos.abort(erro));
    // Quem cancela não espera a página que já começou.
    await Promise.race([lendo, pronto.then(() => {})]);
    mandar("acabou");
    return await pronto;
  } finally {
    parar?.removeEventListener("abort", parou);
    trabalhador.terminate();
  }
}
