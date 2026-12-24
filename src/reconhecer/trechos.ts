// As linhas lidas viram a camada de texto da página, do mesmo jeito que o texto escrito num PDF (leitura/motor/trechos.ts).
import type { Trecho } from "../contratos/pdf.ts";
import type { LinhaLida } from "../contratos/reconhecer.ts";
import { ABAIXO, ACIMA } from "./linhas.ts";

/** Um trecho por palavra, na ordem de leitura. O texto leva o espaço que vem depois, e o quadro vai até a palavra seguinte. */
export function paraTrechos(linhas: readonly LinhaLida[]): Trecho[] {
  return linhas.flatMap((l) => {
    const rad = (l.angulo * Math.PI) / 180;
    const [cos, sen] = [Math.cos(rad), Math.sin(rad)];
    const altura = (ACIMA + ABAIXO) * l.tamanho;
    const canto = (aoLongo: number, paraCima: number) => ({ x: l.x + aoLongo * cos - paraCima * sen, y: l.y + aoLongo * sen + paraCima * cos });
    return l.palavras.map(([texto, de, mede], i): Trecho => {
      const seguinte = l.palavras[i + 1];
      const ate = seguinte ? Math.max(de + mede, seguinte[1]) : de + mede;
      const [baixo, alto] = [-ABAIXO * l.tamanho, ACIMA * l.tamanho];
      const cantos = [canto(de, baixo), canto(ate, baixo), canto(de, alto), canto(ate, alto)];
      const [xs, ys] = [cantos.map((c) => c.x), cantos.map((c) => c.y)];
      return {
        texto: seguinte ? `${texto} ` : texto,
        quadro: { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) },
        fimDaLinha: !seguinte,
        ...(l.angulo ? { inclinado: { ...cantos[0]!, angulo: l.angulo, comprimento: ate - de, altura } } : {}),
      };
    });
  });
}
