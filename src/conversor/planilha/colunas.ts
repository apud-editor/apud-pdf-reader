// As tabelas que só o alinhamento mostra: o extrato do banco, a lista de preços sem linha nenhuma. O Word só as aceita com
// muita certeza (`acharGradesSemTraco`); quem pede uma planilha quer todas, e confere.
import type { Caixa, Pedaco } from "../ler/tipos.ts";
import { caixaDo, juntarTodas } from "../ler/tipos.ts";
import { pareceProsa, vaosDoTexto, type CelulaDaGrade, type Grade } from "../entender/grades.ts";
import { emLinhas, fazerLinha, mediana, segmentar, type Linha, type Segmento } from "../entender/linhas.ts";
import { textoDaLinha } from "../entender/paragrafos.ts";
import { pareceValor, soMoeda } from "./valores.ts";

interface LinhaPartida {
  linha: Linha;
  segs: Segmento[];
  /** Havia uma régua de tracinhos entre ela e a de cima. */
  aposRegua?: boolean;
}

/** Menos que isto, em letras, é o espaço entre duas palavras. */
const VAO = 0.9;

export const ehRegua = (t: string): boolean => /^[-–—=_*\s]{5,}$/.test(t);

/** Um sumário, o índice do fim do livro ("adubo, 12, 45") ou uma lista com marcadores: alinhado, mas não é tabela. */
export const pareceLista = (coluna: string[]): boolean => coluna.length > 2 && coluna.filter((t) => /[._]{5}|^\p{L}[^\d]*(?:, \d+)+$|^[•●○◦▪■□☐☑✓✔➤*–-]\s+\p{L}/u.test(t)).length > coluna.length / 2;

export function acharColunas(textos: Pedaco[], anteriores: number[][] = []): Grade[] {
  const direitos = textos.filter((p) => !p.torto && p.texto.trim());
  const todas = emLinhas(segmentar(direitos, VAO)).map((linha) => ({ linha, segs: segmentar(linha.pedacos, VAO) }));
  // "----------" é a linha que os sistemas antigos desenhavam com letras.
  const regua = (l?: LinhaPartida) => !!l && ehRegua(textoDaLinha(l.linha));
  const linhas = todas.flatMap((l, i): LinhaPartida[] => (regua(l) ? [] : [{ ...l, aposRegua: regua(todas[i - 1]) }]));
  return emGrupos(linhas).flatMap((g) => tabelasDe(g, anteriores));
}

/** Linhas perto umas das outras. Um texto largo, de um lado a outro, separa duas tabelas. */
function emGrupos(linhas: LinhaPartida[]): LinhaPartida[][] {
  const varias = linhas.filter((l) => l.segs.length > 1);
  if (varias.length < 3) return [];
  const toda = juntarTodas(varias.map((l) => l.linha));
  const larga = (l: LinhaPartida) => l.segs.length === 1 && l.linha.x2 - l.linha.x1 > (toda.x2 - toda.x1) * 0.5;
  const grupos: LinhaPartida[][] = [[]];
  for (const l of linhas) {
    const g = grupos.at(-1)!;
    const u = g.at(-1);
    if (larga(l)) {
      if (g.length) grupos.push([]);
      continue;
    }
    if (u && l.linha.base - u.linha.base > Math.max(l.linha.tamanho, u.linha.tamanho) * 3.6) grupos.push([l]);
    else g.push(l);
  }
  return grupos.filter((g) => g.filter((l) => l.segs.length > 1).length >= 3);
}

/** Quase sempre uma. Duas (ou três) quando o cabeçalho se repete ao lado: "Data, Valor, Data, Valor". */
function tabelasDe(grupo: LinhaPartida[], anteriores: number[][]): Grade[] {
  const t = umaTabela(grupo, anteriores);
  if (!t) return [];
  const cortes = ladoALado(t.linhas, t.divisas);
  if (cortes.length) {
    const limites = [-Infinity, ...cortes, Infinity];
    const lados = cortes.concat(Infinity).map((ate, i) => umaTabela(t.linhas.flatMap((l) => {
      const segs = l.segs.filter((s) => s.x1 < ate && s.x2 > limites[i]!);
      return segs.length ? [{ linha: fazerLinha(segs.flatMap((s) => s.pedacos)), segs }] : [];
    }), anteriores));
    if (lados.every((l) => l !== null)) return lados.map((l) => l.grade);
  }
  return [t.grade];
}

/** Onde uma acaba e a outra começa, se uma das primeiras linhas diz as mesmas coisas duas ou três vezes. */
function ladoALado(linhas: LinhaPartida[], divisas: number[]): number[] {
  const n = divisas.length + 1;
  for (const l of linhas.slice(0, 3)) {
    const textos = Array.from({ length: n }, (_, c) => l.segs.filter((s) => naColuna(s, divisas) === c).map(textoDaLinha).join(" "));
    if (textos.some((t) => !t || pareceValor(t))) continue;
    for (const vezes of [2, 3]) {
      const cada = n / vezes;
      if (Number.isInteger(cada) && cada > 1 && textos.every((t, i) => t === textos[i % cada])) return divisas.filter((_, i) => (i + 1) % cada === 0);
    }
  }
  return [];
}

interface Montada {
  grade: Grade;
  linhas: LinhaPartida[];
  divisas: number[];
}

function umaTabela(grupo: LinhaPartida[], anteriores: number[][]): Montada | null {
  let linhas = grupo;
  let divisas: number[] = [];
  // O título e o endereço em cima da tabela também têm coisas lado a lado: saem as linhas das pontas que não cabem nas colunas.
  for (let volta = 0; volta < 6; volta++) {
    const varias = linhas.filter((l) => l.segs.length > 1);
    if (varias.length < 3) return null;
    const caixa = juntarTodas(linhas.map((l) => l.linha));
    const corpo = mediana(linhas.map((l) => l.linha.tamanho));
    divisas = vaosDoTexto(varias.map((l) => l.segs), caixa.x1, caixa.x2, Math.max(3, corpo * 0.5));
    // A mesma tabela na página de antes: uma coluna que aqui está vazia continua a existir.
    const antes = anteriores.find((d) => d.length > divisas.length && linhas.every((l) => cabe(l, d)));
    if (antes) divisas = antes;
    // O "R$" que o Excel põe no começo da célula, longe do número, é do número.
    divisas = divisas.filter((_, c) => {
      const dela = linhas.flatMap((l) => l.segs.filter((s) => naColuna(s, divisas) === c));
      return !dela.length || !dela.every((s) => soMoeda(textoDaLinha(s)));
    });
    if (!divisas.length) return null;
    const serve = (l: LinhaPartida) => cabe(l, divisas) && cheias(l, divisas).size >= Math.max(2, Math.ceil((divisas.length + 1) * 0.4));
    let de = linhas.findIndex(serve);
    let ate = linhas.findLastIndex(serve);
    if (de < 0 || ate - de < 2) return null;
    // Uma linha que cabe mas está longe, ou acima de outras que não cabem, é do cabeçalho da página.
    const ruim = linhas.slice(de, ate + 1).findLastIndex((l, i) => i < (ate - de) / 2 && !cabe(l, divisas));
    if (ruim >= 0) de = linhas.findIndex((l, i) => i > de + ruim && serve(l));
    // O passo entre as linhas da tabela é quase sempre o mesmo: o que está solto em cima não é dela.
    const passo = mediana(linhas.slice(de + 1, ate + 1).map((l, i) => l.linha.base - linhas[de + i]!.linha.base));
    while (ate - de > 3 && !linhas[de + 1]!.aposRegua && linhas[de + 1]!.linha.base - linhas[de]!.linha.base > passo * 1.9) de++;
    // "Total dos dois meses" pode atravessar as colunas, mas o número dele está na dos números.
    while (linhas[ate + 1] && (linhas[ate + 1]!.aposRegua || linhas[ate + 1]!.linha.base - linhas[ate]!.linha.base < passo * 1.9) && ehTotal(linhas[ate + 1]!, divisas)) ate++;
    const novas = linhas.slice(de, ate + 1);
    if (novas.length === linhas.length) break;
    linhas = novas;
  }
  if (linhas.filter((l) => cabe(l, divisas)).length < linhas.length * 0.85) return null;
  const n = divisas.length + 1;
  const colunas = Array.from({ length: n }, (_, c) => linhas.flatMap((l) => l.segs.filter((s) => naColuna(s, divisas) === c)));
  const textosDa = colunas.map((ss) => ss.map(textoDaLinha));
  if (textosDa.some(pareceLista)) return null;
  const deValor = textosDa.map((t) => t.filter(pareceValor).length / Math.max(1, t.length));
  const limites = [Math.min(...linhas.map((l) => l.linha.x1)), ...divisas, Math.max(...linhas.map((l) => l.linha.x2))];
  if (pareceProsa(colunas.map((ss, c) => ss.map((s) => ({ texto: textoDaLinha(s), ocupa: (s.x2 - s.x1) / (limites[c + 1]! - limites[c]!) }))))) return null;
  const marcadores = textosDa[0]!.filter((t) => t.length <= 3).length > textosDa[0]!.length / 2;
  if (n === 2 ? marcadores || deValor[1]! < 0.6 : !deValor.some((v) => v >= 0.5) && (linhas.length < 4 || textosDa.some((t) => mediana(t.map((x) => x.length)) > 30))) return null;
  const saida = grade(linhas, divisas);
  // Numa página em colunas (um currículo, um folheto), cada uma segue o seu passo, e quase nunca há texto nas duas na mesma linha.
  const comDuas = linhas.filter((l) => cheias(l, divisas).size > 1).length;
  return comDuas < (saida.ys.length - 1) * 0.6 ? null : { grade: saida, linhas, divisas };
}

const naColuna = (s: Caixa, divisas: number[]) => divisas.filter((x) => x < (s.x1 + s.x2) / 2).length;
const cheias = (l: LinhaPartida, divisas: number[]) => new Set(l.segs.map((s) => naColuna(s, divisas)));
const cabe = (l: LinhaPartida, divisas: number[]) => l.segs.every((s) => divisas.every((x) => x <= s.x1 + 1.5 || x >= s.x2 - 1.5));

const ehTotal = (l: LinhaPartida, divisas: number[]) => l.segs.length > 1 && l.segs.every((s, i) => pareceValor(textoDaLinha(s)) ? cabe({ ...l, segs: [s] }, divisas) : i < l.segs.length - 1);

function grade(linhas: LinhaPartida[], divisas: number[]): Grade {
  const n = divisas.length + 1;
  const passo = mediana(linhas.slice(1).map((l, i) => l.linha.base - linhas[i]!.linha.base));
  // A continuação de um texto que não coube na coluna: começa sem nada na primeira, sem número, e mais perto da de cima.
  const fileiras: LinhaPartida[][] = [];
  linhas.forEach((l, i) => {
    const u = linhas[i - 1];
    const deCima = fileiras.at(-1);
    const c = cheias(l, divisas);
    const continua = !!u && !!deCima && !c.has(0) && c.size <= Math.max(1, n / 3) && [...c].every((k) => cheias(u, divisas).has(k)) && !l.segs.some((s) => pareceValor(textoDaLinha(s))) && l.linha.base - u.linha.base < Math.min(l.linha.tamanho * 1.6, passo * 1.05);
    if (continua) deCima.push(l);
    else fileiras.push([l]);
  });
  const caixas = fileiras.map((f) => juntarTodas(f.map((l) => l.linha)));
  const toda = juntarTodas(caixas);
  const ys = [toda.y1 - 1, ...caixas.slice(1).map((c, i) => (caixas[i]!.y2 + c.y1) / 2), toda.y2 + 1];
  const xs = [Math.min(toda.x1 - 3, divisas[0]! - 4), ...divisas, Math.max(toda.x2 + 3, divisas.at(-1)! + 4)];
  const celulas: CelulaDaGrade[] = ys.slice(1).flatMap((_, linha) => Array.from({ length: n }, (_, coluna) => ({ linha, coluna, linhas: 1, colunas: 1, bordas: { cima: null, baixo: null, esquerda: null, direita: null } })));
  return { x1: xs[0]!, x2: xs.at(-1)!, y1: ys[0]!, y2: ys.at(-1)!, xs, ys, celulas, certa: false, tracos: [], fundos: [] };
}

/** O que atravessa a divisa de duas colunas deduzidas ("Juros do rotativo", "Total dos lançamentos") é um texto só, e não dois. */
export function juntarAtravessados(g: Grade, textos: Pedaco[]): void {
  for (let i = 0; i + 1 < g.ys.length; i++) {
    const segs = segmentar(textos.filter((p) => !p.torto && dentro(p, g, i)), VAO);
    const colunas = (s: Segmento) => [g.xs.findLastIndex((x) => x <= s.x1 + 2), g.xs.findLastIndex((x) => x < s.x2 - 2)] as const;
    for (const s of segs) {
      const [de, ate] = colunas(s);
      const partes = s.pedacos.flatMap((p) => p.texto.split(/\s+/));
      if (de < 0 || ate <= de || ate > g.xs.length - 2 || partes.some((t) => pareceValor(t) || soMoeda(t))) continue;
      if (segs.some((o) => o !== s && colunas(o)[1] > de && colunas(o)[0] <= ate)) continue;
      const primeira = g.celulas.find((c) => c.linha === i && c.coluna === de && c.linhas === 1 && c.colunas === 1);
      const outras = g.celulas.filter((c) => c.linha === i && c.coluna > de && c.coluna <= ate && c.linhas === 1 && c.colunas === 1);
      if (!primeira || outras.length !== ate - de) continue;
      primeira.colunas += outras.length;
      g.celulas = g.celulas.filter((c) => !outras.includes(c));
    }
  }
}

const dentro = (p: Pedaco, g: Grade, i: number) => {
  const c = caixaDo(p);
  const [x, y] = [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
  return x >= g.x1 && x <= g.x2 && y >= g.ys[i]! && y < g.ys[i + 1]!;
};

/** Um quadro com linhas só em volta e entre as colunas, como o do holerite: cada linha de números é uma linha da tabela. */
export function repartirFaixas(g: Grade, textos: Pedaco[]): void {
  for (let i = g.ys.length - 2; i >= 0; i--) {
    const celulas = g.celulas.filter((c) => c.linha <= i && c.linha + c.linhas > i);
    if (celulas.some((c) => c.linhas > 1)) continue;
    const daFaixa = textos.filter((p) => !p.torto && dentro(p, g, i));
    const colunas = celulas.sort((a, b) => a.coluna - b.coluna).map((c) => emLinhas(segmentar(daFaixa.filter((p) => {
      const x = (p.xs[0]! + p.xs.at(-1)!) / 2;
      return x >= g.xs[c.coluna]! && x < g.xs[c.coluna + c.colunas]!;
    })))).filter((ls) => ls.length);
    const deValor = colunas.filter((ls) => ls.length > 1 && ls.every((l) => pareceValor(textoDaLinha(l))));
    if (deValor.length < 2) continue;
    const perto = (a: Linha, b: Linha) => Math.abs(a.base - b.base) < 1.5;
    const primeiras = colunas.flatMap((ls) => (ls.every((l) => pareceValor(textoDaLinha(l))) ? ls : [])).sort((a, b) => a.base - b.base).filter((l, k, todas) => !k || !perto(l, todas[k - 1]!));
    // Cada uma tem de ter o que está escrito na primeira coluna, e nenhuma linha pode vir antes delas.
    if (!primeiras.every((l) => colunas[0]!.some((o) => perto(o, l))) || colunas.some((ls) => ls[0]!.base < primeiras[0]!.base - 1.5)) continue;
    const novas = primeiras.slice(1).map((l) => l.base - l.tamanho * 0.95);
    g.ys.splice(i + 1, 0, ...novas);
    const abaixo = g.celulas.filter((c) => c.linha > i);
    for (const c of abaixo) c.linha += novas.length;
    g.celulas = g.celulas.flatMap((c) => (c.linha !== i ? [c] : [c, ...novas].map((_, k) => ({ ...c, linha: i + k, bordas: { ...c.bordas, cima: k ? null : c.bordas.cima, baixo: k < novas.length ? null : c.bordas.baixo } }))));
  }
}
