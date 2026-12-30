// DAS DIFERENÇAS ÀS MUDANÇAS: o que se lê num painel. Palavras vizinhas viram um trecho só, um número se mostra inteiro
// ("1.500,00", e não "500"), o parágrafo que mudou de lugar é uma mudança e não duas, e a numeração que andou é uma só.
//
// A REGRA QUE NÃO SE QUEBRA: nada some daqui em silêncio. O que não casou acaba em `mudancas`, em `conferir` ou dentro de uma
// página que ficou de fora. As únicas diferenças que não aparecem são as que não são: o hífen de uma palavra partida no fim da
// linha, a letra espaçada de um título, e o cabeçalho que num dos dois se leu como texto.
import { casar } from "./casar.ts";
import { FORA, type Documento } from "./documento.ts";
import { conferirNumeracao } from "./numeracao.ts";
import { DE_PAGINA, emendarPartidas, vocabularioDe, type NaPagina, type Palavra } from "./palavras.ts";
import type { Quadro } from "../contratos/pdf.ts";
import type { Figura, FiguraMudada } from "./figuras.ts";
import type { DeFora, Lado, Marca, Mudanca, Qual, Resultado, TipoDaMudanca } from "./tipos.ts";

/** De onde até onde, nos dois. Vazio num deles quando só entrou ou só saiu. */
interface Trecho {
  tipo?: TipoDaMudanca;
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** Menos que isto de um trecho igual em outro lugar pode ser acaso. */
const PALAVRAS_PARA_MUDAR_DE_LUGAR = 8;
/** Um parágrafo inteiro, igual e único, com menos palavras já basta. */
const PARAGRAFO_PARA_MUDAR_DE_LUGAR = 3;
/** Quanto de um tem de estar no outro para valer a pena marcar. */
const EM_COMUM = 0.12;

const letras = (ps: readonly Palavra[], de: number, ate: number) => {
  let n = 0;
  for (let i = de; i < ate; i++) if (ps[i]!.letras) n++;
  return n;
};

/** `figuras`: as que mudaram, já comparadas. Nulo quando não deu para compará-las. */
export function compararDocumentos(antigo: Documento, novo: Documento, figuras: readonly FiguraMudada[] | null = null): Resultado {
  const [a, b] = emendados(antigo, novo);
  const fora = deFora(antigo, novo);
  const vazio: Resultado = { mudancas: [], conferir: [], fora, nadaEmComum: false, comFiguras: !!figuras, comAnotacoes: [antigo, novo].some((d) => d.folhas.some((f) => f.anotada)), pares: [] };

  // ---- Quem é quem ----
  const numeros = new Map<string, number>();
  const emNumeros = (ps: readonly Palavra[]) => Int32Array.from(ps, (p) => numeros.get(p.chave) ?? (numeros.set(p.chave, numeros.size + 1), numeros.size));
  const [ka, kb] = [emNumeros(a.palavras), emNumeros(b.palavras)];
  const par = new Int32Array(ka.length).fill(-1);
  a.correntes.forEach(([a0, a1], c) => {
    const [b0, b1] = b.correntes[c]!;
    const p = casar(ka.subarray(a0, a1), kb.subarray(b0, b1));
    for (let i = 0; i < p.length; i++) if (p[i]! >= 0) par[a0 + i] = b0 + p[i]!;
  });
  if (nadaEmComum(a, b, par)) return { ...vazio, nadaEmComum: true };

  const e = new Encontro(a, b, ka, kb, par);
  e.margensNoTexto();
  e.deslizar();
  const mudaram = e.mudaramDeLugar();
  const numeracao = e.numerar();
  const trechos = [...e.trechos(), ...mudaram];

  // ---- O que cada um é ----
  const mudancas: Mudanca[] = [];
  const conferir: Mudanca[] = [];
  const ordem = new Map<Mudanca, number>();
  const guardar = (t: Trecho, onde: Mudanca[], tipo: TipoDaMudanca) => {
    const m: Mudanca = { tipo, antigo: lado(antigo, a.palavras, t.a0, t.a1), novo: lado(novo, b.palavras, t.b0, t.b1) };
    ordem.set(m, e.posicao(t));
    onde.push(m);
  };
  for (const t of trechos) {
    if (e.naPaginaDeFora(t)) {
      // O que está ao lado da página de fora, e não casou, não se cala: não se sabe no que virou.
      for (const s of e.aoLadoDaDeFora(t)) guardar(s, conferir, s.a0 === s.a1 ? "entrou" : "saiu");
      continue;
    }
    if (!t.tipo && e.eOMesmo(t)) continue;
    const tipo = t.tipo ?? (t.a0 === t.a1 ? "entrou" : t.b0 === t.b1 ? "saiu" : "trocou");
    guardar(t, e.podeSerDaLeitura(t) ? conferir : mudancas, tipo);
  }
  for (const [i, j] of numeracao) guardar({ a0: i, a1: i + 1, b0: j, b1: j + 1 }, mudancas, "numeracao");
  for (const { antiga, nova, duvida } of figuras ?? []) {
    const m: Mudanca = { tipo: "figura", antigo: antiga ? ladoDaFigura(antigo, antiga) : e.ladoSem("antigo", nova!), novo: nova ? ladoDaFigura(novo, nova) : e.ladoSem("novo", antiga!) };
    ordem.set(m, nova ? e.depoisDa("novo", nova) : (e.parDe("antigo", e.depoisDa("antigo", antiga!)) ?? 0));
    (duvida ? conferir : mudancas).push(m);
  }
  const emOrdem = (ms: Mudanca[]) => ms.sort((x, y) => ordem.get(x)! - ordem.get(y)!);
  return { ...vazio, mudancas: emOrdem(mudancas), conferir: emOrdem(conferir), pares: e.pares() };
}

interface Emendado {
  doc: Documento;
  palavras: Palavra[];
  correntes: [number, number][];
}

/** As palavras partidas no fim da linha, decididas com o que os dois usam. */
function emendados(antigo: Documento, novo: Documento): [Emendado, Emendado] {
  const [va, vb] = [vocabularioDe(antigo.palavras), vocabularioDe(novo.palavras)];
  const emendar = (doc: Documento, daqui: typeof va, dela: typeof va): Emendado => {
    const partes = doc.correntes.map(([de, ate]) => emendarPartidas(doc.palavras.slice(de, ate), daqui, dela));
    let de = 0;
    return { doc, palavras: partes.flat(), correntes: partes.map((p) => [de, (de += p.length)]) };
  };
  return [emendar(antigo, va, vb), emendar(novo, vb, va)];
}

function deFora(antigo: Documento, novo: Documento): DeFora[] {
  return (
    [
      ["antigo", antigo],
      ["novo", novo],
    ] as const
  ).flatMap(([qual, d]) => d.folhas.flatMap((f, i): DeFora[] => (f.fora ? [{ qual, pagina: f.lida.numero, motivo: f.fora }] : d.letras.includes(i) ? [{ qual, pagina: f.lida.numero, motivo: "letras" }] : [])));
}

/** Contam só os trechos de três ou mais palavras seguidas: "de", "a" e a vírgula qualquer par de textos tem. */
function nadaEmComum(a: Emendado, b: Emendado, par: Int32Array): boolean {
  const total = Math.min(letras(a.palavras, 0, a.palavras.length), letras(b.palavras, 0, b.palavras.length));
  if (total < 12) return false;
  let comuns = 0;
  for (let i = 0; i < par.length; ) {
    let j = i;
    let n = 0;
    while (j < par.length && par[j]! >= 0 && (j === i || par[j] === par[j - 1]! + 1)) n += a.palavras[j++]!.letras ? 1 : 0;
    if (n >= 3) comuns += n;
    i = Math.max(j, i + 1);
  }
  return comuns < total * EM_COMUM;
}

/** O encontro dos dois textos: que palavra é qual, e o que se tira disso. */
class Encontro {
  /** A volta de `par`: para cada palavra do novo, a do antigo. */
  readonly rap: Int32Array;
  readonly a: Palavra[];
  readonly b: Palavra[];
  /** As que mudaram de lugar não são vizinhas de nada. */
  readonly movA: Uint8Array;
  readonly movB: Uint8Array;

  constructor(
    readonly da: Emendado,
    readonly db: Emendado,
    readonly ka: Int32Array,
    readonly kb: Int32Array,
    readonly par: Int32Array,
  ) {
    this.a = da.palavras;
    this.b = db.palavras;
    this.rap = new Int32Array(kb.length).fill(-1);
    par.forEach((j, i) => j >= 0 && (this.rap[j] = i));
    this.movA = new Uint8Array(ka.length);
    this.movB = new Uint8Array(kb.length);
  }

  #casa(i: number, j: number) {
    this.par[i] = j;
    this.rap[j] = i;
  }
  #descasa(i: number, j: number) {
    this.par[i] = -1;
    this.rap[j] = -1;
  }

  /**
   * O mesmo cabeçalho pode ter saído do texto num PDF e ficado nele no outro, que tem uma página só. Se está inteiro no alto ou
   * no pé de uma folha do outro, é ele.
   */
  margensNoTexto() {
    const tentar = (de: Emendado, para: Emendado, livreDe: (i: number) => boolean, livrePara: (j: number) => boolean, marcar: (i: number, j: number) => void) => {
      const [m0, m1] = de.correntes[0]!;
      const [t0, t1] = para.correntes[1]!;
      for (let i = m0; i < m1; ) {
        let fim = i + 1;
        while (fim < m1 && !de.palavras[fim]!.abre) fim++;
        if (livreDe(i)) {
          const minhas = de.palavras.slice(i, fim);
          for (let j = t0; j + minhas.length <= t1; j++) {
            const p = para.palavras[j]!;
            if (!p.abre || !livrePara(j)) continue;
            const folha = para.doc.folhas[p.pagina]!.separada;
            const y = p.caixas[0]!.y1 / folha.altura;
            if (y > 0.14 && y < 0.84) continue;
            const igual = minhas.every((o, k) => {
              const q = para.palavras[j + k]!;
              return livrePara(j + k) && (o.chave === q.chave || (o.chave === "\u0001página" && /^\d+$/.test(q.chave)));
            });
            if (igual) minhas.forEach((_, k) => marcar(i + k, j + k));
          }
        }
        i = fim;
      }
    };
    tentar(this.da, this.db, (i) => this.par[i]! < 0, (j) => this.rap[j]! < 0, (i, j) => {
      this.par[i] = this.par[i]! < 0 ? j : this.par[i]!;
      this.rap[j] = i;
      this.movA[i] = this.movB[j] = 1;
    });
    tentar(this.db, this.da, (j) => this.rap[j]! < 0, (i) => this.par[i]! < 0, (j, i) => {
      this.rap[j] = this.rap[j]! < 0 ? i : this.rap[j]!;
      this.par[i] = j;
      this.movA[i] = this.movB[j] = 1;
    });
  }

  /**
   * "…o prazo. [Nova frase. O prazo] …" ou "…[o prazo. Nova frase.] O prazo…": a conta não vê diferença, e quem lê vê. O trecho
   * desliza até começar onde começa um parágrafo, ou uma frase.
   */
  deslizar() {
    const nota = (ps: Palavra[], de: number, ate: number) => {
      const comeca = (i: number) => (ps[i] === undefined || ps[i]!.abre ? 3 : /^[.;:!?]$/.test(ps[i - 1]?.chave ?? ".") ? 2 : ps[i]!.colada ? -1 : 0);
      return comeca(de) * 2 + comeca(ate);
    };
    const um = (ps: Palavra[], k: Int32Array, meu: Int32Array, casar: (i: number, j: number) => void, descasar: (i: number, j: number) => void, mov: Uint8Array) => {
      for (let i = 0; i < ps.length; i++) {
        if (meu[i]! >= 0 || mov[i]) continue;
        let fim = i;
        while (fim < ps.length && meu[fim]! < 0 && !mov[fim] && (fim === i || !this.#muda(ps, fim))) fim++;
        // Só o que está sozinho deste lado: do outro, os dois vizinhos são seguidos.
        const [e, d] = [i > 0 && !mov[i - 1] ? meu[i - 1]! : -1, fim < ps.length && !mov[fim] ? meu[fim]! : -1];
        const sozinho = (e < 0 || d < 0 || d === e + 1) && (e >= 0 || d >= 0);
        if (sozinho) {
          let [melhor, quanto] = [0, nota(ps, i, fim)];
          for (let n = 1; i - n >= 0 && meu[i - n]! >= 0 && !mov[i - n] && k[i - n] === k[fim - n] && (n === 1 || meu[i - n] === meu[i - n + 1]! - 1); n++) {
            const q = nota(ps, i - n, fim - n);
            if (q > quanto) [melhor, quanto] = [-n, q];
          }
          for (let n = 1; fim + n <= ps.length && meu[fim + n - 1]! >= 0 && !mov[fim + n - 1] && k[i + n - 1] === k[fim + n - 1] && (n === 1 || meu[fim + n - 1] === meu[fim + n - 2]! + 1); n++) {
            const q = nota(ps, i + n, fim + n);
            if (q > quanto) [melhor, quanto] = [n, q];
          }
          for (let n = 0; n < -melhor; n++) {
            const j = meu[i - 1 - n]!;
            descasar(i - 1 - n, j);
            casar(fim - 1 - n, j);
          }
          for (let n = 0; n < melhor; n++) {
            const j = meu[fim + n]!;
            descasar(fim + n, j);
            casar(i + n, j);
          }
          fim += Math.max(0, melhor);
        }
        i = fim;
      }
    };
    um(this.b, this.kb, this.rap, (j, i) => this.#casa(i, j), (j, i) => this.#descasa(i, j), this.movB);
    um(this.a, this.ka, this.par, (i, j) => this.#casa(i, j), (i, j) => this.#descasa(i, j), this.movA);
  }

  /** Aqui começa outra corrente. */
  #muda(ps: Palavra[], i: number) {
    return (ps === this.a ? this.da : this.db).correntes.some(([de]) => de === i);
  }

  /** O que saiu de um lugar e está, igual e uma vez só, em outro. */
  mudaramDeLugar(): Trecho[] {
    const K = 4;
    const chave = (k: Int32Array, i: number) => `${k[i]} ${k[i + 1]} ${k[i + 2]} ${k[i + 3]}`;
    const livreA = (i: number) => i < this.a.length && this.par[i]! < 0 && !this.movA[i];
    const livreB = (j: number) => j < this.b.length && this.rap[j]! < 0 && !this.movB[j];
    const onde = new Map<string, number[]>();
    for (let j = 0; j + K <= this.b.length; j++) if (livreB(j) && livreB(j + 1) && livreB(j + 2) && livreB(j + 3)) {
      const c = chave(this.kb, j);
      const l = onde.get(c);
      if (!l) onde.set(c, [j]);
      else if (l.length < 40) l.push(j);
    }
    const saida: Trecho[] = [];
    if (!onde.size) return saida;
    const achados: { t: Trecho; n: number }[] = [];
    for (let i = 0; i + K <= this.a.length; i++) {
      if (!livreA(i)) continue;
      let melhor: { t: Trecho; n: number } | null = null;
      for (const j of onde.get(chave(this.ka, i)) ?? []) {
        // Só o começo de cada trecho: o meio dele já foi contado.
        if (livreA(i - 1) && livreB(j - 1) && this.ka[i - 1] === this.kb[j - 1] && !this.#muda(this.a, i)) continue;
        let n = 0;
        while (livreA(i + n) && livreB(j + n) && this.ka[i + n] === this.kb[j + n] && (n === 0 || (!this.#muda(this.a, i + n) && !this.#muda(this.b, j + n)))) n++;
        const t = this.#aparar({ tipo: "mudou-de-lugar", a0: i, a1: i + n, b0: j, b1: j + n });
        const quantas = letras(this.a, t.a0, t.a1);
        if (!melhor || quantas > melhor.n) melhor = { t, n: quantas };
      }
      if (melhor) achados.push(melhor);
    }
    for (const { t, n } of achados.sort((x, y) => y.n - x.n)) {
      const inteiro = this.#comeca(this.a, t.a0) && this.#comeca(this.a, t.a1) && this.#comeca(this.b, t.b0) && this.#comeca(this.b, t.b1);
      if (n < (inteiro ? PARAGRAFO_PARA_MUDAR_DE_LUGAR : PALAVRAS_PARA_MUDAR_DE_LUGAR)) continue;
      let livre = true;
      for (let k = 0; k < t.a1 - t.a0 && livre; k++) livre = livreA(t.a0 + k) && livreB(t.b0 + k);
      if (!livre) continue;
      for (let k = 0; k < t.a1 - t.a0; k++) this.movA[t.a0 + k] = this.movB[t.b0 + k] = 1;
      saida.push(t);
    }
    return saida;
  }

  #comeca = (ps: Palavra[], i: number) => i >= ps.length || ps[i]!.abre;

  /** Um trecho que mudou de lugar não começa nem acaba no meio de um número, nem com o fim da frase de antes. */
  #aparar(t: Trecho): Trecho {
    let { a0, a1, b0, b1 } = t;
    const colada = (i: number, j: number) => (this.a[i]?.colada ?? false) || (this.b[j]?.colada ?? false);
    while (a0 < a1 && !this.a[a0]!.abre && (!this.a[a0]!.letras || (colada(a0, b0) && this.a[a0 - 1]?.letras))) [a0, b0] = [a0 + 1, b0 + 1];
    while (a1 > a0 && colada(a1, b1) && this.a[a1]?.letras) [a1, b1] = [a1 - 1, b1 - 1];
    return { ...t, a0, a1, b0, b1 };
  }

  /** Devolve onde a contagem começou a andar: um par para cada vez. O resto dela deixa de ser diferença. */
  numerar(): [number, number][] {
    const n = conferirNumeracao(this.a, this.b, this.par);
    for (const [i, j] of n.trocou) this.#descasa(i, j);
    // A chave de dois números que abrem parágrafo é a mesma, sejam eles quais forem.
    const igual = (i: number, j: number) => this.ka[i] === this.kb[j] && this.a[i]!.rotulo?.valor.join() === this.b[j]!.rotulo?.valor.join();
    const citam: [number, number][] = [];
    this.#cadaVao((a0, a1, b0, b1) => {
      if (a1 - a0 !== b1 - b0) return;
      for (let k = 0; k < a1 - a0; k++) if (!igual(a0 + k, b0 + k) && !n.mesma(this.a[a0 + k]!, this.b[b0 + k]!)) return;
      for (let k = 0; k < a1 - a0; k++) {
        this.#casa(a0 + k, b0 + k);
        citam.push([a0 + k, b0 + k]);
      }
    });
    // De uma vez em que andou até voltar a ser igual, é uma mudança só; as notas de rodapé contam à parte das cláusulas.
    const andou = new Set(n.andou.map(([i]) => i));
    const saida: [number, number][] = [];
    const aberta = new Set<string>();
    this.a.forEach((p, i) => {
      if (!p.rotulo || p.rotulo.papel === "cita" || this.par[i]! < 0) return;
      const familia = p.rotulo.papel === "chama" || p.rotulo.familia.startsWith("nota de rodapé") ? "notas" : p.rotulo.valor.length === 1 ? p.rotulo.familia : "";
      if (andou.has(i)) {
        if (!aberta.size || (familia === "notas") !== aberta.has("notas")) saida.push([i, this.par[i]!]);
        aberta.add(familia);
      } else if (familia) {
        if (aberta.has(familia)) aberta.clear();
      }
    });
    // Só uma frase citava, e a cláusula citada andou: já está dito acima. Se não houve quem andasse, o par nem chega aqui.
    return saida;
  }

  /** Os vãos entre duas palavras que casaram, dentro de uma corrente. */
  #cadaVao(faz: (a0: number, a1: number, b0: number, b1: number) => void) {
    this.da.correntes.forEach(([a0, a1], c) => {
      const [b0, b1] = this.db.correntes[c]!;
      let [i, j] = [a0, b0];
      while (i < a1 || j < b1) {
        // O que mudou de lugar separa: não é vizinho de ninguém.
        if (i < a1 && this.movA[i]) {
          i++;
          continue;
        }
        if (j < b1 && this.movB[j]) {
          j++;
          continue;
        }
        if (i < a1 && this.par[i]! >= 0 && this.par[i] === j) {
          i++;
          j++;
          continue;
        }
        const [de, para] = [i, j];
        while (i < a1 && this.par[i]! < 0 && !this.movA[i]) i++;
        while (j < b1 && this.rap[j]! < 0 && !this.movB[j]) j++;
        if (i === de && j === para) {
          // Um par fora de ordem não existe: `casar` não o faz. Por garantia, anda.
          i++;
          j++;
          continue;
        }
        faz(de, i, para, j);
      }
    });
  }

  /** As diferenças, já juntas com as vizinhas e crescidas até a palavra inteira. */
  trechos(): Trecho[] {
    const soltos: Trecho[] = [];
    this.#cadaVao((a0, a1, b0, b1) => soltos.push(...this.#porCasas({ a0, a1, b0, b1 })));
    const juntos: Trecho[] = [];
    for (const t of soltos) {
      const u = juntos.at(-1);
      if (u && this.#vizinhos(u, t)) [u.a1, u.b1] = [t.a1, t.b1];
      else juntos.push({ ...t });
    }
    const saida: Trecho[] = [];
    for (const t of juntos.map((o) => this.#crescer(o))) {
      const u = saida.at(-1);
      // Ao crescer, dois podem ter se encostado, ou ficado perto: "1.500,00 (mil e quinhentos".
      const encostou = u && t.a0 <= u.a1 && t.b0 <= u.b1 && (t.a0 < u.a1 || t.b0 < u.b1);
      if (u && (encostou || this.#vizinhos(u, t))) [u.a1, u.b1] = [Math.max(u.a1, t.a1), Math.max(u.b1, t.b1)];
      else saida.push(t);
    }
    return saida;
  }

  /** Várias casas de uma tabela mudadas em fila são várias mudanças. */
  #porCasas(t: Trecho): Trecho[] {
    const cortes = (ps: Palavra[], de: number, ate: number) => {
      const cs: number[] = [];
      for (let i = de; i < ate; i++) if (i === de || (ps[i]!.abre && ps[i]!.casa)) cs.push(i);
      return cs;
    };
    const [ca, cb] = [cortes(this.a, t.a0, t.a1), cortes(this.b, t.b0, t.b1)];
    if (ca.length < 2 || ca.length !== cb.length) return [t];
    return ca.map((a0, k) => ({ a0, a1: ca[k + 1] ?? t.a1, b0: cb[k]!, b1: cb[k + 1] ?? t.b1 }));
  }

  #vizinhos(u: Trecho, t: Trecho): boolean {
    const n = letras(this.a, u.a1, t.a0);
    for (let i = u.a1; i <= t.a0 && i < this.a.length; i++) if (this.movA[i] || (this.a[i]!.abre && (i > u.a1 || u.a1 === t.a0 || u.a1 > u.a0))) return false;
    for (let j = u.b1; j <= t.b0 && j < this.b.length; j++) if (this.movB[j] || (this.b[j]!.abre && (j > u.b1 || u.b1 === t.b0 || u.b1 > u.b0))) return false;
    if (t.a0 - u.a1 !== t.b0 - u.b1) return false;
    // Uma letra lida errado ao lado de uma mudança de verdade não vai junto com ela.
    if (this.podeSerDaLeitura(u) !== this.podeSerDaLeitura(t)) return false;
    const tamanho = (x: Trecho) => Math.max(letras(this.a, x.a0, x.a1), letras(this.b, x.b0, x.b1));
    return n <= 2 || (n <= 5 && n < Math.min(tamanho(u), tamanho(t)));
  }

  /** "1.[500],00" vira "[1.500,00]", e o ponto que virou ponto e vírgula leva a palavra de antes: sozinho, não se acha na página. */
  #crescer({ a0, a1, b0, b1 }: Trecho): Trecho {
    const { a, b } = this;
    const LIGA = /^[.,/:'@_%&+-] ?$/;
    const colados = (i: number, j: number) => !!(a[i]?.colada && b[j]?.colada);
    const preso = (i: number, j: number) => this.par[i] === j && !this.movA[i];
    const vazioA = () => a0 === a1;
    const vazioB = () => b0 === b1;
    const junto = (ps: Palavra[], i: number, vazio: boolean) => !vazio && !!ps[i]?.colada;
    // Para a esquerda.
    while (a0 > 0 && b0 > 0 && preso(a0 - 1, b0 - 1) && (junto(a, a0, vazioA()) || junto(b, b0, vazioB()))) {
      const antes = a[a0 - 1]!;
      const comeca = (vazioA() ? b[b0] : a[a0])!;
      if (antes.letras && comeca.letras) [a0, b0] = [a0 - 1, b0 - 1];
      else if (antes.letras && LIGA.test(comeca.chave) && (a[a0 + 1]?.colada || b[b0 + 1]?.colada) && (a[a0 + 1]?.letras || b[b0 + 1]?.letras)) [a0, b0] = [a0 - 1, b0 - 1];
      else if (comeca.letras && LIGA.test(antes.chave) && colados(a0 - 1, b0 - 1) && a0 > 1 && b0 > 1 && a[a0 - 2]!.letras && preso(a0 - 2, b0 - 2)) [a0, b0] = [a0 - 2, b0 - 2];
      else break;
    }
    // Para a direita.
    while (a1 < a.length && b1 < b.length && preso(a1, b1) && (a[a1]!.colada || b[b1]!.colada)) {
      const fim = (vazioA() ? b[b1 - 1] : a[a1 - 1])!;
      const depois = a[a1]!;
      if (fim.letras && depois.letras) [a1, b1] = [a1 + 1, b1 + 1];
      else if (fim.letras && LIGA.test(depois.chave) && colados(a1 + 1, b1 + 1) && a[a1 + 1]!.letras && preso(a1 + 1, b1 + 1)) [a1, b1] = [a1 + 2, b1 + 2];
      else if (LIGA.test(fim.chave) && depois.letras && a1 - 1 > a0 && a[a1 - 1]!.colada && a[a1 - 2]!.letras) [a1, b1] = [a1 + 1, b1 + 1];
      else break;
    }
    // Só sinais: leva a palavra em que estão pendurados.
    if (!letras(a, a0, a1) && !letras(b, b0, b1) && a0 > 0 && b0 > 0 && preso(a0 - 1, b0 - 1) && a[a0 - 1]!.letras && (junto(a, a0, vazioA()) || junto(b, b0, vazioB()))) [a0, b0] = [a0 - 1, b0 - 1];
    return { a0, a1, b0, b1 };
  }

  /** Só o que não é diferença nenhuma: ver no alto do arquivo. */
  eOMesmo(t: Trecho): boolean {
    if (t.a0 === t.a1 || t.b0 === t.b1) return false;
    const daqui = this.a.slice(t.a0, t.a1);
    const dela = this.b.slice(t.b0, t.b1);
    // O número que abre um parágrafo num deles, e no outro ficou no meio de uma linha, é o mesmo número.
    const chave = (p: Palavra) => (p.rotulo?.papel === "abre" ? p.texto.normalize("NFC") : p.rotulo?.papel === "chama" ? `^${p.rotulo.valor.join()}` : p.chave === DE_PAGINA ? (p.dePagina ?? p.texto) : p.chave);
    const texto = (ps: Palavra[], hifen: boolean) => ps.map((p, i) => (hifen && p.chave === "-" && p.colada ? "" : (i && !(hifen && ps[i - 1]!.chave === "-" && p.colada) && p.letras && ps[i - 1]!.letras ? " " : "") + chave(p))).join("");
    if (texto(daqui, false) === texto(dela, false)) return true;
    if ([...daqui, ...dela].some((p) => p.partida || p.caixas.length > 1) && texto(daqui, true) === texto(dela, true)) return true;
    // "C O N T R A T O": cada letra virou uma palavra.
    const espacadas = (ps: Palavra[]) => ps.filter((p) => p.letras).length >= 4 && ps.every((p) => !p.letras || [...p.chave].length === 1);
    const semEspaco = (ps: Palavra[]) => ps.map((p) => p.chave).join("");
    return (espacadas(daqui) || espacadas(dela)) && semEspaco(daqui) === semEspaco(dela);
  }

  /** Tem no meio uma página que não se leu: não se sabe se mudou. */
  naPaginaDeFora(t: Trecho): boolean {
    const tem = (ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).some((p) => p.chave.startsWith(FORA));
    if (tem(this.a, t.a0, t.a1) || tem(this.b, t.b0, t.b1)) return true;
    // O cabeçalho que só se vê num deles, quando do outro quase nada se leu.
    const poucas = (e: Emendado) => e.doc.folhas.filter((f) => f.fora).length > e.doc.folhas.length / 2;
    return (t.b0 === t.b1 && t.a1 <= this.da.correntes[0]![1] && poucas(this.db)) || (t.a0 === t.a1 && t.b1 <= this.db.correntes[0]![1] && poucas(this.da));
  }

  /** As palavras que se leram e ficaram no mesmo vão que uma página de fora. */
  aoLadoDaDeFora(t: Trecho): Trecho[] {
    const pedacos = (ps: Palavra[], de: number, ate: number) => {
      if (!ps.slice(de, ate).some((p) => p.chave.startsWith(FORA))) return [];
      const saida: [number, number][] = [];
      for (let i = de; i < ate; i++) {
        if (ps[i]!.chave.startsWith(FORA)) continue;
        const u = saida.at(-1);
        if (u?.[1] === i) u[1]++;
        else saida.push([i, i + 1]);
      }
      return saida.filter(([x, y]) => letras(ps, x, y));
    };
    return [...pedacos(this.a, t.a0, t.a1).map(([a0, a1]) => ({ a0, a1, b0: t.b0, b1: t.b0 })), ...pedacos(this.b, t.b0, t.b1).map(([b0, b1]) => ({ a0: t.a0, a1: t.a0, b0, b1 }))];
  }

  /** Uma diferença pequena numa página que era imagem pode ser só uma letra lida errado. */
  podeSerDaLeitura(t: Trecho): boolean {
    const lida = (e: Emendado, ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).some((p) => e.doc.folhas[p.pagina]!.separada.reconhecida);
    // Com um lado vazio, conta a página em que ele está: o que falta ali pode ter ficado sem ler.
    const [a0, a1] = t.a0 < t.a1 ? [t.a0, t.a1] : [Math.max(0, t.a0 - 1), t.a0 + 1];
    const [b0, b1] = t.b0 < t.b1 ? [t.b0, t.b1] : [Math.max(0, t.b0 - 1), t.b0 + 1];
    if (!lida(this.da, this.a, a0, a1) && !lida(this.db, this.b, b0, b1)) return false;
    const so = (ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).filter((p) => p.letras).map((p) => p.chave).join("").toLowerCase().normalize("NFD").replace(/[\p{M}^\u0001]/gu, "");
    const [x, y] = [so(this.a, t.a0, t.a1), so(this.b, t.b0, t.b1)];
    if (!x || !y) return (x || y).length < 3;
    return distancia(x, y) <= Math.max(1, Math.max(x.length, y.length) * 0.34);
  }

  /** Para pôr em ordem: a posição no texto do novo. O que está nas margens e nas notas vai para a página em que está. */
  posicao(t: Trecho): number {
    const [t0, t1] = this.db.correntes[1]!;
    const naPagina = (pagina: number, fim: boolean) => {
      let [de, ate] = [t0, t1];
      // As palavras do texto estão em ordem de página.
      while (de < ate) {
        const m = (de + ate) >> 1;
        if (fim ? this.b[m]!.pagina <= pagina : this.b[m]!.pagina < pagina) de = m + 1;
        else ate = m;
      }
      return de;
    };
    const [m1] = [this.db.correntes[0]![1]];
    const perto = t.b0 < t.b1 ? this.b[t.b0]! : this.b[Math.min(t.b0, this.b.length - 1)];
    if (t.b0 >= t0 && t.b0 <= t1 && !(t.b0 === t0 && t.b0 === t.b1 && t.a0 < this.da.correntes[1]![0])) return t.b0 + (t.a0 / (this.a.length + 1)) * 0.4 + 0.1;
    if (!perto) return 0;
    return t.b0 < m1 || t.b0 <= t0 ? naPagina(perto.pagina, false) + (t.b0 / (m1 + 1)) * 0.1 : naPagina(perto.pagina, true) - 0.1 + (t.b0 / (this.b.length + 1)) * 0.1;
  }

  /** A primeira palavra do texto que vem depois de uma figura. */
  depoisDa(qual: Qual, { pagina, caixa }: Figura): number {
    const e = qual === "novo" ? this.db : this.da;
    const [t0, t1] = e.correntes[1]!;
    let i = t0;
    while (i < t1 && (e.palavras[i]!.pagina < pagina || (e.palavras[i]!.pagina === pagina && e.palavras[i]!.caixas[0]!.y1 < caixa.y1))) i++;
    return i;
  }

  /** A palavra do outro que corresponde a esta, ou à primeira depois dela que tem par. */
  parDe(qual: Qual, i: number): number | undefined {
    const par = qual === "novo" ? this.rap : this.par;
    for (let k = i; k < par.length; k++) if (par[k]! >= 0) return par[k]!;
    for (let k = Math.min(i, par.length) - 1; k >= 0; k--) if (par[k]! >= 0) return par[k]!;
    return undefined;
  }

  /** Onde estaria, no PDF que não a tem, a figura do outro. */
  ladoSem(aqui: Qual, figura: Figura): Lado {
    const la = aqui === "novo" ? "antigo" : "novo";
    const [e, k] = [aqui === "novo" ? this.db : this.da, this.parDe(la, this.depoisDa(la, figura))];
    return lado(e.doc, e.palavras, k ?? 0, k ?? 0);
  }

  /** Um ponto a cada parágrafo que casou: por eles as duas páginas rolam juntas. */
  pares(): [number, number][] {
    const [t0, t1] = this.da.correntes[1]!;
    const saida: [number, number][] = [];
    const onde = (e: Emendado, p: Palavra) => p.caixas[0]!.pagina + p.caixas[0]!.y1 / e.doc.folhas[p.caixas[0]!.pagina]!.separada.altura;
    for (let i = t0; i < t1; i++) {
      const j = this.par[i]!;
      if (j < 0 || !this.a[i]!.abre || !this.b[j]!.abre || this.movA[i] || (this.par[i + 1] ?? -1) !== j + 1 || (this.par[i + 2] ?? -1) !== j + 2) continue;
      const p: [number, number] = [onde(this.da, this.a[i]!), onde(this.db, this.b[j]!)];
      const u = saida.at(-1);
      // Em duas colunas, a leitura volta para o alto: só valem os que descem.
      if (!u || (p[0] > u[0] + 0.02 && p[1] > u[1] + 0.02)) saida.push(p);
    }
    return saida;
  }
}

/** Quantas letras é preciso trocar, pôr ou tirar para uma palavra virar a outra. */
export function distancia(a: string, b: string): number {
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const agora = [i];
    for (let j = 1; j <= b.length; j++) agora.push(Math.min(antes[j]! + 1, agora[j - 1]! + 1, antes[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    antes = agora;
  }
  return antes[b.length]!;
}

/** O texto como está escrito, com os espaços que ele tem. */
export const escrito = (ps: readonly Palavra[]) => ps.map((p, i) => (i && (!p.colada || p.abre) ? " " : "") + p.texto.replace(/[-\u2010\u00ad](?=\p{L})/gu, (h) => (p.partida ? "" : h))).join("");

/** Das medidas da leitura para as da página (contratos/pdf.ts). */
function naFolha(doc: Documento, k: NaPagina): Quadro {
  const [a, b, c, d, e, f] = doc.folhas[k.pagina]!.naPagina as [number, number, number, number, number, number];
  const ponto = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f] as const;
  const [[x1, y1], [x2, y2]] = [ponto(k.x1, k.y1), ponto(k.x2, k.y2)];
  return { x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) };
}

function ladoDaFigura(doc: Documento, { pagina, caixa }: Figura): Lado {
  const quadro = naFolha(doc, { ...caixa, pagina });
  const numero = doc.folhas[pagina]!.lida.numero;
  return { texto: "", marcas: [{ pagina: numero, quadro }], lugar: { pagina: numero, x: quadro.x1, y: quadro.y2 } };
}

function lado(doc: Documento, ps: readonly Palavra[], de: number, ate: number): Lado {
  const minhas = ps.slice(de, ate);
  // Sem nada aqui, vale o lugar do que vem logo antes ou, no começo de um parágrafo, logo depois.
  const vizinha = minhas[0] ?? (ps[de] && (ps[de]!.abre || !ps[de - 1]) ? ps[de] : (ps[de - 1] ?? ps[de]));
  const c = vizinha?.caixas[0];
  const q = c && naFolha(doc, c);
  return {
    texto: escrito(minhas),
    marcas: faixas(minhas).map((k): Marca => ({ pagina: doc.folhas[k.pagina]!.lida.numero, quadro: naFolha(doc, k) })),
    lugar: c && q ? { pagina: doc.folhas[c.pagina]!.lida.numero, x: q.x1, y: q.y2 } : { pagina: doc.folhas[0]?.lida.numero ?? 1 },
  };
}

/** Palavras seguidas na mesma linha viram uma faixa só: a marca passa também pelo espaço entre elas. */
function faixas(ps: readonly Palavra[]): NaPagina[] {
  const saida: NaPagina[] = [];
  let casa: Palavra["casa"];
  for (const p of ps) for (const k of p.caixas) {
    const u = saida.at(-1);
    const mesma = u && u.pagina === k.pagina && k.x1 >= u.x1 - 1 && k.x1 - u.x2 < (k.y2 - k.y1) * 1.5 && Math.min(u.y2, k.y2) - Math.max(u.y1, k.y1) > Math.min(u.y2 - u.y1, k.y2 - k.y1) * 0.5 && (casa === p.casa || (casa?.linha === p.casa?.linha && casa?.coluna === p.casa?.coluna));
    if (mesma) {
      u.x2 = Math.max(u.x2, k.x2);
      u.y1 = Math.min(u.y1, k.y1);
      u.y2 = Math.max(u.y2, k.y2);
    } else saida.push({ ...k });
    casa = p.casa;
  }
  return saida;
}
