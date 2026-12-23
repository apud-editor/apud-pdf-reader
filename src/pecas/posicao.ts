export interface Caixa {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Medidas {
  width: number;
  height: number;
}

export type Lado = "baixo" | "cima" | "direita" | "esquerda";

const contrario: Record<Lado, Lado> = { baixo: "cima", cima: "baixo", direita: "esquerda", esquerda: "direita" };
/** O que sempre sobra até a beirada da janela. */
const BEIRADA = 8;

/**
 * Onde pôr uma peça que abre ao lado de outra. Se não cabe do lado pedido e cabe do outro, vai para o outro; e nunca
 * sai da janela.
 */
export function posicionar(
  ancora: Caixa,
  peca: Medidas,
  janela: Medidas,
  { lado = "baixo", alinhar = "inicio", vao = 8 }: { lado?: Lado; alinhar?: "inicio" | "centro" | "fim"; vao?: number } = {},
): { left: number; top: number; lado: Lado } {
  const sobra: Record<Lado, number> = {
    baixo: janela.height - ancora.bottom - vao - BEIRADA,
    cima: ancora.top - vao - BEIRADA,
    direita: janela.width - ancora.right - vao - BEIRADA,
    esquerda: ancora.left - vao - BEIRADA,
  };
  const precisa = lado === "baixo" || lado === "cima" ? peca.height : peca.width;
  const outro = contrario[lado];
  const fica = sobra[lado] >= precisa || sobra[lado] >= sobra[outro] ? lado : outro;

  const ao = (inicio: number, fim: number, tamanho: number) =>
    alinhar === "inicio" ? inicio : alinhar === "fim" ? fim - tamanho : (inicio + fim - tamanho) / 2;
  const dentro = (valor: number, tamanho: number, total: number) => Math.max(BEIRADA, Math.min(valor, total - tamanho - BEIRADA));

  const left =
    fica === "direita" ? ancora.right + vao : fica === "esquerda" ? ancora.left - vao - peca.width : ao(ancora.left, ancora.right, peca.width);
  const top =
    fica === "baixo" ? ancora.bottom + vao : fica === "cima" ? ancora.top - vao - peca.height : ao(ancora.top, ancora.bottom, peca.height);
  return { left: Math.round(dentro(left, peca.width, janela.width)), top: Math.round(dentro(top, peca.height, janela.height)), lado: fica };
}
