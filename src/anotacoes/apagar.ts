// APAGAR, na página e no painel. As respostas vão com o comentário, como no Adobe: sozinhas, responderiam a nada.
import { irmas, type Anotacao, type LojaDeAnotacoes } from "../contratos/anotacoes.ts";
import { conversasDe } from "./conversas.ts";

const NOMES: Record<Anotacao["tipo"], [nome: string, feminino: boolean]> = {
  grifo: ["Grifo", false],
  sublinhado: ["Sublinhado", false],
  area: ["Área", true],
  texto: ["Texto", false],
  nota: ["Anotação", true],
};

/** "Comentário e 2 respostas apagados". */
function dito(a: Anotacao, respostas: number, eResposta: boolean): string {
  if (eResposta) return "Resposta apagada";
  if (!respostas) return "Anotação apagada";
  const comentada = "comentario" in a && a.comentario.trim() !== "";
  const [nome, feminino] = comentada ? ["Comentário", false] : a.tipo === "grifo" && !a.cor ? ["Trecho", false] : NOMES[a.tipo];
  return `${nome} e ${respostas === 1 ? "1 resposta" : `${respostas} respostas`} ${feminino ? "apagadas" : "apagados"}`;
}

export interface Apagado {
  aviso: string;
  /** Põe de volta o que saiu, igual, mesmo que a pessoa já tenha feito outra coisa. */
  desfazer(): void;
}

/** Apaga o trecho inteiro, com as respostas dele, num passo só do desfazer. Nulo se já não estava lá. */
export function apagarDaLoja(loja: LojaDeAnotacoes, id: string): Apagado | null {
  const antes = loja.lista();
  const a = antes.find((x) => x.id === id);
  if (!a) return null;
  const juntar = (faz: () => void) => (loja.juntar ? loja.juntar(faz) : faz());
  const conversas = conversasDe(antes);
  const aviso = dito(a, conversas.doTrecho(a).length, conversas.comeco(id) !== null);
  juntar(() => irmas(antes, a).forEach((p) => loja.apagar(p.id)));
  const [depois, campos] = [loja.lista(), loja.campos?.()];
  const ficou = new Set(depois);
  const saiu = antes.filter((x) => !ficou.has(x));
  return {
    aviso,
    desfazer() {
      if (loja.lista() === depois && loja.campos?.() === campos) return loja.desfazer();
      // Fez outra coisa depois: o último passo não é este.
      juntar(() => {
        const la = new Set(loja.lista().map((x) => x.id));
        for (const x of saiu) if (!la.has(x.id)) loja.criar(x);
      });
    },
  };
}
