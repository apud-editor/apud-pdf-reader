// A SEGUNDA CONFERÊNCIA: AS PÁGINAS COMO SE VEEM. As palavras não dizem tudo: uma caixa pode cobrir uma linha, a bolinha cheia pode
// passar de uma opção para a outra, e um PDF pode desenhar "8.500" e dizer que é "3.500". Aqui se olha a foto de cada página.
//
// O que se compara com o quê: cada palavra que casou diz onde o pedaço dela está na outra foto. Quando uma página tem tudo no mesmo
// ponto exato que a outra, as duas se comparam inteiras, ponto por ponto. Quando não, só as palavras (se a letra é a mesma) e os
// sinais desenhados em volta delas: com outra letra, ou em outro tamanho, o desenho das letras é outro, e disso não se tira nada.
// As figuras se procuram do mesmo jeito, pelas palavras em volta: só as que assim não se resolvem vão para figuras.ts.
import { maisComum } from "../conversor/entender/linhas.ts";
import type { Foto } from "../conversor/ler/index.ts";
import type { Caixa } from "../conversor/ler/tipos.ts";
import type { Documento, Folha } from "./documento.ts";
import { deLetra, diferenca, emPontosInteiros, faltas, faltasExatas, identicas, letrasSoltas, mesmaLetra, naFoto, outraCor, outroDesenho, outroSemALetra, parecenca, parecidos, SINAL, tamanhoDe, type Sinal } from "./foto.ts";
import { juntar, type Achado, type Casadas } from "./mesma-palavra.ts";
import { abridor, andar, cobrir, doTexto, encher, guardada, JUNTAS, longe, mesmaLinha, mesmasLetras, mesmoGiro, NO_FIM_DA_LINHA, pequena, pintar, type Mascara, type Pagina, type Texto } from "./pagina.ts";
import { eSinal, type NaPagina, type Palavra } from "./palavras.ts";
import { naoAchados, type Ancora, type Outra } from "./procura.ts";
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
  /** As que já se viram iguais: onde está em cada um. */
  mesmasFiguras: readonly (readonly [antiga: NaPagina, nova: NaPagina])[];
  /** As que têm cada pedaço delas no outro: se a imagem, de perto, deixar dúvida, são a mesma. */
  porPedacos: ReadonlySet<Caixa>;
  /** As que estão no mesmo lugar, e não se sabe se são a mesma. */
  noMesmoLugar: readonly (readonly [antiga: Caixa, nova: Caixa])[];
  /** As palavras que não casaram, e que se veem iguais, no mesmo lugar das duas páginas. */
  mesmas: { a: ReadonlySet<number>; b: ReadonlySet<number> };
  /** As de uma folha escaneada que se leram de dois jeitos, e cujo desenho está na outra, no mesmo lugar: deve ser a leitura que errou. */
  parecidas: { a: ReadonlySet<number>; b: ReadonlySet<number> };
  /** As que têm as mesmas letras nos mesmos lugares, e se veem iguais, com a que é igual a elas: podem ler-se em outra ordem, e nada mudou. */
  identicas: Record<Qual, ReadonlyMap<number, number>>;
  /** As que têm as mesmas letras nos mesmos lugares, ainda que o desenho delas não seja o mesmo: nada nelas mudou de lugar. */
  paradas: Record<Qual, ReadonlyMap<number, number>>;
  /** Estes sinais, que só um dos dois tem como letra, foram procurados no desenho do outro, e lá estão. */
  mesmoDesenho(antigos: readonly NaPagina[], novos: readonly NaPagina[]): boolean;
  /** As que têm outra letra, ou outro arranjo: do desenho delas não se tira nada, e só as palavras se compararam. */
  soPalavras: Record<Qual, ReadonlySet<number>>;
}

/** Duas medidas que são a mesma, sem arredondamento nenhum. */
const EXATO = 1e-6;
/** De uma folha escaneada, salva de novo como estava, pelo menos esta parte das palavras se lê no mesmo ponto. De duas passadas no escaner, 2 em cada 100. */
const MESMA_IMAGEM = 0.3;
/** Mais que isto numa página não são mudanças pequenas: ela é que é outra. */
const MUITAS = 40;
/** Até tantas palavras com outra letra numa página, foram elas que mudaram. Mais, foi a letra da página. */
const POUCAS = 8;


/** As palavras que dizem onde procurar os pedaços de uma figura: as que estão nela, ou logo ao lado. */
const PERTO_DA_FIGURA = 40;

/** Pouco de uma figura: o que nela mudou, e não a figura toda. */
const area = (k: Caixa) => (k.x2 - k.x1) * (k.y2 - k.y1);
const cobrem = (rs: readonly Caixa[], figura: Caixa) => rs.reduce((n, r) => n + area(r), 0) <= area(figura) * 0.15;
const poucas = (rs: readonly Caixa[], figura: Caixa) => rs.length <= 6 && rs.every(pequena) && cobrem(rs, figura);

const semVer = (pg: Pagina | null): pg is null => !pg || !!pg.folha.fora || !!pg.folha.separada.reconhecida;

/** O quanto uma palavra escaneada duas vezes se parece com ela mesma: ver `parecenca`. */
const PARECE = 0.8;
/** Uma caixinha com um X, e a mesma com o X tirado, dão menos que isto. */
const QUASE = 0.85;
/** Numa figura inteira, com um pedaço mudado. */
const SOLTA = 0.5;

const noLugarDe = (a: Caixa, b: Caixa) => (["x1", "y1", "x2", "y2"] as const).every((k) => Math.abs(a[k] - b[k]) < 3);

type Lugar = (x: number, y: number) => boolean;

/** Nos pontos da foto de `P`: o que está numa destas caixas, com a folga de sempre. */
const nas = (P: Pagina, caixas: readonly Caixa[]): Lugar => {
  const [d, largas] = [P.foto.densidade, caixas.map(comFolga)];
  return (x, y) => largas.some((c) => x >= c.x1 * d - 1 && x < c.x2 * d + 1 && y >= c.y1 * d - 1 && y < c.y2 * d + 1);
};
/** O mesmo, nesta máscara da foto `f`, que está a (`dx`, `dy`) dali. */
const naMascara = (f: Foto, mascara: Uint8Array, dx = 0, dy = 0): Lugar => {
  const [sx, sy] = [Math.round(dx * f.densidade), Math.round(dy * f.densidade)];
  return (x, y) => x + sx >= 0 && y + sy >= 0 && x + sx < f.largura && y + sy < f.altura && !!mascara[(y + sy) * f.largura + x + sx];
};

/** Boa parte do desenho desta figura cai atrás das palavras da `outra`, e disso nada se viu. As letras que são `dela` não contam. */
function escondida(P: Pagina, figura: Caixa, dela: Lugar, outra: Lugar): boolean {
  const { x1, y1, x2, y2 } = naFoto(P.foto, figura);
  let [tinta, tapada] = [0, 0];
  for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) {
    const i = y * P.foto.largura + x;
    if (P.foto.pontos[i]! > 200 || P.regraDasLetras[i] || dela(x, y)) continue;
    tinta++;
    if (outra(x, y)) tapada++;
  }
  return tapada > tinta / 3;
}

/** Um lugar em que as duas páginas não são iguais. */
interface Regiao {
  /** Em cada um: a página e o lugar. */
  a: NaPagina | null;
  b: NaPagina | null;
  /** Está certo: as duas páginas têm tudo no mesmo ponto, ou a mesma letra. */
  certa: boolean;
  /** Está na linha de palavras que vieram de outro lugar: só conta se, procurando ao lado delas, também não se achar. */
  andou?: boolean;
}

const dentro = (c: Caixa, k: Caixa, folga: number) => c.x1 > k.x1 - folga && c.x2 < k.x2 + folga && c.y1 > k.y1 - folga && c.y2 < k.y2 + folga;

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
  /** As que se puseram por cima da outra, e em que uma palavra saiu do lugar: debaixo dela, e de onde ela estava, não se olhou. */
  readonly #comBuracos = new Set<number>();
  /** As que só não se disseram iguais porque faltava ver mais alguma coisa. */
  readonly #porVer: [p: number, q: number][] = [];
  readonly #figuras: { a: NaPagina; b: NaPagina }[] = [];
  readonly #figurasVistas = new Set<Caixa>();
  readonly #porPedacos = new Set<Caixa>();
  readonly #mesmasFiguras: [antiga: NaPagina, nova: NaPagina][] = [];
  readonly #noMesmoLugar: [antiga: Caixa, nova: Caixa][] = [];
  readonly #mesmas = { a: new Set<number>(), b: new Set<number>() };
  readonly #parecidas = { a: new Set<number>(), b: new Set<number>() };
  readonly #identicas = { antigo: new Map<number, number>(), novo: new Map<number, number>() };
  readonly #paradas = { antigo: new Map<number, number>(), novo: new Map<number, number>() };
  readonly #soPalavras = { antigo: new Set<number>(), novo: new Set<number>() };
  /** As do novo que têm uma letra com as mesmas medidas da do antigo, e outro desenho. */
  readonly #irma = new Set<number>();
  readonly #principal: Record<Qual, readonly (number | null)[]>;
  /** O que se procurou no outro e não se achou. */
  readonly #naoAchadas: Regiao[] = [];
  readonly #procuradas = { antigo: new Set<number>(), novo: new Set<number>() };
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
    this.#principal = { antigo: this.#principais("antigo"), novo: this.#principais("novo") };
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
    let feitas = 0;
    // As do antigo que nenhuma do novo mostrou inteiras: uma a uma, logo depois da que tem o que vem com elas.
    const doAntigo = async (ate: number) => {
      for (; feitas < ate; feitas++) if (!this.#inteiras.antigo.has(feitas) && !this.#iguais.antigo.has(feitas)) await this.#procurar("antigo", feitas);
    };
    for (let q = 0; q < this.novo.folhas.length; q++) {
      andou?.();
      const p = this.#principal.novo[q]!;
      if (p !== null) await doAntigo(p - 1);
      await this.#olharFolha(q, p);
    }
    await doAntigo(this.antigo.folhas.length);
    for (let p = 0; p < this.antigo.folhas.length; p++) if (!this.#iguais.antigo.has(p)) await this.#olharAsDoAntigo(p);
    for (const [qual, folhas] of [["antigo", this.antigo.folhas], ["novo", this.novo.folhas]] as const) for (let n = 0; n < folhas.length; n++) if (!this.#iguais[qual].has(n)) await this.#aosPedacos(qual, n);
    await this.#olharAsLidas();
    // ---- Os sinais em volta do texto, nas páginas que não se compararam inteiras ----
    const { a, b } = this.c;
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
    // O mesmo pedaço não se diz duas vezes.
    const juntos = (x: NaPagina | null, y: NaPagina | null) => !!x && !!y && x.pagina === y.pagina && longe(x, y) < 6;
    // Onde cada pedaço da página já se procurou no outro, o sinal que lá se achou não mudou.
    const achado = ({ a, b }: Regiao) => !!a && !!b && this.#procuradas.antigo.has(a.pagina) && this.#procuradas.novo.has(b.pagina) && !this.#naoAchadas.some((o) => juntos(o.a, a) || juntos(o.b, b));
    for (const r of this.#compararSinais(await sinais("antigo"), await sinais("novo"))) if (!achado(r) && !(await this.#mesmoAli(r))) this.#regioes.push(r);
    // O selo do alto da folha não anda com o texto dela: já se viu que é o mesmo, no lugar dele.
    const noSelo = ({ a, b }: Regiao) => !!a && !!b && this.#mesmasFiguras.some(([o, u]) => u.pagina === b.pagina && longe(u, b) === 0 && Math.max(Math.abs(o.x1 - u.x1 - (a.x1 - b.x1)), Math.abs(o.y1 - u.y1 - (a.y1 - b.y1))) > 1);
    this.#regioes.splice(0, Infinity, ...this.#regioes.filter((r) => !(r.andou && achado(r)) && !noSelo(r)));
    for (const r of this.#naoAchadas) if (!this.#regioes.some((o) => juntos(o.a, r.a) || juntos(o.b, r.b))) this.#regioes.push(r);
    this.#regioes.splice(0, Infinity, ...this.#regioes.filter((r) => !this.#soALetra(r)));
    for (const [p, q] of this.#porVer) if (!this.#soPalavras.novo.has(q) && ![...this.#regioes, ...this.#figuras].some(({ a, b }) => a?.pagina === p || b?.pagina === q)) {
      this.#iguais.antigo.add(p);
      this.#iguais.novo.add(q);
    }
  }

  /** Um sinal do texto, o "$" de um preço, com letra num dos dois PDFs e com uma parecida no outro: é o que se vê de diferente. */
  #soALetra({ a, b }: Regiao): boolean {
    if (!a || !b) return false;
    const [x, y] = ([[this.antigo, a], [this.novo, b]] as const).map(([d, r]) => d.folhas[r.pagina]!.lida.textos.find((t) => !t.torto && dentro(r, doTexto(t), t.tamanho * 0.3))?.letra);
    if (!x || !y || x.deReserva === y.deReserva) return false;
    this.#soPalavras.novo.add(b.pagina);
    return true;
  }

  /** As palavras das folhas escaneadas que não casaram: o desenho de cada uma, no lugar da outra que as palavras em volta dizem. */
  async #olharAsLidas() {
    const { a, b } = this.c;
    const lida = (d: Documento, n: number) => !!d.folhas[n]!.separada.reconhecida;
    const olhar = async (qual: "a" | "b") => {
      const [ps, outras, par, das, meu, dela, abrir, abrirDela] = qual === "a" ? ([a, b, (i: number) => this.#parDaA(i), this.#daA, this.antigo, this.novo, this.#abrirA, this.#abrirB] as const) : ([b, a, (j: number) => this.#par(j), this.#daB, this.novo, this.antigo, this.#abrirB, this.#abrirA] as const);
      for (const [n, quais] of das.entries()) {
        const presas = quais.flatMap((i) => {
          const [aqui, la] = [ps[i]!.caixas[0]!, par(i) < 0 ? undefined : outras[par(i)]!.caixas[0]!];
          return la && ps[i]!.letras && aqui.pagina === n && (lida(meu, n) || lida(dela, la.pagina)) ? [{ aqui, pagina: la.pagina, dx: la.x1 - aqui.x1, dy: la.y1 - aqui.y1 }] : [];
        });
        if (!presas.length) continue;
        // Numa lista de nomes repetidos, a palavra ao lado pode ter casado com a de outra linha: vale também o quanto a folha toda andou.
        const quase = maisComum(presas.map((o) => [o.pagina, 1] as [number, number]))!;
        const meio = (vs: number[]) => vs.sort((x, y) => x - y)[Math.floor(vs.length / 2)]!;
        const juntas = presas.filter((o) => o.pagina === quase);
        const daFolha = { pagina: quase, dx: meio(juntas.map((o) => o.dx)), dy: meio(juntas.map((o) => o.dy)) };
        for (const i of quais) {
          if (par(i) >= 0) continue;
          // Umas foram lidas com a beirada da folha junto, e dizem o lugar errado: vale a que mostrar a palavra.
          const perto = presas.map((o) => [o, longe(o.aqui, ps[i]!.caixas[0]!)] as const).sort((x, y) => x[1] - y[1]).slice(0, 4).map(([o]) => o);
          for (const { pagina, dx, dy } of [daFolha, ...perto]) {
            const [A, B] = [await abrir(n), await abrirDela(pagina)];
            if (!A || !B || !ps[i]!.caixas.every((c) => c.pagina !== n || parecenca(A.foto, c, B.foto, dx, dy) > PARECE)) continue;
            this.#parecidas[qual].add(i);
            break;
          }
        }
      }
    };
    await olhar("a");
    await olhar("b");
  }

  /** Uma página do novo, contra a do antigo em que está quase tudo o que há nela. */
  async #olharFolha(q: number, p: number | null) {
    const [fa, fb] = [p === null ? undefined : guardada(this.antigo.folhas[p]), guardada(this.novo.folhas[q])];
    if (!fb) return;
    const [A, B] = [p === null ? null : await this.#abrirA(p), (await this.#abrirB(q))!];
    if (A && !mesmoGiro(A.folha, B.folha)) {
      this.#soPalavras.antigo.add(p!);
      this.#soPalavras.novo.add(q);
      return;
    }
    const semDiferenca = !!A && identicas(fa!, fb);
    const letras = A && mesmasLetras(A, B);
    if (letras || (A && mesmasLetras(A, B, NO_FIM_DA_LINHA))) {
      this.#paradas.antigo.set(p!, q);
      this.#paradas.novo.set(q, p!);
    }
    if (letras && (semDiferenca || !faltas(A.preparada, B.preparada, B.regraDasLetras, letras.dx, letras.dy).length)) {
      this.#identicas.antigo.set(p!, q);
      this.#identicas.novo.set(q, p!);
    }
    if (semDiferenca) {
      this.#iguais.antigo.add(p!);
      this.#iguais.novo.add(q);
      return;
    }
    const casadas = this.#daB[q]!.filter((j) => this.#par(j) >= 0);
    const onde = A && this.#mesmoLugar(p!, q);
    /** As que, com a página inteira por cima da outra, não se viram iguais. */
    const diferentes = new Set<number>();
    const resto = onde ? this.#pagina(A, B, p!, q, onde, diferentes) : casadas;
    if (onde) {
      this.#inteiras.antigo.add(p!);
      this.#inteiras.novo.add(q);
    }
    if (diferentes.size || this.#diferem.has(q)) {
      this.#identicas.novo.delete(q);
      if (p !== null) this.#identicas.antigo.delete(p);
    }
    const mesma = await this.#palavras(resto, B, q, diferentes);
    if (!mesma) this.#soPalavras.novo.add(q);
    else if (!onde) await this.#procurar("novo", q);
    else if (this.#comBuracos.has(q)) for (const [qual, n] of [["novo", q], ["antigo", p!]] as const) await this.#procurar(qual, n);
    const porVer = this.#comBuracos.has(q) && !!(A?.figuras.length || B.figuras.length);
    const semNada = onde && mesma && !this.#soPalavras.novo.has(q) && !this.#diferem.has(q) && !casadas.some((j) => this.#outras.has(this.rap[j]!));
    if (semNada && !porVer) {
      this.#iguais.antigo.add(p!);
      this.#iguais.novo.add(q);
    } else if (p !== null) await this.#olharFiguras(p, q);
    if (semNada && porVer && [...A!.figuras, ...B.figuras].every((k) => this.#figurasVistas.has(k))) this.#porVer.push([p!, q]);
    for (const [pg, qual, n] of [[A, "antigo", p], [B, "novo", q]] as const) if (pg?.folha.separada.reconhecida && n !== null && !this.#iguais[qual].has(n) && pg.sobra()) this.#emParte[qual].add(n);
  }

  /** Uma por uma. `false`: a página tem outra letra, ou outro tamanho, e do desenho dela não se tira nada. */
  async #palavras(quais: readonly number[], B: Pagina, q: number, diferentes: ReadonlySet<number>): Promise<boolean> {
    const { a, b } = this.c;
    // De uma folha escaneada só se tira o que, com uma por cima da outra, não se viu igual.
    if (B.folha.separada.reconhecida) {
      for (const j of diferentes.size > MUITAS ? [] : diferentes) this.#outras.add(this.rap[j]!);
      return false;
    }
    const [outraLetra, outras]: [number[], number[]] = [[], []];
    const soltas = this.#letrasAndaram(q);
    for (const j of quais) {
      const i = this.rap[j]!;
      const [x, y] = [a[i]!, b[j]!];
      if (!x.letras || x.torta || y.torta || this.ditas.has(i)) continue;
      const A = await this.#abrirA(x.pagina);
      if (!A || A.folha.separada.reconhecida) return false;
      const [ca, cb] = [x.caixas[0]!, y.caixas[0]!];
      if (this.#coberta(i, A.seVe(ca), B.seVe(cb))) continue;
      // A que se parte no fim da linha, num e não no outro, já não tem a mesma largura.
      if (x.caixas.length !== y.caixas.length) continue;
      if (!mesmaLetra(ca, cb) || !this.#mesmaLetraEmVolta(i, j)) {
        // O programa que a salvou de novo juntou, ou separou, as letras de todas: desta já não se compara o desenho, e a tela o diz.
        if (soltas) this.#soPalavras.novo.add(q);
        else outraLetra.push(i);
      }
      else if (diferentes.has(j) || outroDesenho(A.foto, B.foto, ca, cb)) {
        // A letra veio num dos dois PDFs, e no outro não: ela é outra, com as mesmas medidas, e disso não se tira nada.
        if (A.deReserva(ca) === B.deReserva(cb) || outroSemALetra(A.foto, B.foto, ca, cb)) outras.push(i);
        else this.#soPalavras.novo.add(q);
      }
    }
    // Quando são muitas, não foram as palavras que mudaram: a letra da página é que é outra.
    const total = this.#daB[q]!.filter((j) => this.#par(j) >= 0 && b[j]!.letras).length;
    if (outraLetra.length + outras.length > Math.max(POUCAS, total * 0.25)) return false;
    // Duas letras com as mesmas medidas (a Arial e a Helvetica) só se notam numa palavra aqui, outra ali, pela página toda.
    const trechos = outras.filter((i) => !outras.includes(i - 1)).length;
    if (trechos > Math.max(POUCAS, total * 0.06)) {
      this.#irma.add(q);
      return false;
    }
    for (const i of [...outraLetra, ...outras]) this.#outras.add(i);
    return true;
  }

  /** A maior parte das palavras desta página do novo tem quase a mesma largura, e não a mesma. */
  #letrasAndaram(q: number): boolean {
    const { a, b } = this.c;
    const quais = this.#daB[q]!.filter((j) => this.#par(j) >= 0);
    return quais.filter((j) => letrasSoltas(a[this.rap[j]!]!.caixas[0]!, b[j]!.caixas[0]!)).length > quais.length * 0.5;
  }

  /** "DE" tem, por acaso, a mesma largura em duas letras diferentes. As palavras ao lado dela não têm. */
  #mesmaLetraEmVolta(i: number, j: number): boolean {
    const { a, b } = this.c;
    // Uma palavra comprida não tem acasos: a que passou a negrito está ao lado dela, e não é ela.
    if ([...a[i]!.texto].length > 5) return true;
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

  // ─── o que está fora das palavras ──────────────────────────────────────────────────────────────────────────────

  /** O que há numa página, fora das palavras, e que no outro PDF não se acha. */
  async #procurar(qual: Qual, n: number) {
    const { ps, os, das, par, dita, abrir, abrirOutra, outro } = this.#de(qual);
    const aqui = await abrir(n);
    if (semVer(aqui)) return;
    const ancoras: Ancora[] = [];
    let outraLetra = 0;
    for (const i of das[n]!) {
      const k = par(i);
      if (k < 0 || !ps[i]!.letras) continue;
      const [c, m] = [ps[i]!.caixas[0]!, os[k]!.caixas[0]!];
      if (c.pagina !== n) continue;
      if (!mesmaLetra(c, m)) outraLetra++;
      else ancoras.push({ caixa: c, p: m.pagina, dx: m.x1 - c.x1, dy: m.y1 - c.y1 });
    }
    if (outraLetra > Math.max(POUCAS, ancoras.length * 0.25)) {
      this.#soPalavras[qual].add(n);
      return;
    }
    // Tudo o que há nela entrou, ou saiu: isso já se disse.
    if (!ancoras.length && das[n]!.length) return;
    const mesmaFolha = this.#principal[qual][n]!;
    const outras = new Map<number, Outra>();
    for (const p of new Set([...ancoras.map((o) => o.p), ...(mesmaFolha === null ? [] : [mesmaFolha])])) {
      const pagina = await abrirOutra(p);
      if (!semVer(pagina)) outras.set(p, { pagina, ...(await this.#mascara(outro, p, pagina, true)) });
    }
    if (!outras.size) return;
    this.#procuradas[qual].add(n);
    const ditas = das[n]!.filter(dita).flatMap((i) => ps[i]!.caixas.filter((k) => k.pagina === n));
    const minha = await this.#mascara(qual, n, aqui, true);
    const achadas = naoAchados(aqui, minha.fora, minha.letras, ancoras, outras, mesmaFolha).filter((r) => !ditas.some((k) => longe(k, r) < 3));
    const la = (r: Caixa): NaPagina | null => {
      const o = ancoras.reduce<Ancora | null>((x, y) => (!x || longe(y.caixa, r) < longe(x.caixa, r) ? y : x), null);
      return o ? { ...andar(r, o.dx, o.dy), pagina: o.p } : mesmaFolha === null ? null : { ...r, pagina: mesmaFolha };
    };
    for (const r of achadas.length > MUITAS ? [achadas.reduce(cobrir)] : achadas) {
      const [daqui, dela] = [{ ...r, pagina: n }, la(r)];
      this.#naoAchadas.push({ a: qual === "antigo" ? daqui : dela, b: qual === "antigo" ? dela : daqui, certa: false });
    }
  }

  /**
   * Uma figura que não se achou inteira pode ser uma tabela, ou uma lista de caixinhas, que a leitura viu como figura, e que no outro PDF
   * passou de uma página para a outra pelo meio. Procura-se então pedaço por pedaço, como o resto da página.
   */
  async #aosPedacos(qual: Qual, n: number) {
    const { ps, os, das, par, dita, abrir, abrirOutra, outro } = this.#de(qual);
    const aqui = await abrir(n);
    if (semVer(aqui)) return;
    const quais = aqui.figuras.filter((k) => !this.#figurasVistas.has(k));
    if (!quais.length) return;
    const ancoras = das[n]!.flatMap((i): Ancora[] => {
      const [c, m] = [ps[i]!.caixas[0]!, os[par(i)]?.caixas[0]];
      return m && ps[i]!.letras && c.pagina === n && mesmaLetra(c, m) ? [{ caixa: c, p: m.pagina, dx: m.x1 - c.x1, dy: m.y1 - c.y1 }] : [];
    });
    const mesmaFolha = this.#principal[qual][n]!;
    const ditas = das[n]!.filter(dita).flatMap((i) => ps[i]!.caixas.filter((k) => k.pagina === n));
    for (const k of quais) {
      const perto = ancoras.filter((o) => longe(o.caixa, k) < PERTO_DA_FIGURA);
      if (!perto.length) continue;
      const outras = new Map<number, Outra>();
      for (const p of new Set(perto.map((o) => o.p))) {
        const pagina = await abrirOutra(p);
        if (!semVer(pagina)) outras.set(p, { pagina, ...(await this.#mascara(outro, p, pagina, false)) });
      }
      const fora = new Uint8Array(aqui.foto.pontos.length).fill(1);
      encher(fora, aqui.foto, k, 0);
      const minha = await this.#mascara(qual, n, aqui, false);
      minha.fora.forEach((v, i) => v && (fora[i] = 1));
      if (!outras.size) continue;
      // A imagem que esconde um texto: isso já se diz.
      const faltam = ditas.some((c) => longe(c, k) === 0) ? [] : naoAchados(aqui, fora, minha.letras, perto, outras, mesmaFolha);
      // Com outra no lugar dela, quem decide é figuras.ts, que as vê de perto. Isto só desfaz a dúvida.
      if (this.#noMesmoLugar.some((par) => par.includes(k))) {
        if (!faltam.length) this.#porPedacos.add(k);
        continue;
      }
      if (faltam.length && !poucas(faltam, k)) continue;
      // Um selo posto entre duas linhas: onde ele está, a outra página só tem palavras, e nada dele se procurou.
      if (perto.some((o) => outras.has(o.p) && escondida(aqui, k, naMascara(aqui.foto, minha.palavras), naMascara(outras.get(o.p)!.pagina.foto, outras.get(o.p)!.palavras, o.dx, o.dy)))) continue;
      this.#figurasVistas.add(k);
      for (const r of faltam) {
        const o = perto.reduce((x, y) => (longe(y.caixa, r) < longe(x.caixa, r) ? y : x));
        const [daqui, la] = [{ ...r, pagina: n }, { ...andar(r, o.dx, o.dy), pagina: o.p }];
        this.#regioes.push({ a: qual === "antigo" ? daqui : la, b: qual === "antigo" ? la : daqui, certa: true });
      }
    }
  }

  /** O que numa página não se procura na outra: as palavras, que se conferem uma por uma, e as figuras, que se comparam à parte. */
  async #mascara(qual: Qual, n: number, pg: Pagina, comFiguras: boolean): Promise<Mascara> {
    const qualDelas = comFiguras ? "comFiguras" : "semFiguras";
    if (pg.mascaras[qualDelas]) return pg.mascaras[qualDelas];
    const { ps, os, das, par, dita, abrirOutra } = this.#de(qual);
    const mascara: Mascara = { fora: new Uint8Array(pg.foto.pontos.length), letras: new Uint8Array(pg.foto.pontos.length), palavras: new Uint8Array(pg.foto.pontos.length) };
    const { fora, letras, palavras } = mascara;
    const tapar = (c: Caixa) => [fora, letras, palavras].forEach((m) => encher(m, pg.foto, c, 1));
    const p = this.#principal[qual][n]!;
    const outra = p === null ? null : await abrirOutra(p);
    const mudaram: Caixa[] = [];
    const [minhas, sinais]: [Caixa[], NaPagina[]] = [[], []];
    for (const i of das[n]!) {
      // Uma bolinha, ou uma caixinha, que se leu como letra: procura-se o desenho, que a cheia e a vazia se leem igual.
      if (ps[i]!.torta || eSinal(ps[i]!)) {
        sinais.push(...ps[i]!.caixas);
        continue;
      }
      const k = par(i);
      for (const c of ps[i]!.caixas) {
        if (c.pagina !== n) continue;
        minhas.push(c);
        if (k >= 0 && !dita(i) && (!ps[i]!.letras || mesmaLetra(ps[i]!.caixas[0]!, os[k]!.caixas[0]!))) tapar(c);
        else {
          mudaram.push(c);
          // O alto de uma tabela que se repete, e que só num dos dois se leu como texto, está escrito no mesmo ponto do outro.
          if (k < 0 && outra?.textos.some((t) => t.texto.includes(ps[i]!.texto) && longe(doTexto(t), c) === 0 && mesmaLinha(doTexto(t), c))) for (const m of [fora, letras]) encher(m, pg.foto, comFolga(c), 1);
          else tapar(comFolga(c));
        }
      }
    }
    // O campo em que se escreveu outra coisa pode ter sido desenhado de novo inteiro.
    for (const c of pg.folha.campos ?? []) if (mudaram.some((m) => longe(c, m) === 0)) encher(fora, pg.foto, c, 1);
    if (comFiguras) for (const c of pg.figuras) encher(fora, pg.foto, { x1: c.x1 - 1, x2: c.x2 + 1, y1: c.y1 - 1, y2: c.y2 + 1 }, 1);
    // O que está no alto e no pé não é das palavras do texto: só se procura o que lá também está escrito igual.
    for (const t of pg.textos) {
      const c = { x1: t.xs[0]!, x2: t.xs.at(-1)!, y1: t.base - t.tamanho * 0.95, y2: t.base + t.tamanho * 0.3 };
      if (!t.torto && minhas.some((k) => longe(k, c) === 0 && mesmaLinha(k, c))) continue;
      if (t.torto ? !outra?.textos.some((o) => o.torto && o.texto === t.texto) : !outra?.temIgual(t, 0, 0)) for (const m of sinais.some((k) => k.pagina === n && longe(k, c) === 0 && mesmaLinha(k, c)) ? [fora] : [fora, letras]) pintar(m, pg.foto, t, 1);
    }
    return (pg.mascaras[qualDelas] = mascara);
  }

  /** O mesmo, visto de um lado ou do outro. */
  #de(qual: Qual) {
    return qual === "novo"
      ? { ps: this.c.b, os: this.c.a, das: this.#daB, par: (j: number) => this.#par(j), dita: (j: number) => this.ditas.has(this.rap[j]!) || this.#cobertas.has(this.rap[j]!), abrir: this.#abrirB, abrirOutra: this.#abrirA, outro: "antigo" as const }
      : { ps: this.c.a, os: this.c.b, das: this.#daA, par: (i: number) => this.#parDaA(i), dita: (i: number) => this.ditas.has(i) || this.#cobertas.has(i), abrir: this.#abrirA, abrirOutra: this.#abrirB, outro: "novo" as const };
  }

  /** De cada página, a do outro em que está quase tudo o que há nela. */
  #principais(qual: Qual): (number | null)[] {
    const { os, das, par } = this.#de(qual);
    const total = (qual === "novo" ? this.antigo : this.novo).folhas.length;
    let anterior = -1;
    return das.map((quais) => {
      const votos = new Map<number, number>();
      for (const j of quais) if (par(j) >= 0) votos.set(os[par(j)]!.pagina, (votos.get(os[par(j)]!.pagina) ?? 0) + 1);
      // Uma página sem palavra nenhuma é a que vem depois da de antes.
      anterior = votos.size ? [...votos].reduce((x, y) => (y[1] > x[1] ? y : x))[0] : anterior + 1;
      return anterior < total ? anterior : null;
    });
  }

  /** Uma das duas é uma imagem, e o texto dela foi reconhecido. */
  #escaneada(p: number, q: number) {
    return !!this.antigo.folhas[p]!.separada.reconhecida || !!this.novo.folhas[q]!.separada.reconhecida;
  }

  /** Quanto as palavras de uma página andaram na outra, quando andaram todas o mesmo tanto. */
  #mesmoLugar(p: number, q: number): Onde | null {
    const { a, b } = this.c;
    const [daA, daB] = [this.#daA[p]!, this.#daB[q]!];
    if (!daA.length && !daB.length) return { dx: 0, dy: 0, deUmPrograma: false };
    const andou = daB.flatMap((j) => {
      const i = this.rap[j]!;
      return i < 0 || a[i]!.pagina !== p ? [] : [{ dx: a[i]!.caixas[0]!.x1 - b[j]!.caixas[0]!.x1, dy: a[i]!.caixas[0]!.y1 - b[j]!.caixas[0]!.y1, letra: mesmaLetra(a[i]!.caixas[0]!, b[j]!.caixas[0]!) }];
    });
    if (!andou.length) return null;
    const meio = (vs: number[]) => vs.sort((x, y) => x - y)[Math.floor(vs.length / 2)]!;
    const [dx, dy] = [meio(andou.map((o) => o.dx)), meio(andou.map((o) => o.dy))];
    const juntas = andou.filter((o) => o.letra && Math.abs(o.dx - dx) < JUNTAS && Math.abs(o.dy - dy) < JUNTAS).length;
    // Outro programa arredonda cada medida: as palavras ficam quase no mesmo ponto, e não no mesmo.
    const exatas = andou.filter((o) => Math.abs(o.dx - dx) < EXATO && Math.abs(o.dy - dy) < EXATO).length;
    // O mesmo papel, passado duas vezes no escaner, nunca cai nos mesmos pontos: uma folha por cima da outra só daria grãos e beiradas.
    // Só se é a mesma imagem, mexida por cima ou salva de novo, é que o que não é igual quer dizer alguma coisa.
    if (exatas < andou.length * MESMA_IMAGEM && this.#escaneada(p, q)) return null;
    return juntas < Math.max(daA.length, daB.length) * 0.8 ? null : { dx, dy, deUmPrograma: exatas > andou.length * 0.9 };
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
  #pagina(A: Pagina, B: Pagina, p: number, q: number, onde: Onde, diferentes: Set<number>): number[] {
    const { a, b } = this.c;
    const { dx, dy } = onde;
    this.#asMesmas(A, B, p, q, onde);
    const regra = new Uint8Array(B.foto.pontos.length);
    /** O que já se sabe que mudou, nas medidas do novo. */
    const mudaram: Caixa[] = [];
    /** Em volta do que está riscado, ou coberto, há um risco, ou uma caixa: isso já se disse. */
    const ditas: Caixa[] = [];
    const noLugar: number[] = [];
    const resto: number[] = [];
    const daA = (i: number) => a[i]!.caixas.filter((k) => k.pagina === p).map((k) => andar(k, -dx, -dy));
    // Quando tudo cai no mesmo ponto, a palavra que andou um décimo já sai com outro cinza.
    const perto = onde.deUmPrograma ? EXATO : JUNTAS;
    for (const j of this.#daB[q]!) {
      if (this.#mesmas.b.has(j)) continue;
      const i = this.#par(j);
      const [ca, cb] = [a[i]?.caixas[0], b[j]!.caixas[0]!];
      const ficou = !!ca && a[i]!.pagina === p && Math.abs(ca.x1 - dx - cb.x1) < perto && Math.abs(ca.y1 - dy - cb.y1) < perto && mesmaLetra(ca, cb);
      const coberta = ficou && b[j]!.letras && !b[j]!.torta && !A.folha.separada.reconhecida && this.#coberta(i, A.seVe(ca), B.seVe(cb));
      if (ficou && !coberta && !this.ditas.has(i)) {
        noLugar.push(j);
        continue;
      }
      if (i >= 0 && !coberta) resto.push(j);
      if (coberta || (i >= 0 && this.ditas.has(i))) ditas.push(...b[j]!.caixas);
      if (i < 0 && eSinal(b[j]!)) continue; // Pode estar nos dois, num como letra e no outro como desenho: olha-se.
      if (!b[j]!.torta) mudaram.push(...b[j]!.caixas, ...(i >= 0 ? daA(i) : []));
    }
    /** Um pedaço de texto que não é palavra nenhuma das que se compararam: as da página dele, que o do outro pode cair em cima de um parágrafo desta. */
    const foraDasPalavras = (t: Texto, de: Pagina, x: number, y: number): Caixa[] => {
      const c = { x1: t.xs[0]!, x2: t.xs.at(-1)!, y1: t.base - t.tamanho * 0.95, y2: t.base + t.tamanho * 0.3 };
      const [ps, das, n] = de === B ? [b, this.#daB[q]!, q] : [a, this.#daA[p]!, p];
      return das.some((i) => ps[i]!.caixas.some((k) => k.pagina === n && longe(k, c) === 0 && mesmaLinha(k, c))) ? [] : [andar(c, -x, -y)];
    };
    for (const i of this.#daA[p]!) if (!a[i]!.torta && !(this.#parDaA(i) < 0 && eSinal(a[i]!)) && !this.#mesmas.a.has(i) && (this.#parDaA(i) < 0 || b[this.#parDaA(i)]!.pagina !== q)) mudaram.push(...daA(i));
    // O campo em que se escreveu outra coisa pode ter sido desenhado de novo inteiro.
    const campos = [...(B.folha.campos ?? []), ...(A.folha.campos ?? []).map((k) => andar(k, -dx, -dy))];
    mudaram.push(...campos.filter((k) => mudaram.some((m) => longe(k, m) === 0)));
    const tortos: [Texto, number, number][] = [];
    // O que está no alto e no pé das páginas não é das palavras do texto: o que mudou ali se diz de outro jeito.
    for (const [de, em, x, y] of [[B, A, 0, 0], [A, B, dx, dy]] as const) for (const t of de.textos) {
      const s = de === B ? 1 : -1;
      if (em.temIgual(t, s * dx, s * dy)) continue;
      if (t.torto) tortos.push([t, x, y]);
      else mudaram.push(...foraDasPalavras(t, de, x, y));
    }
    if (mudaram.length) this.#comBuracos.add(q);
    for (const j of [...noLugar, ...this.#daB[q]!.filter((o) => this.#mesmas.b.has(o))]) if (b[j]!.letras) for (const k of b[j]!.caixas) if (k.pagina === q) encher(regra, B.foto, k, deLetra(tamanhoDe(k)));
    for (const k of mudaram) encher(regra, B.foto, comFolga(k), 1);
    for (const [t, x, y] of tortos) pintar(regra, B.foto, t, 1, -x, -y);
    const figuras = [...A.figuras.map((k) => andar(k, -dx, -dy)), ...B.figuras];
    // Dois PDFs do mesmo programa caem nos mesmos pontos: aí, o que não cai é outra coisa, por pequeno que seja.
    const [sx, sy] = [dx, dy].map((v) => Math.round(v * B.foto.densidade)) as [number, number];
    const comLetras = noLugar.filter((j) => b[j]!.letras && !b[j]!.torta);
    const exatas = comLetras.filter((j) => diferenca(A.foto, B.foto, sx, sy, b[j]!.caixas[0]!) < 0.1).length;
    // As letras caem sempre em pontos inteiros, e os desenhos não: andando um tanto quebrado, eles saem com outro cinza.
    const inteiro = emPontosInteiros(B.foto.densidade, dx, dy);
    const deUmPrograma = onde.deUmPrograma && inteiro && exatas > 3 && exatas > comLetras.length * 0.8;
    if (!deUmPrograma) for (const j of comLetras) if (outraCor(A.foto, B.foto, a[this.rap[j]!]!.caixas[0]!, b[j]!.caixas[0]!)) diferentes.add(j);
    const todas = (deUmPrograma ? faltasExatas(A.foto, B.foto, regra, sx, sy) : faltas(A.preparada, B.preparada, regra, dx, dy, undefined, 1, this.#letrasAndaram(q))).filter((r) => !ditas.some((k) => longe(k, r) < 3));
    // Numa página que é só uma imagem, a outra foto do mesmo papel difere em tudo: que ela não se leu já está dito.
    const deImagem = !!A.folha.fora || !!B.folha.fora;
    const soltas: Caixa[] = [];
    let semPalavras: Uint8Array | null = null;
    /** Com outra letra, as linhas juntas viram um pedaço só, mais alto que uma letra. Se fora das palavras não falta nada, são elas. */
    const saoElas = (r: Caixa): boolean => {
      if (!semPalavras) {
        semPalavras = Uint8Array.from(regra);
        for (const j of comLetras) for (const k of b[j]!.caixas) if (k.pagina === q) encher(semPalavras, B.foto, comFolga(k), 1);
      }
      if (faltas(A.preparada, B.preparada, semPalavras, dx, dy, r).length) return false;
      const outras = comLetras.filter((j) => b[j]!.caixas.some((k) => k.pagina === q && longe(k, r) === 0) && outroDesenho(A.foto, B.foto, a[this.rap[j]!]!.caixas[0]!, b[j]!.caixas[0]!));
      for (const j of outras) diferentes.add(j);
      return outras.length > 0;
    };
    for (const r of todas) {
      const nela = (k: NaPagina) => (k.pagina === q && mesmaLinha(k, r) ? Math.max(0, Math.min(k.x2, r.x2) - Math.max(k.x1, r.x1)) : 0);
      const letras = comLetras.map((j) => ({ j, quanto: Math.max(...b[j]!.caixas.map(nela)) }));
      const mais = Math.max(0, ...letras.map((o) => o.quanto));
      // O quadrado que se olha é maior que uma letra, e pega a beirada da palavra ao lado.
      if (mais && r.y2 - r.y1 < SINAL) for (const { j, quanto } of letras) quanto > mais * 0.7 && diferentes.add(j);
      else if (!deUmPrograma && r.y2 - r.y1 >= SINAL && saoElas(r)) continue;
      // Numa figura que está nas duas, isto pode ser pouco para ela mudar, e não é pouco para se calar.
      else if (deImagem || deUmPrograma || !figuras.some((k) => longe(k, r) < 1)) soltas.push(r);
    }
    resto.push(...diferentes);
    const naPagina = (r: Caixa) => ({ a: { ...andar(r, dx, dy), pagina: p }, b: { ...r, pagina: q } });
    const quietas = new Set(noLugar);
    /** Uma palavra da mesma linha, num dos dois, casou com uma que não está aqui. */
    const aLinhaAndou = (r: Caixa) =>
      ([[this.#daB[q]!.filter((j) => this.#par(j) >= 0), (j: number) => b[j]!.caixas[0]!, (j: number) => j], [this.#daA[p]!.filter((i) => this.#parDaA(i) >= 0), (i: number) => andar(a[i]!.caixas[0]!, -dx, -dy), (i: number) => this.#parDaA(i)]] as const).some(([das, onde, doNovo]) => das.some((i) => mesmaLinha(onde(i), r) && !quietas.has(doNovo(i))));
    if (todas.length) this.#diferem.add(q);
    if (deImagem && soltas.length > 6) return resto;
    if (soltas.length > MUITAS) this.#regioes.push({ ...naPagina(soltas.reduce(cobrir)), certa: false, andou: soltas.some(aLinhaAndou) });
    else for (const r of soltas) {
      // Uma caixinha que desceu um tanto quebrado sai com outros cinzas em cada risco, como as figuras.
      const quase = !inteiro && pequena(r) && parecenca(B.foto, r, A.foto, dx, dy) > QUASE;
      if (quase && !faltas(A.preparada, B.preparada, regra, dx, dy, r, 2).length) continue;
      this.#regioes.push({ ...naPagina(r), certa: pequena(r) && !quase && !this.#escaneada(p, q), andou: aLinhaAndou(r) });
    }
    return resto;
  }

  /** As figuras de uma página do novo, e as do antigo que estariam nela: cada uma no lugar que as palavras em volta dizem. */
  async #olharFiguras(p: number, q: number) {
    const [A, B] = [await this.#abrirA(p), await this.#abrirB(q)];
    if (!B || B.folha.fora || B.folha.separada.reconhecida) return;
    if (A?.folha.fora || A?.folha.separada.reconhecida) return;
    for (const caixa of B.figuras) {
      let noLugar: Caixa | null = null;
      // Dois quadrinhos de marcar, um embaixo do outro, podem dar duas figuras no mesmo lugar: cada uma com a sua.
      const repetida = B.figuras.slice(0, B.figuras.indexOf(caixa)).filter((o) => noLugarDe(o, caixa)).length;
      // Junto das palavras em volta dela ou, se é o emblema do alto das páginas, no mesmo ponto da folha.
      for (const onde of [this.#ondeEsta(q, caixa), { p, dx: 0, dy: 0 }]) {
        const outra = onde && (await this.#abrirA(onde.p));
        if (!onde || !outra || outra.folha.fora || outra.folha.separada.reconhecida) continue;
        const { dx, dy } = onde;
        const { regra: aprincipio, daqui, dela: deLa } = this.#regraDaFigura(B, caixa, q, onde);
        let regra = aprincipio;
        const ver = (folga?: number) => faltas(outra.preparada, B.preparada, regra, dx, dy, caixa, folga);
        let nela = ver();
        // Coberta pelo que se tapou, nada dela se viu.
        if (deLa.length && escondida(B, caixa, nas(B, daqui), nas(B, deLa))) continue;
        // As palavras dentro dela têm outra letra, que não veio num dos dois PDFs: vê-se o resto.
        if (nela.length && outra.temReserva(andar(caixa, dx, dy)) !== B.temReserva(caixa)) {
          regra = regra.slice();
          for (const t of B.textos) if (longe(doTexto(t), caixa) === 0) pintar(regra, B.foto, t, 1);
          nela = ver();
          this.#soPalavras.novo.add(q);
        }
        const delas = outra.figuras.filter((k) => noLugarDe(andar(k, -dx, -dy), caixa));
        const dela = delas[repetida] ?? delas[0];
        if (dela && !this.#figurasVistas.has(dela)) noLugar ??= dela;
        // Uma imagem que caiu noutro ponto da foto sai com outros cinzas em cada risco. Se não é isso, figuras.ts vê a imagem de perto.
        if (nela.length && !emPontosInteiros(B.foto.densidade, dx, dy)) {
          nela = ver(dela ? 3 : 2);
          if (!nela.length && dela && !mesmaImagem(outra.folha, dela, B.folha, caixa)) continue;
        }
        // O que só o novo tem como figura, e no antigo está solto na página: diz-se o pedaço que mudou, e não que entrou uma figura. Mas isso
        // só se o resto dela está lá: um selo posto no meio do texto é uma figura que entrou.
        if (nela.length && !dela && emPontosInteiros(B.foto.densidade, dx, dy) && poucas(nela, caixa) && parecenca(B.foto, caixa, outra.foto, dx, dy) > SOLTA) {
          this.#figurasVistas.add(caixa);
          for (const r of nela) this.#regioes.push({ a: { ...andar(r, dx, dy), pagina: onde.p }, b: { ...r, pagina: q }, certa: true });
          break;
        }
        // Diferente em toda parte: é outra figura, ou a mesma foto salva de novo. Isso não se vê daqui.
        if (nela.length && (!dela || !(nela.length <= 6 && cobrem(nela, caixa)))) continue;
        this.#figurasVistas.add(caixa);
        if (dela) this.#figurasVistas.add(dela);
        if (dela && !nela.length) this.#mesmasFiguras.push([{ ...dela, pagina: onde.p }, { ...caixa, pagina: q }]);
        if (nela.length) this.#figuras.push({ a: { ...dela!, pagina: onde.p }, b: { ...caixa, pagina: q } });
        break;
      }
      if (noLugar && !this.#figurasVistas.has(caixa)) this.#noMesmoLugar.push([noLugar, caixa]);
    }
  }

  /** As que só o antigo tem como figura, e que no novo se veem iguais: um campo de formulário que virou desenho, por exemplo. */
  async #olharAsDoAntigo(p: number) {
    const { a, b } = this.c;
    const A = await this.#abrirA(p);
    if (!A || A.folha.fora || A.folha.separada.reconhecida) return;
    for (const k of A.figuras) {
      if (this.#figurasVistas.has(k) || this.#noMesmoLugar.some(([x]) => x === k)) continue;
      let [perto, quanto] = [-1, 200];
      for (const i of this.#daA[p]!) {
        const c = a[i]!.caixas[0]!;
        const d = this.#parDaA(i) < 0 || c.pagina !== p || !a[i]!.letras ? Infinity : longe(c, k);
        if (d < quanto) [perto, quanto] = [i, d];
      }
      if (perto < 0) continue;
      const [m, n] = [a[perto]!.caixas[0]!, b[this.#parDaA(perto)]!.caixas[0]!];
      const B = await this.#abrirB(n.pagina);
      const [dx, dy] = [m.x1 - n.x1, m.y1 - n.y1];
      const folga = B && emPontosInteiros(B.foto.densidade, dx, dy) ? 1 : 2;
      if (!B) continue;
      const { regra, daqui, dela } = this.#regraDaFigura(B, andar(k, -dx, -dy), n.pagina, { p, dx, dy });
      const emA = (cs: readonly Caixa[]) => nas(A, cs.map((c) => andar(c, dx, dy)));
      if (!(daqui.length && escondida(A, k, emA(dela), emA(daqui))) && !faltas(A.preparada, B.preparada, regra, dx, dy, andar(k, -dx, -dy), folga).length) this.#figurasVistas.add(k);
    }
  }

  /**
   * O que numa figura não é dela: a perna de um "p", da linha que mudou logo acima, no novo ou no mesmo lugar do antigo; e a palavra que
   * andou um pouco dentro dela, que se confere à parte. Nas medidas do novo, com as letras que não mudaram.
   */
  #regraDaFigura(B: Pagina, caixa: Caixa, q: number, { p, dx, dy }: { p: number; dx: number; dy: number }): { regra: Uint8Array; daqui: Caixa[]; dela: Caixa[] } {
    const { a, b } = this.c;
    const mudou = (i: number, j: number) => {
      const [k, m] = [a[i]?.caixas[0], b[j]?.caixas[0]];
      if (!k || !m) return true;
      // A que está muito longe não andou dentro da figura: é a figura que tomou o lugar dela.
      const andou = k.pagina === p && m.pagina === q ? Math.max(Math.abs(k.x1 - m.x1 - dx), Math.abs(k.y1 - m.y1 - dy)) : Infinity;
      return andou > JUNTAS && andou <= NO_FIM_DA_LINHA;
    };
    const junto = (c: Caixa) => longe(c, caixa) < 3;
    const daqui = this.#daB[q]!.flatMap((j) => (!eSinal(b[j]!) && mudou(this.#par(j), j) ? b[j]!.caixas.filter((c) => c.pagina === q) : [])).filter(junto);
    const dela = this.#daA[p]!.flatMap((i) => (!eSinal(a[i]!) && mudou(i, this.#parDaA(i)) ? a[i]!.caixas.filter((c) => c.pagina === p).map((c) => andar(c, -dx, -dy)) : [])).filter(junto);
    if (!daqui.length && !dela.length) return { regra: B.regraDasLetras, daqui, dela };
    const regra = B.regraDasLetras.slice();
    for (const c of [...daqui, ...dela]) encher(regra, B.foto, comFolga(c), 1);
    return { regra, daqui, dela };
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
    // A letra é do PDF inteiro: numa página com pouco texto ela só não se notou tanto.
    if (this.#irma.size >= this.#daB.filter((d) => d.length).length / 2) for (const i of [...this.#outras]) {
      const { pagina } = this.c.b[this.c.par[i]!]!;
      this.#outras.delete(i);
      this.#soPalavras.novo.add(pagina);
    }
    // Numa linha que mudou de cor, o "e" e a vírgula são pequenos demais para se saber: vão com as palavras dos dois lados.
    for (const i of [...this.#outras]) for (const n of [2, 3, 4]) {
      if (!this.#outras.has(i + n) || this.c.par[i + n] !== this.c.par[i]! + n || !mesmaLinha(this.c.a[i]!.caixas[0]!, this.c.a[i + n]!.caixas[0]!)) continue;
      for (let k = 1; k < n; k++) this.#outras.add(i + k);
    }
    const achados: Achado[] = [
      ...juntar(this.c, (_p, _q, i) => this.#cobertas.get(i) ?? null, (de, em) => ({ ...de, tipo: "coberto", em: em as Qual })),
      ...juntar(this.c, (_p, _q, i) => (this.#outras.has(i) ? "" : null), (de) => ({ ...de, tipo: "aparencia", duvida: "desenho" })),
      ...this.#figuras.map(({ a, b }): Achado => ({ ...this.#em(a.pagina, b.pagina, b), tipo: "figura", caixas: [[a], [b]] })),
    ];
    const daLinha = new Map<string, Achado>();
    for (const { a, b, certa } of this.#regioes) {
      if (this.#figuras.some((f) => (a?.pagina === f.a.pagina && longe(a, f.a) === 0) || (b?.pagina === f.b.pagina && longe(b, f.b) === 0))) continue;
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
    const soPalavras = { antigo: new Set([...this.#soPalavras.antigo].filter((p) => !this.#soPalavras.novo.has(this.#principal.antigo[p] ?? -1))), novo: this.#soPalavras.novo };
    // Onde só as palavras se compararam, as páginas não se viram iguais.
    for (const q of soPalavras.novo) {
      this.#iguais.novo.delete(q);
      this.#iguais.antigo.delete(this.#principal.novo[q] ?? -1);
    }
    return { achados, iguais: this.#iguais, inteiras: this.#inteiras, emParte: this.#emParte, figuras: this.#figurasVistas, mesmasFiguras: this.#mesmasFiguras, porPedacos: this.#porPedacos, noMesmoLugar: this.#noMesmoLugar, mesmas: this.#mesmas, parecidas: this.#parecidas, identicas: this.#identicas, paradas: this.#paradas, mesmoDesenho: (x, y) => this.#mesmoDesenho(x, y), soPalavras };
  }

  #mesmoDesenho(antigos: readonly NaPagina[], novos: readonly NaPagina[]): boolean {
    const olhada = (qual: Qual, ks: readonly NaPagina[]) => ks.every((k) => this.#procuradas[qual].has(k.pagina) || this.#inteiras[qual].has(k.pagina));
    const encosta = (o: NaPagina | null, ks: readonly NaPagina[]) => !!o && ks.some((k) => k.pagina === o.pagina && longe(k, o) < 2);
    return olhada("antigo", antigos) && olhada("novo", novos) && !this.#regioes.some((r) => encosta(r.a, antigos) || encosta(r.b, novos));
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

/** Uma palavra inteira, com o acento do alto e a perna que passa da caixa. */
function comFolga(c: Caixa): Caixa {
  const t = tamanhoDe(c);
  return { x1: c.x1 - t * 0.12 - 1, x2: c.x2 + t * 0.12 + 1, y1: c.y1 - t * 0.2 - 1, y2: c.y2 + t * 0.12 + 1 };
}

/** A mesma imagem, ponto por ponto. */
function mesmaImagem(a: Folha, ca: Caixa, b: Folha, cb: Caixa): boolean {
  const [x, y] = [a.figuras?.find((f) => f.caixa === ca)?.imagem.dados, b.figuras?.find((f) => f.caixa === cb)?.imagem.dados];
  return !!x?.length && x.length === y?.length && x.every((v, i) => v === y[i]);
}

interface Onde {
  dx: number;
  dy: number;
  /** Os dois PDFs saíram do mesmo programa: o que não mudou cai nos mesmos pontos. */
  deUmPrograma: boolean;
}

function porPagina(ps: readonly Palavra[], paginas: number): number[][] {
  const saida = Array.from({ length: paginas }, (): number[] => []);
  ps.forEach((p, i) => saida[p.pagina]!.push(i));
  return saida;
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
