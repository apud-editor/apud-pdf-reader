// A ORDEM DOS CAMPOS E OS QUE FALTAM. Só contas: não conhece a tela.
import type { Campo, LugarDoCampo } from "../contratos/formulario.ts";

/** Onde o foco para: um lugar de um campo ou, nas bolinhas, um grupo delas. */
export interface Parada {
  campo: Campo;
  /** Os lugares deste campo nesta parada. Nas bolinhas, todas as da mesma página. */
  lugares: readonly LugarDoCampo[];
}

/** Um campo só de leitura já está certo na imagem da página, e fica nela. */
export const naTela = (c: Campo) => !c.soLeitura;
const recebeFoco = (c: Campo) => naTela(c) && c.tipo !== "assinatura";

const vezDe = (p: Parada) => p.lugares[0]!.ordem;

export function paradasDe(campos: readonly Campo[], pagina?: number): Parada[] {
  const paradas: Parada[] = [];
  for (const campo of campos) {
    const lugares = campo.lugares.filter((l) => pagina === undefined || l.pagina === pagina).sort((a, b) => a.ordem - b.ordem);
    if (campo.tipo !== "opcoes") paradas.push(...lugares.map((l) => ({ campo, lugares: [l] })));
    else for (const p of new Set(lugares.map((l) => l.pagina))) paradas.push({ campo, lugares: lugares.filter((l) => l.pagina === p) });
  }
  return paradas.sort((a, b) => vezDe(a) - vezDe(b));
}

/** Qual das bolinhas recebe o foco: a escolhida ou a primeira. */
export const entradaDe = ({ campo, lugares }: Parada): LugarDoCampo => lugares.find((l) => l.estado !== null && campo.valor.includes(l.estado)) ?? lugares[0]!;

const acha = (paradas: readonly Parada[], noPdfJs: string | null) => paradas.findIndex((p) => p.lugares.some((l) => l.noPdfJs === noPdfJs));

/** A parada seguinte à deste lugar, ou a anterior, na ordem do PDF e por todas as páginas. */
export function vizinha(campos: readonly Campo[], noPdfJs: string, sentido: 1 | -1): Parada | null {
  const paradas = paradasDe(campos.filter(recebeFoco));
  const i = acha(paradas, noPdfJs);
  return i < 0 ? null : (paradas[i + sentido] ?? null);
}

/**
 * Se o campo conta como um que se espera ver preenchido. Não contam: a caixa de marcar, porque vazia também é uma
 * resposta; a senha, que nunca fica no PDF; e a assinatura, que aqui ainda não se faz.
 */
const conta = (c: Campo) => recebeFoco(c) && c.tipo !== "marcar" && !c.senha;
const vazio = (c: Campo) => c.valor.every((v) => !v.trim());

export const osQueContam = (campos: readonly Campo[]) => campos.filter(conta);
export const osQueFaltam = (campos: readonly Campo[]) => campos.filter((c) => conta(c) && vazio(c));

/** O próximo que falta, depois do último em que a pessoa esteve; sem ele, a partir da página que ela lê. No fim, volta ao primeiro. */
export function proximoQueFalta(campos: readonly Campo[], ultimo: string | null, pagina: number): Parada | null {
  const paradas = paradasDe(campos.filter(recebeFoco));
  const onde = acha(paradas, ultimo);
  const faltam = paradas.filter((p) => conta(p.campo) && vazio(p.campo));
  const adiante = onde < 0 ? faltam.find((p) => p.lugares[0]!.pagina >= pagina) : faltam.find((p) => vezDe(p) > vezDe(paradas[onde]!));
  return adiante ?? faltam[0] ?? null;
}
