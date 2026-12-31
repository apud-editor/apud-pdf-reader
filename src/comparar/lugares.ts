// O LUGAR DE CADA PALAVRA. As palavras são as mesmas, na mesma ordem, e uma delas não está mais debaixo do nome da coluna, ou deixou de
// ser um subitem. Quando a letra dos dois é a mesma, isso se mede: a página pode ter descido, uma linha pode ter quebrado em outro
// ponto, mas o que está depois de um vão largo, e o começo de cada linha, ficam onde estavam.
import type { Caixa } from "../conversor/ler/tipos.ts";
import { mesmaLetra } from "./foto.ts";
import { juntar, type Achado, type Casadas } from "./mesma-palavra.ts";
import type { Palavra } from "./palavras.ts";

/** Mais que isto, em pontos, não é arredondamento. */
const FOLGA = 2;
/** Um texto que saltou de uma coluna da página para outra leva muitas linhas com ele. */
const SALTO = 60;

const alto = (c: Caixa) => c.y2 - c.y1;
const mesmaLinha = (a: Caixa, b: Caixa) => Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > Math.min(alto(a), alto(b)) * 0.5;

/** O vão antes de cada palavra, em alturas dela. `null`: ela começa uma linha. */
function vaos(ps: readonly Palavra[]): (number | null)[] {
  return ps.map((p, i) => {
    const [u, k] = [ps[i - 1]?.caixas.at(-1), p.caixas[0]!];
    return !u || u.pagina !== k.pagina || !mesmaLinha(u, k) || k.x1 < u.x1 ? null : (k.x1 - u.x2) / alto(k);
  });
}

/** A última palavra da linha. */
const fimDaLinha = (vs: readonly (number | null)[], i: number) => {
  while (i + 1 < vs.length && vs[i + 1] !== null) i++;
  return i;
};

/** Para cada palavra, se na linha dela alguma coisa mudou: aí o resto da linha anda, e não há o que dizer. */
function comMudanca(ps: readonly Palavra[], mudou: (i: number) => boolean): boolean[] {
  const saida = ps.map(() => false);
  for (let i = 0; i < ps.length; ) {
    let j = i + 1;
    while (j < ps.length && ps[j]!.caixas[0]!.pagina === ps[i]!.caixas[0]!.pagina && mesmaLinha(ps[j - 1]!.caixas.at(-1)!, ps[j]!.caixas[0]!)) j++;
    const tem = ps.slice(i, j).some((_, k) => mudou(i + k));
    if (tem) saida.fill(true, i, j);
    i = j;
  }
  return saida;
}

const maisComum = (vs: readonly number[]) => {
  const vezes = new Map<number, number>();
  for (const v of vs) for (const k of [Math.round(v) - 1, Math.round(v), Math.round(v) + 1]) vezes.set(k, (vezes.get(k) ?? 0) + (k === Math.round(v) ? 1.01 : 1));
  const [k] = [...vezes].reduce((x, y) => (y[1] > x[1] ? y : x), [0, 0]);
  const perto = vs.filter((v) => Math.abs(v - k) <= 1.5);
  return perto.length ? perto.reduce((x, y) => x + y, 0) / perto.length : 0;
};

/** `ditas`: as do antigo de que já se disse que mudaram de coluna. */
export function foraDoLugar(c: Casadas, ditas: ReadonlySet<number>): Achado[] {
  const { a, b, par, mov } = c;
  const [va, vb] = [vaos(a), vaos(b)];
  const rap = new Int32Array(b.length).fill(-1);
  par.forEach((j, i) => j >= 0 && !mov[i] && a[i]!.texto === b[j]!.texto && (rap[j] = i));
  const casada = (i: number) => par[i]! >= 0 && rap[par[i]!] === i;
  const [ma, mb] = [comMudanca(a, (i) => !casada(i)), comMudanca(b, (j) => rap[j]! < 0)];
  const serve = (i: number) => casada(i) && !a[i]!.torta && !b[par[i]!]!.torta && !a[i]!.dePagina && mesmaLetra(a[i]!.caixas[0]!, b[par[i]!]!.caixas[0]!);
  const anda = (i: number) => a[i]!.caixas[0]!.x1 - b[par[i]!]!.caixas[0]!.x1;
  const folhas = (i: number) => `${a[i]!.caixas[0]!.pagina} ${b[par[i]!]!.caixas[0]!.pagina}`;

  // Quanto cada par de páginas andou para o lado: o que a maioria dos começos de linha diz.
  const porFolhas = new Map<string, number[]>();
  for (let i = 0; i < a.length; i++) if (serve(i)) porFolhas.set(folhas(i), [...(porFolhas.get(folhas(i)) ?? []), i]);
  const todas = new Map<string, number>();
  for (let i = 0; i < a.length; i++) if (casada(i)) todas.set(folhas(i), (todas.get(folhas(i)) ?? 0) + 1);
  const longe = new Map<number, number>();
  /** O que está no meio da coluna, ou encostado à direita, anda quando a margem muda, e continua no meio, ou encostado. */
  const noMesmo = new Set<number>();
  const comeca = (i: number) => va[i] === null && vb[par[i]!] === null;
  for (const [f, quais] of porFolhas) {
    // Com outra letra, ou outras margens, nada fica onde estava.
    if (quais.length < todas.get(f)! * 0.6) continue;
    const comecos = quais.filter(comeca);
    // Uma linha ou duas, sozinhas num par de páginas, não dizem quanto ele andou: quem diz são as outras páginas, se nenhuma andou.
    const outras = comecos.length > 2 ? [] : [...porFolhas].flatMap(([g, os]) => (g === f ? [] : os.filter(comeca)));
    const paradas = outras.length > 2 && outras.filter((i) => Math.abs(anda(i)) <= FOLGA).length > outras.length * 0.8;
    const base = paradas ? 0 : maisComum((comecos.length ? comecos : quais).map(anda));
    for (const i of quais) longe.set(i, anda(i) - base);
    for (const i of quais) {
      const j = par[i]!;
      if (va[i] !== null || vb[j] !== null || Math.abs(longe.get(i)!) <= FOLGA) continue;
      const ultima = fimDaLinha(va, i);
      const [x, y] = [a[ultima]!.caixas[0]!.x2, b[fimDaLinha(vb, j)]!.caixas[0]!.x2];
      // Até onde vão as outras linhas: a mais comprida da página não serve de medida para ela mesma, nem a que ganhou uma palavra.
      let [ae, ad, be, bd] = [Infinity, 0, Infinity, 0];
      for (const k of quais) if ((k < i || k > ultima) && !ma[k] && !mb[par[k]!]) {
        const [m, n] = [a[k]!.caixas[0]!, b[par[k]!]!.caixas[0]!];
        [ae, ad, be, bd] = [Math.min(ae, m.x1), Math.max(ad, m.x2), Math.min(be, n.x1), Math.max(bd, n.x2)];
      }
      if (!ad) continue;
      const meio = (x1: number, x2: number) => (x1 + x2) / 2;
      if (Math.abs(ad - x - (bd - y)) <= FOLGA || Math.abs(meio(a[i]!.caixas[0]!.x1, x) - meio(ae, ad) - (meio(b[j]!.caixas[0]!.x1, y) - meio(be, bd))) <= FOLGA) noMesmo.add(i);
    }
  }
  const tab = (v: number | null) => v !== null && v > 1.6;

  const saiu = new Set<number>();
  for (const [i, quanto] of longe) {
    const j = par[i]!;
    if (Math.abs(quanto) <= FOLGA || ma[i] || mb[j] || ditas.has(i)) continue;
    const [x, y] = [va[i]!, vb[j]!];
    if (x === null && y === null) {
      if (noMesmo.has(i)) continue;
      if (Math.abs(quanto) < SALTO || [...longe].filter(([k, o]) => folhas(k) === folhas(i) && va[k] === null && Math.abs(o - quanto) <= FOLGA).length < 3) saiu.add(i);
    } else if (tab(x) || tab(y)) {
      const vizinha = rap[j - 1] === i - 1;
      if (x !== null && y !== null && vizinha && Math.abs(x - y) * alto(a[i]!.caixas[0]!) <= (tab(x) && tab(y) ? FOLGA : alto(a[i]!.caixas[0]!))) continue;
      saiu.add(i);
    }
  }
  // As casas de uma coluna que andaram todas o mesmo tanto se dizem uma vez.
  const [ditos, primeiras] = [new Set<string>(), new Set<number>()];
  for (const i of saiu) {
    const k = a[i]!.caixas[0]!;
    const coluna = `${folhas(i)} ${Math.round(longe.get(i)! / 3)} ${va[i] === null}`;
    const companheira = [...saiu].some((o) => o !== i && folhas(o) === folhas(i) && Math.abs(longe.get(o)! - longe.get(i)!) <= FOLGA && !mesmaLinha(a[o]!.caixas[0]!, k));
    if (companheira && ditos.has(coluna)) continue;
    ditos.add(coluna);
    primeiras.add(i);
  }
  // O resto da linha, ou da casa, vai junto.
  let dentro = false;
  const marcada = a.map((_, i) => (dentro = primeiras.has(i) || (dentro && casada(i) && va[i] !== null && !tab(va[i]!))));
  return juntar(c, (_p, _q, i) => (marcada[i] ? "" : null), (de) => ({ ...de, tipo: va[de.a0] === null && vb[de.b0] === null ? "mudou-de-lugar" : "mudou-de-coluna", duvida: "lugar" }));
}
