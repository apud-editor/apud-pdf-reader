// A MESMA LINHA, NO MESMO LUGAR DA PÁGINA. Um programa que salva de novo um PDF pode gravar os pedaços dele em outra ordem, e a leitura
// de duas colunas, ou de uma tabela, sai trocada: um parágrafo inteiro parece ter mudado de lugar. Quem olha as duas páginas vê a mesma
// coisa. Uma linha com as mesmas palavras, na mesma altura e da esquerda para a direita, não mudou, leia-se em que ordem for.
import type { NaPagina, Palavra } from "./palavras.ts";

interface NaLinha {
  quais: number[];
  texto: string;
  caixa: NaPagina;
}

/** As linhas de cada página, como se veem: o que está em duas colunas, na mesma altura, é uma só. */
function linhasDasPaginas(ps: readonly Palavra[]): NaLinha[][][] {
  const todas: NaLinha[][] = [];
  ps.forEach((p, i) => {
    if (p.torta) return;
    // A palavra partida no fim da linha está em duas. A que só mudou de letra no meio está numa.
    const pedacos: NaPagina[] = [];
    for (const k of p.caixas) {
      const u = pedacos.at(-1);
      if (u && u.pagina === k.pagina && Math.abs(u.y2 - k.y2) < MESMA) u.x2 = Math.max(u.x2, k.x2);
      else pedacos.push({ ...k });
    }
    pedacos.forEach((caixa, k) => (todas[caixa.pagina] ??= []).push({ quais: [i], texto: pedacos.length > 1 ? `${p.texto} ${k}` : p.texto, caixa }));
  });
  return Array.from(todas, (daPagina = []) => {
    const linhas: NaLinha[][] = [];
    for (const o of daPagina.sort((x, y) => x.caixa.y2 - y.caixa.y2)) {
      const u = linhas.at(-1);
      if (u && o.caixa.y2 - u[0]!.caixa.y2 < MESMA) u.push(o);
      else linhas.push([o]);
    }
    return linhas.map((l) => l.sort((x, y) => x.caixa.x1 - y.caixa.x1).reduce<NaLinha[]>(encostar, []));
  });
}
/** O texto como se vê, linha por linha de alto a baixo, seja qual for a ordem em que se leu. */
export const deAltoABaixo = (ps: readonly Palavra[]) => linhasDasPaginas(ps).flat(2).map((o) => soLetras(o.texto)).join("");
/** "18.2" pode ser uma palavra só, ou três: sem os sinais, é a mesma coisa. */
export const soLetras = (t: string) => t.replace(/[^\p{L}\p{N}\p{M}]/gu, "");
/** O texto de um PDF não muda enquanto se compara, e as linhas dele se pedem muitas vezes. */
const prontas = new WeakMap<readonly Palavra[], NaLinha[][][]>();
function linhasDa(ps: readonly Palavra[], pagina: number): readonly NaLinha[][] {
  if (!prontas.has(ps)) prontas.set(ps, linhasDasPaginas(ps));
  return prontas.get(ps)![pagina] ?? [];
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

type NosDois = { a: Set<number>; b: Set<number> };
type Pares = { par: Int32Array; rap: Int32Array; contadas: { a: Uint8Array; b: Uint8Array } };

/** As linhas que não mudaram, no mesmo lugar da página. `paginas`: para cada página do novo, as do antigo em que está o texto dela. */
function linhasIguais(a: readonly Palavra[], b: readonly Palavra[], paginas: readonly (readonly number[])[]): [x: NaLinha[], y: NaLinha[]][] {
  const saida: [NaLinha[], NaLinha[]][] = [];
  paginas.forEach((ps, q) => {
    for (const p of ps) {
      for (const y of linhasDa(b, q)) {
        const x = linhasDa(a, p).find((l) => Math.abs(l[0]!.caixa.y2 - y[0]!.caixa.y2) < MESMA && mesmaLinha(l, y));
        if (x) saida.push([x, y]);
      }
    }
  });
  return saida;
}

/** `null`: há uma igual ali, mas é a de outra. */
type Lugares = Map<number, number | null>;

/** A palavra que está no mesmo lugar, na mesma linha, do outro PDF: do antigo para o novo, e a volta. */
function noMesmoLugar(a: readonly Palavra[], b: readonly Palavra[], linhas: readonly [NaLinha[], NaLinha[]][]): [Lugares, Lugares] {
  const [ida, volta]: [Lugares, Lugares] = [new Map(), new Map()];
  for (const [x, y] of linhas) x.forEach((o, k) => {
    const { quais } = y[k]!;
    if (quais.length !== o.quais.length) return;
    o.quais.forEach((i, n) => {
      const j = quais[n]!;
      if (a[i]!.chave !== b[j]!.chave) return;
      // O texto de uma página do novo pode vir de duas do antigo, com a mesma linha na mesma altura: uma delas fica sem lugar.
      const livres = typeof ida.get(i) !== "number" && typeof volta.get(j) !== "number";
      if (livres || !ida.has(i)) ida.set(i, livres ? j : null);
      if (livres || !volta.has(j)) volta.set(j, livres ? i : null);
    });
  });
  return [ida, volta];
}

/**
 * Esta palavra não tem par, e a que está no lugar dela, no outro, tem: é o par de uma terceira. Se essa também tem uma igual no lugar
 * dela, segue-se por aí. No fim, ou há uma sem par do outro lado, e só se leram em outra ordem, ou não há, e falta mesmo uma.
 * `contadas`: as que não têm par, e já se sabe por quê.
 */
function falta(i: number, ida: Lugares, rap: Int32Array, contadas: Uint8Array): boolean {
  for (let k = i, voltas = 0; voltas <= ida.size; voltas++) {
    const j = ida.get(k);
    if (j === undefined) return k !== i;
    if (j === null) return true;
    k = rap[j]!;
    if (k < 0 || k === i) return !!contadas[j];
  }
  return false;
}

/**
 * A última linha de uma página, igual à primeira da seguinte, saiu. Para a conta, tanto faz qual das duas saiu; se disser que foi a da
 * página seguinte, vê-se ali a mesma linha de antes, no mesmo lugar, e nada teria mudado. Cada uma casa com a que está no lugar dela, e
 * fica sem par a que falta. As que não podem casar assim, porque o texto entre elas andou, ficam como estão.
 */
export function casarNoLugar(a: readonly Palavra[], b: readonly Palavra[], paginas: readonly (readonly number[])[], { par, rap, contadas }: Pares, livre: (i: number, j: number) => boolean): void {
  if (!par.includes(-1) && !rap.includes(-1)) return;
  const [ida, volta] = noMesmoLugar(a, b, linhasIguais(a, b, paginas));
  const umLado = (meu: Int32Array, dela: Int32Array, jaContadas: Uint8Array, para: Lugares, podem: (i: number, j: number) => boolean) => {
    const cabe = (i: number, j: number, menos: number) => {
      let [e, d] = [i - 1, i + 1];
      while (e >= 0 && (meu[e]! < 0 || e === menos || !podem(e, meu[e]!))) e--;
      while (d < meu.length && (meu[d]! < 0 || d === menos || !podem(d, meu[d]!))) d++;
      return (e < 0 || meu[e]! < j) && (d >= meu.length || meu[d]! > j);
    };
    const tentar = (i: number, antes: boolean) => {
      const j = meu[i]! < 0 ? para.get(i) : null;
      if (j === undefined || j === null) return false;
      const outra = dela[j]!;
      if (outra < 0 || outra < i !== antes || !podem(outra, j) || !podem(i, j) || !falta(i, para, dela, jaContadas) || !cabe(i, j, outra)) return false;
      meu[outra] = -1;
      [meu[i], dela[j]] = [j, i];
      return true;
    };
    for (let mudou = true; mudou; ) {
      mudou = false;
      // A frase inteira passa de uma linha à outra: da última palavra para a primeira, ou ao contrário, para uma não cruzar com as outras.
      for (let i = meu.length - 1; i >= 0; i--) if (tentar(i, true)) mudou = true;
      for (let i = 0; i < meu.length; i++) if (tentar(i, false)) mudou = true;
    }
  };
  umLado(par, rap, contadas.b, ida, livre);
  umLado(rap, par, contadas.a, volta, (j, i) => livre(i, j));
}

/**
 * As palavras de linhas que não mudaram, e as que faltam, embora a linha delas esteja lá: a que está no lugar delas é o par de outra.
 */
export function asDeLinhasIguais(a: readonly Palavra[], b: readonly Palavra[], paginas: readonly (readonly number[])[], { par, rap, contadas }: Pares): NosDois & { faltam: NosDois } {
  const iguais = { a: new Set<number>(), b: new Set<number>(), faltam: { a: new Set<number>(), b: new Set<number>() } };
  const linhas = linhasIguais(a, b, paginas);
  for (const [x, y] of linhas) {
    for (const i of x.flatMap((o) => o.quais)) iguais.a.add(i);
    for (const j of y.flatMap((o) => o.quais)) iguais.b.add(j);
  }
  const [ida, volta] = noMesmoLugar(a, b, linhas);
  const tirar = (quais: Set<number>, faltam: Set<number>, meu: Int32Array, dela: Int32Array, jaContadas: Uint8Array, para: Lugares) => {
    for (const i of quais) if (meu[i]! < 0 && falta(i, para, dela, jaContadas)) faltam.add(i);
    for (const i of faltam) quais.delete(i);
  };
  tirar(iguais.a, iguais.faltam.a, par, rap, contadas.b, ida);
  tirar(iguais.b, iguais.faltam.b, rap, par, contadas.a, volta);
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
  const daPagina = new Map<number, number[]>();
  a.forEach((p, i) => {
    if (par[i]! < 0) return;
    const { pagina } = p.caixas[0]!;
    if (daPagina.has(pagina)) daPagina.get(pagina)!.push(i);
    else daPagina.set(pagina, [i]);
  });
  /** A linha que estava embaixo desta agora está em cima dela, ou ao contrário: não é só a ordem da leitura. */
  const trocou = (i: number, j: number) => {
    const [x, y] = [a[i]!.caixas[0]!, b[j]!.caixas[0]!];
    if (Math.abs(x.y2 - y.y2) < MESMA) return false;
    return (daPagina.get(x.pagina) ?? []).some((k) => {
      const [u, v] = [a[k]!.caixas[0]!, b[par[k]!]!.caixas[0]!];
      return v.pagina === y.pagina && Math.abs(u.y2 - x.y2) > MESMA && Math.abs(v.y2 - y.y2) > MESMA && u.y2 < x.y2 !== v.y2 < y.y2;
    });
  };
  for (const p of paginas(a, par)) for (const x of linhasDa(a, p)) {
    const minhas = x.flatMap((o) => o.quais);
    const ancora = minhas.find((i) => par[i]! >= 0);
    if (ancora === undefined || minhas.every((i) => par[i]! >= 0) || !soltas.has(b[par[ancora]!]!.caixas[0]!.pagina)) continue;
    const y = linhaDe(par[ancora]!);
    const dela = y?.flatMap((o) => o.quais);
    if (!y || dela!.length !== minhas.length || !mesmaLinha(x, y)) continue;
    const pares = minhas.map((i, k) => [i, dela![k]!] as [number, number]);
    if (pares.every(([i, j]) => a[i]!.chave === b[j]!.chave && (par[i] === j || (par[i]! < 0 && rap[j]! < 0))) && !trocou(...pares[0]!)) saida.push(...pares.filter(([i]) => par[i]! < 0));
  }
  return saida;
}
