// As palavras lidas viram a camada de texto da página, nas medidas do PDF.
import type { Bloco } from "../contratos/reconhecer.ts";
import type { Pagina, Quadro, Trecho } from "../contratos/pdf.ts";
import type { Caixa, Tamanho } from "./imagem.ts";

/**
 * De um ponto da imagem para pontos do PDF. A imagem é a página desenhada inteira, como aparece na tela (já com o
 * giro dela); o PDF mede sem giro, com a origem embaixo, à esquerda.
 */
function quadroNaPagina(c: Caixa, imagem: Tamanho, pagina: Pagina): Quadro {
  const { largura, altura, giro } = pagina;
  const deLado = giro === 90 || giro === 270;
  const sx = (deLado ? altura : largura) / imagem.largura;
  const sy = (deLado ? largura : altura) / imagem.altura;
  const ponto = (x: number, y: number): [number, number] => {
    const u = x * sx;
    const v = y * sy;
    if (giro === 90) return [v, u];
    if (giro === 180) return [largura - u, v];
    if (giro === 270) return [largura - v, altura - u];
    return [u, altura - v];
  };
  const [ax, ay] = ponto(c.x1, c.y1);
  const [bx, by] = ponto(c.x2, c.y2);
  return { x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) };
}

/**
 * Um trecho por palavra, na ordem de leitura. Dentro da linha, o texto leva o espaço que vem depois, para
 * selecionar e copiar não colar as palavras.
 */
export function paraTrechos(blocos: readonly Bloco[], imagem: Tamanho, pagina: Pagina): Trecho[] {
  return blocos.flatMap((b) =>
    b.linhas.flatMap((l) =>
      l.palavras.map((p, i) => {
        const fimDaLinha = i === l.palavras.length - 1;
        return { texto: fimDaLinha ? p.texto : `${p.texto} `, quadro: quadroNaPagina(p, imagem, pagina), fimDaLinha };
      }),
    ),
  );
}
