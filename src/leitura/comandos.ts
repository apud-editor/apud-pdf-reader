// OS COMANDOS DA LEITURA, para a barra, o sumário, a busca e quem mais precisar. Funcionam com o `leitura` que cada
// encaixe recebe, estejam as folhas na tela ou não:
//
//   const comandos = comandosDe(leitura);
//   comandos.irPara({ pagina: 12 });
//   const pagina = useVista(leitura, (v) => v.pagina);
//
// No "Só o texto" os mesmos comandos valem para ele: `irPara` acha o ponto no texto, e aumentar e diminuir mudam a letra
// (`vista().letra`). O que só existe na página (procurar, grifar) chama antes `voltarAPagina()`.
import { useSyncExternalStore } from "react";
import type { Lugar, PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { usarLoja } from "../pecas/loja.ts";
import { mesaDe, type Ida, type Vista } from "./mesa.ts";
import type { Ponto } from "./medidas.ts";
import { mesaDoTexto } from "./so-texto/mesa-do-texto.ts";

export type { Ajuste, Ida, Vista } from "./mesa.ts";

export interface ComandosDaLeitura {
  /** Onde a pessoa está, em que zoom, e as páginas que não abriram. */
  vista(): Vista;
  /** Avisa a cada mudança da vista (rolar também muda). Devolve como parar de ouvir. */
  ouvir(aviso: () => void): () => void;
  irPara(lugar: Lugar, ida?: Ida): void;
  /** À página seguinte (1) ou à anterior (-1), contando de onde a pessoa está ou de `de`. Com duas na tela, anda de duas em duas. Devolve aquela a que foi. */
  virar(sentido: 1 | -1, de?: number): number;
  /** 1 é 100%. `ponto`, em pixels da janela das folhas, é o que fica parado. */
  mudarZoom(zoom: number, ponto?: Ponto): void;
  aumentar(): void;
  diminuir(): void;
  ajustarLargura(): void;
  paginaInteira(): void;
  /** Troca a página pelo texto corrido, na mesma linha. */
  verSoTexto(): Promise<void>;
  /** Volta à página, na mesma linha. Se já se está nela, não faz nada. */
  voltarAPagina(): Promise<void>;
}

const todos = new WeakMap<PdfAberto, ComandosDaLeitura>();

/** Sempre os mesmos para o mesmo PDF. */
export function comandosDe({ pdf }: Pick<Leitura, "pdf">): ComandosDaLeitura {
  let c = todos.get(pdf);
  if (!c) {
    const [folhas, texto] = [mesaDe(pdf), mesaDoTexto(pdf)];
    const agora = () => (texto.aberto.ler() ? texto : folhas);
    c = {
      vista: () => agora().vista(),
      ouvir(aviso) {
        const parar = [folhas.ouvir(aviso), texto.ouvir(aviso), texto.aberto.ouvir(aviso)];
        return () => parar.forEach((f) => f());
      },
      irPara: (lugar, ida) => agora().irPara(lugar, ida),
      virar: (sentido, de) => agora().virar(sentido, de),
      mudarZoom: (zoom, ponto) => agora().mudarZoom(zoom, ponto),
      aumentar: () => agora().aumentar(),
      diminuir: () => agora().diminuir(),
      ajustarLargura: () => agora().ajustarLargura(),
      paginaInteira: () => agora().paginaInteira(),
      verSoTexto: () => texto.entrar(),
      voltarAPagina: () => texto.sair(),
    };
    todos.set(pdf, c);
  }
  return c;
}

/** Um pedaço da vista, para a tela: só redesenha quando ele muda. Devolva um valor simples (número, texto). */
export function useVista<T>(leitura: Pick<Leitura, "pdf">, qual: (v: Vista) => T): T {
  const c = comandosDe(leitura);
  return useSyncExternalStore(c.ouvir, () => qual(c.vista()));
}

/** Se a pessoa está no "Só o texto". */
export const useSoTexto = (leitura: Pick<Leitura, "pdf">): boolean => usarLoja(mesaDoTexto(leitura.pdf).aberto);
