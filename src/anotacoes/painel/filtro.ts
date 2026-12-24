// O FILTRO do painel: o que está aparecendo. Fica guardado por PDF aberto, com o painel na tela ou não. A exportação
// (3e) usa `queAparecem` (ou `queAparecemEmOrdem`, em paginas.ts) para levar só "o que está aparecendo".
import { CORES, type Anotacao, type Cor } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";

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

export function passa(a: Anotacao, filtro: Filtro): boolean {
  switch (filtro) {
    case "todas":
      return true;
    case "sublinhado":
      return a.tipo === "sublinhado";
    case "comentadas":
      return "comentario" in a && a.comentario.trim() !== "";
    case "escrevi":
      // O recado de outra pessoa, que veio no arquivo, não foi "eu" quem escreveu.
      return (a.tipo === "nota" || a.tipo === "texto") && !a.deFora;
    default:
      return (a.tipo === "grifo" || a.tipo === "area") && a.cor === filtro;
  }
}

/** Um filtro que ficou sem nada (a última amarela foi apagada) volta a mostrar todas. */
export const filtroQueVale = (lista: readonly Anotacao[], filtro: Filtro): Filtro => (lista.some((a) => passa(a, filtro)) ? filtro : "todas");

/** Quantas há de cada, na ordem do menu. Só entram os filtros que têm algo. */
export function contar(lista: readonly Anotacao[]) {
  const linhas = (quais: readonly Filtro[]) => quais.map((filtro) => ({ filtro, quantas: lista.filter((a) => passa(a, filtro)).length })).filter((l) => l.quantas > 0);
  return { todas: lista.length, cores: linhas(CORES), jeitos: linhas(["sublinhado", "comentadas", "escrevi"]) };
}

/** As anotações que o painel está mostrando (ou mostraria, se estivesse aberto). */
export function queAparecem(leitura: Pick<Leitura, "pdf" | "anotacoes">): Anotacao[] {
  const lista = leitura.anotacoes.lista();
  const filtro = filtroQueVale(lista, filtroDe(leitura).ler());
  return lista.filter((a) => passa(a, filtro));
}
