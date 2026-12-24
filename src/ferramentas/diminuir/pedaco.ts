// O PEDAÇO DA PÁGINA que mostra o antes e o depois: a foto, de perto, na forma do quadro da tela.
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import { quadroNaPagina, quadroNaTela, tamanhoNaTela } from "../../leitura/medidas.ts";

/** Largura por altura. */
export const RAZAO = 8 / 7;
/** Em pontos. Mais largo que isto, o detalhe que se perdeu não aparece; mais estreito, a foto é só borrão. */
const LARGO = 380;
const ESTREITO = 180;

const entre = (menor: number, v: number, maior: number) => Math.max(menor, Math.min(v, maior));

/** Sem foto nenhuma, o alto da página, que é onde o texto começa. */
export function pedacoDaPagina(pagina: Pagina, foto: Quadro | null): Quadro {
  const { largura, altura } = tamanhoNaTela(pagina, 1);
  const cabe = Math.min(largura, altura * RAZAO);
  const f = foto && quadroNaTela(pagina, 1, foto);
  const larga = f ? Math.min(cabe, entre(ESTREITO, Math.min(f.width, f.height * RAZAO), LARGO)) : cabe;
  const alta = larga / RAZAO;
  const x = f ? entre(0, f.left + f.width / 2 - larga / 2, largura - larga) : (largura - larga) / 2;
  const y = f ? entre(0, f.top + f.height / 2 - alta / 2, altura - alta) : 0;
  return quadroNaPagina(pagina, 1, { x, y }, { x: x + larga, y: y + alta });
}
