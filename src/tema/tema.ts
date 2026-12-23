// O tema do programa e a cor da página são duas escolhas da pessoa. Moram nos atributos `data-tema` e `data-pagina` da
// página, onde tema.css as lê, e ficam guardadas neste computador.
import { criarLoja, usarLoja } from "../pecas/loja.ts";

export const TEMAS = ["claro", "escuro", "windows"] as const;
export type Tema = (typeof TEMAS)[number];
export const CORES_DA_PAGINA = ["branca", "papel", "escura"] as const;
export type CorDaPagina = (typeof CORES_DA_PAGINA)[number];

export interface Aparencia {
  tema: Tema;
  pagina: CorDaPagina;
}

const CHAVE = "leitor:aparencia";
const PADRAO: Aparencia = { tema: "claro", pagina: "branca" };

/** O que estiver guardado e não servir (ou faltar) vira o de sempre. */
export function lerGuardada(texto: string | null): Aparencia {
  let g: Partial<Aparencia> | null = null;
  try {
    g = JSON.parse(texto ?? "null");
  } catch {
    // Guardado pela metade: começa do de sempre.
  }
  return {
    tema: TEMAS.find((t) => t === g?.tema) ?? PADRAO.tema,
    pagina: CORES_DA_PAGINA.find((p) => p === g?.pagina) ?? PADRAO.pagina,
  };
}

const windowsEscuro = typeof matchMedia === "undefined" ? null : matchMedia("(prefers-color-scheme: dark)");
const loja = criarLoja(lerGuardada(localStorage.getItem(CHAVE)));

/** O tema que está valendo, já resolvido o "igual ao Windows". */
export const temaNaTela = ({ tema }: Aparencia, escuro = !!windowsEscuro?.matches): "claro" | "escuro" =>
  tema === "windows" ? (escuro ? "escuro" : "claro") : tema;

function aplicar() {
  const a = loja.ler();
  document.documentElement.dataset.tema = temaNaTela(a);
  document.documentElement.dataset.pagina = a.pagina;
}
aplicar();
loja.ouvir(aplicar);
windowsEscuro?.addEventListener("change", aplicar);

export const aparencia = loja.ler;
export const usarAparencia = () => usarLoja(loja);

export function mudarAparencia(nova: Partial<Aparencia>) {
  loja.mudar((a) => ({ ...a, ...nova }));
  localStorage.setItem(CHAVE, JSON.stringify(loja.ler()));
}
