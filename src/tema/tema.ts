// O jeito de ver que a pessoa escolheu, guardado neste computador. O tema do programa e a cor da página moram também nos
// atributos `data-tema` e `data-pagina` da página, onde tema.css os lê.
import { criarLoja, usarLoja } from "../pecas/loja.ts";

export const TEMAS = ["claro", "escuro", "windows"] as const;
export type Tema = (typeof TEMAS)[number];
export const CORES_DA_PAGINA = ["branca", "papel", "escura"] as const;
export type CorDaPagina = (typeof CORES_DA_PAGINA)[number];
export const MARGENS = ["inteiras", "cortadas"] as const;
export type Margens = (typeof MARGENS)[number];
/** Quantas páginas lado a lado. */
export const JUNTAS = [1, 2] as const;
export type Juntas = (typeof JUNTAS)[number];
/** Os tamanhos da letra do "Só o texto", em pixels. */
export const LETRAS = [14, 16, 18, 20, 22, 24, 27, 30, 34, 38, 44] as const;

export interface Aparencia {
  tema: Tema;
  pagina: CorDaPagina;
  margens: Margens;
  juntas: Juntas;
  letra: number;
}

const CHAVE = "leitor:aparencia";
export const PADRAO: Aparencia = { tema: "claro", pagina: "branca", margens: "inteiras", juntas: 1, letra: 22 };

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
    margens: MARGENS.find((m) => m === g?.margens) ?? PADRAO.margens,
    juntas: JUNTAS.find((j) => j === g?.juntas) ?? PADRAO.juntas,
    letra: LETRAS.find((l) => l === g?.letra) ?? PADRAO.letra,
  };
}

const doWindows = (pergunta: string) => (typeof matchMedia === "undefined" ? null : matchMedia(pergunta));
const windowsEscuro = doWindows("(prefers-color-scheme: dark)");
/** Um tema de contraste do Windows está ligado: o fundo é o que a pessoa escolheu lá, e não o do programa. */
const altoContraste = doWindows("(forced-colors: active)");
const loja = criarLoja(lerGuardada(localStorage.getItem(CHAVE)));

/** O tema que está valendo, já resolvido o "igual ao Windows" e o alto contraste, em que o fundo é o de lá. */
export const temaNaTela = ({ tema }: Pick<Aparencia, "tema">, escuro = !!windowsEscuro?.matches, contraste = !!altoContraste?.matches): "claro" | "escuro" =>
  tema === "windows" || contraste ? (escuro ? "escuro" : "claro") : tema;

function aplicar() {
  const a = loja.ler();
  document.documentElement.dataset.tema = temaNaTela(a);
  document.documentElement.dataset.pagina = a.pagina;
}
aplicar();
loja.ouvir(aplicar);
windowsEscuro?.addEventListener("change", aplicar);
altoContraste?.addEventListener("change", aplicar);

export const aparencia = loja.ler;
export const usarAparencia = () => usarLoja(loja);

/** Escolher Escuro põe também a página escura; voltar ao Claro a tira. A pessoa pode trocar a página depois. */
export function mudarPrograma(tema: "claro" | "escuro") {
  const { pagina } = loja.ler();
  mudarAparencia({ tema, pagina: tema === "escuro" ? "escura" : pagina === "escura" ? "branca" : pagina });
}

export function mudarAparencia(nova: Partial<Aparencia>) {
  loja.mudar((a) => ({ ...a, ...nova }));
  localStorage.setItem(CHAVE, JSON.stringify(loja.ler()));
}
