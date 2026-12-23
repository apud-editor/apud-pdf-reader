// A estrutura que o PDF guarda por dentro: que trecho é título, parágrafo, item de lista ou célula. Quando existe e é
// boa, vale mais do que adivinhar pelo lugar das letras.
import type { No, Pedaco } from "../ler/tipos.ts";
import { linhasNaOrdem } from "./linhas.ts";
import { textoDaLinha } from "./paragrafos.ts";

export interface BlocoDito {
  tipo: "bloco";
  papel: "texto" | "titulo" | "lista" | "legenda" | "sumario" | "nota";
  /** Título sem nível vale 0. */
  nivel: number;
  textos: Pedaco[];
  /** O marcador da lista, quando vem separado. */
  rotulo: Pedaco[];
}

export interface CelulaDita {
  titulo: boolean;
  linhas: number;
  colunas: number;
  blocos: BlocoDito[];
}

export interface TabelaDita {
  tipo: "tabela";
  linhas: CelulaDita[][];
  textos: Pedaco[];
}

export type Dito = BlocoDito | TabelaDita;

const DENTRO_DA_LINHA = new Set(["Span", "Link", "Em", "Strong", "Sub", "Quote", "Reference", "BibEntry", "Annot", "Ruby", "Warichu", "RB", "RT", "RP", "WT", "WP", "Lbl", "LBody", "Formula", "Form", "NonStruct", "Private", "Code"]);
const PARAGRAFOS = new Set(["P", "BlockQuote", "Index"]);

const ehTitulo = (papel: string) => /^(H\d?|Title)$/.test(papel);

export function lerEstrutura(raiz: No, textos: Pedaco[]): Dito[] {
  const porMarca = new Map<string, Pedaco[]>();
  for (const p of textos) if (p.marca !== null) {
    if (!porMarca.has(p.marca)) porMarca.set(p.marca, []);
    porMarca.get(p.marca)!.push(p);
  }
  // Cada trecho entra uma vez só, mesmo que a estrutura o repita.
  const pegar = (marca: string): Pedaco[] => {
    const ps = porMarca.get(marca) ?? [];
    porMarca.delete(marca);
    return ps;
  };

  const novo = (papel: BlocoDito["papel"], nivel = 0): BlocoDito => ({ tipo: "bloco", papel, nivel, textos: [], rotulo: [] });

  function descer(no: No, saida: Dito[], aberto: BlocoDito | null, lista: number): void {
    let atual = aberto;
    for (const f of no.filhos) {
      if ("marca" in f) {
        const ps = pegar(f.marca);
        if (!ps.length) continue;
        if (!atual) saida.push((atual = novo("texto")));
        atual.textos.push(...ps);
        continue;
      }
      const papel = f.papel;
      if (papel === "Table") {
        const t = tabela(f, saida);
        if (t) saida.push(t);
        atual = aberto;
      } else if (ehTitulo(papel)) {
        const n = papel === "Title" ? 1 : papel === "H" ? 0 : Math.min(6, Number(papel[1]));
        bloco(f, novo("titulo", n), saida, lista);
        atual = aberto;
      } else if (papel === "L") {
        descer(f, saida, null, lista + 1);
        // O que vier depois da lista de dentro continua o item, mas noutro parágrafo.
        atual = aberto && aberto.textos.length ? null : aberto;
      } else if (papel === "LI") {
        const item = novo("lista", Math.max(0, lista - 1));
        bloco(f, item, saida, lista);
        atual = aberto;
      } else if (papel === "Lbl" && atual?.papel === "lista" && !atual.textos.length) {
        atual.rotulo.push(...todos(f));
      } else if (papel === "Lbl" && atual?.papel === "nota") {
        atual.textos.push(...todos(f));
      } else if (papel === "Caption") {
        bloco(f, novo("legenda"), saida, lista);
        atual = aberto;
      } else if (papel === "TOCI") {
        bloco(f, novo("sumario"), saida, lista);
        atual = aberto;
      } else if (papel === "Note" || papel === "FENote") {
        const nota = novo("nota");
        bloco(f, nota, saida, lista);
      } else if (PARAGRAFOS.has(papel)) {
        // Um parágrafo dentro de um item de lista é o próprio item; o segundo já é outro parágrafo.
        if (aberto && !aberto.textos.length) descer(f, saida, aberto, lista);
        else bloco(f, novo("texto"), saida, lista);
        atual = aberto && aberto.textos.length ? null : aberto;
      } else if (DENTRO_DA_LINHA.has(papel)) {
        // Fora de qualquer parágrafo, um grupo de grupos é uma caixa da página, com um texto só dela.
        const caixa = !aberto && f.filhos.length > 0 && f.filhos.every((k) => !("marca" in k));
        if (caixa || (!atual && temBloco(f))) {
          descer(f, saida, null, lista);
          atual = null;
        } else if (atual) descer(f, saida, atual, lista);
        else {
          saida.push((atual = novo("texto")));
          descer(f, saida, atual, lista);
        }
      } else {
        descer(f, saida, aberto && !aberto.textos.length ? aberto : null, lista);
        atual = aberto && aberto.textos.length ? null : aberto;
      }
    }
  }

  function bloco(no: No, b: BlocoDito, saida: Dito[], lista: number): void {
    const lugar = saida.length;
    saida.push(b);
    descer(no, saida, b, lista);
    if (!b.textos.length && !b.rotulo.length) saida.splice(lugar, 1);
  }

  const todos = (no: No): Pedaco[] => no.filhos.flatMap((f) => ("marca" in f ? pegar(f.marca) : todos(f)));
  const temBloco = (no: No): boolean => no.filhos.some((f) => !("marca" in f) && (!DENTRO_DA_LINHA.has(f.papel) || temBloco(f)));

  function tabela(no: No, saida: Dito[]): TabelaDita | null {
    const linhas: CelulaDita[][] = [];
    const procurar = (n: No) => {
      for (const f of n.filhos) {
        if ("marca" in f) continue;
        if (f.papel === "Caption") bloco(f, novo("legenda"), saida, 0);
        else if (f.papel === "TR") {
          const celulas: CelulaDita[] = [];
          const achar = (m: No) => {
            for (const c of m.filhos) {
              if ("marca" in c) continue;
              if (c.papel === "TH" || c.papel === "TD") {
                const blocos: Dito[] = [];
                descer(c, blocos, null, 0);
                // Tabela dentro de tabela: o texto dela entra na célula, em linhas.
                const lisos = blocos.flatMap((b): BlocoDito[] => (b.tipo === "bloco" ? [b] : b.linhas.flatMap((l) => l.flatMap((k) => k.blocos))));
                celulas.push({ titulo: c.papel === "TH", linhas: c.linhas ?? 1, colunas: c.colunas ?? 1, blocos: lisos });
              } else achar(c);
            }
          };
          achar(f);
          if (celulas.length) linhas.push(celulas);
        } else procurar(f);
      }
    };
    procurar(no);
    const textosDela = linhas.flatMap((l) => l.flatMap((c) => c.blocos.flatMap((b) => [...b.rotulo, ...b.textos])));
    return textosDela.length ? { tipo: "tabela", linhas, textos: textosDela } : null;
  }

  const saida: Dito[] = [];
  descer(raiz, saida, null, 0);
  return saida.filter((d) => d.tipo === "tabela" || d.textos.length || d.rotulo.length);
}

/** Alguns programas dizem que cada linha é um parágrafo. Aí a estrutura atrapalha mais do que ajuda. */
export function estruturaServe(paginas: { ditos: Dito[]; textos: Pedaco[] }[]): boolean {
  let cobertos = 0;
  let total = 0;
  let partidos = 0;
  let pares = 0;
  for (const { ditos, textos } of paginas) {
    const dentro = new Set(ditos.flatMap((d) => (d.tipo === "bloco" ? [...d.rotulo, ...d.textos] : d.textos)));
    for (const p of textos) if (!p.enfeite) {
      total += p.texto.length;
      if (dentro.has(p)) cobertos += p.texto.length;
    }
    const corridos = ditos.filter((d): d is BlocoDito => d.tipo === "bloco" && d.papel === "texto" && d.textos.length > 0);
    for (let i = 1; i < corridos.length; i++) {
      const a = linhasNaOrdem(corridos[i - 1]!.textos).at(-1)!;
      const b = linhasNaOrdem(corridos[i]!.textos)[0]!;
      pares++;
      if (/[\p{L},-]$/u.test(textoDaLinha(a)) && /^\p{Ll}/u.test(textoDaLinha(b)) && b.base > a.base && b.base - a.base < a.tamanho * 2) partidos++;
    }
  }
  return total > 0 && cobertos >= total * 0.8 && !(partidos >= 3 && partidos > pares * 0.2);
}
