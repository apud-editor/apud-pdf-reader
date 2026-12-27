// UMA LOJA QUE FICA NESTE COMPUTADOR, de uma vez para a outra. Perder um favorito é perder algo da pessoa: o que não se
// consegue ler é posto de lado, e não por cima, e o que não se consegue gravar é dito na hora.
import { avisar } from "./Aviso.tsx";
import { criarLoja, type Loja } from "./loja.ts";

/** `ler` devolve nulo quando o que está guardado não é o que se esperava. */
export function guardado<T>(chave: string, vazio: T, ler: (lido: unknown) => T | null, naoGravou?: string): Loja<T> {
  let inicio = vazio;
  const texto = localStorage.getItem(chave);
  if (texto !== null) {
    try {
      const lido = ler(JSON.parse(texto));
      if (lido === null) throw new Error("não é o que se esperava");
      inicio = lido;
    } catch (erro) {
      console.warn(chave, erro);
      localStorage.setItem(`${chave}:estragado`, texto);
    }
  }
  const loja = criarLoja(inicio);
  loja.ouvir(() => {
    try {
      localStorage.setItem(chave, JSON.stringify(loja.ler()));
    } catch (erro) {
      console.warn(chave, erro);
      if (naoGravou) avisar({ id: chave, texto: naoGravou, naoGravou: true });
    }
  });
  return loja;
}
