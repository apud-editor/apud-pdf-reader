// OS COMANDOS DA LEITURA, para a barra, o sumário, a busca e quem mais precisar. Funcionam com o `leitura` que cada
// encaixe recebe, estejam as folhas na tela ou não:
//
//   const comandos = comandosDe(leitura);
//   comandos.irPara({ pagina: 12 });
//   const pagina = useVista(leitura, (v) => v.pagina);
import { useSyncExternalStore } from "react";
import type { Lugar } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { mesaDe, type Ida, type Vista } from "./mesa.ts";
import type { Ponto } from "./medidas.ts";

export type { Ajuste, Ida, Vista } from "./mesa.ts";

export interface ComandosDaLeitura {
  /** Onde a pessoa está, em que zoom, e as páginas que não abriram. */
  vista(): Vista;
  /** Avisa a cada mudança da vista (rolar também muda). Devolve como parar de ouvir. */
  ouvir(aviso: () => void): () => void;
  irPara(lugar: Lugar, ida?: Ida): void;
  /** 1 é 100%. `ponto`, em pixels da janela das folhas, é o que fica parado. */
  mudarZoom(zoom: number, ponto?: Ponto): void;
  aumentar(): void;
  diminuir(): void;
  ajustarLargura(): void;
  paginaInteira(): void;
}

export const comandosDe = (leitura: Pick<Leitura, "pdf">): ComandosDaLeitura => mesaDe(leitura.pdf);

/** Um pedaço da vista, para a tela: só redesenha quando ele muda. Devolva um valor simples (número, texto). */
export function useVista<T>(leitura: Pick<Leitura, "pdf">, qual: (v: Vista) => T): T {
  const c = comandosDe(leitura);
  return useSyncExternalStore(c.ouvir, () => qual(c.vista()));
}
