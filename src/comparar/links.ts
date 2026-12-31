// PARA ONDE LEVAM OS LINKS. O que está em cima de uma palavra se compara com a palavra. O que está em cima de um desenho, ou de um botão,
// só com o do outro PDF que ocupa a mesma vez: a primeira ligação solta com a primeira, a segunda com a segunda.
import type { Ligacao } from "../conversor/ler/index.ts";
import { juntar, type Achado, type Casadas } from "./mesma-palavra.ts";
import type { Palavra } from "./palavras.ts";

/** "site.com" e "site.com/" são o mesmo endereço. */
export const semBarra = (link: string) => link.replace(/\/$/, "");
/** O endereço para onde esta palavra leva. */
export const paraFora = (p: Palavra) => (p.link && "fora" in p.link ? semBarra(p.link.fora) : null);
const paraDentro = (p: Palavra) => (p.link && "dentro" in p.link ? p.link.dentro : null);

/** Diz se dois lugares, um de cada PDF, são o mesmo: a palavra que está lá é a mesma. */
export class Destinos {
  readonly #a: number[][];
  readonly #b: number[][];
  readonly #c: Casadas;
  constructor(c: Casadas) {
    this.#c = c;
    const porPagina = (ps: readonly Palavra[]) => {
      const saida: number[][] = [];
      ps.forEach((p, i) => p.letras && (saida[p.pagina] ??= []).push(i));
      return saida;
    };
    [this.#a, this.#b] = [porPagina(c.a), porPagina(c.b)];
  }

  mesmo(x: { pagina: number; y: number | null }, y: { pagina: number; y: number | null }): boolean {
    const { a, b, par } = this.#c;
    const [daA, daB] = [this.#a[x.pagina - 1] ?? [], this.#b[y.pagina - 1] ?? []];
    if (!daA.length || !daB.length) return daA.length === daB.length && x.pagina === y.pagina;
    // Sem altura, o link leva à página: basta que ela tenha alguma coisa da outra.
    if (x.y === null || y.y === null) return daA.some((i) => par[i]! >= 0 && b[par[i]!]!.pagina === y.pagina - 1);
    const la = (ps: readonly Palavra[], das: readonly number[], alto: number) => das.find((i) => ps[i]!.caixas[0]!.y2 > alto + 1) ?? das.at(-1)!;
    const [i, j] = [la(a, daA, x.y), la(b, daB, y.y)];
    // A palavra que está lá, ou, se ela mudou, a primeira depois dela que não mudou. Quem salva de novo arredonda: vale a mesma linha.
    const n = daA.find((k) => k >= i && k <= i + 12 && par[k]! >= 0 && b[par[k]!]!.pagina === y.pagina - 1);
    if (n === undefined) return false;
    const [achou, devia] = [b[par[n]!]!.caixas[0]!, b[j]!.caixas[0]!];
    // Com outra letra as linhas são outras: aí contam as palavras de uma à outra.
    if (Math.abs(par[n]! - j - (n - i)) < 4) return true;
    return Math.abs(achou.y2 - devia.y2 - (a[n]!.caixas[0]!.y2 - a[i]!.caixas[0]!.y2)) < (devia.y2 - devia.y1) * 1.2;
  }
}

export const outrosLinks = (c: Casadas, d: Destinos): Achado[] =>
  juntar(
    c,
    (p, q) => {
      const [x, y] = [paraFora(p), paraFora(q)];
      if (x !== null && y !== null) return x === y ? null : `${x}\n${y}`;
      const [u, v] = [paraDentro(p), paraDentro(q)];
      return u && v && !d.mesmo(u, v) ? `página ${u.pagina}\npágina ${v.pagina}` : null;
    },
    (de, valor) => ({ ...de, tipo: "link", textos: valor.split("\n") as [string, string] }),
  );

/** `ditos`: os endereços que já apareceram na lista, na mudança do link ou no texto que entrou ou saiu. */
export function mesmosLinks(antigas: readonly Ligacao[], novas: readonly Ligacao[], ditos: ReadonlySet<string>, d: Destinos | null): boolean {
  // Cada programa parte um link em quantos pedaços quer.
  const fora = (ls: readonly Ligacao[]) => [...new Set(ls.flatMap((l) => ("fora" in l.para ? [semBarra(l.para.fora)] : [])))].filter((l) => !ditos.has(l)).sort().join("\n");
  if (fora(antigas) !== fora(novas)) return false;
  const [x, y] = [antigas, novas].map((ls) => ls.filter((l) => !l.comTexto)) as [Ligacao[], Ligacao[]];
  return (
    x.length === y.length &&
    x.every(({ para: p }, k) => {
      const q = y[k]!.para;
      if ("fora" in p) return "fora" in q && semBarra(p.fora) === semBarra(q.fora);
      if ("outro" in p) return "outro" in q && p.outro === q.outro;
      if ("perdido" in p) return "perdido" in q;
      return "dentro" in q && (!d || d.mesmo(p.dentro, q.dentro));
    })
  );
}
