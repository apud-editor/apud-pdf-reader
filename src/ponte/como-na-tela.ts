// O PDF COMO ELE ESTÁ NA TELA, para quem vai trabalhar com ele: as ferramentas e a impressão. Quem escolheu salvar sempre
// tem tudo no arquivo, e basta gravar antes o que falta. Para quem quer que se pergunte, o original não se toca: sai uma
// cópia de passagem com o que falta salvar, na memória ou num arquivo da pasta do programa que se apaga no fim.
import { perguntaAntesDeSalvar } from "../configuracoes/escolhas.ts";
import { dePassagem, type DePassagem, type PedidoDeCopia } from "./copia.ts";
import { ponte } from "./index.ts";
import { gravarOQueFalta, lojaAberta } from "./loja-no-pdf.ts";

export interface NaTela {
  /** De onde ler. Só para isso: o nome e a pasta da pessoa continuam os do original. */
  caminho: string;
  /** `false`: algo do que a pessoa fez ficou de fora, porque o PDF não aceita ou o arquivo já é outro. */
  completo: boolean;
  /** Chame sempre no fim, também quando dá erro ou se cancela. Nunca rejeita. */
  largar(): Promise<void>;
}

const doOriginal = (caminho: string, completo: boolean): NaTela => ({ caminho, completo, largar: async () => {} });

/** Os que saíram com tudo o que faltava. */
const comTudo = new WeakSet<ArrayBuffer>();
/** Se `pdf`, que acabou de se ler deste caminho, tem tudo o que a pessoa fez. */
export const temTudo = (caminho: string, pdf: ArrayBuffer) => !lojaAberta(caminho)?.falta().length || comTudo.has(pdf);

/**
 * O que há em cada cópia: qual arquivo e o que se pôs por cima. Não dá para comparar duas cópias pelos bytes, porque num
 * PDF com senha a cifra muda a cada vez.
 */
const marcas = new WeakMap<ArrayBuffer, string>();
const marcaDoPedido = ({ marca, faltam }: PedidoDeCopia) => `${marca} ${JSON.stringify(faltam)}`;
/** Nula se `pdf` não é uma cópia. */
export const marcaDaCopia = (pdf: ArrayBuffer) => marcas.get(pdf);
/** A que teria uma cópia feita agora. Nula se não é preciso copiar. */
export function marcaDeAgora(caminho: string): string | undefined {
  const copiar = perguntaAntesDeSalvar() ? lojaAberta(caminho)?.comoCopiar() : null;
  return copiar ? marcaDoPedido(copiar.pedido) : undefined;
}

/** O que pedir para a cópia, em "perguntar"; se não há por que copiar, se o arquivo do disco tem tudo. */
async function oQueCopiar(caminho: string) {
  const loja = lojaAberta(caminho);
  if (!loja) return true;
  if (!perguntaAntesDeSalvar()) return gravarOQueFalta(caminho).catch(() => false);
  // Ela pode ter acabado de mandar salvar.
  await loja.emOrdem();
  return loja.comoCopiar() ?? !loja.falta().length;
}

/** Os bytes do PDF como ele está na tela. Rejeita como `ponte.lerArquivo`. */
export async function lerComoNaTela(caminho: string, passagem: Pick<DePassagem, "naMemoria"> = dePassagem): Promise<ArrayBuffer> {
  const copiar = await oQueCopiar(caminho);
  if (typeof copiar === "boolean") return ponte.lerArquivo(caminho);
  try {
    const pdf = await passagem.naMemoria(copiar.pedido);
    const bytes = pdf.byteLength === pdf.buffer.byteLength ? pdf.buffer : pdf.slice().buffer;
    if (copiar.tudo) comTudo.add(bytes);
    marcas.set(bytes, marcaDoPedido(copiar.pedido));
    return bytes;
  } catch (erro) {
    // O arquivo mudou no disco, por exemplo. Vale o que está lá, e quem chama diz que ficou algo de fora (`temTudo`).
    console.error("como na tela:", erro);
    return ponte.lerArquivo(caminho);
  }
}

/** O mesmo, num arquivo, para o que o programa lê do disco. Só rejeita se `parar` foi chamado. */
export async function noDiscoComoNaTela(caminho: string, parar?: AbortSignal, passagem: Pick<DePassagem, "numArquivo" | "largar"> = dePassagem): Promise<NaTela> {
  const copiar = await oQueCopiar(caminho);
  parar?.throwIfAborted();
  if (typeof copiar === "boolean") return doOriginal(caminho, copiar);
  let copia: { caminho: string };
  try {
    copia = await passagem.numArquivo(copiar.pedido, parar);
  } catch (erro) {
    parar?.throwIfAborted();
    console.error("como na tela:", erro);
    return doOriginal(caminho, false);
  }
  const largar = () => passagem.largar(copia.caminho).catch((erro) => console.error("como na tela:", erro));
  if (parar?.aborted) await largar();
  parar?.throwIfAborted();
  return { caminho: copia.caminho, completo: copiar.tudo, largar };
}
