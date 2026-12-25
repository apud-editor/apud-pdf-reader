// Entender e escrever num trabalhador à parte: num PDF comprido isso leva segundos, e a tela pararia.
import type { WordPronto } from "../contratos/conversor.ts";
import type { Acabador } from "./acabar.ts";
import { imagensDa } from "./entender/separar.ts";
import type { Acabado, ParaAcabar } from "./acabar.worker.ts";
import Trabalhador from "./acabar.worker.ts?worker";

export function acabadorForaDaTela(): Acabador {
  const trabalhador = new Trabalhador();
  const mandar = (m: ParaAcabar, levar: Transferable[] = []) => trabalhador.postMessage(m, levar);
  // Um erro no trabalhador pode vir antes de alguém esperar por ele.
  const acabado = new Promise<WordPronto>((certo, errado) => {
    trabalhador.onmessage = ({ data }: MessageEvent<Acabado>) => ("word" in data ? certo(data.word) : errado(new Error(data.erro)));
    trabalhador.onerror = (e) => errado(new Error(e.message || "O trabalhador do Word não abriu"));
  });
  acabado.catch(() => {});
  return {
    // As imagens vão sem cópia: daqui em diante são do trabalhador.
    pagina: (pagina) => mandar({ pagina }, imagensDa(pagina).flatMap((f) => (f.imagem ? [f.imagem.dados.buffer as ArrayBuffer] : []))),
    acabar(resto) {
      mandar({ resto });
      return acabado;
    },
    fechar: () => trabalhador.terminate(),
  };
}
