import { useSyncExternalStore } from "react";
import { criarLoja, usarLoja } from "../pecas/loja.ts";

// A barra lateral aberta ou recolhida. A escolha da pessoa fica guardada; na janela estreita a barra começa recolhida, e
// abrir ali vale só para aquele momento.
const CHAVE = "leitor:lateral";
const loja = criarLoja({ recolhida: localStorage.getItem(CHAVE) === "recolhida", abertaNaEstreita: false });

const estreita = typeof matchMedia === "undefined" ? null : matchMedia("(max-width: 899px)");
estreita?.addEventListener("change", () => loja.mudar((l) => ({ ...l, abertaNaEstreita: false })));
const ouvirEstreita = (aviso: () => void) => {
  estreita?.addEventListener("change", aviso);
  return () => estreita?.removeEventListener("change", aviso);
};
const ehEstreita = () => !!estreita?.matches;

export function usarLateralFina(): boolean {
  const { recolhida, abertaNaEstreita } = usarLoja(loja);
  return useSyncExternalStore(ouvirEstreita, ehEstreita) ? !abertaNaEstreita : recolhida;
}

export function alternarLateral() {
  if (ehEstreita()) return loja.mudar((l) => ({ ...l, abertaNaEstreita: !l.abertaNaEstreita }));
  loja.mudar((l) => ({ ...l, recolhida: !l.recolhida }));
  localStorage.setItem(CHAVE, loja.ler().recolhida ? "recolhida" : "aberta");
}
