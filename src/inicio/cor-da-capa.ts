// A COR DO DESTAQUE sai da capa: a cor mais presente nela, clareada até a letra escura se ler bem.

type Rgb = readonly [number, number, number];

/** A letra do tema claro (--texto): o destaque é claro nos dois temas, como a capa. */
export const LETRA: Rgb = [0x26, 0x26, 0x26];
/** O mínimo da norma de acessibilidade (WCAG, AA) para texto comum. */
export const CONTRASTE = 4.5;
/** Para uma capa toda branca, preta ou cinza: um cinza claro e um pouco quente. */
const SEM_COR: Rgb = [0xe9, 0xe8, 0xe4];

const luz = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contraste = (a: Rgb, b: Rgb) => {
  const [x, y] = [luz(a), luz(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** Mistura branco, de 2 em 2 por cento, até a letra ter o contraste pedido. */
export function clarear(cor: Rgb): Rgb {
  for (let branco = 0; ; branco += 0.02) {
    const c = cor.map((v) => Math.round(v + (255 - v) * branco)) as unknown as Rgb;
    if (branco >= 1 || contraste(c, LETRA) >= CONTRASTE) return c;
  }
}

/** Um pouco mais forte que a da capa: sem isto, uma capa de uma cor só some no destaque. */
export const encorpar = (cor: Rgb): Rgb => {
  const clara = Math.max(...cor);
  return cor.map((v) => Math.max(0, Math.round((v - (clara - v) * 0.3) * 0.93))) as unknown as Rgb;
};

/** `pixels` como o canvas os dá: vermelho, verde, azul e transparência, um byte cada. */
export function corDosPixels(pixels: ArrayLike<number>): Rgb {
  // Junta os parecidos em caixas de 32 tons. Pesa mais a caixa com muitos pixels e com cor de verdade.
  const caixas = new Map<number, { quantos: number; soma: [number, number, number] }>();
  let total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    total++;
    if (Math.max(r, g, b) - Math.min(r, g, b) < 14) continue;
    const qual = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
    const caixa = caixas.get(qual) ?? { quantos: 0, soma: [0, 0, 0] };
    caixa.quantos++;
    caixa.soma[0] += r;
    caixa.soma[1] += g;
    caixa.soma[2] += b;
    caixas.set(qual, caixa);
  }
  let melhor: { peso: number; cor: Rgb } | null = null;
  let comCor = 0;
  for (const { quantos, soma } of caixas.values()) {
    comCor += quantos;
    const cor = soma.map((s) => s / quantos) as unknown as Rgb;
    const peso = quantos * (40 + Math.max(...cor) - Math.min(...cor));
    if (!melhor || peso > melhor.peso) melhor = { peso, cor };
  }
  // Um logotipo num canto não faz a cor da capa.
  return melhor && comCor / total >= 0.02 ? melhor.cor : SEM_COR;
}

export const corDoDestaque = (pixels: ArrayLike<number>): string => `rgb(${clarear(encorpar(corDosPixels(pixels))).join(", ")})`;
