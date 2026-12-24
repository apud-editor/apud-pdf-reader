// AS CONTAS DE "PDF EM IMAGENS": o tamanho de cada imagem em pontos e o nome de cada arquivo.

export type Formato = "jpg" | "png";
export type Qualidade = "boa" | "alta";

/** Pontos por polegada. "Boa" serve à tela e ao envio por mensagem; "Alta", a imprimir. */
export const DPI: Record<Qualidade, number> = { boa: 150, alta: 300 };
/** Só no JPG: de 0 a 1. O PNG não perde nada. */
export const DO_JPG: Record<Qualidade, number> = { boa: 0.85, alta: 0.92 };

/** O que uma imagem pode ter sem estourar a memória: 40 milhões de pontos são 160 MB abertos. Uma folha A2 em "Alta" cabe. */
export const MAIOR_AREA = 40e6;
export const MAIOR_LADO = 16_000;

/** Quantos pontos por polegada a página leva de fato. Menos que o pedido quando ela é enorme. */
export function dpiDaPagina({ largura, altura }: { largura: number; altura: number }, pedido: number): number {
  const [l, a] = [(largura * pedido) / 72, (altura * pedido) / 72];
  const cabe = Math.min(1, Math.sqrt(MAIOR_AREA / (l * a)), MAIOR_LADO / Math.max(l, a));
  return pedido * cabe;
}

/**
 * "Horta em vasos 01.jpg". Os zeros na frente põem os arquivos em ordem na pasta. Um PDF de uma página só não leva
 * número.
 */
export function nomeDaImagem(base: string, pagina: number, total: number, formato: Formato): string {
  const numero = total === 1 ? "" : ` ${String(pagina).padStart(Math.max(2, String(total).length), "0")}`;
  return `${base}${numero}.${formato}`;
}
