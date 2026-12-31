// UMA PÁGINA ABERTA: a foto dela, e o que se sabe do que está escrito e desenhado ali.
import type { Foto } from "../conversor/ler/index.ts";
import type { Caixa } from "../conversor/ler/tipos.ts";
import type { Folha } from "./documento.ts";
import { abrirFoto, contraste, deLetra, naFoto, preparar, sinaisDe, SINAL, tamanhoDe, type FotoGuardada, type Preparada, type Sinal } from "./foto.ts";

/** As palavras de uma página que andaram todas o mesmo tanto, a menos disto: cada programa arredonda as medidas do seu jeito. */
export const JUNTAS = 0.3;

export const mesmaLinha = (a: Caixa, b: Caixa) => Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > Math.min(a.y2 - a.y1, b.y2 - b.y1) * 0.4;
export const longe = (a: Caixa, b: Caixa) => Math.hypot(Math.max(0, a.x1 - b.x2, b.x1 - a.x2), Math.max(0, a.y1 - b.y2, b.y1 - a.y2));
export const andar = (c: Caixa, dx: number, dy: number): Caixa => ({ x1: c.x1 + dx, y1: c.y1 + dy, x2: c.x2 + dx, y2: c.y2 + dy });
export const cobrir = (a: Caixa, b: Caixa): Caixa => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) });
export const pequena = (c: Caixa) => Math.max(c.x2 - c.x1, c.y2 - c.y1) <= SINAL;

export const guardada = (f: Folha | undefined) => f?.foto as FotoGuardada | undefined;

export function abridor(folhas: readonly Folha[]) {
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

export type Texto = Folha["lida"]["textos"][number];

export const doTexto = (t: Texto): Caixa => ({ x1: t.xs[0]!, x2: t.xs.at(-1)!, y1: t.base - t.tamanho * 0.75, y2: t.base + t.tamanho * 0.22 });

/** O que numa página se confere de outro jeito, ou já se disse. */
export interface Mascara {
  fora: Uint8Array;
  /** Disso, só o que é letra: as figuras e os campos ficam à vista. */
  letras: Uint8Array;
  /** E, das letras, só as palavras do texto, que não as do alto e do pé. */
  palavras: Uint8Array;
}

/** Uma página aberta. */
export class Pagina {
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

  /** A letra desta palavra não veio no PDF: o desenho dela é de uma parecida. */
  deReserva(c: Caixa): boolean {
    return this.textos.some((t) => t.letra.deReserva && !t.torto && t.xs[0]! < (c.x1 + c.x2) / 2 && t.xs.at(-1)! > (c.x1 + c.x2) / 2 && t.base > c.y1 && t.base < c.y2);
  }

  /** Há neste pedaço alguma palavra com uma letra assim? */
  temReserva(c: Caixa): boolean {
    return this.textos.some((t) => t.letra.deReserva && longe(doTexto(t), c) === 0);
  }

  /** O que não se procura na outra (pela-imagem.ts), com as figuras, e sem elas. */
  mascaras: { comFiguras?: Mascara; semFiguras?: Mascara } = {};

  #preparada: Preparada | null = null;
  get preparada(): Preparada {
    return (this.#preparada ??= preparar(this.foto));
  }

  #regra: Uint8Array | null = null;
  /** Para `faltas`: onde há letras, e de que tamanho. */
  get regraDasLetras(): Uint8Array {
    if (this.#regra) return this.#regra;
    this.#regra = new Uint8Array(this.foto.pontos.length);
    for (const t of this.textos) if (!t.torto) encher(this.#regra, this.foto, doTexto(t), deLetra(t.tamanho));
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

/** As duas se veem no mesmo sentido: a que está de lado tem as mesmas palavras, e lê-se do mesmo jeito. */
export const mesmoGiro = (a: Folha, b: Folha) => (a.virada ?? 0) === (b.virada ?? 0);

/** As duas têm as mesmas letras, cada uma no mesmo lugar: quanto uma está deslocada da outra. Nulo, quando não têm. */
export function mesmasLetras(a: Pagina, b: Pagina, folga = MESMO): { dx: number; dy: number } | null {
  const letras = (p: Pagina) => p.textos.flatMap((t) => (t.torto ? [{ c: t.texto, x: t.xs[0]!, y: t.base }] : [...t.texto].flatMap((c, i, todas) => (c.trim() && todas.length === t.xs.length - 1 ? [{ c, x: t.xs[i]!, y: t.base }] : c.trim() ? [{ c, x: NaN, y: 0 }] : []))));
  const [la, lb] = [letras(a), letras(b)];
  if (la.length !== lb.length || [...la, ...lb].some((o) => Number.isNaN(o.x))) return null;
  if (!la.length) return { dx: 0, dy: 0 };
  const grupos = (ls: typeof la) => {
    const saida = new Map<string, typeof la>();
    for (const o of ls) {
      const ja = saida.get(o.c);
      if (ja) ja.push(o);
      else saida.set(o.c, [o]);
    }
    return saida;
  };
  const [ga, gb] = [grupos(la), grupos(lb)];
  for (const [c, os] of ga) if (gb.get(c)?.length !== os.length) return null;
  const alto = (os: typeof la) => os.reduce((o, u) => (u.y < o.y - 1 || (Math.abs(u.y - o.y) <= 1 && u.x < o.x) ? u : o));
  const [oa, ob] = [alto(la), alto(lb)];
  const [dx, dy] = [oa.x - ob.x, oa.y - ob.y];
  for (const [c, os] of gb) {
    const livres = new Set(ga.get(c)!);
    for (const o of os) {
      let [u, quanto]: [(typeof la)[number] | null, number] = [null, folga];
      for (const v of livres) {
        const longe = Math.max(Math.abs(v.x - o.x - dx), Math.abs(v.y - o.y - dy));
        if (longe < quanto) [u, quanto] = [v, longe];
      }
      if (!u) return null;
      livres.delete(u);
    }
  }
  return { dx, dy };
}
/** Uma letra que não saiu do lugar, a menos disto: cada programa arruma a linha do seu jeito. */
const MESMO = 1.5;
/** No fim de uma linha, onde se somam os arredondamentos de todas as letras dela. */
export const NO_FIM_DA_LINHA = 3;

export function encher(mascara: Uint8Array, foto: Foto, c: Caixa, valor: number) {
  const r = naFoto(foto, c);
  for (let y = r.y1; y < r.y2; y++) mascara.fill(valor, y * foto.largura + r.x1, y * foto.largura + r.x2);
}

/** Um pedaço de texto, com a folga dos acentos e das letras que passam da caixa. */
export function pintar(mascara: Uint8Array, foto: Foto, t: Texto, valor: number, dx = 0, dy = 0) {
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
