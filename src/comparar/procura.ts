// CADA PEDAÇO DE UMA PÁGINA TEM DE SER ACHADO NA OUTRA. Fora das palavras há linhas, setas, carimbos, sublinhados, e pode haver mais:
// não se tenta adivinhar o que são. Olha-se cada quadradinho com tinta e procura-se o mesmo desenho no outro PDF, no lugar que as
// palavras em volta dele dizem. O que não se achar é dito, seja o que for.
import type { Caixa } from "../conversor/ler/tipos.ts";
import { bastaEm, comTinta, conferidor, emPontosInteiros, juntarQuadrados, mesmosQuadrados, pertoDasLetras, QUADRADO, tapado } from "./foto.ts";
import type { Mascara, Pagina } from "./pagina.ts";

/** Uma palavra que está nos dois: onde está aqui, e quanto é preciso andar, e em que página, para chegar à do outro. */
export interface Ancora {
  caixa: Caixa;
  p: number;
  dx: number;
  dy: number;
}

export interface Outra extends Mascara {
  pagina: Pagina;
}

/** O que ainda sobra de um traço curto que o outro programa desenhou um pouco mais grosso. */
const RISCO = 0.8;
/** E quando a página andou um ponto quebrado: cada lado de uma caixinha cai entre dois pontos, a cada vez de um jeito. */
const RISCO_QUEBRADO = 1.15;
/** Um risco que acaba noutro suja estes pontos do lado de lá. */
const GROSSURA = 2;
/** As linhas de uma tabela e as palavras dela arredondam-se cada uma para o seu lado. */
const AO_LADO = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** As que dizem onde procurar um quadrado: as da linha dele e, quando não há, ou estão longe, as de cima e as de baixo. */
function perto({ naLinha, acima, abaixo }: DaAltura, x: number): Ancora[] {
  const melhor: (Ancora | undefined)[] = [];
  const quanto = [Infinity, Infinity, Infinity, Infinity];
  const ver = (k: number, d: number, o: Ancora) => {
    if (d < quanto[k]!) [quanto[k], melhor[k]] = [d, o];
  };
  for (const o of naLinha) ver(x < (o.caixa.x1 + o.caixa.x2) / 2 ? 1 : 0, Math.max(0, o.caixa.x1 - x, x - o.caixa.x2), o);
  // Da mais perto para a mais longe: para-se quando só a altura já é mais do que a melhor.
  for (const [k, os] of [[2, acima], [3, abaixo]] as const) for (const [altura, o] of os) {
    if (altura >= quanto[k]!) break;
    ver(k, altura + Math.max(0, o.caixa.x1 - x, x - o.caixa.x2) * 0.2, o);
  }
  const [linha, fora] = [[0, 1], [2, 3]].map((ks) => ks.filter((k) => melhor[k]).sort((p, q) => quanto[p]! - quanto[q]!)) as [number[], number[]];
  return [...linha, ...(linha.length && quanto[linha[0]!]! < 30 ? [] : fora)].map((k) => melhor[k]!);
}
/** As palavras, vistas de uma altura da página. */
interface DaAltura {
  naLinha: Ancora[];
  acima: [quanto: number, o: Ancora][];
  abaixo: [quanto: number, o: Ancora][];
}
function daAltura(ancoras: readonly Ancora[], y: number): DaAltura {
  const saida: DaAltura = { naLinha: [], acima: [], abaixo: [] };
  for (const o of ancoras) {
    const { y1, y2 } = o.caixa;
    if (y >= y1 - 1 && y <= y2 + 1) saida.naLinha.push(o);
    else if (y > y2) saida.acima.push([y - y2, o]);
    else saida.abaixo.push([y1 - y, o]);
  }
  for (const os of [saida.acima, saida.abaixo]) os.sort((p, q) => p[0] - q[0]);
  return saida;
}

/** A palavra mais perto acima do meio de um quadrado, e a mais perto abaixo. */
function emVolta(ancoras: readonly Ancora[], x: number, y: number): [acima: Ancora | undefined, abaixo: Ancora | undefined] {
  const melhor: [Ancora | undefined, Ancora | undefined] = [undefined, undefined];
  const quanto = [Infinity, Infinity];
  for (const o of ancoras) {
    const { x1, y1, x2, y2 } = o.caixa;
    const k = (y1 + y2) / 2 < y ? 0 : 1;
    const d = Math.abs((y1 + y2) / 2 - y) + Math.max(0, x1 - x, x - x2) * 0.2;
    if (d < quanto[k]!) [quanto[k], melhor[k]] = [d, o];
  }
  return melhor;
}

/**
 * Os lugares de `aqui` que não se acharam em nenhuma das `outras`. `letras`: de `fora`, o que é letra. `mesmaFolha`: a que está no lugar
 * desta, onde se procura o que está no alto e no pé, longe do texto.
 */
export function naoAchados(aqui: Pagina, fora: Uint8Array, letras: Uint8Array, ancoras: readonly Ancora[], outras: ReadonlyMap<number, Outra>, mesmaFolha: number | null): Caixa[] {
  const { densidade: d, largura: l, altura: h } = aqui.foto;
  const com = (mascara: "fora" | "letras") => new Map([...outras].map(([p, o]) => [p, conferidor(o.pagina.preparada, aqui.preparada, o[mascara], fora)]));
  const [conferir, comAsFiguras] = [com("fora"), com("letras")];
  const junto = pertoDasLetras(letras, aqui.regraDasLetras, l);
  const lugares = juntarQuadrados(d, l, h);
  const [alto, pe] = [Math.min(...ancoras.map((o) => o.caixa.y1)), Math.max(...ancoras.map((o) => o.caixa.y2))];
  // Quando quase toda a página andou o mesmo tanto, olha-se tudo de uma vez.
  const chave = (o: { p: number; dx: number; dy: number }) => `${o.p} ${Math.round(o.dx * d)} ${Math.round(o.dy * d)}`;
  const vezes = new Map<string, number>();
  for (const o of ancoras) vezes.set(chave(o), (vezes.get(chave(o)) ?? 0) + 1);
  const deUmaVez = new Map<string, (x: number, y: number) => boolean>();
  for (const o of ancoras) {
    const [c, outra] = [chave(o), outras.get(o.p)];
    if (outra && !deUmaVez.has(c) && vezes.get(c)! > ancoras.length * 0.15) deUmaVez.set(c, mesmosQuadrados(outra.pagina.foto, aqui.foto, outra.fora, fora, junto, Math.round(o.dx * d), Math.round(o.dy * d)));
  }
  let linha: [y: number, DaAltura] | null = null;
  for (const [x, y] of comTinta(aqui.preparada, fora)) {
    const [cx, cy] = [(x + 4) / d, (y + 4) / d];
    if (linha?.[0] !== y) linha = [y, daAltura(ancoras, cy)];
    const quais: { p: number; dx: number; dy: number }[] = perto(linha[1], cx);
    if (quais.some((o) => deUmaVez.get(chave(o))?.(x, y))) continue;
    const daLetra = bastaEm(aqui.regraDasLetras, l, h, x, y);
    const achou = (o: { p: number; dx: number; dy: number }, depressa: boolean, de?: number, ate?: number) => {
      const [la, sx, sy] = [outras.get(o.p), Math.round(o.dx * d), Math.round(o.dy * d)];
      if (!la) return false;
      const atras = (mascara: Uint8Array) => tapado(la.pagina.foto, aqui.foto, mascara, fora, junto, sx, sy, x, y);
      // Um risco novo entre duas linhas: onde ele está, lá só há palavras, e elas não dizem se ele também lá está. Uma figura diz.
      if (atras(la.palavras)) return false;
      const igual = (!atras(la.letras) && atras(la.fora) ? comAsFiguras : conferir).get(o.p)!;
      const basta = Math.max(emPontosInteiros(d, o.dx, o.dy) ? RISCO : RISCO_QUEBRADO, daLetra);
      return AO_LADO.some(([ox, oy]) => igual(sx + ox, sy + oy, x, y, basta, depressa, de, ate));
    };
    // As palavras do meio de uma casa andam para o lado, e as linhas da tabela não.
    quais.push(...quais.filter((o) => o.dx).map((o) => ({ p: o.p, dx: 0, dy: o.dy })));
    if (mesmaFolha !== null && (cy < alto || cy > pe)) quais.push({ p: mesmaFolha, dx: 0, dy: 0 });
    // As duas palavras ao lado dele quase sempre dizem o mesmo lugar.
    const lugaresDele = quais.filter((o, k) => quais.findIndex((u) => u.p === o.p && Math.abs(u.dx - o.dx) < 0.01 && Math.abs(u.dy - o.dy) < 0.01) === k);
    if (lugaresDele.some((o) => achou(o, true)) || lugaresDele.some((o) => achou(o, false))) continue;
    // No meio da tabela que lá se partiu entre duas páginas: em cima está o fim de uma, e embaixo o começo da outra. Ou a que se partiu
    // aqui, e lá não: o primeiro risco desta página lá tem mais tabela em cima.
    const [acima, abaixo] = emVolta(ancoras, cx, cy);
    if (acima && abaixo ? acima.p !== abaixo.p || Math.abs(acima.dy - abaixo.dy) > 1 : acima || abaixo) {
      const vazio = (de: number, ate: number) => {
        let soma = 0;
        for (let v = de; v < ate; v++) for (let u = 0; u < QUADRADO; u++) if (x + u < l && y + v < h && !fora[(y + v) * l + x + u]) soma += 255 - aqui.foto.pontos[(y + v) * l + x + u]!;
        return soma < 40;
      };
      const parte = (o: Ancora | undefined, de: number, ate: number) => (o ? achou(o, false, de, ate) || (!!o.dx && achou({ ...o, dx: 0 }, false, de, ate)) : vazio(de && de + GROSSURA, ate < QUADRADO ? ate - GROSSURA : ate));
      let partiu = false;
      for (let v = 1; v < QUADRADO && !partiu; v++) partiu = parte(acima, 0, v) && parte(abaixo, v, QUADRADO);
      if (partiu) continue;
    }
    lugares.mais(x, y);
  }
  return lugares.todos;
}
