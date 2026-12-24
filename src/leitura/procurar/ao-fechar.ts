// QUANDO A ABA DO PDF FECHA: o que ficou andando por ele (a busca, a voz) para.
import { abas, ouvirAbas } from "../../moldura/abas.ts";

/** Chama `faz` uma vez, quando a aba daquele arquivo deixa de existir. Devolve como desistir. */
export function aoFecharAAba(caminho: string, faz: () => void): () => void {
  const aberta = () => abas().pdfs.some((p) => p.caminho === caminho);
  if (!aberta()) return () => {};
  const deixa = ouvirAbas(() => {
    if (aberta()) return;
    deixa();
    faz();
  });
  return deixa;
}
