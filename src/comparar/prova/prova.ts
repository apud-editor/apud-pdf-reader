// A página de prova: compara dois PDFs num Chrome de verdade, com o reconhecimento de texto quando se pede.
import { lendo } from "../../conversor/prova/lendo.ts";
import { comparar, type Resultado } from "../index.ts";

export interface Prova {
  comparar(antigo: string, novo: string, comReconhecimento?: boolean): Promise<Resultado>;
  /** Quanto demorou a parar, em milissegundos, mandando parar depois de tantas páginas. */
  cancelar(antigo: string, novo: string, depoisDe: number): Promise<number>;
}

const baixar = async (endereco: string) => (await fetch(endereco)).arrayBuffer();

const prova: Prova = {
  async comparar(antigo, novo, comReconhecimento) {
    const [a, b] = await Promise.all([baixar(antigo), baixar(novo)]);
    if (!comReconhecimento) return comparar({ antigo: { pdf: a }, novo: { pdf: b } });
    return lendo(a.slice(0), (daqui) => lendo(b.slice(0), (dela) => comparar({ antigo: { pdf: a, reconhecido: daqui }, novo: { pdf: b, reconhecido: dela } })));
  },
  async cancelar(antigo, novo, depoisDe) {
    const [a, b] = await Promise.all([baixar(antigo), baixar(novo)]);
    const parar = new AbortController();
    let quando = 0;
    try {
      await comparar({ antigo: { pdf: a }, novo: { pdf: b }, parar: parar.signal, aoAndar(feitas) {
        if (feitas < depoisDe || quando) return;
        quando = performance.now();
        parar.abort();
      } });
      return -1;
    } catch {
      return performance.now() - quando;
    }
  },
};

Object.assign(window, { prova });
