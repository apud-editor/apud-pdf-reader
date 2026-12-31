// A TABELA SEM LINHAS DESENHADAS. Uma casa comprida quebra em duas ou três linhas, e lida de lado a lado ela se mistura com
// as vizinhas: "Pintura das paredes · Na saída · 2.350,00 · de dentro e de fora". Aqui cada casa se lê inteira.
import { segmentar, type Linha } from "../conversor/entender/linhas.ts";
import { textoDaLinha } from "../conversor/entender/paragrafos.ts";

export interface Casa {
  linhas: Linha[];
  linha: number;
  coluna: number;
}
type Parte = { linhas: Linha[]; casas?: undefined } | { linhas: Linha[]; casas: Casa[] };

const VAO = 0.9;

interface Fila {
  l: Linha;
  segs: Linha[];
}

/** Separa, nas linhas de uma coluna de texto, as que são de uma tabela. */
export function emCasas(linhas: Linha[]): Parte[] {
  const filas: Fila[] = linhas.map((l) => ({ l, segs: segmentar(l.pedacos, VAO).sort((a, b) => a.x1 - b.x1) }));
  const saida: Parte[] = [];
  let soltas: Linha[] = [];
  const soltar = () => {
    if (soltas.length) saida.push({ linhas: soltas });
    soltas = [];
  };
  for (let i = 0; i < filas.length; ) {
    const t = tabelaDesde(filas, i) ?? (i === 0 ? comRestoEmCima(filas) : null);
    if (!t) soltas.push(filas[i++]!.l);
    else {
      soltar();
      saida.push({ linhas: filas.slice(i, t.ate).map((f) => f.l), casas: t.casas });
      i = t.ate;
    }
  }
  soltar();
  return saida;
}

/** Os vãos em pé que nenhuma das linhas atravessa. */
function vaosDe(filas: Fila[]): [number, number][] {
  const segs = filas.flatMap((f) => f.segs).sort((a, b) => a.x1 - b.x1);
  const menor = filas[0]!.l.tamanho * 0.8;
  const saida: [number, number][] = [];
  let fim = segs[0]!.x2;
  for (const s of segs) {
    if (s.x1 - fim >= menor) saida.push([fim, s.x1]);
    fim = Math.max(fim, s.x2);
  }
  return saida;
}

/** No alto da página, antes das linhas inteiras, o que não coube de uma casa na página de antes. */
function comRestoEmCima(filas: Fila[]): { ate: number; casas: Casa[] } | null {
  const n = filas.findIndex((f) => f.segs.length > 1);
  if (n < 1 || n > 4) return null;
  const t = tabelaDesde(filas, n);
  if (!t) return null;
  const vaos = vaosDe(filas.slice(n, t.ate));
  if (vaosDe(filas.slice(0, t.ate)).length < vaos.length) return null;
  const resto: Casa[] = [];
  for (const { segs: [s] } of filas.slice(0, n)) {
    const coluna = vaos.filter(([, x]) => x <= s!.x1 + 1).length;
    const casa = resto.find((c) => c.coluna === coluna);
    if (casa) casa.linhas.push(s!);
    else resto.push({ linhas: [s!], linha: 0, coluna });
  }
  return { ate: t.ate, casas: [...resto, ...t.casas.map((c) => ({ ...c, linha: c.linha + 1 }))] };
}

function tabelaDesde(filas: Fila[], de: number): { ate: number; casas: Casa[] } | null {
  if (filas[de]!.segs.length < 2) return null;
  const tamanho = filas[de]!.l.tamanho;
  let ate = de + 1;
  let vaos = vaosDe([filas[de]!]);
  while (ate < filas.length) {
    const f = filas[ate]!;
    if (f.l.base - filas[ate - 1]!.l.base > tamanho * 3.2 || Math.abs(f.l.tamanho - tamanho) > 1.2) break;
    const com = vaosDe(filas.slice(de, ate + 1));
    if (com.length < Math.max(1, vaos.length)) break;
    vaos = com;
    ate++;
  }
  // As últimas, de um lado só e longe das outras, já são outra coisa.
  while (ate > de + 1 && filas[ate - 1]!.segs.length < 2 && filas[ate - 1]!.l.base - filas[ate - 2]!.l.base > tamanho * 1.7) ate--;
  const minhas = filas.slice(de, ate);
  const cheias = minhas.filter((f) => f.segs.length >= 2);
  // Duas ou três linhas com um vão no meio (as assinaturas, "Nome: … CPF: …") se leem de lado a lado.
  if (cheias.length * (vaos.length + 1) < 6 || cheias.length < minhas.length * 0.3 || !vaos.length) return null;
  const colunaDe = (s: Linha) => vaos.filter(([, x]) => x <= s.x1 + 1).length;
  // Texto corrido dos dois lados são colunas, ou um texto ao lado de outro: a primeira linha de um não é a da mesma casa do outro.
  const larguras = [0, ...vaos.map((_, c) => c + 1)].map((c) => minhas.flatMap((f) => f.segs.filter((s) => colunaDe(s) === c)).map((s) => textoDaLinha(s).length));
  if (larguras.filter((t) => t.length >= 4 && t.reduce((a, b) => a + b, 0) / t.length > 38).length > 1) return null;

  // Uma casa só continua na linha de baixo se a palavra seguinte não cabia nela.
  const vao = [0, ...vaos.map((_, c) => c + 1)].map((c) => {
    const delas = cheias.flatMap((f) => f.segs.filter((s) => colunaDe(s) === c));
    return Math.max(0, ...delas.map((s) => s.x2)) - Math.min(Infinity, ...delas.map((s) => s.x1));
  });
  const naoCabia = (antes: Linha, s: Linha, c: number) => antes.x2 - antes.x1 + primeiraPalavra(s) + tamanho * 0.2 > vao[c]! - tamanho * 0.3;

  const casas: Casa[] = [];
  let linha = -1;
  let cheia = 0;
  minhas.forEach((f, i) => {
    const colunas = f.segs.map(colunaDe);
    const perto = i > 0 && f.l.base - minhas[i - 1]!.l.base < tamanho * 1.45;
    // O resto de casas que quebraram: menos colunas que a linha de cima, sem a última, e colado nela.
    const continua = perto && linha >= 0 && colunas.length < cheia && colunas.length <= Math.max(1, cheia - 2) && colunas.every((c, k) => casas.some((o) => o.linha === linha && o.coluna === c && naoCabia(o.linhas.at(-1)!, f.segs[k]!, c)));
    if (!continua) {
      linha++;
      cheia = colunas.length;
    }
    f.segs.forEach((s, k) => {
      const casa = casas.find((c) => c.linha === linha && c.coluna === colunas[k]);
      if (casa) casa.linhas.push(s);
      else casas.push({ linhas: [s], linha, coluna: colunas[k]! });
    });
  });
  return { ate, casas: casas.sort((a, b) => a.linha - b.linha || a.coluna - b.coluna) };
}

function primeiraPalavra(s: Linha): number {
  const p = s.pedacos[0]!;
  const n = p.texto.trimEnd().indexOf(" ");
  return n > 0 ? p.xs[n]! - p.xs[0]! : p.xs.at(-1)! - p.xs[0]!;
}
