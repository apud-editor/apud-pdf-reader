// O QUE VAI PARA FORA: o que o painel está mostrando, na ordem dele. O trecho que atravessa páginas é uma anotação em
// cada página; aqui ele sai uma vez só, na primeira, com o texto inteiro.
import { irmas, type Anotacao, type Nota } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { conversasDe } from "../conversas.ts";
import { queAparecemEmOrdem } from "../painel/paginas.ts";

export interface Item {
  anotacao: Anotacao;
  /** Só dos grifos e sublinhados. */
  trecho: string;
  /** A última página do trecho: quase sempre a da própria anotação. */
  ate: number | null;
  /** Vão com ela. */
  respostas: readonly Nota[];
}

export interface Parte {
  /** Nula para "Sobre o PDF". */
  pagina: number | null;
  capitulo: string | null;
  itens: Item[];
}

export async function paraExportar(leitura: Pick<Leitura, "pdf" | "anotacoes">): Promise<Parte[]> {
  const conversas = conversasDe(leitura.anotacoes.lista());
  const partes = await queAparecemEmOrdem(leitura);
  const todas = partes.flatMap((p) => p.anotacoes);
  // Só estas podem ter irmãs: procurar entre todas, para cada uma, demoraria com milhares.
  const repartidas = todas.map((x) => x.anotacao).filter((a) => a.id.includes("~"));
  const trechos = new Map(todas.map((x) => [x.anotacao.id, x.trecho]));
  const jaForam = new Set<string>();
  return partes.flatMap(({ pagina, capitulo, anotacoes }) => {
    const itens = anotacoes.flatMap(({ anotacao, trecho }): Item[] => {
      if (jaForam.has(anotacao.id)) return [];
      const respostas = conversas.doTrecho(anotacao);
      if (!anotacao.id.includes("~")) return [{ anotacao, trecho, ate: anotacao.pagina, respostas }];
      const juntas = irmas(repartidas, anotacao);
      for (const x of juntas) jaForam.add(x.id);
      return [{ anotacao, trecho: juntas.map((x) => trechos.get(x.id)).filter(Boolean).join(" "), ate: juntas.at(-1)!.pagina, respostas }];
    });
    return itens.length ? [{ pagina, capitulo, itens }] : [];
  });
}

/** O que identifica a anotação (o trecho, ou o que a pessoa escreveu) e o comentário dela. */
export function escrito({ anotacao: a, trecho }: Item): { principal: string; comentario: string } {
  if (a.tipo === "nota" || a.tipo === "texto") return { principal: a.texto.trim(), comentario: "" };
  return { principal: a.tipo === "area" ? "Área marcada" : trecho || "Trecho da página", comentario: a.comentario.trim() };
}

/** O Word recusa o arquivo inteiro por um caractere que o XML não aceita, e o texto de um PDF pode trazer um. */
export const limpar = (texto: string) =>
  texto.replace(/\r\n?/g, "\n").replace(/[^\t\n\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "");

/** " (p. 2)" ou, no trecho que atravessa páginas, " (p. 4–5)". */
export const paginasDo = ({ anotacao: { pagina }, ate }: Item) => (pagina === null ? "" : ` (p. ${pagina}${ate === pagina ? "" : `–${ate}`})`);
