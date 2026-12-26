// O FILTRO do painel: o que está aparecendo. Fica guardado por PDF aberto, com o painel na tela ou não. A exportação
// (3e) usa `queAparecem` (ou `queAparecemEmOrdem`, em paginas.ts) para levar só "o que está aparecendo".
import { CORES, type Anotacao, type Cor } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";
import { conversasDe, type Conversas } from "../conversas.ts";

export type Filtro = "todas" | Cor | "sublinhado" | "comentadas" | "escrevi";

export const NOME_DO_FILTRO: Record<Filtro, string> = {
  todas: "Todas",
  amarelo: "Amarelo",
  laranja: "Laranja",
  rosa: "Rosa",
  lilas: "Lilás",
  azul: "Azul",
  verde: "Verde",
  sublinhado: "Sublinhado",
  comentadas: "Com comentário",
  escrevi: "Só o que escrevi",
};

const filtros = new WeakMap<Leitura["pdf"], Loja<Filtro>>();

export function filtroDe(leitura: Pick<Leitura, "pdf">): Loja<Filtro> {
  let loja = filtros.get(leitura.pdf);
  if (!loja) filtros.set(leitura.pdf, (loja = criarLoja<Filtro>("todas")));
  return loja;
}

/** De uma conversa, pergunta-se só pela anotação que a começou: ela aparece, ou some, inteira. */
export function passa(a: Anotacao, filtro: Filtro, conversas: Conversas): boolean {
  switch (filtro) {
    case "todas":
      return true;
    case "sublinhado":
      return a.tipo === "sublinhado";
    case "comentadas":
      return "comentario" in a && (a.comentario.trim() !== "" || conversas.doTrecho(a).length > 0);
    case "escrevi":
      // O recado de outra pessoa, que veio no arquivo, não foi "eu" quem escreveu.
      return (a.tipo === "nota" || a.tipo === "texto") && !a.deFora;
    default:
      return (a.tipo === "grifo" || a.tipo === "area") && a.cor === filtro;
  }
}

/** Um filtro que ficou sem nada (a última amarela foi apagada) volta a mostrar todas. */
export function filtroQueVale(lista: readonly Anotacao[], filtro: Filtro): Filtro {
  const conversas = conversasDe(lista);
  return conversas.comecam.some((a) => passa(a, filtro, conversas)) ? filtro : "todas";
}

/** Quantas há de cada, na ordem do menu. Só entram os filtros que têm algo. As respostas não contam. */
export function contar(lista: readonly Anotacao[]) {
  const conversas = conversasDe(lista);
  const { comecam } = conversas;
  const linhas = (quais: readonly Filtro[]) => quais.map((filtro) => ({ filtro, quantas: comecam.filter((a) => passa(a, filtro, conversas)).length })).filter((l) => l.quantas > 0);
  return { todas: comecam.length, cores: linhas(CORES), jeitos: linhas(["sublinhado", "comentadas", "escrevi"]) };
}

/** As anotações que o painel está mostrando (ou mostraria, se estivesse aberto), sem as respostas a elas. */
export function queAparecem(leitura: Pick<Leitura, "pdf" | "anotacoes">): Anotacao[] {
  const lista = leitura.anotacoes.lista();
  const conversas = conversasDe(lista);
  const filtro = filtroQueVale(lista, filtroDe(leitura).ler());
  return conversas.comecam.filter((a) => passa(a, filtro, conversas));
}
