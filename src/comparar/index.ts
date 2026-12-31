// COMPARAR DOIS PDFS. Quem usa chama `comparar`; o resto da pasta só é carregado nessa hora. Nada sai do computador.
import type { MotorDoPdf } from "../conversor/ler/pdfjs.ts";
import type { ParaLer } from "./ler.ts";
import type { Qual, Resultado } from "./tipos.ts";
import type { Comparado, ParaComparar } from "./trabalho.ts";

export type * from "./tipos.ts";
export type { ParaLer } from "./ler.ts";

export interface Pedido {
  antigo: ParaLer;
  novo: ParaLer;
  parar?: AbortSignal;
  /** Quanto já se andou, contado em páginas dos dois juntos: ler cada uma e, depois, conferir as do novo com as do antigo. */
  aoAndar?(feitas: number, total: number): void;
}

/** O mesmo arquivo, sem tirar nem pôr. As páginas que se perderam estão em branco, e disso não se diz nada. */
function mesmoArquivo(a: ParaLer, b: ParaLer): boolean {
  if (a.pdf.byteLength !== b.pdf.byteLength || a.perdidas?.length || b.perdidas?.length) return false;
  const [x, y] = [new Uint8Array(a.pdf), new Uint8Array(b.pdf)];
  return x.every((v, i) => v === y[i]);
}

/**
 * As letras viram desenho, sem passar pelo jeito de o computador escrever: ele endireita as pequenas de um jeito na letra que é dele, e
 * de outro na que veio no PDF, e as duas pareciam diferentes. Assim a comparação dá o mesmo em qualquer computador.
 */
const semLetrasDoComputador = (motor: MotorDoPdf): MotorDoPdf => ({ ...motor, opcoes: () => ({ ...motor.opcoes(), disableFontFace: true, useSystemFonts: false }) });

export async function comparar({ antigo, novo, parar, aoAndar }: Pedido): Promise<Resultado> {
  if (mesmoArquivo(antigo, novo)) return { mudancas: [], conferir: [], fora: [], nadaEmComum: false, naoComparados: [], pares: [] };
  const [{ lerParaComparar }, { motorDoPrograma }, { default: Trabalhador }] = await Promise.all([import("./ler.ts"), import("../conversor/motor.ts"), import("./comparar.worker.ts?worker")]);
  parar?.throwIfAborted();
  const trabalhador = new Trabalhador();
  // Se um dos dois falha, o outro para de ler.
  const juntos = new AbortController();
  const parou = () => juntos.abort(parar!.reason);
  parar?.addEventListener("abort", parou, { once: true });
  const paginas: Partial<Record<Qual, number>> = {};
  let passos = 0;
  const andou = () => {
    passos++;
    if (!paginas.antigo || !paginas.novo) return;
    const total = paginas.antigo + paginas.novo;
    aoAndar?.(Math.floor((passos * total) / (total + paginas.novo)), total);
  };
  try {
    const pronto = new Promise<Resultado>((certo, errado) => {
      trabalhador.onmessage = ({ data }: MessageEvent<Comparado>) => (data === "andou" ? andou() : "pronto" in data ? certo(data.pronto) : errado(new Error(data.erro)));
      trabalhador.onerror = (e) => errado(new Error(e.message || "O trabalhador da comparação não abriu"));
      juntos.signal.addEventListener("abort", () => errado(juntos.signal.reason as Error), { once: true });
    });
    pronto.catch(() => {});
    const mandar = (m: ParaComparar, levar: Transferable[] = []) => trabalhador.postMessage(m, levar);
    const ler = (qual: Qual, para: ParaLer) =>
      lerParaComparar(semLetrasDoComputador(motorDoPrograma), para, {
        parar: juntos.signal,
        comFiguras: true,
        aoAbrir: (quantas) => (paginas[qual] = quantas),
        receber(folha) {
          const foto = folha.foto && "pontos" in folha.foto ? [folha.foto.pontos.buffer as ArrayBuffer] : [];
          mandar({ qual, folha }, [...(folha.figuras?.map((f) => f.imagem.dados.buffer as ArrayBuffer) ?? []), ...foto]);
          andou();
        },
      }).then(({ anexos }) => mandar({ qual, anexos }));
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
