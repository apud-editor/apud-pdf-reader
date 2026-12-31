// A MESMA LINHA, NO MESMO LUGAR DA PÁGINA. Um programa que salva de novo um PDF pode gravar os pedaços dele em outra ordem, e a leitura
// de duas colunas, ou de uma tabela, sai trocada: um parágrafo inteiro parece ter mudado de lugar. Quem olha as duas páginas vê a mesma
// coisa. Uma linha com as mesmas palavras, na mesma altura e da esquerda para a direita, não mudou, leia-se em que ordem for.
import type { NaPagina, Palavra } from "./palavras.ts";

interface NaLinha {
  quais: number[];
  texto: string;
  caixa: NaPagina;
}

/** As linhas de uma página, como se veem: o que está em duas colunas, na mesma altura, é uma só. */
function linhasDa(ps: readonly Palavra[], pagina: number): NaLinha[][] {
  const todas = ps.flatMap((p, i): NaLinha[] => {
    if (p.torta) return [];
    // A palavra partida no fim da linha está em duas. A que só mudou de letra no meio está numa.
    const pedacos: NaPagina[] = [];
    for (const k of p.caixas) {
      const u = pedacos.at(-1);
      if (u && u.pagina === k.pagina && Math.abs(u.y2 - k.y2) < MESMA) u.x2 = Math.max(u.x2, k.x2);
      else pedacos.push({ ...k });
    }
    return pedacos.flatMap((caixa, k) => (caixa.pagina === pagina ? [{ quais: [i], texto: pedacos.length > 1 ? `${p.texto} ${k}` : p.texto, caixa }] : []));
  });
  const saida: NaLinha[][] = [];
  for (const o of todas.sort((x, y) => x.caixa.y2 - y.caixa.y2)) {
    const u = saida.at(-1);
    if (u && o.caixa.y2 - u[0]!.caixa.y2 < MESMA) u.push(o);
    else saida.push([o]);
  }
  return saida.map((l) => l.sort((x, y) => x.caixa.x1 - y.caixa.x1).reduce<NaLinha[]>(encostar, []));
}
/** "6.2" pode ser uma palavra só, ou três encostadas. */
function encostar(linha: NaLinha[], o: NaLinha): NaLinha[] {
  const u = linha.at(-1);
  if (!u || o.caixa.x1 - u.caixa.x2 > (o.caixa.y2 - o.caixa.y1) * 0.12) return [...linha, o];
  u.quais.push(...o.quais);
  u.texto += o.texto;
  u.caixa.x2 = Math.max(u.caixa.x2, o.caixa.x2);
  return linha;
}
/** Na mesma altura, a menos disto. */
const MESMA = 1.5;

/** Um vão destes não é um espaço entre duas palavras: o que vem depois está em outra coluna, e tem de estar no mesmo lugar. */
const emOutraColuna = (l: readonly NaLinha[], k: number) => !k || l[k]!.caixa.x1 - l[k - 1]!.caixa.x2 > (l[k]!.caixa.y2 - l[k]!.caixa.y1) * 1.2;

const mesmaLinha = (x: readonly NaLinha[], y: readonly NaLinha[]) =>
  x.length === y.length && x.every((o, k) => o.texto === y[k]!.texto && ((!emOutraColuna(x, k) && !emOutraColuna(y, k)) || Math.abs(o.caixa.x1 - y[k]!.caixa.x1) < MESMA * 2));

/** As palavras de linhas que não mudaram. `paginas`: para cada página do novo, as do antigo em que está o texto dela. */
export function asDeLinhasIguais(a: readonly Palavra[], b: readonly Palavra[], paginas: readonly (readonly number[])[]): { a: Set<number>; b: Set<number> } {
  const iguais = { a: new Set<number>(), b: new Set<number>() };
  const doAntigo = new Map<number, NaLinha[][]>();
  paginas.forEach((ps, q) => {
    const dela = linhasDa(b, q);
    for (const p of ps) {
      const linhas = doAntigo.get(p) ?? linhasDa(a, p);
      doAntigo.set(p, linhas);
      for (const y of dela) {
        const x = linhas.find((l) => Math.abs(l[0]!.caixa.y2 - y[0]!.caixa.y2) < MESMA && mesmaLinha(l, y));
        if (!x) continue;
        for (const i of x.flatMap((o) => o.quais)) iguais.a.add(i);
        for (const j of y.flatMap((o) => o.quais)) iguais.b.add(j);
      }
    }
  });
  return iguais;
}

/**
 * "Entrada → Saída": um vão largo no meio da linha, e a leitura pode pôr as duas metades longe uma da outra num PDF, e juntas no outro.
 * Se uma metade casou, e as linhas são a mesma, a outra metade também é ela: os pares que faltam.
 */
export function completarLinhas(a: readonly Palavra[], b: readonly Palavra[], par: Int32Array, rap: Int32Array): [i: number, j: number][] {
  const paginas = (ps: readonly Palavra[], quais: Int32Array) => new Set(ps.flatMap((p, i) => (quais[i]! < 0 ? p.caixas.map((k) => k.pagina) : [])));
  const daB = new Map<number, NaLinha[]>();
  const abertas = new Set<number>();
  const linhaDe = (j: number) => {
    const { pagina } = b[j]!.caixas[0]!;
    if (!abertas.has(pagina)) for (const l of linhasDa(b, pagina)) for (const o of l) for (const k of o.quais) daB.set(k, l);
    abertas.add(pagina);
    return daB.get(j);
  };
  const saida: [number, number][] = [];
  const soltas = paginas(b, rap);
  for (const p of paginas(a, par)) for (const x of linhasDa(a, p)) {
    const minhas = x.flatMap((o) => o.quais);
    const ancora = minhas.find((i) => par[i]! >= 0);
    if (ancora === undefined || minhas.every((i) => par[i]! >= 0) || !soltas.has(b[par[ancora]!]!.caixas[0]!.pagina)) continue;
    const y = linhaDe(par[ancora]!);
    const dela = y?.flatMap((o) => o.quais);
    if (!y || dela!.length !== minhas.length || !mesmaLinha(x, y)) continue;
    const pares = minhas.map((i, k) => [i, dela![k]!] as [number, number]);
    if (pares.every(([i, j]) => a[i]!.chave === b[j]!.chave && (par[i] === j || (par[i]! < 0 && rap[j]! < 0)))) saida.push(...pares.filter(([i]) => par[i]! < 0));
  }
  return saida;
}
