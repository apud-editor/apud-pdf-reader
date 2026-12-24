// Montar o Word de milhares de anotações leva um tempo: fora da tela, para ela não parar.
import { montarWord, type ParaOWord } from "./word.ts";

self.onmessage = async ({ data }: MessageEvent<ParaOWord>) => {
  try {
    const feito = await montarWord(data);
    self.postMessage({ feito }, { transfer: [feito] });
  } catch (erro) {
    self.postMessage({ erro: String(erro) });
  }
};
