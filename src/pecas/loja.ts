// Uma loja pequena: um estado que não se muda por dentro, quem o troca e quem ouve. Serve para o que várias telas
// precisam saber ao mesmo tempo (as abas, o tema, os avisos).
import { useSyncExternalStore } from "react";

export interface Loja<T> {
  ler(): T;
  /** Troca o estado. Devolver o mesmo objeto quer dizer "nada mudou", e ninguém é avisado. */
  mudar(troca: (agora: T) => T): void;
  ouvir(aviso: () => void): () => void;
}

export function criarLoja<T>(inicio: T): Loja<T> {
  let agora = inicio;
  const ouvintes = new Set<() => void>();
  return {
    ler: () => agora,
    mudar(troca) {
      const nova = troca(agora);
      if (Object.is(nova, agora)) return;
      agora = nova;
      for (const avisa of [...ouvintes]) avisa();
    },
    ouvir(aviso) {
      ouvintes.add(aviso);
      return () => void ouvintes.delete(aviso);
    },
  };
}

export const usarLoja = <T>(loja: Loja<T>): T => useSyncExternalStore(loja.ouvir, loja.ler);
