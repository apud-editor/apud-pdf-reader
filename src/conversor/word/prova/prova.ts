// O que o teste e as medidas chamam de dentro do Chrome.
import { wordEmFolhas, type Folhas } from "../index.ts";
import { Pacote } from "../pacote.ts";
import { palavrasDoWord, palavrasQueFaltam } from "../palavras.ts";

const base64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
export type DaProva = Omit<Folhas, "recursos"> & { recursos: { nome: string; tipo: string; base64: string }[]; tempo: number };

declare global {
  interface Window {
    folhas(endereco: string, como?: { ateAPagina?: number; dicas?: boolean }): Promise<DaProva>;
    faltam(endereco: string, paginas: string[]): Promise<string[]>;
  }
}
window.folhas = async (endereco, como) => {
  const bytes = new Uint8Array(await (await fetch(endereco)).arrayBuffer());
  const t = performance.now();
  const f = await wordEmFolhas(bytes, como);
  return { ...f, tempo: performance.now() - t, recursos: f.recursos.map((r) => ({ nome: r.nome, tipo: r.tipo, base64: base64(r.bytes) })) };
};
window.faltam = async (endereco, paginas) => palavrasQueFaltam(palavrasDoWord(new Pacote(new Uint8Array(await (await fetch(endereco)).arrayBuffer()))), paginas);
