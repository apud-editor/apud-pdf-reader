// ANTES DE O PROGRAMA FECHAR, ou de se atualizar: pergunta o que fazer com os PDFs por salvar. Com um só, a pergunta é a da
// aba dele, que vem para a frente. Com vários, é uma janela só (SalvarAntesDeSair.tsx).
import { abas, ativarAba } from "../../moldura/abas.ts";
import { criarLoja } from "../../pecas/loja.ts";
import { janelaDoPrograma } from "../../ponte/janela.ts";
import { perguntarCom, type Resposta } from "../../ponte/loja-no-pdf.ts";
import { entregarTudo } from "../entregar.ts";
import type { LojaDaAba } from "./loja-da-aba.ts";

/** "copiou" é também não salvar: o que a pessoa fez está na cópia, e o original fica como estava. */
export type RespostaDaAba = "salvou" | "descartou" | "voltou";

export interface AbaAberta {
  id: string;
  /** Sem o ".pdf". */
  nome: string;
  loja: Pick<LojaDaAba, "porSalvar" | "salvar" | "descartar" | "retomar">;
  /** Faz a pergunta na aba. */
  perguntar(): Promise<RespostaDaAba>;
}

const abertas = new Set<AbaAberta>();
/** A aba diz que está aberta e sabe perguntar. Devolve como sair da lista. */
export function abaAberta(aba: AbaAberta): () => void {
  abertas.add(aba);
  return () => void abertas.delete(aba);
}

export interface DeVarios {
  nomes: readonly string[];
  /** As posições dos que ela quer salvar, ou nulo se voltou à leitura. */
  responder: (quais: readonly number[] | null) => void;
}
/** A pergunta sobre vários PDFs, enquanto está na tela. */
export const perguntaDeVarios = criarLoja<DeVarios | null>(null);

let naTela: AbaAberta | null = null;

const naOrdem = (a: AbaAberta) => abas().pdfs.findIndex((p) => p.id === a.id);

async function perguntar(porSalvar: readonly AbaAberta[]): Promise<{ salvar: readonly AbaAberta[]; largar: readonly AbaAberta[] } | "voltou"> {
  janelaDoPrograma.trazer();
  if (porSalvar.length === 1) {
    const [aba] = porSalvar as [AbaAberta];
    ativarAba(aba.id);
    naTela = aba;
    const resposta = await aba.perguntar().finally(() => (naTela = null));
    return resposta === "voltou" ? resposta : { salvar: [], largar: resposta === "descartou" ? [aba] : [] };
  }
  const quais = await new Promise<readonly number[] | null>((responder) => perguntaDeVarios.mudar(() => ({ nomes: porSalvar.map((a) => a.nome), responder })));
  perguntaDeVarios.mudar(() => null);
  return quais ? { salvar: porSalvar.filter((_, i) => quais.includes(i)), largar: porSalvar.filter((_, i) => !quais.includes(i)) } : "voltou";
}

/** Nada se joga fora aqui: o que a pessoa não quis salvar só some em `largar`, quando o programa vai mesmo fechar. */
export async function perguntarPelosAbertos(): Promise<Resposta> {
  const largar = new Set<AbaAberta>();
  for (;;) {
    entregarTudo(true);
    // Com a pergunta de uma aba na tela, as outras continuam valendo: pode haver algo novo por salvar.
    const porSalvar = [...abertas].filter((a) => a.loja.porSalvar() && !largar.has(a)).sort((a, b) => naOrdem(a) - naOrdem(b));
    if (!porSalvar.length) break;
    const resposta = await perguntar(porSalvar);
    if (resposta === "voltou") return resposta;
    resposta.largar.forEach((a) => largar.add(a));
    if ((await Promise.all(resposta.salvar.map((a) => a.loja.salvar()))).includes(false)) return "falhou";
  }
  const todas = (faz: (a: AbaAberta) => Promise<void>) => async () => void (await Promise.all([...largar].map(faz)));
  return { largar: todas((a) => a.loja.descartar()), voltar: todas((a) => a.loja.retomar()) };
}

/** Ligado enquanto o programa está na tela. */
export const perguntarAoSair = () =>
  perguntarCom(perguntarPelosAbertos, () => {
    janelaDoPrograma.trazer();
    if (naTela) ativarAba(naTela.id);
  });
