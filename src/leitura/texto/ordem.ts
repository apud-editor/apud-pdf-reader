// EM QUE ORDEM SE LÊ A PÁGINA, para quem ouve a tela. Se o PDF traz a estrutura dele, vale ela: os títulos, as listas, as
// tabelas e o texto das figuras. Se não traz, vale a ordem em que o texto foi escrito no arquivo, que quase sempre é a
// certa; quando ela pula de uma coluna para a outra a cada linha, quem decide é o lugar de cada pedaço na folha.
import type { Estrutura, Marcado } from "../../contratos/pdf.ts";
import { ordenar, type Item } from "../../conversor/entender/ordem.ts";
import { outroParagrafo } from "./copiar.ts";
import type { Linha, Parte, TextoDaPagina } from "./linhas.ts";

export type Filho = Grupo | Parte;
export interface Grupo {
  papel: "titulo" | "paragrafo" | "lista" | "item" | "tabela" | "linha" | "celula" | "titulo-da-coluna" | "titulo-da-linha" | "figura";
  /** Só no título: de 1 a 6. */
  nivel?: number;
  /** Só na figura: o que ela mostra. */
  nome?: string;
  filhos: Filho[];
}

export const ehGrupo = (f: Filho): f is Grupo => "papel" in f;

/** `largura`: a da folha, em pontos, no sentido em que o texto corre. */
export function ordemDeLeitura(t: TextoDaPagina, estrutura: Estrutura | null, largura: number): Grupo[] {
  const partes = t.linhas.flatMap((l) => l.partes);
  if (estrutura?.trechos === partes.length) return emParagrafos(comEstrutura(estrutura.raiz, partes));
  return porColunas(t, largura) ?? comoFoiEscrito(t);
}

// ── Com a estrutura do PDF ──

/** O texto solto entre dois assuntos é um parágrafo. */
function emParagrafos(filhos: readonly Filho[]): Grupo[] {
  const saida: Grupo[] = [];
  let solto: Grupo | null = null;
  for (const f of filhos) {
    if (ehGrupo(f)) {
      saida.push(f);
      solto = null;
    } else if (solto) solto.filhos.push(f);
    else saida.push((solto = { papel: "paragrafo", filhos: [f] }));
  }
  return saida;
}

const PARAGRAFOS = new Set(["P", "BlockQuote", "Caption", "Note", "FENote", "Index", "TOCI", "BibEntry", "Code"]);

function comEstrutura(raiz: Marcado, partes: readonly Parte[]): Filho[] {
  /** A mesma marca pode aparecer duas vezes na árvore; cada trecho se lê uma vez só. */
  const ditas = new Set<Parte>();

  const dentro = (no: Marcado): Filho[] =>
    no.filhos.flatMap((f) => {
      if (!("trechos" in f)) return passa(f);
      const novas = partes.slice(...f.trechos).filter((p) => !ditas.has(p));
      novas.forEach((p) => ditas.add(p));
      return novas;
    });

  const passa = (no: Marcado): Filho[] => {
    const { papel, descricao } = no;
    if (descricao && (papel === "Figure" || papel === "Formula")) return [{ papel: "figura", nome: descricao, filhos: dentro(no) }];
    if (papel === "Table") return tabela(no);
    const filhos = dentro(no);
    if (!filhos.length) return [];
    const titulo = /^(?:Title|H([1-6])?)$/.exec(papel);
    if (titulo) return [{ papel: "titulo", nivel: Number(titulo[1] ?? 1), filhos }];
    if (papel === "L") return [{ papel: "lista", filhos: filhos.map((f) => (ehGrupo(f) && f.papel === "item" ? f : { papel: "item", filhos: [f] })) }];
    if (papel === "LI") return [{ papel: "item", filhos }];
    return PARAGRAFOS.has(papel) ? [{ papel: "paragrafo", filhos }] : filhos;
  };

  const tabela = (no: Marcado): Filho[] => {
    const linhas: Marcado[] = [];
    const deFora: Marcado[] = [];
    const procura = (m: Marcado) => {
      for (const f of m.filhos) {
        if (!("papel" in f)) continue;
        if (/^T(Head|Body|Foot)$/i.test(f.papel)) procura(f);
        else (f.papel === "TR" ? linhas : deFora).push(f);
      }
    };
    procura(no);
    if (!linhas.length) return dentro(no);
    const celula = (f: Marcado): Grupo => ({ papel: f.papel !== "TH" ? "celula" : f.tituloDe === "linha" ? "titulo-da-linha" : "titulo-da-coluna", filhos: dentro(f) });
    return [
      ...deFora.flatMap(passa),
      { papel: "tabela", filhos: linhas.map((l) => ({ papel: "linha", filhos: l.filhos.flatMap((f) => ("papel" in f ? [celula(f)] : [])) })) },
    ];
  };

  return dentro(raiz);
}

// ── Sem ela ──

function comoFoiEscrito(t: TextoDaPagina): Grupo[] {
  const saida: Grupo[] = [];
  for (const [i, l] of t.linhas.entries()) {
    if (!i || outroParagrafo(t.linhas[i - 1]!, l, t.blocos)) saida.push({ papel: "paragrafo", filhos: [] });
    saida.at(-1)!.filhos.push(...l.partes);
  }
  return saida;
}

interface Pedaco extends Item {
  partes: Parte[];
}

/** Um vão destes, em alturas de letra, no meio de uma linha não é um espaço: do outro lado começa outra coisa. */
const VAO = 1.2;

function pedacosDa(l: Linha): Pedaco[] {
  const altura = l.alto - l.baixo;
  const pedacos: Pedaco[] = [];
  for (const p of l.partes) {
    const antes = pedacos.at(-1);
    // O branco entre duas colunas pode vir como um espaço da largura do vão.
    const branco = !p.texto.trim();
    if (branco && p.ate - p.de >= altura * VAO) continue;
    if (antes && p.de - antes.x2 < altura * VAO) {
      antes.partes.push(p);
      antes.texto += p.texto;
      antes.x2 = Math.max(antes.x2, p.ate);
    } else if (!branco) pedacos.push({ x1: p.de, x2: p.ate, y1: -l.alto, y2: -l.baixo, texto: p.texto, tamanho: altura, partes: [p] });
  }
  return pedacos;
}

/** A ordem pelas colunas da folha, só quando a do arquivo entra e sai da mesma coluna. */
function porColunas(t: TextoDaPagina, largura: number): Grupo[] | null {
  // Só o texto que corre no sentido da maioria; o resto (um carimbo de lado, na margem) vem depois.
  const angulo = t.linhas.toSorted((a, b) => b.tamanho - a.tamanho)[0]?.angulo ?? 0;
  const reta = (l: Linha) => Math.abs(l.angulo - angulo) < 0.02;
  const pedacos = t.linhas.filter(reta).flatMap(pedacosDa);
  const { regioes } = ordenar(pedacos, largura);
  if (!regioes.some((r) => r.colunas > 1)) return null;

  const regiaoDe = new Map(regioes.flatMap((r, i) => r.itens.map((p) => [p, i] as const)));
  const passadas = new Set<number>();
  let [atual, voltou] = [-1, false];
  for (const p of pedacos) {
    const r = regiaoDe.get(p)!;
    if (r === atual) continue;
    voltou ||= passadas.has(r) && regioes[r]!.colunas > 1;
    passadas.add((atual = r));
  }
  if (!voltou) return null;

  const saida: Grupo[] = [];
  for (const { itens } of regioes) {
    let antes: Pedaco | null = null;
    for (const p of itens) {
      const mesmo = antes && p.y1 - antes.y2 < p.tamanho * 0.6 && Math.abs(p.tamanho - antes.tamanho) < p.tamanho * 0.15;
      if (!mesmo) saida.push({ papel: "paragrafo", filhos: [] });
      saida.at(-1)!.filhos.push(...p.partes);
      antes = p;
    }
  }
  for (const l of t.linhas) if (!reta(l)) saida.push({ papel: "paragrafo", filhos: [...l.partes] });
  return saida;
}
