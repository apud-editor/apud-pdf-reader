// Entender e escrever num trabalhador à parte: num PDF comprido isso leva segundos, e a tela pararia.
import type { Acabador } from "./acabar.ts";
import { imagensDa } from "./entender/separar.ts";
import type { Acabado, ParaAcabar } from "./trabalhar.ts";

export function acabadorForaDaTela<T>(trabalhador: Worker): Acabador<T> {
  const mandar = (m: ParaAcabar, levar: Transferable[] = []) => trabalhador.postMessage(m, levar);
  // Um erro no trabalhador pode vir antes de alguém esperar por ele.
  const acabado = new Promise<T>((certo, errado) => {
    trabalhador.onmessage = ({ data }: MessageEvent<Acabado<T>>) => ("pronto" in data ? certo(data.pronto) : errado(new Error(data.erro)));
    trabalhador.onerror = (e) => errado(new Error(e.message || "O trabalhador do conversor não abriu"));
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
