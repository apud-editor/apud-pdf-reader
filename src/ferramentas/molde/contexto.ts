import { createContext, useContext } from "react";
import type { Sessao } from "./sessao.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type QualquerSessao = Sessao<any>;

export const DaSessao = createContext<QualquerSessao | null>(null);

export function usarSessao(): QualquerSessao {
  const sessao = useContext(DaSessao);
  if (!sessao) throw new Error("Só vale dentro do molde das ferramentas");
  return sessao;
}
