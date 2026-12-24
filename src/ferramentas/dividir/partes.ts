// ONDE UM PDF SE DIVIDE. Um corte é o número da página depois da qual a tesoura passa.
export interface Opcoes {
  modo: "escolho" | "tantas";
  /** Os cortes que a pessoa fez, e em que PDF: num outro, eles não valem. */
  cortes: { caminho: string; depois: readonly number[] } | null;
  cada: number;
}

interface Qual {
  caminho: string;
  paginas: number;
}

export interface Parte {
  de: number;
  ate: number;
}

/** De começo, um corte no meio: mostra o que a ferramenta faz, e é só clicar para tirar. */
export function cortesDe({ caminho, paginas }: Qual, { modo, cortes, cada }: Opcoes): number[] {
  if (modo === "tantas") return Array.from({ length: Math.ceil(paginas / cada) - 1 }, (_, i) => (i + 1) * cada);
  if (cortes?.caminho === caminho) return cortes.depois.filter((n) => n < paginas);
  return paginas > 1 ? [Math.ceil(paginas / 2)] : [];
}

export function partesDe(pdf: Qual, opcoes: Opcoes): Parte[] {
  const cortes = cortesDe(pdf, opcoes);
  return [0, ...cortes].map((corte, i) => ({ de: corte + 1, ate: cortes[i] ?? pdf.paginas }));
}

/** Clicar na tesoura em "De tantas em tantas" passa para "Eu escolho", a partir do que está na tela. */
export function cortar(pdf: Qual, opcoes: Opcoes, depois: number): Partial<Opcoes> {
  const cortes = new Set(cortesDe(pdf, opcoes));
  if (!cortes.delete(depois)) cortes.add(depois);
  return { modo: "escolho", cortes: { caminho: pdf.caminho, depois: [...cortes].sort((a, b) => a - b) } };
}
