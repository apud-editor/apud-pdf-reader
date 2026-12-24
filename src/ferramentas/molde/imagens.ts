// QUAIS PÁGINAS SÃO IMAGEM: as escaneadas de um PDF, ainda que as outras tenham texto.
import { eImagem } from "../../reconhecer/imagens.ts";
import type { Aberto } from "./prateleira.ts";

/** Ver as fotos pede desenhar a página. Depois de tantas confirmadas, basta ela não ter texto. */
const CONFIRMADAS = 8;

export async function acharImagens(aberto: Aberto, parar: AbortSignal): Promise<number[]> {
  const achadas: number[] = [];
  for (let numero = 1; numero <= aberto.paginas; numero++) {
    try {
      if (await eImagem(aberto, numero, parar, achadas.length >= CONFIRMADAS)) achadas.push(numero);
    } catch {
      parar.throwIfAborted();
      // Uma página que não abre não é imagem nem texto.
    }
  }
  return achadas;
}
