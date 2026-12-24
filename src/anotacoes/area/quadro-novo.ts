// AS CONTAS DE QUEM DESENHA NA FOLHA: marcar, mover e esticar um retângulo sem sair dela. Tudo em pixels da folha.
import type { Caixa, Ponto } from "../../leitura/medidas.ts";

export interface Folha {
  largura: number;
  altura: number;
}

/** Menos que isto foi um clique, e não um pedaço da página. */
export const MENOR = 8;

const entre = (v: number, de: number, ate: number) => Math.min(Math.max(v, de), Math.max(de, ate));

export const naFolha = (p: Ponto, folha: Folha): Ponto => ({ x: entre(p.x, 0, folha.largura), y: entre(p.y, 0, folha.altura) });

/** O retângulo entre os dois pontos, em qualquer ordem. O que passou da folha fica na beirada dela. */
export function entrePontos(um: Ponto, outro: Ponto, folha: Folha): Caixa {
  const [a, b] = [naFolha(um, folha), naFolha(outro, folha)];
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** Muda de lugar, sem mudar de tamanho nem sair da folha. */
export const mover = (c: Caixa, dx: number, dy: number, folha: Folha): Caixa => ({
  ...c,
  left: entre(c.left + dx, 0, folha.largura - c.width),
  top: entre(c.top + dy, 0, folha.altura - c.height),
});

/** Por onde se estica: -1 é a esquerda ou o alto; 1, a direita ou o pé; 0, aquele lado não se mexe. */
export interface Alca {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

export const ALCAS: readonly Alca[] = ([-1, 0, 1] as const).flatMap((y) => ([-1, 0, 1] as const).map((x) => ({ x, y }))).filter(({ x, y }) => x || y);

/** Puxa uma alça. O lado oposto não sai do lugar, e a área nunca vira do avesso. */
export function esticar(c: Caixa, { x, y }: Alca, dx: number, dy: number, folha: Folha, menor = MENOR): Caixa {
  const eixo = (de: number, tamanho: number, lado: number, d: number, fim: number): [number, number] => {
    const ate = de + tamanho;
    if (lado < 0) {
      const novo = entre(de + d, Math.min(0, de), ate - Math.min(menor, tamanho));
      return [novo, ate - novo];
    }
    return lado > 0 ? [de, entre(ate + d, de + Math.min(menor, tamanho), Math.max(fim, ate)) - de] : [de, tamanho];
  };
  const [left, width] = eixo(c.left, c.width, x, dx, folha.largura);
  const [top, height] = eixo(c.top, c.height, y, dy, folha.altura);
  return { left, top, width, height };
}

/** Quanto cada seta anda. Com Ctrl, de um em um, para acertar. */
const PASSO = 10;
export function passoDaSeta(e: { key: string; ctrlKey: boolean }): Ponto | null {
  const n = e.ctrlKey ? 1 : PASSO;
  if (e.key === "ArrowLeft") return { x: -n, y: 0 };
  if (e.key === "ArrowRight") return { x: n, y: 0 };
  if (e.key === "ArrowUp") return { x: 0, y: -n };
  return e.key === "ArrowDown" ? { x: 0, y: n } : null;
}
