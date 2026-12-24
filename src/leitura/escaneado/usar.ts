import { useSyncExternalStore } from "react";
import type { Leitura } from "../../encaixes/index.ts";
import { reconhecimentoDe, type Fase } from "./reconhecimento.ts";
import { textoLidoDe } from "./texto-lido.ts";

const NADA = () => () => {};

/** Falso enquanto todas as páginas são imagens e nenhuma foi lida. */
export function usarTemTexto(leitura: Leitura): boolean {
  const lido = textoLidoDe(leitura.pdf);
  return useSyncExternalStore(leitura.pdf.aoMudarTexto ?? NADA, () => !leitura.escaneado || !!lido?.temTexto);
}

/** Em que pé está o reconhecimento, e como começar. */
export function usarReconhecimento(leitura: Leitura): { fase: Fase; comecar: () => void } {
  const r = reconhecimentoDe(leitura);
  const fase = useSyncExternalStore(r?.ouvir ?? NADA, () => r?.fase.ler() ?? "nada");
  return { fase, comecar: () => void r?.comecar() };
}
