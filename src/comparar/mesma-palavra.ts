// A MESMA PALAVRA, E NÃO A MESMA COISA. Depois de casadas, as palavras são iguais e estão na mesma ordem. Mas "450,00" que passou da
// coluna Entrada para a Saída, uma linha riscada, ou um link que leva a outro endereço, dizem outra coisa. Aqui se confere isso.
import type { NaPagina, Palavra } from "./palavras.ts";
import type { Duvida, Qual, TipoDaMudanca } from "./tipos.ts";

export interface Achado {
  tipo: TipoDaMudanca;
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  /** Em qual dos dois está riscado, ou não se vê. */
  em?: Qual;
  /** O que mostrar no lugar das palavras. */
  textos?: [antigo: string, novo: string];
  duvida?: Duvida;
  /** O que marcar, no lugar das palavras. */
  caixas?: [antigo: NaPagina[], novo: NaPagina[]];
}

export interface Casadas {
  a: readonly Palavra[];
  b: readonly Palavra[];
  /** Para cada palavra do antigo, a do novo, ou -1. */
  par: Int32Array;
  /** As que mudaram de lugar já foram ditas. */
  mov: Uint8Array;
}

/** Os pares que diferem, vizinhos juntos num achado só. `como` dá o mesmo valor aos que são a mesma diferença, e nulo a quem não tem nenhuma. */
export function juntar({ a, b, par, mov }: Casadas, como: (p: Palavra, q: Palavra, i: number, j: number) => string | null, fazer: (de: Omit<Achado, "tipo">, valor: string) => Achado): Achado[] {
  const saida: Achado[] = [];
  let aberto: { valor: string; a0: number; a1: number; b0: number; b1: number } | null = null;
  const soltar = () => {
    if (aberto) saida.push(fazer({ a0: aberto.a0, a1: aberto.a1, b0: aberto.b0, b1: aberto.b1 }, aberto.valor));
    aberto = null;
  };
  for (let i = 0; i < a.length; i++) {
    const j = par[i]!;
    if (j < 0 || mov[i]) continue;
    const valor = como(a[i]!, b[j]!, i, j);
    if (valor === null) continue;
    if (aberto && aberto.valor === valor && aberto.a1 === i && aberto.b1 === j) [aberto.a1, aberto.b1] = [i + 1, j + 1];
    else {
      soltar();
      aberto = { valor, a0: i, a1: i + 1, b0: j, b1: j + 1 };
    }
  }
  soltar();
  return saida;
}

export const riscadas = (c: Casadas): Achado[] => juntar(c, (p, q) => (!!p.riscada === !!q.riscada ? null : q.riscada ? "novo" : "antigo"), (de, em) => ({ ...de, tipo: "riscado", em: em as Qual }));

/** "site.com" e "site.com/" são o mesmo endereço. */
export const semBarra = (link: string) => link.replace(/\/$/, "");
/** O endereço para onde esta palavra leva. */
export const paraFora = (p: Palavra) => (p.link && "fora" in p.link ? semBarra(p.link.fora) : null);
export const outrosLinks = (c: Casadas): Achado[] =>
  juntar(
    c,
    (p, q) => {
      const [x, y] = [paraFora(p), paraFora(q)];
      return x === null || y === null || x === y ? null : `${x}\n${y}`;
    },
    (de, valor) => ({ ...de, tipo: "link", textos: valor.split("\n") as [string, string] }),
  );

// ─── as colunas ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Uma casa de tabela com palavras que casaram. */
interface Casa {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  de: { linha: number; coluna: number };
  para: { linha: number; coluna: number };
}

/** As casas que estão em outra coluna, ou em outra linha, do que as companheiras delas. Uma coluna nova não muda as outras. */
export function outraColuna(c: Casadas): Achado[] {
  const { a, b, par, mov } = c;
  const tabelas = new Map<string, Casa[]>();
  for (let i = 0; i < a.length; i++) {
    const j = par[i]!;
    const [p, q] = [a[i]!.casa, j >= 0 ? b[j]!.casa : undefined];
    if (!p || !q || mov[i]) continue;
    const chave = `${p.tabela} ${q.tabela}`;
    const casas = tabelas.get(chave) ?? [];
    tabelas.set(chave, casas);
    const u = casas.at(-1);
    if (u && u.a1 === i && u.b1 === j && u.de.linha === p.linha && u.de.coluna === p.coluna && u.para.linha === q.linha && u.para.coluna === q.coluna) [u.a1, u.b1] = [i + 1, j + 1];
    else casas.push({ a0: i, a1: i + 1, b0: j, b1: j + 1, de: p, para: q });
  }
  const saida: Achado[] = [];
  for (const casas of tabelas.values()) {
    const votos = new Map<number, Map<number, number>>();
    for (const { de, para } of casas) {
      const v = votos.get(de.coluna) ?? new Map<number, number>();
      votos.set(de.coluna, v.set(para.coluna, (v.get(para.coluna) ?? 0) + 1));
    }
    const doAlto = new Map(casas.filter((o) => o.de.linha === casas[0]!.de.linha).map((o) => [o.de.coluna, o.para.coluna]));
    // No empate, vale o cabeçalho.
    const maior = new Map([...votos].map(([de, v]) => [de, [...v].reduce((x, y) => (y[1] > x[1] || (y[1] === x[1] && doAlto.get(de) === y[0]) ? y : x))[0]]));
    // Duas colunas não viram a mesma: se todos os "X" passaram de Sim para Não, quem diz qual é qual é o cabeçalho.
    const usos = [...maior.values()];
    for (const [de, para] of maior) if (usos.filter((x) => x === para).length > 1 && doAlto.has(de)) maior.set(de, doAlto.get(de)!);
    const anda = (o: Casa) => o.para.linha - o.de.linha;
    casas.forEach((o, k) => {
      const coluna = o.para.coluna !== maior.get(o.de.coluna);
      // Uma linha nova empurra todas as de baixo. Esta não anda nem como a de cima, nem como a de baixo.
      const [antes, depois] = [casas.slice(0, k).findLast((x) => x.de.linha !== o.de.linha), casas.slice(k + 1).find((x) => x.de.linha !== o.de.linha)];
      const daLinha = casas.some((x) => x !== o && x.de.linha === o.de.linha);
      const linha = !daLinha && !!antes && !!depois && (anda(o) < Math.min(anda(antes), anda(depois)) || anda(o) > Math.max(anda(antes), anda(depois)));
      if (coluna || linha) saida.push({ tipo: "mudou-de-coluna", a0: o.a0, a1: o.a1, b0: o.b0, b1: o.b1 });
    });
  }
  return saida;
}

const altura = (p: Palavra) => p.caixas[0]!.y2 - p.caixas[0]!.y1;
/** O vão entre esta palavra e a de antes, na mesma linha da página. */
function vao(ps: readonly Palavra[], i: number): number {
  const [u, p] = [ps[i - 1]?.caixas.at(-1), ps[i]!.caixas[0]!];
  if (!u || u.pagina !== p.pagina || Math.min(u.y2, p.y2) - Math.max(u.y1, p.y1) < altura(ps[i]!) * 0.5) return 0;
  return p.x1 - u.x2;
}

/** Fora de uma tabela: "Sim      X" e "Sim              X", debaixo de nomes que não saíram do lugar. */
export function outroLugarNaLinha({ a, b, par, mov }: Casadas): Achado[] {
  const beiradas = (ps: readonly Palavra[]) => {
    const xs = (f: (p: Palavra) => number) => ps.map(f).sort((x, y) => x - y);
    const [de, ate] = [xs((p) => p.caixas[0]!.x1), xs((p) => p.caixas[0]!.x2)];
    return { de: de[Math.floor(de.length * 0.02)] ?? 0, ate: ate[Math.ceil(ate.length * 0.98) - 1] ?? 1 };
  };
  const [ba, bb] = [beiradas(a), beiradas(b)];
  const onde = (x: number, l: { de: number; ate: number }) => (x - l.de) / Math.max(1, l.ate - l.de);
  const saida: Achado[] = [];
  for (let i = 1; i < a.length; i++) {
    const j = par[i]!;
    if (j < 1 || par[i - 1] !== j - 1 || mov[i] || (a[i]!.casa && b[j]!.casa) || a[i]!.dePagina) continue;
    if (vao(a, i) < altura(a[i]!) * 1.6 || vao(b, j) < altura(b[j]!) * 1.6) continue;
    let n = 1;
    while (par[i + n] === j + n && vao(a, i + n) > 0 && vao(a, i + n) < altura(a[i]!) && vao(b, j + n) > 0 && vao(b, j + n) < altura(b[j]!)) n++;
    const [p, q] = [{ x1: a[i]!.caixas[0]!.x1, x2: a[i + n - 1]!.caixas[0]!.x2 }, { x1: b[j]!.caixas[0]!.x1, x2: b[j + n - 1]!.caixas[0]!.x2 }];
    // Encostado à esquerda, à direita ou no meio, um texto com outra letra continua no lugar dele por um dos três.
    const longe = Math.min(...[[p.x1, q.x1], [p.x2, q.x2], [(p.x1 + p.x2) / 2, (q.x1 + q.x2) / 2]].map(([x, y]) => Math.abs(onde(x!, ba) - onde(y!, bb))));
    if (longe > 0.12) saida.push({ tipo: "mudou-de-coluna", a0: i, a1: i + n, b0: j, b1: j + n, duvida: "lugar" });
  }
  return saida;
}
