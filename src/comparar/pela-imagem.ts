// A SEGUNDA CONFERÊNCIA: AS PÁGINAS COMO SE VEEM. As palavras não dizem tudo: uma caixa pode cobrir uma linha, a bolinha cheia pode
// passar de uma opção para a outra, e um PDF pode desenhar "8.500" e dizer que é "3.500". Aqui se olha a foto de cada página.
//
// O que se compara com o quê: cada palavra que casou diz onde o pedaço dela está na outra foto. Quando uma página tem tudo no mesmo
// ponto exato que a outra, as duas se comparam inteiras, ponto por ponto. Quando não, só as palavras (se a letra é a mesma) e os
// sinais desenhados em volta delas: com outra letra, ou em outro tamanho, o desenho das letras é outro, e disso não se tira nada.
// As figuras se procuram do mesmo jeito, pelas palavras em volta: só as que assim não se resolvem vão para figuras.ts.
import type { Foto } from "../conversor/ler/index.ts";
import type { Caixa } from "../conversor/ler/tipos.ts";
import type { Documento, Folha } from "./documento.ts";
import { abrirFoto, contraste, deLetra, faltas, identicas, naFoto, outroDesenho, parecidos, preparar, sinaisDe, SINAL, tamanhoDe, type FotoGuardada, type Preparada, type Sinal } from "./foto.ts";
import { juntar, type Achado, type Casadas } from "./mesma-palavra.ts";
import type { NaPagina, Palavra } from "./palavras.ts";
import type { Qual } from "./tipos.ts";

export interface Vistas {
  achados: Achado[];
  /** As páginas que são, vistas, a mesma do outro, ou só diferem no que já foi dito. */
  iguais: Record<Qual, ReadonlySet<number>>;
  /** As que se compararam inteiras, ponto por ponto: nada do que se vê nelas ficou sem olhar. */
  inteiras: Record<Qual, ReadonlySet<number>>;
  /** As reconhecidas em que sobrou coisa escrita que ninguém leu. */
  emParte: Record<Qual, ReadonlySet<number>>;
  /** As figuras de que já se sabe se são as mesmas: cada uma, pela sua caixa. */
  figuras: ReadonlySet<Caixa>;
  /** As palavras que não casaram, e que se veem iguais, no mesmo lugar das duas páginas. */
  mesmas: { a: ReadonlySet<number>; b: ReadonlySet<number> };
}

/** As palavras de uma página que andaram todas o mesmo tanto, a menos disto: cada programa arredonda as medidas do seu jeito. */
const JUNTAS = 0.3;
/** Mais que isto numa página não são mudanças pequenas: ela é que é outra. */
const MUITAS = 40;

const mesmaLinha = (a: Caixa, b: Caixa) => Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > Math.min(a.y2 - a.y1, b.y2 - b.y1) * 0.4;
const longe = (a: Caixa, b: Caixa) => Math.hypot(Math.max(0, a.x1 - b.x2, b.x1 - a.x2), Math.max(0, a.y1 - b.y2, b.y1 - a.y2));
const andar = (c: Caixa, dx: number, dy: number): Caixa => ({ x1: c.x1 + dx, y1: c.y1 + dy, x2: c.x2 + dx, y2: c.y2 + dy });
const cobrir = (a: Caixa, b: Caixa): Caixa => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) });
/** A mesma letra, no mesmo tamanho: a palavra tem a mesma largura. */
const mesmaLetra = (a: Caixa, b: Caixa) => Math.abs((b.x2 - b.x1) / (a.x2 - a.x1) - 1) < 0.004 && Math.abs(tamanhoDe(a) - tamanhoDe(b)) < 0.05;
const pequena = (c: Caixa) => Math.max(c.x2 - c.x1, c.y2 - c.y1) <= SINAL;

/** Um lugar em que as duas páginas não são iguais. */
interface Regiao {
  /** Em cada um: a página e o lugar. */
  a: NaPagina | null;
  b: NaPagina | null;
  /** Está certo: as duas páginas têm tudo no mesmo ponto, ou a mesma letra. */
  certa: boolean;
}

export async function verAsPaginas(c: Casadas, antigo: Documento, novo: Documento, ditas: ReadonlySet<number>, andou?: () => void): Promise<Vistas> {
  const v = new Visita(c, antigo, novo, ditas);
  await v.olhar(andou);
  return v.resultado();
}

class Visita {
  readonly rap: Int32Array;
  readonly #daA: number[][];
  readonly #daB: number[][];
  readonly #iguais = { antigo: new Set<number>(), novo: new Set<number>() };
  readonly #inteiras = { antigo: new Set<number>(), novo: new Set<number>() };
  readonly #emParte = { antigo: new Set<number>(), novo: new Set<number>() };
  /** Das do antigo: as que num dos dois não se veem, e as que têm outro desenho. */
  readonly #cobertas = new Map<number, Qual>();
  readonly #outras = new Set<number>();
  readonly #regioes: Regiao[] = [];
  /** As do novo em que alguma coisa, palavra ou desenho, não se viu igual. */
  readonly #diferem = new Set<number>();
  readonly #figuras: { a: NaPagina; b: NaPagina }[] = [];
  readonly #figurasVistas = new Set<Caixa>();
  readonly #mesmas = { a: new Set<number>(), b: new Set<number>() };
  readonly #abrirA: (n: number) => Promise<Pagina | null>;
  readonly #abrirB: (n: number) => Promise<Pagina | null>;

  constructor(
    readonly c: Casadas,
    readonly antigo: Documento,
    readonly novo: Documento,
    readonly ditas: ReadonlySet<number>,
  ) {
    this.rap = new Int32Array(c.b.length).fill(-1);
    c.par.forEach((j, i) => j >= 0 && (this.rap[j] = i));
    this.#daA = porPagina(c.a, antigo.folhas.length);
    this.#daB = porPagina(c.b, novo.folhas.length);
    this.#abrirA = abridor(antigo.folhas);
    this.#abrirB = abridor(novo.folhas);
  }

  /** A palavra do antigo que é, sem tirar nem pôr, esta do novo. */
  #par(j: number): number {
    const i = this.rap[j]!;
    return i >= 0 && !this.c.mov[i] && this.c.a[i]!.texto === this.c.b[j]!.texto ? i : -1;
  }
  #parDaA(i: number): number {
    const j = this.c.par[i]!;
    return j >= 0 && this.#par(j) === i ? j : -1;
  }

  async olhar(andou?: () => void) {
    const { a, b } = this.c;
    let anterior = -1;
    for (let q = 0; q < this.novo.folhas.length; q++) {
      andou?.();
      const casadas = this.#daB[q]!.filter((j) => this.#par(j) >= 0);
      const votos = new Map<number, number>();
      for (const j of casadas) votos.set(a[this.rap[j]!]!.pagina, (votos.get(a[this.rap[j]!]!.pagina) ?? 0) + 1);
      // Uma página sem palavra nenhuma é a que vem depois da de antes.
      const p = votos.size ? [...votos].reduce((x, y) => (y[1] > x[1] ? y : x))[0] : anterior + 1;
      anterior = p;
      const [fa, fb] = [guardada(this.antigo.folhas[p]), guardada(this.novo.folhas[q])];
      if (!fb) continue;
      if (fa && identicas(fa, fb)) {
        this.#iguais.antigo.add(p);
        this.#iguais.novo.add(q);
        continue;
      }
      const [A, B] = [await this.#abrirA(p), (await this.#abrirB(q))!];
      const onde = A && this.#mesmoLugar(p, q);
      const resto = onde ? this.#pagina(A, B, p, q, onde) : casadas;
      if (onde) {
        this.#inteiras.antigo.add(p);
        this.#inteiras.novo.add(q);
      }
      const certas = await this.#palavras(resto, B, casadas.length);
      if (onde && certas && !this.#diferem.has(q) && !casadas.some((j) => this.#outras.has(this.rap[j]!))) {
        this.#iguais.antigo.add(p);
        this.#iguais.novo.add(q);
      } else await this.#olharFiguras(p, q);
      for (const [pg, qual, n] of [[A, "antigo", p], [B, "novo", q]] as const) if (pg?.folha.separada.reconhecida && !this.#iguais[qual].has(n) && pg.sobra()) this.#emParte[qual].add(n);
    }
    // ---- Os sinais em volta do texto, nas páginas que não se compararam inteiras ----
    const sinais = async (qual: Qual) => {
      const saida: Preso[] = [];
      const [doc, abrir, ps, das] = qual === "antigo" ? ([this.antigo, this.#abrirA, a, this.#daA] as const) : ([this.novo, this.#abrirB, b, this.#daB] as const);
      for (let n = 0; n < doc.folhas.length; n++) {
        if (this.#inteiras[qual].has(n) || this.#iguais[qual].has(n) || doc.folhas[n]!.separada.reconhecida || doc.folhas[n]!.fora) continue;
        const pg = await abrir(n);
        if (pg) for (const s of pg.sinais()) saida.push(...prender(s, n, ps, das[n]!));
      }
      return saida;
    };
    for (const r of this.#compararSinais(await sinais("antigo"), await sinais("novo"))) if (!(await this.#mesmoAli(r))) this.#regioes.push(r);
  }

  /** Uma por uma. `false`: alguma tem outra letra, ou outro tamanho, e do desenho dela não se tira nada. */
  async #palavras(quais: readonly number[], B: Pagina, naPagina: number): Promise<boolean> {
    const { a, b } = this.c;
    let certas = true;
    const outras: number[] = [];
    for (const j of quais) {
      const i = this.rap[j]!;
      const [x, y] = [a[i]!, b[j]!];
      if (!x.letras || x.torta || y.torta || this.ditas.has(i)) continue;
      const A = await this.#abrirA(x.pagina);
      if (!A || A.folha.separada.reconhecida || B.folha.separada.reconhecida) {
        certas = false;
        continue;
      }
      const [ca, cb] = [x.caixas[0]!, y.caixas[0]!];
      if (this.#coberta(i, A.seVe(ca), B.seVe(cb))) continue;
      if (!mesmaLetra(ca, cb) || !this.#mesmaLetraEmVolta(i, j)) certas = false;
      else if (outroDesenho(A.foto, B.foto, ca, cb)) outras.push(i);
    }
    return this.#outrasSao(outras, naPagina) && certas;
  }

  /** "DE" tem, por acaso, a mesma largura em duas letras diferentes. As palavras ao lado dela não têm. */
  #mesmaLetraEmVolta(i: number, j: number): boolean {
    const { a, b } = this.c;
    return [-2, -1, 1, 2].every((n) => {
      const [x, y] = [a[i + n], b[j + n]];
      if (!x?.letras || !y || this.#par(j + n) !== i + n || !mesmaLinha(x.caixas[0]!, a[i]!.caixas[0]!) || !mesmaLinha(y.caixas[0]!, b[j]!.caixas[0]!)) return true;
      return mesmaLetra(x.caixas[0]!, y.caixas[0]!);
    });
  }

  /** Uma se vê e a outra não: está coberta, ou da cor do papel. */
  #coberta(i: number, seVeA: boolean, seVeB: boolean): boolean {
    if (seVeA !== seVeB) this.#cobertas.set(i, seVeA ? "novo" : "antigo");
    return seVeA !== seVeB;
  }

  /** Quando são quase todas, não foram as palavras que mudaram: a letra é que é outra, com as mesmas medidas. */
  #outrasSao(outras: readonly number[], naPagina: number): boolean {
    if (outras.length > 8 && outras.length > naPagina * 0.25) return false;
    for (const i of outras) this.#outras.add(i);
    return true;
  }

  /** Quanto as palavras de uma página andaram na outra, quando andaram todas o mesmo tanto. */
  #mesmoLugar(p: number, q: number): Onde | null {
    const { a, b } = this.c;
    const [daA, daB] = [this.#daA[p]!, this.#daB[q]!];
    if (!daA.length && !daB.length) return { dx: 0, dy: 0 };
    const andou = daB.flatMap((j) => {
      const i = this.rap[j]!;
      return i < 0 || a[i]!.pagina !== p ? [] : [{ dx: a[i]!.caixas[0]!.x1 - b[j]!.caixas[0]!.x1, dy: a[i]!.caixas[0]!.y1 - b[j]!.caixas[0]!.y1, letra: mesmaLetra(a[i]!.caixas[0]!, b[j]!.caixas[0]!) }];
    });
    if (!andou.length) return null;
    const meio = (vs: number[]) => vs.sort((x, y) => x - y)[Math.floor(vs.length / 2)]!;
    const [dx, dy] = [meio(andou.map((o) => o.dx)), meio(andou.map((o) => o.dy))];
    const juntas = andou.filter((o) => o.letra && Math.abs(o.dx - dx) < JUNTAS && Math.abs(o.dy - dy) < JUNTAS).length;
    return juntas < Math.max(daA.length, daB.length) * 0.8 ? null : { dx, dy };
  }

  /**
   * Uma ficha salva de novo pode deixar de ser ficha: a caixinha de marcar, que se lia como um sinal, vira um desenho, e a resposta
   * muda de vez na leitura. O que está escrito no mesmo lugar, ou se vê igual ali, não mudou.
   */
  #asMesmas(A: Pagina, B: Pagina, p: number, q: number, { dx, dy }: Onde) {
    const { a, b, par, mov } = this.c;
    const livres = { a: this.#daA[p]!.filter((i) => par[i]! < 0 && !mov[i]), b: this.#daB[q]!.filter((j) => this.rap[j]! < 0) };
    const onde = { a: (i: number) => andar(a[i]!.caixas[0]!, -dx, -dy), b: (j: number): Caixa => b[j]!.caixas[0]! };
    for (const i of livres.a) {
      const c = onde.a(i);
      const j = livres.b.find((o) => !this.#mesmas.b.has(o) && b[o]!.texto === a[i]!.texto && Math.abs(onde.b(o).x1 - c.x1) < 4 && Math.abs(onde.b(o).y2 - c.y2) < 2);
      if (j === undefined) continue;
      this.#mesmas.a.add(i);
      this.#mesmas.b.add(j);
    }
    const eCaixinha = (p: Palavra) => /^[☐☒]$/u.test(p.texto);
    for (const [aqui, la, ps, os] of [["a", "b", a, b], ["b", "a", b, a]] as const) for (const i of livres[aqui]) {
      if (!eCaixinha(ps[i]!) || this.#mesmas[aqui].has(i)) continue;
      const c = onde[aqui](i);
      const nela = livres[la].filter((o) => longe(onde[la](o), c) === 0 && mesmaLinha(onde[la](o), c));
      // Se nos dois ela é de marcar, vale o que cada PDF diz dela, e não o desenho, que pode ser antigo.
      if (nela.some((o) => eCaixinha(os[o]!)) || faltas(A.preparada, B.preparada, null, dx, dy, c).length) continue;
      this.#mesmas[aqui].add(i);
      for (const o of nela) this.#mesmas[la].add(o);
    }
  }

  /** As duas páginas inteiras, uma em cima da outra. Devolve as palavras que não ficaram no lugar: essas se olham uma por uma. */
  #pagina(A: Pagina, B: Pagina, p: number, q: number, { dx, dy }: Onde): number[] {
    const { a, b } = this.c;
    this.#asMesmas(A, B, p, q, { dx, dy });
    const regra = new Uint8Array(B.foto.pontos.length);
    /** O que já se sabe que mudou, nas medidas do novo. */
    const mudaram: Caixa[] = [];
    const noLugar: number[] = [];
    const resto: number[] = [];
    const daA = (i: number) => a[i]!.caixas.filter((k) => k.pagina === p).map((k) => andar(k, -dx, -dy));
    for (const j of this.#daB[q]!) {
      if (this.#mesmas.b.has(j)) continue;
      const i = this.#par(j);
      const [ca, cb] = [a[i]?.caixas[0], b[j]!.caixas[0]!];
      const ficou = !!ca && a[i]!.pagina === p && Math.abs(ca.x1 - dx - cb.x1) < JUNTAS && Math.abs(ca.y1 - dy - cb.y1) < JUNTAS && mesmaLetra(ca, cb);
      const coberta = ficou && b[j]!.letras && !b[j]!.torta && !A.folha.separada.reconhecida && this.#coberta(i, A.seVe(ca), B.seVe(cb));
      if (ficou && !coberta && !this.ditas.has(i)) {
        noLugar.push(j);
        continue;
      }
      if (i >= 0 && !coberta) resto.push(j);
      if (!b[j]!.torta) mudaram.push(...b[j]!.caixas, ...(i >= 0 ? daA(i) : []));
    }
    /** Um pedaço de texto que não é palavra nenhuma das que se compararam. */
    const foraDasPalavras = (t: Texto, x: number, y: number): Caixa[] => {
      const c = andar({ x1: t.xs[0]!, x2: t.xs.at(-1)!, y1: t.base - t.tamanho * 0.95, y2: t.base + t.tamanho * 0.3 }, -x, -y);
      return [...noLugar, ...resto].some((j) => b[j]!.caixas.some((k) => k.pagina === q && longe(k, c) === 0 && mesmaLinha(k, c))) ? [] : [c];
    };
    for (const i of this.#daA[p]!) if (!a[i]!.torta && !this.#mesmas.a.has(i) && (this.#parDaA(i) < 0 || b[this.#parDaA(i)]!.pagina !== q)) mudaram.push(...daA(i));
    // O campo em que se escreveu outra coisa pode ter sido desenhado de novo inteiro.
    const campos = [...(B.folha.campos ?? []), ...(A.folha.campos ?? []).map((k) => andar(k, -dx, -dy))];
    mudaram.push(...campos.filter((k) => mudaram.some((m) => longe(k, m) === 0)));
    const tortos: [Texto, number, number][] = [];
    // O que está no alto e no pé das páginas não é das palavras do texto: o que mudou ali se diz de outro jeito.
    for (const [de, em, x, y] of [[B, A, 0, 0], [A, B, dx, dy]] as const) for (const t of de.textos) {
      const s = de === B ? 1 : -1;
      if (em.temIgual(t, s * dx, s * dy)) continue;
      if (t.torto) tortos.push([t, x, y]);
      else mudaram.push(...foraDasPalavras(t, x, y));
    }
    for (const j of [...noLugar, ...this.#daB[q]!.filter((o) => this.#mesmas.b.has(o))]) if (b[j]!.letras) for (const k of b[j]!.caixas) if (k.pagina === q) encher(regra, B.foto, k, deLetra(tamanhoDe(k)));
    for (const k of mudaram) encher(regra, B.foto, k, 1);
    for (const [t, x, y] of tortos) pintar(regra, B.foto, t, 1, -x, -y);
    const figuras = [...A.figuras.map((k) => andar(k, -dx, -dy)), ...B.figuras];
    const todas = faltas(A.preparada, B.preparada, regra, dx, dy).filter((r) => !mudaram.some((k) => longe(k, r) < 3));
    // Numa página que é só uma imagem, a outra foto do mesmo papel difere em tudo: que ela não se leu já está dito.
    const deImagem = !!A.folha.fora || !!B.folha.fora;
    const outras = new Set<number>();
    const soltas: Caixa[] = [];
    for (const r of todas) {
      const nela = (k: NaPagina) => (k.pagina === q && mesmaLinha(k, r) ? Math.max(0, Math.min(k.x2, r.x2) - Math.max(k.x1, r.x1)) : 0);
      const letras = noLugar.filter((j) => b[j]!.letras && !b[j]!.torta).map((j) => ({ j, quanto: Math.max(...b[j]!.caixas.map(nela)) }));
      const mais = Math.max(0, ...letras.map((o) => o.quanto));
      // O quadrado que se olha é maior que uma letra, e pega a beirada da palavra ao lado.
      if (mais && r.y2 - r.y1 < SINAL) for (const { j, quanto } of letras) quanto > mais * 0.7 && outras.add(this.rap[j]!);
      else if (deImagem || !figuras.some((k) => longe(k, r) < 1)) soltas.push(r);
    }
    if (!this.#outrasSao([...outras], noLugar.length)) resto.push(...noLugar.filter((j) => outras.has(this.rap[j]!)));
    const naPagina = (r: Caixa) => ({ a: { ...andar(r, dx, dy), pagina: p }, b: { ...r, pagina: q } });
    if (todas.length) this.#diferem.add(q);
    if (deImagem && soltas.length > 6) return resto;
    if (soltas.length > MUITAS) this.#regioes.push({ ...naPagina(soltas.reduce(cobrir)), certa: false });
    else for (const r of soltas) this.#regioes.push({ ...naPagina(r), certa: pequena(r) });
    return resto;
  }

  /** As figuras de uma página do novo, e as do antigo que estariam nela: cada uma no lugar que as palavras em volta dizem. */
  async #olharFiguras(p: number, q: number) {
    const [A, B] = [await this.#abrirA(p), await this.#abrirB(q)];
    if (!B || B.folha.fora || B.folha.separada.reconhecida) return;
    if (A?.folha.fora || A?.folha.separada.reconhecida) return;
    for (const caixa of B.figuras) {
      const onde = this.#ondeEsta(q, caixa);
      const outra = onde && (await this.#abrirA(onde.p));
      if (!onde || !outra || outra.folha.fora || outra.folha.separada.reconhecida) continue;
      const { dx, dy } = onde;
      const nela = faltas(outra.preparada, B.preparada, B.regraDasLetras, dx, dy, caixa);
      const dela = outra.figuras.find((k) => {
        const m = andar(k, -dx, -dy);
        return Math.abs(m.x1 - caixa.x1) < 3 && Math.abs(m.y1 - caixa.y1) < 3 && Math.abs(m.x2 - caixa.x2) < 3 && Math.abs(m.y2 - caixa.y2) < 3;
      });
      const area = (k: Caixa) => (k.x2 - k.x1) * (k.y2 - k.y1);
      // Diferente em toda parte: é outra figura, ou a mesma foto salva de novo. Isso não se vê daqui.
      if (nela.length && (!dela || nela.length > 6 || nela.reduce((n, r) => n + area(r), 0) > area(caixa) * 0.15)) continue;
      this.#figurasVistas.add(caixa);
      if (dela) this.#figurasVistas.add(dela);
      if (nela.length) this.#figuras.push({ a: { ...dela!, pagina: onde.p }, b: { ...caixa, pagina: q } });
    }
    // As que só o antigo tem como figura, e que no novo se veem iguais: um campo de formulário que virou desenho, por exemplo.
    for (const k of A?.figuras ?? []) {
      if (this.#figurasVistas.has(k)) continue;
      const perto = this.#ondeEsta(q, k);
      if (perto?.p !== p) continue;
      const onde = this.#ondeEsta(q, andar(k, -perto.dx, -perto.dy)) ?? perto;
      if (onde.p === p && !faltas(A!.preparada, B.preparada, B.regraDasLetras, onde.dx, onde.dy, andar(k, -onde.dx, -onde.dy)).length) this.#figurasVistas.add(k);
    }
  }

  /** Para onde vai, no antigo, um lugar do novo: tão longe da palavra mais perto dele quanto aqui. */
  #ondeEsta(q: number, c: Caixa): { p: number; dx: number; dy: number } | null {
    let [melhor, quanto] = [-1, 200];
    for (const j of this.#daB[q]!) {
      const k = this.c.b[j]!.caixas[0]!;
      if (this.#par(j) < 0 || k.pagina !== q || !this.c.b[j]!.letras) continue;
      const d = longe(k, c);
      if (d < quanto) [melhor, quanto] = [j, d];
    }
    if (melhor < 0) return null;
    const [m, k] = [this.c.a[this.rap[melhor]!]!.caixas[0]!, this.c.b[melhor]!.caixas[0]!];
    return { p: m.pagina, dx: m.x1 - k.x1, dy: m.y1 - k.y1 };
  }

  /** Cada sinal procura o seu, no lugar em que devia estar: tão longe da palavra dele quanto no outro. */
  #compararSinais(daA: readonly Preso[], daB: readonly Preso[]): Regiao[] {
    const saida: Regiao[] = [];
    const usados = new Set<Preso>();
    const procurar = (meus: readonly Preso[], outros: readonly Preso[], ps: readonly Palavra[], os: readonly Palavra[], par: (i: number) => number, regiao: (aqui: NaPagina, la: NaPagina | null, certa: boolean) => Regiao) => {
      const porPalavra = new Map<number, Preso[]>();
      for (const o of outros) porPalavra.set(o.pagina, [...(porPalavra.get(o.pagina) ?? []), o]);
      for (const s of meus) {
        if (usados.has(s)) continue;
        const k = par(s.palavra);
        if (k < 0) continue;
        const [m, n] = [ps[s.palavra]!.caixas[0]!, os[k]!.caixas[0]!];
        const maior = tamanhoDe(n) / tamanhoDe(m);
        const [x, y] = [n.x1 + (s.x - m.x1) * maior, n.y2 + (s.y - m.y2) * maior];
        const folga = tamanhoDe(n) * 0.6 + Math.abs(s.x - m.x1) * 0.12;
        const perto = (porPalavra.get(n.pagina) ?? []).filter((o) => !usados.has(o) && Math.abs(o.x - x) < folga && Math.abs(o.y - y) < tamanhoDe(n) * 0.6 && parecidos(s, o, maior));
        const igual = perto.sort((o, u) => Math.abs(o.x - x) - Math.abs(u.x - x))[0];
        if (igual) {
          usados.add(igual).add(s);
          continue;
        }
        const [l, h] = [((s.caixa.x2 - s.caixa.x1) * maior) / 2, ((s.caixa.y2 - s.caixa.y1) * maior) / 2];
        saida.push(regiao({ ...s.caixa, pagina: s.pagina }, { x1: x - l, x2: x + l, y1: y - h, y2: y + h, pagina: n.pagina }, Math.abs((n.x2 - n.x1) / (m.x2 - m.x1) - 1) < 0.004));
      }
    };
    procurar(daA, daB, this.c.a, this.c.b, (i) => this.#parDaA(i), (a, b, certa) => ({ a, b, certa }));
    procurar(daB, daA, this.c.b, this.c.a, (j) => this.#par(j), (b, a, certa) => ({ a, b, certa }));
    return saida;
  }

  /** Um sinal pode ser só um pedaço de um desenho maior, cortado em outro ponto: olha-se o lugar. */
  async #mesmoAli({ a, b, certa }: Regiao): Promise<boolean> {
    const [A, B] = [a && (await this.#abrirA(a.pagina)), b && (await this.#abrirB(b.pagina))];
    return !!A && !!B && certa && !faltas(A.preparada, B.preparada, B.regraDasLetras, a!.x1 - b!.x1, a!.y1 - b!.y1, b!).length;
  }

  // ─── o que se diz ──────────────────────────────────────────────────────────────────────────────────────────────

  resultado(): Vistas {
    const achados: Achado[] = [
      ...juntar(this.c, (_p, _q, i) => this.#cobertas.get(i) ?? null, (de, em) => ({ ...de, tipo: "coberto", em: em as Qual })),
      ...juntar(this.c, (_p, _q, i) => (this.#outras.has(i) ? "" : null), (de) => ({ ...de, tipo: "aparencia", duvida: "desenho" })),
      ...this.#figuras.map(({ a, b }): Achado => ({ ...this.#em(a.pagina, b.pagina, b), tipo: "figura", caixas: [[a], [b]] })),
    ];
    const daLinha = new Map<string, Achado>();
    for (const { a, b, certa } of this.#regioes) {
      const alvo = b ?? a!;
      const j = this.#vizinha(alvo);
      const junto = j >= 0 ? this.#emVolta(j) : null;
      const sinal = pequena(alvo) && !!junto;
      const chave = `${junto?.b0} ${sinal} ${alvo.pagina} ${sinal || Math.round(alvo.y1 / 20)}`;
      const ja = daLinha.get(chave);
      if (ja?.caixas) {
        if (a) ja.caixas[0].push(a);
        if (b) ja.caixas[1].push(b);
        if (!certa) ja.duvida = "desenho";
        continue;
      }
      const novo: Achado = { ...(junto ?? this.#em(a?.pagina ?? 0, b?.pagina ?? 0, alvo)), tipo: sinal ? "sinal" : "aparencia", caixas: [a ? [a] : [], b ? [b] : []], ...(certa && sinal ? {} : { duvida: "desenho" }) };
      daLinha.set(chave, novo);
      achados.push(novo);
    }
    return { achados, iguais: this.#iguais, inteiras: this.#inteiras, emParte: this.#emParte, figuras: this.#figurasVistas, mesmas: this.#mesmas };
  }

  /** A palavra do novo, com par, mais perto deste lugar: antes de todas, as da mesma linha. */
  #vizinha(c: NaPagina): number {
    let [melhor, quanto] = [-1, Infinity];
    for (const j of this.#daB[c.pagina] ?? []) {
      const k = this.c.b[j]!.caixas[0]!;
      if (this.#par(j) < 0 || !this.c.b[j]!.letras || k.pagina !== c.pagina) continue;
      const d = longe(k, c) + (mesmaLinha(k, c) ? 0 : 1000);
      if (d < quanto) [melhor, quanto] = [j, d];
    }
    return quanto < 1040 ? melhor : -1;
  }

  /** As palavras da mesma linha e da mesma casa, em volta desta: dizem à pessoa de que sinal se fala. */
  #emVolta(j: number): Omit<Achado, "tipo"> {
    const { b } = this.c;
    const vai = (de: number, para: number) => {
      const [x, y] = [b[de]!, b[para]];
      const [k, m] = [x.caixas[0]!, y?.caixas[0]];
      return !!y && !!m && this.#par(para) === this.rap[de]! + (para - de) && x.casa?.coluna === y.casa?.coluna && k.pagina === m.pagina && mesmaLinha(k, m) && longe(k, m) < (k.y2 - k.y1) * 1.2;
    };
    let [de, ate] = [j, j];
    while (ate - de < 14 && vai(de, de - 1)) de--;
    while (ate - de < 14 && vai(ate, ate + 1)) ate++;
    return { a0: this.rap[de]!, a1: this.rap[ate]! + 1, b0: de, b1: ate + 1 };
  }

  /** Sem palavra nenhuma: só o lugar, para entrar na ordem do texto. */
  #em(p: number, q: number, c: Caixa): Omit<Achado, "tipo"> {
    const depois = (ps: readonly Palavra[], da: readonly number[] | undefined) => da?.find((i) => ps[i]!.caixas[0]!.y1 >= c.y1) ?? (da?.length ? da.at(-1)! + 1 : 0);
    const [i, j] = [depois(this.c.a, this.#daA[p]), depois(this.c.b, this.#daB[q])];
    return { a0: i, a1: i, b0: j, b1: j };
  }
}

interface Onde {
  dx: number;
  dy: number;
}

const guardada = (f: Folha | undefined) => f?.foto as FotoGuardada | undefined;

function porPagina(ps: readonly Palavra[], paginas: number): number[][] {
  const saida = Array.from({ length: paginas }, (): number[] => []);
  ps.forEach((p, i) => saida[p.pagina]!.push(i));
  return saida;
}

function abridor(folhas: readonly Folha[]) {
  // As últimas que se abriram: a página seguinte quase sempre precisa das mesmas.
  const abertas = new Map<number, Promise<Pagina | null>>();
  return (n: number) => {
    const ja = abertas.get(n);
    if (ja) return ja;
    const foto = guardada(folhas[n]);
    const nova = foto ? abrirFoto(foto).then((f) => new Pagina(folhas[n]!, f)) : Promise.resolve(null);
    abertas.set(n, nova);
    if (abertas.size > 3) abertas.delete(abertas.keys().next().value!);
    return nova;
  };
}

type Texto = Folha["lida"]["textos"][number];

/** Uma página aberta. */
class Pagina {
  readonly textos: readonly Texto[];
  /** As que se compararam como figura, ou que se disse que não se compararam. */
  readonly figuras: readonly Caixa[];
  constructor(
    readonly folha: Folha,
    readonly foto: Foto,
  ) {
    this.textos = folha.lida.textos.filter((t) => !t.invisivel || folha.separada.reconhecida);
    this.figuras = [...(folha.figuras?.map((f) => f.caixa) ?? folha.separada.figuras)].filter((c) => !pequena(c));
  }

  seVe(c: Caixa) {
    const [t, base] = [tamanhoDe(c), c.y2 - tamanhoDe(c) * 0.22];
    return contraste(this.foto, { x1: c.x1, x2: c.x2, y1: base - t * 0.5, y2: base - t * 0.05 }) >= 30;
  }

  #onde: Map<string, [number, number][]> | null = null;
  /** Tem este mesmo pedaço de texto, no lugar em que devia estar? */
  temIgual(t: Texto, dx: number, dy: number) {
    if (!this.#onde) {
      this.#onde = new Map();
      for (const o of this.textos) this.#onde.set(o.texto, [...(this.#onde.get(o.texto) ?? []), [o.xs[0]!, o.base]]);
    }
    return !!this.#onde.get(t.texto)?.some(([x, y]) => Math.abs(x - t.xs[0]! - dx) < JUNTAS * 2 && Math.abs(y - t.base - dy) < JUNTAS * 2);
  }

  #preparada: Preparada | null = null;
  get preparada(): Preparada {
    return (this.#preparada ??= preparar(this.foto));
  }

  #regra: Uint8Array | null = null;
  /** Para `faltas`: onde há letras, e de que tamanho. */
  get regraDasLetras(): Uint8Array {
    if (this.#regra) return this.#regra;
    this.#regra = new Uint8Array(this.foto.pontos.length);
    for (const t of this.textos) if (!t.torto) encher(this.#regra, this.foto, { x1: t.xs[0]!, x2: t.xs.at(-1)!, y1: t.base - t.tamanho * 0.75, y2: t.base + t.tamanho * 0.22 }, deLetra(t.tamanho));
    return this.#regra;
  }

  #sinais: Sinal[] | null = null;
  /** O que está desenhado fora do texto e das figuras, e é pequeno. */
  sinais(): Sinal[] {
    if (this.#sinais) return this.#sinais;
    const mascara = new Uint8Array(this.foto.pontos.length);
    for (const t of this.textos) pintar(mascara, this.foto, t, 1);
    for (const f of this.figuras) encher(mascara, this.foto, f, 1);
    return (this.#sinais = sinaisDe(this.foto, mascara));
  }

  /** Tem, fora do que se reconheceu, coisas do tamanho de letras: mais do que a sujeira de uma folha escaneada. */
  sobra(): boolean {
    const letras = this.textos.reduce((n, t) => n + t.texto.replace(/\s/g, "").length, 0);
    const sobraram = this.sinais().filter(({ caixa: c }) => c.y2 - c.y1 > 3.5 && c.y2 - c.y1 < 30 && c.x2 - c.x1 > 1).length;
    return sobraram >= 8 && sobraram > (letras + sobraram) * 0.06;
  }
}

function encher(mascara: Uint8Array, foto: Foto, c: Caixa, valor: number) {
  const r = naFoto(foto, c);
  for (let y = r.y1; y < r.y2; y++) mascara.fill(valor, y * foto.largura + r.x1, y * foto.largura + r.x2);
}

/** Um pedaço de texto, com a folga dos acentos e das letras que passam da caixa. */
function pintar(mascara: Uint8Array, foto: Foto, t: Texto, valor: number, dx = 0, dy = 0) {
  const { largura: l, altura: h, densidade: d } = foto;
  const [x, ate, base] = [t.xs[0]! + dx, t.xs.at(-1)! + dx, t.base + dy];
  const [cima, baixo, lado] = [t.tamanho * 0.95, t.tamanho * 0.32, t.tamanho * 0.1];
  if (!t.torto) return encher(mascara, foto, { x1: x - lado, x2: ate + lado, y1: base - cima, y2: base + baixo }, valor);
  const [cos, sen] = [Math.cos(t.angulo ?? 0), Math.sin(t.angulo ?? 0)];
  for (let s = -lado; s <= ate - x + lado; s += 0.6 / d) for (let u = -baixo; u <= cima; u += 0.6 / d) {
    const [px, py] = [Math.round((x + s * cos + u * sen) * d), Math.round((base + s * sen - u * cos) * d)];
    if (px >= 0 && py >= 0 && px < l && py < h) mascara[py * l + px] = valor;
  }
}

/** Um sinal, e a palavra de que está perto. */
interface Preso extends Sinal {
  /** O meio dele. */
  x: number;
  y: number;
  pagina: number;
  palavra: number;
}

function prender(s: Sinal, pagina: number, ps: readonly Palavra[], daPagina: readonly number[]): Preso[] {
  let [melhor, quanto] = [-1, Infinity];
  for (const i of daPagina) {
    const k = ps[i]!.caixas[0]!;
    if (!ps[i]!.letras || ps[i]!.torta || k.pagina !== pagina) continue;
    const d = longe(k, s.caixa) + (mesmaLinha(k, s.caixa) ? 0 : 30);
    if (d < quanto) [melhor, quanto] = [i, d];
  }
  return melhor < 0 || quanto > 300 ? [] : [{ ...s, x: (s.caixa.x1 + s.caixa.x2) / 2, y: (s.caixa.y1 + s.caixa.y2) / 2, pagina, palavra: melhor }];
}
