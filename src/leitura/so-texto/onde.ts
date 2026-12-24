// O MESMO PONTO NOS DOIS MODOS. A página e o texto corrido não têm medidas em comum: as linhas quebram em outro lugar, a
// palavra partida se emenda, o cabeçalho some. O que os dois têm igual é a sequência das letras, e é por ela que se acha,
// de um lado, a linha que a pessoa lia do outro.
import type { Pagina } from "../../contratos/pdf.ts";
import { pontoNaTela } from "../medidas.ts";
import type { TextoDaPagina } from "../texto/linhas.ts";

/** Só as letras e os números de um texto, em minúsculas e sem acento, e de que ponto dele veio cada uma. */
export function soLetras(texto: string): { letras: string; de: number[] } {
  let letras = "";
  const de: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const limpa = texto[i]!.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    letras += limpa;
    for (let k = 0; k < limpa.length; k++) de.push(i);
  }
  return { letras, de };
}

const TAMANHOS = [240, 120, 60, 30, 14];

/**
 * Onde começa, em `texto`, o que começa em `ponto` de `outro`. Procura um trecho comprido e vai encurtando: ele pode
 * passar do fim da página, ou ter uma nota no meio. Se há mais de um igual, vale o mais perto da mesma altura.
 */
export function acharIgual(texto: string, outro: string, ponto: number): number {
  const altura = outro.length ? ponto / outro.length : 0;
  let antes = "";
  for (const tamanho of TAMANHOS) {
    const trecho = outro.slice(ponto, ponto + tamanho);
    if (trecho.length < 6 && trecho.length < outro.length) return -1;
    if (trecho === antes) continue;
    antes = trecho;
    let melhor = -1;
    for (let i = texto.indexOf(trecho); i >= 0; i = texto.indexOf(trecho, i + 1)) if (melhor < 0 || Math.abs(i / texto.length - altura) < Math.abs(melhor / texto.length - altura)) melhor = i;
    if (melhor >= 0) return melhor;
  }
  return -1;
}

export interface LinhaNaTela {
  /** Em pixels a partir do alto da folha, a 100% da escala 1, como a pessoa a vê. */
  topo: number;
  pe: number;
  esquerda: number;
  /** A primeira letra dela em `PaginaEmLetras.letras`. */
  letra: number;
}

export interface PaginaEmLetras {
  letras: string;
  linhas: LinhaNaTela[];
}

/** As linhas de uma página, do jeito que aparecem nela, já girada. */
export function emLetras(pagina: Pagina, texto: TextoDaPagina): PaginaEmLetras {
  let letras = "";
  const linhas = texto.linhas.flatMap((l): LinhaNaTela[] => {
    const dela = soLetras(l.texto).letras;
    if (!dela) return [];
    const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
    const cantos = [l.de, l.ate].flatMap((s) => [l.baixo, l.alto].map((t) => pontoNaTela(pagina, 1, { x: s * cos - t * sen, y: s * sen + t * cos })));
    const letra = letras.length;
    letras += dela;
    return [{ topo: Math.min(...cantos.map((c) => c.y)), pe: Math.max(...cantos.map((c) => c.y)), esquerda: Math.min(...cantos.map((c) => c.x)), letra }];
  });
  return { letras, linhas };
}

/** As linhas a partir de uma altura da folha, da que a pessoa lê para baixo. Em duas colunas, a da esquerda vem antes. */
export function linhasDesde({ linhas }: PaginaEmLetras, altura: number): LinhaNaTela[] {
  return linhas
    .filter((l) => (l.topo + l.pe) / 2 >= altura)
    .sort((a, b) => (Math.abs(a.topo - b.topo) < (a.pe - a.topo) / 2 ? a.esquerda - b.esquerda : a.topo - b.topo));
}

/** A linha em que está uma letra. */
export function linhaDaLetra({ linhas }: PaginaEmLetras, letra: number): LinhaNaTela | null {
  return linhas.findLast((l) => l.letra <= letra) ?? null;
}
