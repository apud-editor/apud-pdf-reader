// A ORDEM DE LEITURA DE UMA PÁGINA, com o lugar de cada letra. Quem sabe onde há colunas, tabelas e figuras é o conversor
// (PDF em Word); aqui, nada pode ficar de fora: o que está escrito dentro de uma figura ou de uma fórmula também se compara.
import type { Grade } from "../conversor/entender/grades.ts";
import { emLinhas, maisComum, meio, segmentar, type Linha } from "../conversor/entender/linhas.ts";
import { ordenar, ordenarComPaineis, type Item, type Regiao } from "../conversor/entender/ordem.ts";
import { abreNota, emParagrafos, textoDaLinha } from "../conversor/entender/paragrafos.ts";
import type { FiguraPedida, PaginaSeparada, Quadro } from "../conversor/entender/separar.ts";
import type { Caixa, PaginaLida, Pedaco } from "../conversor/ler/tipos.ts";
import { area, caixaDo, contem, recortar } from "../conversor/ler/tipos.ts";
import { emCasas } from "./casas.ts";

/** Um parágrafo pode começar numa página e acabar na outra: cada linha diz a sua, pela posição na lista. */
export type LinhaDaPagina = Linha & { pagina: number };

/** Linhas que se leem juntas: um parágrafo, uma casa de tabela, os nomes de uma figura. */
export interface Paragrafo {
  linhas: LinhaDaPagina[];
  /** Pode ser o resto de um parágrafo que começou na coluna, ou na página, de antes. */
  noAlto?: boolean;
  /** A última linha vai até o fim da coluna: ele pode continuar na de depois. */
  cheio?: boolean;
  /** De que tabela é, e em que casa dela está. */
  casa?: { tabela: number; linha: number; coluna: number };
  nota?: boolean;
}

export interface PaginaEmOrdem {
  corrido: Paragrafo[];
  notas: Paragrafo[];
}

/** O que diz que letra é cada uma: o pedido que a desenhou, e onde. */
const chaves = (p: Pedaco): string[] => p.xs.slice(0, -1).map((x) => `${p.op} ${Math.round(x * 20)} ${Math.round(p.base * 20)}`);

/** O que a página tem e não está no que o conversor separou como texto: as palavras das figuras e das fórmulas. */
export function sobras(lida: Pick<PaginaLida, "textos">, separados: readonly Pedaco[]): Pedaco[] {
  const vistas = new Set(separados.flatMap(chaves));
  const porTexto = new Map<string, Pedaco[]>();
  for (const p of separados) porTexto.set(p.texto, [...(porTexto.get(p.texto) ?? []), p]);
  const saida: Pedaco[] = [];
  for (const p of lida.textos) {
    if (p.invisivel) continue;
    // O texto que se vê e o reconhecido por trás dele são o mesmo.
    if (porTexto.get(p.texto)?.some((o) => Math.abs(o.base - p.base) < p.tamanho && Math.abs(o.xs[0]! - p.xs[0]!) < p.tamanho)) continue;
    const ks = chaves(p);
    for (let i = 0; i < ks.length; ) {
      const falta = !vistas.has(ks[i]!);
      let j = i + 1;
      while (j < ks.length && !vistas.has(ks[j]!) === falta) j++;
      if (falta) saida.push(i === 0 && j === ks.length ? p : recortar(p, i, j));
      i = j;
    }
  }
  return saida;
}

type NaPagina = Item & { textos?: Pedaco[]; grade?: Grade; quadro?: Quadro; figura?: FiguraPedida };

const centro = (c: Caixa): [number, number] => [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
const dentro = (c: Caixa, ps: readonly Pedaco[], folga = 0.8) => ps.filter((p) => contem(c, ...centro(caixaDo(p)), folga));

/** Com mais letras que isto, não é um desenho com nomes: é uma página de texto com um risco no meio. */
export const LETRAS_DE_UM_DESENHO = 400;

let tabelas = 0;

/** Um parágrafo de uma página só, antes de saber qual é a posição dela. */
type Parte = Omit<Paragrafo, "linhas"> & { linhas: Linha[] };

/** `pagina`: a posição dela na lista. `margens`: o que o conversor já tirou do texto, por ser do alto ou do pé da folha. */
export function emOrdem(lida: Pick<PaginaLida, "textos">, pg: PaginaSeparada, pagina: number, corpo: number, margens: readonly Pedaco[] = []): PaginaEmOrdem {
  const separados = pg.textos.filter((p) => !p.formula);
  const sobraram = sobras(lida, [...separados, ...margens]);
  const todos = [...separados, ...sobraram];
  const direitos = todos.filter((p) => !p.torto);

  // Cada letra fica com o menor dos quadros em que está.
  const livres = new Set(direitos);
  const pegar = (c: Caixa, folga?: number, de: Iterable<Pedaco> = livres) => {
    const ps = dentro(c, [...de], folga);
    for (const p of ps) livres.delete(p);
    return ps;
  };
  const itens: NaPagina[] = [];
  const fechado = (c: Caixa) => ({ x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, texto: null, tamanho: 0 });
  const figuras = pg.figuras.filter((f) => !f.solta).sort((a, b) => area(a) - area(b));
  for (const f of figuras) {
    // Só as palavras que são do desenho. O que o conversor deixou no texto é do texto, ainda que haja um desenho por trás.
    // E um "desenho" cheio de texto é a página, que tem um risco de alto a baixo: lê-se como o resto.
    const dele = sobraram.filter((p) => livres.has(p));
    if (dentro(f, dele, 0).reduce((n, p) => n + p.texto.length, 0) > LETRAS_DE_UM_DESENHO) continue;
    const textos = pegar(f, 0, dele);
    if (textos.length) itens.push({ ...fechado(f), figura: f, textos });
  }
  for (const g of pg.grades) {
    const textos = pegar(g);
    if (textos.length) itens.push({ ...fechado(g), grade: g, textos });
  }
  for (const q of [...pg.quadros].sort((a, b) => area(a) - area(b))) {
    const textos = pegar(q);
    if (textos.length) itens.push({ ...fechado(q), quadro: q, textos });
  }

  const soltos = [...livres];
  const comoItens = (ps: Pedaco[], vao: number): NaPagina[] => segmentar(ps, vao).map((s) => ({ ...s, texto: textoDaLinha(s), textos: s.pedacos }));
  // Nos artigos do LaTeX, o vão entre as duas colunas é da largura de uma letra.
  const apertadas = ordenar(comoItens(soltos, 0.9), pg.largura).regioes.some((r) => r.colunas > 1 && r.iguais && r.itens.length >= 6 && r.vao < corpo * 1.5);
  itens.push(...comoItens(soltos, apertadas ? 0.9 : 1.5));

  const corrido: Parte[] = [];
  const regioes = (de: NaPagina[]) => comFios(de, pg) ?? (pg.paineis.length ? ordenarComPaineis(de, pg.largura, pg.paineis) : ordenar(de, pg.largura)).regioes;
  const porLinhas = (ps: Pedaco[], limites: { x1: number; x2: number }): Parte[] => {
    if (!ps.length) return [];
    return emCasas(emLinhas(segmentar(ps))).flatMap((parte): Parte[] => {
      if (!parte.casas) return emParagrafos(parte.linhas, limites, corpo).map((c) => ({ linhas: c.linhas, cheio: c.linhas.at(-1)!.x2 > limites.x2 - c.linhas[0]!.tamanho * 3 }));
      const tabela = ++tabelas;
      return parte.casas.map(({ linhas, linha, coluna }) => ({ linhas, casa: { tabela, linha, coluna } }));
    });
  };
  const atomo = (i: NaPagina): Parte[] => {
    if (i.grade) return daGrade(i.grade, i.textos!);
    if (i.quadro) return ordenar(comoItens(i.textos!, 1.5), pg.largura).regioes.flatMap((r) => porLinhas(r.itens.flatMap((o) => o.textos!), r));
    return emLinhas(segmentar(i.textos!)).map((l) => ({ linhas: [l] }));
  };
  const daRegiao = (r: Regiao<NaPagina>): Parte[] => {
    const saida: Parte[] = [];
    let juntos: Pedaco[] = [];
    const soltar = () => {
      saida.push(...porLinhas(juntos, r));
      juntos = [];
    };
    for (const i of [...r.itens].sort((a, b) => (a.texto === null ? a.y1 : a.y1 + 1) - (b.texto === null ? b.y1 : b.y1 + 1))) {
      if (i.texto !== null) juntos.push(...i.textos!);
      else {
        soltar();
        saida.push(...atomo(i));
      }
    }
    soltar();
    if (saida[0]) saida[0].noAlto = true;
    return saida;
  };

  const notas: Parte[] = [];
  for (const r of regioes(itens)) {
    const partes = daRegiao(r);
    const n = comecoDasNotas(partes, corpo);
    corrido.push(...partes.slice(0, n));
    for (const p of partes.slice(n)) notas.push({ ...p, nota: true, noAlto: false });
  }

  // O texto de lado: cada pedaço numa linha, na ordem em que foi escrito.
  let anterior: Pedaco | undefined;
  for (const p of todos.filter((o) => o.torto)) {
    const linha: Linha = { ...caixaDo(p), pedacos: [p], base: p.base, tamanho: p.tamanho };
    if (anterior && p.op - anterior.op < 12 && Math.abs(p.tamanho - anterior.tamanho) < 0.5) corrido.at(-1)!.linhas.push(linha);
    else corrido.push({ linhas: [linha] });
    anterior = p;
  }
  const naPagina = (ps: Parte[]): Paragrafo[] => ps.map((p) => ({ ...p, linhas: p.linhas.map((l) => ({ ...l, pagina })) }));
  return { corrido: naPagina(corrido), notas: naPagina(notas) };
}

/** Um risco em pé entre duas colunas diz onde elas são, por pouco texto que tenham: é assim nas provas e nos folhetos. */
function comFios(itens: NaPagina[], pg: PaginaSeparada): Regiao<NaPagina>[] | null {
  const fechados = [...pg.grades, ...pg.quadros];
  const fios = pg.tracosDaPagina
    .filter((t) => Math.abs(t.x2 - t.x1) < 0.5 && t.y2 - t.y1 > 110 && !fechados.some((g) => contem({ x1: g.x1 - 2, y1: g.y1 - 2, x2: g.x2 + 2, y2: g.y2 + 2 }, t.x1, (t.y1 + t.y2) / 2, 0)))
    .sort((a, b) => b.y2 - b.y1 - (a.y2 - a.y1));
  if (!fios[0]) return null;
  const [y1, y2] = [fios[0].y1 - 3, fios[0].y2 + 3];
  const meio = itens.filter((i) => (i.y1 + i.y2) / 2 > y1 && (i.y1 + i.y2) / 2 < y2);
  const cortes = [...new Set(fios.filter((t) => t.y1 > y1 && t.y2 < y2 + 3).map((t) => Math.round(t.x1)))].filter((x) => !meio.some((i) => i.x1 < x - 3 && i.x2 > x + 3)).sort((a, b) => a - b);
  const colunas = [...cortes, Infinity].map((x, k) => meio.filter((i) => (i.x1 + i.x2) / 2 < x && (i.x1 + i.x2) / 2 >= (cortes[k - 1] ?? -Infinity)));
  if (colunas.filter((c) => c.length).length < 2) return null;
  const parte = (de: NaPagina[]) => ordenar(de, pg.largura).regioes;
  return [...parte(itens.filter((i) => (i.y1 + i.y2) / 2 <= y1)), ...colunas.flatMap(parte), ...parte(itens.filter((i) => (i.y1 + i.y2) / 2 >= y2))];
}

/** As casas de uma tabela desenhada, uma linha dela de cada vez. */
function daGrade(g: Grade, textos: Pedaco[]): Parte[] {
  const tabela = ++tabelas;
  const deQuem = new Map<Grade["celulas"][number], Pedaco[]>();
  for (const p of textos) {
    const [x, y] = centro(caixaDo(p));
    const daVez = (c: Grade["celulas"][number]) => {
      const caixa = { x1: g.xs[c.coluna]!, x2: g.xs[c.coluna + c.colunas]!, y1: g.ys[c.linha]!, y2: g.ys[c.linha + c.linhas]! };
      return Math.max(caixa.x1 - x, x - caixa.x2, 0) + Math.max(caixa.y1 - y, y - caixa.y2, 0);
    };
    const c = g.celulas.reduce((a, b) => (daVez(b) < daVez(a) ? b : a));
    deQuem.set(c, [...(deQuem.get(c) ?? []), p]);
  }
  return [...deQuem]
    .sort(([a], [b]) => a.linha - b.linha || a.coluna - b.coluna)
    .map(([c, ps]) => ({ linhas: emLinhas(segmentar(ps)), casa: { tabela, linha: c.linha, coluna: c.coluna } }));
}

/** Onde, no fim da coluna, começam as notas de rodapé: letra menor que a do texto, e a primeira abre com o número dela. */
function comecoDasNotas(partes: Parte[], corpo: number): number {
  let n = partes.length;
  let comeca = n;
  while (n > 0) {
    const p = partes[n - 1]!;
    const tamanho = maisComum(p.linhas.map((l) => [meio(l.tamanho), textoDaLinha(l).length] as [number, number])) ?? corpo;
    if (p.casa || tamanho > corpo * 0.93) break;
    n--;
    if (abreNota(p.linhas[0]!) || /^(?:\d{1,3}|[*†‡§]+)(?=[\s.)\p{L}"“«(])/u.test(textoDaLinha(p.linhas[0]!))) comeca = n;
  }
  // Uma página inteira de letra pequena não é feita de notas.
  return comeca === 0 ? partes.length : comeca;
}

