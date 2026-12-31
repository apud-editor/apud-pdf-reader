// DAS DIFERENÇAS ÀS MUDANÇAS: o que se lê num painel. Palavras vizinhas viram um trecho só, um número se mostra inteiro
// ("1.500,00", e não "500"), o parágrafo que mudou de lugar é uma mudança e não duas, e a numeração que andou é uma só.
//
// A REGRA QUE NÃO SE QUEBRA: nada some daqui em silêncio. O que não casou acaba em `mudancas`, em `conferir` ou dentro de uma
// página que ficou de fora. As únicas diferenças que não aparecem são as que não são: o hífen de uma palavra partida no fim da
// linha, a letra espaçada de um título, e o cabeçalho que num dos dois se leu como texto.
import { casar } from "./casar.ts";
import { FORA, type Documento } from "./documento.ts";
import { conferirNumeracao } from "./numeracao.ts";
import { foraDoLugar } from "./lugares.ts";
import { asDeLinhasIguais, casarNoLugar, completarLinhas, deAltoABaixo, soLetras } from "./linhas.ts";
import { margensQueFaltam, mesmoNumero, numerosTrocados } from "./margens.ts";
import { Destinos, mesmosLinks, outrosLinks, paraFora } from "./links.ts";
import { outraColuna, outroLugarNaLinha, riscadas, type Achado, type Casadas } from "./mesma-palavra.ts";
import { DA_LISTA, DA_PAGINA, DE_PAGINA, emendarPartidas, eSinal, vocabularioDe, type NaPagina, type Palavra } from "./palavras.ts";
import type { Quadro } from "../contratos/pdf.ts";
import { encostam, type Caixa } from "../conversor/ler/tipos.ts";
import { SINAL } from "./foto.ts";
import { longe as ateLa } from "./pagina.ts";
import type { Vistas } from "./pela-imagem.ts";
import type { Figura, FiguraMudada } from "./figuras.ts";
import type { DeFora, Duvida, Lado, Marca, MotivoDeFora, Mudanca, NaoComparado, Qual, Resultado, TipoDaMudanca } from "./tipos.ts";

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
export const compararDocumentos = (antigo: Documento, novo: Documento, figuras: readonly FiguraMudada[] | null = null): Resultado => new Comparacao(antigo, novo).resultado(figuras);

/** Primeiro, que palavra é qual; depois, com o que se viu nas páginas e nas figuras, o que mudou. */
export class Comparacao {
  /** As palavras dos dois, já casadas. Nulo quando os dois não têm nada em comum. */
  readonly casadas: Casadas | null = null;
  /** As que mudaram de aparência por um motivo que já se sabe. Das do antigo. */
  readonly ditas: ReadonlySet<number> = new Set();
  readonly #e: Encontro | null = null;
  readonly #trechos: Trecho[] = [];
  readonly #achados: Achado[] = [];
  readonly #numeracao: [number, number][] = [];

  constructor(
    readonly antigo: Documento,
    readonly novo: Documento,
  ) {
    const [a, b] = emendados(antigo, novo);
    const numeros = new Map<string, number>();
    const emNumeros = (ps: readonly Palavra[]) => Int32Array.from(ps, (p) => numeros.get(p.chave) ?? (numeros.set(p.chave, numeros.size + 1), numeros.size));
    const [ka, kb] = [emNumeros(a.palavras), emNumeros(b.palavras)];
    const par = new Int32Array(ka.length).fill(-1);
    a.correntes.forEach(([a0, a1], c) => {
      const [b0, b1] = b.correntes[c]!;
      const p = casar(ka.subarray(a0, a1), kb.subarray(b0, b1));
      for (let i = 0; i < p.length; i++) if (p[i]! >= 0) par[a0 + i] = b0 + p[i]!;
    });
    if (nadaEmComum(a, b, par)) return;
    const e = new Encontro(a, b, ka, kb, par);
    e.deslizar();
    e.casarNoLugar();
    e.margensNoTexto();
    e.deslizar();
    e.casarNoLugar();
    e.repetidasNoAlto();
    const daLinha = e.completar();
    const mudaram = e.mudaramDeLugar();
    this.#numeracao = e.numerar();
    this.#trechos = [...e.trechos(), ...mudaram];
    this.#e = e;
    this.casadas = { a: a.palavras, b: b.palavras, par: e.par, mov: e.movA.map((v, i) => (daLinha.has(i) ? 0 : v)) };
    const riscos = riscadas(this.casadas);
    this.ditas = new Set(riscos.flatMap((o) => Array.from({ length: o.a1 - o.a0 }, (_, k) => o.a0 + k)));
    const colunas = [...outraColuna(this.casadas), ...outroLugarNaLinha(this.casadas)];
    const lugares = foraDoLugar(this.casadas, new Set(colunas.flatMap((o) => Array.from({ length: o.a1 - o.a0 }, (_, k) => o.a0 + k))));
    this.#achados = [...colunas, ...lugares, ...riscos, ...outrosLinks(this.casadas, new Destinos(this.casadas))];
  }

  /** `vistas`: o que a foto das páginas mostrou. */
  resultado(figuras: readonly FiguraMudada[] | null = null, vistas: Vistas | null = null): Resultado {
    const { antigo, novo } = this;
    const fora = deFora(antigo, novo, vistas);
    const e = this.#e;
    if (!e) return { mudancas: [], conferir: [], fora, nadaEmComum: true, naoComparados: naoComparados(antigo, novo, !!figuras), pares: [] };
    const mudancas: Mudanca[] = [];
    const conferir: Mudanca[] = [];
    const ordem = new Map<Mudanca, number>();
    const por = (m: Mudanca, posicao: number, duvida?: Duvida) => {
      ordem.set(m, posicao);
      if (duvida) m.duvida = duvida;
      (duvida ? conferir : mudancas).push(m);
      return m;
    };
    const noTexto = new Set<Palavra>();
    const guardar = (t: Omit<Trecho, "tipo">, tipo: TipoDaMudanca, duvida?: Duvida) => {
      for (const p of [...e.a.slice(t.a0, t.a1), ...e.b.slice(t.b0, t.b1)]) noTexto.add(p);
      return por({ tipo, antigo: lado(antigo, e.a, t.a0, t.a1), novo: lado(novo, e.b, t.b0, t.b1) }, e.posicao(t), duvida);
    };
    const achados = [...this.#achados];
    /** Os sinais de que já se disse, onde estão: o desenho deles também se viu diferente. */
    const sinais: NaPagina[] = [];
    const iguais = this.#trechos.length ? asDeLinhasIguais(e.a, e.b, e.paginasDoNovo(true, vistas?.identicas.novo), e) : null;
    for (const t of this.#trechos.flatMap((o) => e.semOSinalDoFim(o))) {
      if (e.naPaginaDeFora(t)) {
        // O que está ao lado da página de fora, e não casou, não se cala: não se sabe no que virou.
        for (const s of e.aoLadoDaDeFora(t)) guardar(s, s.a0 === s.a1 ? "entrou" : "saiu", "ao-lado");
        continue;
      }
      const falta = !t.tipo && !!iguais && e.temAlguma(t, iguais.faltam);
      if (!t.tipo && (e.eOMesmo(t) || (!falta && vistas && e.veemSeIguais(t, vistas.mesmas)))) continue;
      if (!falta && ((iguais && e.naMesmaLinha(t, iguais)) || (vistas && e.naMesmaFolha(t, t.tipo === "mudou-de-lugar" ? vistas.paradas : vistas.identicas)))) continue;
      const sinal = t.tipo ? null : e.soSinal(t);
      if (sinal && vistas?.mesmoDesenho(...sinal.caixas!)) continue;
      if (sinal || [...e.a.slice(t.a0, t.a1), ...e.b.slice(t.b0, t.b1)].some(eSinal)) sinais.push(...e.b.slice(t.b0, t.b1).flatMap((p) => p.caixas), ...(sinal?.caixas![1] ?? []));
      if (sinal) achados.push(sinal);
      else guardar(t, t.tipo ?? (t.a0 === t.a1 ? "entrou" : t.b0 === t.b1 ? "saiu" : "trocou"), e.podeSerDaLeitura(t) || (vistas && e.veemSeParecidas(t, vistas.parecidas)) ? "leitura" : undefined);
    }
    achados.push(...(vistas?.achados ?? []).filter((o) => !o.caixas?.[1].length || !o.caixas[1].every((k) => sinais.some((c) => c.pagina === k.pagina && ateLa(c, k) < 3))));
    // Uma figura que mudou diz-se uma vez, e não também o que se viu dentro dela.
    // A imagem posta por cima de um texto é o que o esconde: isso já se diz.
    const cobre = ({ antiga, nova }: FiguraMudada) => !(antiga && nova) && !!vistas?.achados.some((o) => {
      const [ps, de, ate, f] = o.em === "novo" ? ([e.b, o.b0, o.b1, nova] as const) : ([e.a, o.a0, o.a1, antiga] as const);
      return o.tipo === "coberto" && !!f && ps.slice(de, ate).some((p) => p.caixas.some((k) => k.pagina === f.pagina && encostam(f.caixa, k)));
    });
    const dasFiguras = (figuras ?? []).filter((f) => !cobre(f) && (f.outroLugar ? !!vistas && e.foiParaOutroLugar(f, vistas) : !vistas || !e.eSinal(f)));
    const jaDita = (o: Achado) => !!o.caixas && dasFiguras.some(({ antiga, nova }) => o.caixas![0].some((k) => antiga?.pagina === k.pagina && encostam(antiga.caixa, k)) || o.caixas![1].some((k) => nova?.pagina === k.pagina && encostam(nova.caixa, k)));
    for (const o of achados) {
      if (jaDita(o) || (vistas && o.tipo !== "link" && !o.caixas && e.naMesmaFolha(o, vistas.identicas))) continue;
      // "O 3 não se vê igual" não diz nada a ninguém: "3.500,00", sim.
      const m = guardar(o.tipo === "aparencia" && !o.caixas ? e.crescer(o) : o, o.tipo, o.duvida);
      if (o.em) m.em = o.em;
      if (o.textos) [m.antigo, m.novo] = [{ ...m.antigo, texto: o.textos[0] }, { ...m.novo, texto: o.textos[1] }];
      if (o.caixas) [m.antigo, m.novo] = [marcado(antigo, m.antigo, o.caixas[0]), marcado(novo, m.novo, o.caixas[1])];
    }
    /** O alto e o pé de uma folha escaneada: uma letra lida errado já faz deles outra linha. */
    const lidas = (p: number | undefined, q: number | undefined) => ((p !== undefined && antigo.folhas[p]!.separada.reconhecida) || (q !== undefined && novo.folhas[q]!.separada.reconhecida) ? ("leitura" as const) : undefined);
    const { trocados, ditas } = numerosTrocados(...e.margens, e.paginasDoNovo(), noTexto);
    for (const { em, linhas, falta } of margensQueFaltam(...e.margens, e.paginasDoNovo())) {
      if (linhas.every((l) => ditas.has(l))) continue;
      const [tem, naoTem] = em === "antigo" ? [antigo, novo] : [novo, antigo];
      const dela = { ...lado(tem, linhas[0]!, 0, linhas[0]!.length), marcas: linhas.flatMap((l) => lado(tem, l, 0, l.length).marcas) };
      const outra: Lado = { texto: "", marcas: [], lugar: { pagina: naoTem.folhas[falta]!.lida.numero } };
      const m: Mudanca = em === "antigo" ? { tipo: "saiu", antigo: dela, novo: outra } : { tipo: "entrou", antigo: outra, novo: dela };
      const [nela, naOutra] = [linhas[0]![0]!.pagina, falta];
      // A mesma frase no começo de duas folhas é tomada por cabeçalho. No outro, se as folhas quebraram em outro ponto, está no texto.
      if (e.estaNoTexto(em, linhas[0]!)) continue;
      por(m, e.comecoDaPagina(em === "antigo" ? naOutra : nela), em === "antigo" ? lidas(nela, naOutra) : lidas(naOutra, nela));
    }
    for (const { em, linha, pagina } of e.linhasQueFaltam()) {
      const [tem, naoTem] = em === "antigo" ? [antigo, novo] : [novo, antigo];
      const dela = lado(tem, linha, 0, linha.length);
      if ([...mudancas, ...conferir].some((m) => m[em].texto.includes(dela.texto))) continue;
      const outra: Lado = { texto: "", marcas: [], lugar: { pagina: naoTem.folhas[pagina]!.lida.numero } };
      const m: Mudanca = em === "antigo" ? { tipo: "saiu", antigo: dela, novo: outra } : { tipo: "entrou", antigo: outra, novo: dela };
      por(m, e.comecoDaPagina(em === "antigo" ? pagina : linha[0]!.pagina), "lugar");
    }
    for (const [x, y] of trocados) por({ tipo: "trocou", antigo: lado(antigo, [x], 0, 1), novo: lado(novo, [y], 0, 1) }, e.comecoDaPagina(y.pagina), lidas(x.pagina, y.pagina));
    const [deA, deB] = [antigo, novo].map((d) => d.folhas.at(-1)?.lida.numero ?? 0) as [number, number];
    const errados = new Set<string>();
    e.paginasDoNovo().forEach(([p], q) => {
      const [x, y] = [p === undefined ? null : antigo.numeros[p], novo.numeros[q]];
      if (!x || !y || p === undefined) return;
      const [np, nq] = [antigo.folhas[p]!.lida.numero, novo.folhas[q]!.lida.numero];
      if (mesmoNumero(x, y, np, nq, deA, deB)) return;
      // Todas contadas a partir de outro número: é uma mudança só.
      const quanto = `${x.valor - np} ${y.valor - nq} ${(x.total ?? 0) - deA} ${(y.total ?? 0) - deB}`;
      if (errados.has(quanto)) return;
      errados.add(quanto);
      por({ tipo: "trocou", antigo: lado(antigo, x.palavras, 0, x.palavras.length), novo: lado(novo, y.palavras, 0, y.palavras.length) }, e.comecoDaPagina(q + 1) - 0.05, lidas(p, q));
    });
    for (const [i, j] of this.#numeracao) guardar({ a0: i, a1: i + 1, b0: j, b1: j + 1 }, "numeracao", lidas(e.a[i]!.pagina, e.b[j]!.pagina));
    for (const { antiga, nova, duvida, outroLugar } of dasFiguras) {
      const m: Mudanca = { tipo: "figura", antigo: antiga ? ladoDaFigura(antigo, antiga) : e.ladoSem("antigo", nova!), novo: nova ? ladoDaFigura(novo, nova) : e.ladoSem("novo", antiga!) };
      por(m, nova ? e.depoisDa("novo", nova) : (e.parDe("antigo", e.depoisDa("antigo", antiga!)) ?? 0), outroLugar ? "lugar" : duvida ? "figura" : undefined);
    }
    // Entre muitas linhas iguais, a que mudou de lugar deixa outra igual no lugar dela. Antes de dizer que é igual, os dois se leem do
    // começo ao fim: ou dão o mesmo texto, ou cada linha está onde estava. Senão, a tela mostra a primeira que não é a mesma. Com uma
    // página de fora, que não se leu, não há o que ler do começo ao fim.
    const divergem = mudancas.length || conferir.length || [...antigo.folhas, ...novo.folhas].some((f) => f.fora) ? null : e.ondeDivergem(iguais);
    if (divergem) {
      const [x, y] = divergem;
      por({ tipo: !x.length ? "entrou" : !y.length ? "saiu" : "trocou", antigo: lado(antigo, x, 0, x.length), novo: lado(novo, y, 0, y.length) }, 0, "lugar");
    }
    // Uma página a mais, só com o que está no alto das outras: ninguém disse nada dela.
    if (!mudancas.length && !conferir.length) for (const { em, linha } of e.soComMargens()) {
      const [dela, outra]: [Lado, Lado] = [lado(em === "antigo" ? antigo : novo, linha, 0, linha.length), { texto: "", marcas: [], lugar: { pagina: (em === "antigo" ? novo : antigo).folhas.at(-1)!.lida.numero } }];
      por(em === "antigo" ? { tipo: "saiu", antigo: dela, novo: outra } : { tipo: "entrou", antigo: outra, novo: dela }, 0, "lugar");
    }
    const emOrdem = (ms: Mudanca[]) => ms.sort((x, y) => ordem.get(x)! - ordem.get(y)!);
    return { mudancas: emOrdem(mudancas), conferir: emOrdem(conferir), fora, nadaEmComum: false, naoComparados: naoComparados(antigo, novo, !!figuras, e.linksDitos(mudancas), new Destinos(this.casadas!), e.paginasInteiras()), pares: e.pares() };
  }
}

/** As marcas passam a ser estas, e não as palavras. */
function marcado(doc: Documento, l: Lado, caixas: readonly NaPagina[]): Lado {
  const marcas = caixas.map((k): Marca => ({ pagina: doc.folhas[k.pagina]!.lida.numero, quadro: naFolha(doc, k) }));
  return { ...l, marcas, ...(marcas[0] ? { lugar: { pagina: marcas[0].pagina, x: marcas[0].quadro.x1, y: marcas[0].quadro.y2 } } : {}) };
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

function deFora(antigo: Documento, novo: Documento, vistas: Vistas | null): DeFora[] {
  return (
    [
      ["antigo", antigo],
      ["novo", novo],
    ] as const
  ).flatMap(([qual, d]) =>
    d.folhas.flatMap((f, i): DeFora[] => {
      // O que não se lê e o que se leu de uma imagem deixam de ser dúvida quando a página, vista, é a mesma do outro.
      const vista = !!vistas?.iguais[qual].has(i);
      const duvidas: MotivoDeFora[] = [...(f.duvidas ?? []), ...(d.letras.includes(i) && !f.duvidas?.includes("letras") ? ["letras" as const] : []), ...(f.separada.reconhecida ? [vistas?.emParte[qual].has(i) ? ("em-parte" as const) : ("reconhecida" as const)] : [])];
      if (!f.fora && !duvidas.length && vistas?.soPalavras[qual].has(i)) duvidas.push("so-palavras");
      return (f.fora ? [f.fora] : duvidas).filter((m) => !vista || m === "nao-abriu" || m === "pela-metade").map((motivo): DeFora => ({ qual, pagina: f.lida.numero, motivo }));
    }),
  );
}

/** O que um dos dois tem, o outro não tem igual, e não é nem texto nem figura. */
function naoComparados(antigo: Documento, novo: Documento, comFiguras: boolean, ditos: ReadonlySet<string> = new Set(), destinos: Destinos | null = null, inteiras: { [q in "a" | "b"]?: ReadonlySet<number> } = {}): NaoComparado[] {
  const iguais = (x: readonly string[], y: readonly string[]) => x.length === y.length && [...x].sort().join("\n") === [...y].sort().join("\n");
  const anotacoes = (d: Documento) => d.folhas.flatMap((f) => f.anotacoes ?? []);
  const links = (d: Documento, ditas?: ReadonlySet<number>) => {
    const faltaUma = d.folhas.some((f) => f.fora === "nao-abriu");
    // O link solto de uma página que entrou ou saiu inteira já se disse com ela. O que ia para a página que não abriu, também.
    return d.folhas.flatMap((f, i) => (f.links ?? []).filter((l) => (l.comTexto || !ditas?.has(i)) && !(faltaUma && "perdido" in l.para)));
  };
  const saida: [NaoComparado, boolean][] = [
    ["figuras", comFiguras],
    ["anotacoes", iguais(anotacoes(antigo), anotacoes(novo))],
    ["links", mesmosLinks(links(antigo, inteiras.a), links(novo, inteiras.b), ditos, destinos)],
    ["anexos", iguais(antigo.anexos, novo.anexos)],
  ];
  return saida.flatMap(([o, comparou]) => (comparou ? [] : [o]));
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

/** O número que abre um parágrafo num deles, e no outro ficou no meio de uma linha, é o mesmo número. */
const comoSeLe = (p: Palavra) => (p.rotulo?.papel === "abre" ? p.texto.normalize("NFC") : p.rotulo?.papel === "chama" ? `^${p.rotulo.valor.join()}` : p.chave === DE_PAGINA || p.chave.startsWith(DA_PAGINA) ? (p.dePagina ?? p.texto) : p.chave === DA_LISTA ? p.texto : p.chave);

const chaveDe = (l: readonly Palavra[]) => l.map((p) => p.chave).join(" ");

/** O encontro dos dois textos: que palavra é qual, e o que se tira disso. */
class Encontro {
  /** A volta de `par`: para cada palavra do novo, a do antigo. */
  readonly rap: Int32Array;
  readonly a: Palavra[];
  readonly b: Palavra[];
  /** As que mudaram de lugar não são vizinhas de nada. */
  readonly movA: Uint8Array;
  readonly movB: Uint8Array;
  /** As que não têm par porque são de um cabeçalho, que conta uma vez só. */
  readonly contadas: { a: Uint8Array; b: Uint8Array };
  readonly #contadas: (readonly Palavra[])[] = [];
  /** As linhas do alto e do pé de cada página, também as que se leram como texto. */
  readonly margens: [antigas: Palavra[][][], novas: Palavra[][][]];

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
    this.contadas = { a: new Uint8Array(ka.length), b: new Uint8Array(kb.length) };
    this.margens = [da.doc.margens.map((ls) => [...ls]), db.doc.margens.map((ls) => [...ls])];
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
    const ditas = (e: Emendado) => (e === this.da ? this.movA : this.movB);
    const tentar = (de: Emendado, para: Emendado, livreDe: (i: number) => boolean, livrePara: (j: number) => boolean, marcar: (i: number, j: number) => void) => {
      const [m0, m1] = de.correntes[0]!;
      const [t0, t1] = para.correntes[1]!;
      /** Entre esta linha e a beirada da folha há texto: ela é dele também. */
      const temTextoAntes = (j: number, n: number, y: number) => {
        const { pagina, x1, y2 } = para.palavras[j]!.caixas[0]!;
        const { x2 } = para.palavras[j + n - 1]!.caixas[0]!;
        for (let k = t0; k < t1; k++) {
          const c = para.palavras[k]!.caixas[0]!;
          if (c.pagina === pagina && c.x1 < x2 && c.x2 > x1 && !ditas(para)[k] && (y < 0.5 ? c.y2 < y2 - 2 : c.y2 > y2 + 2)) return true;
        }
        return false;
      };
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
              return livrePara(j + k) && (o.chave === q.chave || (o.chave.startsWith(DE_PAGINA) && /^\d+$/.test(q.chave)));
            });
            if (!igual || temTextoAntes(j, minhas.length, y)) continue;
            minhas.forEach((_, k) => marcar(i + k, j + k));
            this.margens[para === this.da ? 0 : 1][p.pagina]!.push(para.palavras.slice(j, j + minhas.length));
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
   * A mesma frase no alto de duas páginas é tomada por cabeçalho, e conta uma vez só, como o cabeçalho da tabela que continua. Se no
   * outro PDF, com as páginas quebradas em outro ponto, uma delas ficou no meio do texto, não saiu nem entrou nada: estão lá tantas
   * quantas eram.
   */
  repetidasNoAlto() {
    // De cada lado, o cabeçalho das páginas já conta uma vez no texto. O da tabela que continua também: ela começa com ele.
    const extras = (margens: readonly Palavra[][][], cabecalhos: readonly Palavra[][]) => {
      const n = new Map<string, number>();
      const mais = (l: readonly Palavra[], quanto: number) => n.set(chaveDe(l), (n.get(chaveDe(l)) ?? 0) + quanto);
      const vistas = new Set<string>();
      for (const l of margens.flat()) {
        mais(l, vistas.has(chaveDe(l)) ? 1 : 0);
        vistas.add(chaveDe(l));
      }
      for (const l of cabecalhos) mais(l, 1);
      return n;
    };
    const [a, b] = [extras(this.margens[0], this.da.doc.cabecalhos), extras(this.margens[1], this.db.doc.cabecalhos)];
    const linhas = (margens: readonly Palavra[][][], cabecalhos: readonly Palavra[][]) => new Map([...margens.flat(), ...cabecalhos].map((l) => [chaveDe(l), l])).values();
    for (const l of linhas(this.margens[1], this.db.doc.cabecalhos)) this.#repetidas(this.a, this.par, this.movA, this.contadas.a, l, (b.get(chaveDe(l)) ?? 0) - (a.get(chaveDe(l)) ?? 0));
    for (const l of linhas(this.margens[0], this.da.doc.cabecalhos)) this.#repetidas(this.b, this.rap, this.movB, this.contadas.b, l, (a.get(chaveDe(l)) ?? 0) - (b.get(chaveDe(l)) ?? 0));
  }
  #repetidas(ps: readonly Palavra[], par: Int32Array, mov: Uint8Array, contadas: Uint8Array, l: readonly Palavra[], n: number) {
    if (l.length < 3) return;
    for (let [i, faltam] = [0, n]; faltam > 0 && i + l.length <= ps.length; i++) {
      if (!l.every((o, k) => par[i + k]! < 0 && !mov[i + k] && ps[i + k]!.chave === o.chave)) continue;
      for (let k = 0; k < l.length; k++) mov[i + k] = contadas[i + k] = 1;
      this.#contadas.push(l);
      i += l.length - 1;
      faltam--;
    }
  }

  /** As páginas a mais de um dos dois em que não há texto, fora o do alto e o do pé. */
  soComMargens(): { em: Qual; linha: Palavra[] }[] {
    const [n, m] = [this.da.doc.folhas.length, this.db.doc.folhas.length];
    if (n === m) return [];
    const [d, margens, em] = n > m ? ([this.da, this.margens[0], "antigo"] as const) : ([this.db, this.margens[1], "novo"] as const);
    const comTexto = new Set(d.palavras.slice(d.correntes[1]![0]).flatMap((p) => p.caixas.map((k) => k.pagina)));
    return margens.flatMap((ls, p) => (ls.length && !comTexto.has(p) && !d.doc.folhas[p]!.figuras?.length ? [{ em, linha: ls.at(-1)! }] : []));
  }

  /** Onde esta linha começa no texto, cada vez. */
  #noTexto(qual: 0 | 1, linha: readonly Palavra[]): number[] {
    const { palavras, correntes } = qual ? this.db : this.da;
    const [de, ate] = correntes[1]!;
    const saida: number[] = [];
    for (let i = de; i + linha.length <= ate; i++) {
      if (palavras[i]!.chave !== linha[0]!.chave || !linha.every((o, k) => palavras[i + k]!.chave === o.chave)) continue;
      saida.push(i);
      i += linha.length - 1;
    }
    return saida;
  }

  /** Esta linha em cada folha: no alto e no pé, e no texto. A do alto que se leu no texto conta uma vez. */
  iguaisPorFolha(qual: 0 | 1, linha: readonly Palavra[]): Palavra[][][] {
    const { palavras } = qual ? this.db : this.da;
    const c = chaveDe(linha);
    const saida = this.margens[qual].map((ls) => ls.filter((o) => chaveDe(o) === c));
    for (const i of this.#noTexto(qual, linha)) {
      const p = palavras[i]!;
      if (!saida[p.pagina]!.some((o) => o[0] === p)) saida[p.pagina]!.push(palavras.slice(i, i + linha.length));
    }
    return saida;
  }

  /** De todas as folhas em que esta linha está no alto ou no pé, em nenhuma ela falta no outro PDF: em alguma, ele a tem no texto. */
  estaNoTexto(em: Qual, linha: readonly Palavra[]): boolean {
    const c = chaveDe(linha);
    const [daqui, dela] = em === "antigo" ? this.margens : [this.margens[1], this.margens[0]];
    const paginas = this.paginasDoNovo();
    const tem = (ls: readonly Palavra[][] | undefined) => !!ls?.some((o) => chaveDe(o) === c);
    let alguma = false;
    return daqui.every((ls, p) => {
      if (!tem(ls)) return true;
      const la = em === "antigo" ? paginas.flatMap((ps, q) => (ps.includes(p) ? [q] : [])) : paginas[p]!;
      if (la.some((q) => tem(dela[q]))) return true;
      if (!this.#entreAsMesmas(em, p, ls.find((o) => chaveDe(o) === c)!)) return false;
      return (alguma = true);
    }) && alguma;
  }
  /** No outro PDF, esta linha do alto ou do pé da folha está no texto, sem par, entre as mesmas palavras que aqui a cercam. */
  #entreAsMesmas(em: Qual, pagina: number, linha: readonly Palavra[]): boolean {
    const [daqui, la, d, par, rap, mov] = em === "antigo" ? ([0, 1, this.da, this.par, this.rap, this.movA] as const) : ([1, 0, this.db, this.rap, this.par, this.movB] as const);
    const noAlto = linha[0]!.caixas[0]!.y1 < d.doc.folhas[pagina]!.separada.altura / 2;
    const [de, ate] = d.correntes[1]!;
    let k = de;
    while (k < ate && d.palavras[k]!.pagina < pagina + (noAlto ? 0 : 1)) k++;
    // Uma igual a ela, logo antes ou logo depois, não diz nada: tanto faz qual é qual.
    const iguais = new Set(this.#noTexto(daqui, linha).flatMap((i) => linha.map((_, n) => i + n)));
    const vale = (i: number) => par[i]! >= 0 && !mov[i] && !iguais.has(i);
    let [antes, depois] = [k - 1, k];
    while (antes >= de && !vale(antes)) antes--;
    while (depois < ate && !vale(depois)) depois++;
    return this.#noTexto(la, linha).some((j) => rap[j]! < 0 && (antes < de || j > par[antes]!) && (depois >= ate || j < par[depois]!));
  }

  /**
   * A frase que abre duas páginas passa por cabeçalho, e o cabeçalho conta uma vez só, tenha o PDF as páginas que tiver. Mas se uma igual a
   * ela saiu do meio do texto, a conta de todas, com as do alto, não fecha: nem as mesmas em cada PDF, nem uma a mais por página a mais.
   */
  linhasQueFaltam(): { em: Qual; linha: Palavra[]; pagina: number }[] {
    const saida: { em: Qual; linha: Palavra[]; pagina: number }[] = [];
    const linhas = new Map(this.margens.flat(2).filter((l) => l.length >= 3).map((l) => [chaveDe(l), l]));
    if (!linhas.size) return saida;
    const paginas = this.paginasDoNovo();
    for (const [c, l] of linhas) {
      const contar = (qual: 0 | 1) => {
        const todas = this.iguaisPorFolha(qual, l);
        return { todas, n: todas.reduce((n, ls) => n + ls.length, 0), com: this.margens[qual].flatMap((ls, p) => (ls.some((o) => chaveDe(o) === c) ? [p] : [])) };
      };
      const [a, b] = [contar(0), contar(1)];
      // A que um dos dois não tem já apareceu como mudança do texto.
      if (a.n === b.n || !a.n || !b.n) continue;
      const cabecalho = ({ com }: typeof a) => com.length > 0 && (com.length > 2 || com.at(-1)! - com[0]! <= 2);
      const em = a.n > b.n ? "antigo" : "novo";
      const [mais, menos] = em === "antigo" ? [a, b] : [b, a];
      const paraLa = (p: number) => (em === "novo" ? paginas[p]! : paginas.flatMap((ps, q) => (ps.includes(p) ? [q] : [])));
      // A página a mais tem o cabeçalho que a de onde veio o texto dela já tinha.
      const deLa = (p: number) => !paraLa(p).length || paraLa(p).some((q) => menos.com.includes(q));
      if (cabecalho(a) && cabecalho(b) && a.n - a.com.length === b.n - b.com.length && mais.com.every(deLa)) continue;
      const onde = mais.todas.findLastIndex((ls, p) => ls.length > paraLa(p).reduce((n, q) => n + menos.todas[q]!.length, 0));
      const p = onde < 0 ? mais.todas.findLastIndex((ls) => ls.length) : onde;
      saida.push({ em, linha: mais.todas[p]!.at(-1)!, pagina: paraLa(p)[0] ?? menos.todas.length - 1 });
    }
    return saida;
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
          for (let n = 1; i - n >= 0 && meu[i - n]! >= 0 && !mov[i - n] && k[i - n] === k[fim - n] && !this.#muda(ps, i - n + 1) && (n === 1 || meu[i - n] === meu[i - n + 1]! - 1); n++) {
            const q = nota(ps, i - n, fim - n);
            if (q > quanto) [melhor, quanto] = [-n, q];
          }
          for (let n = 1; fim + n <= ps.length && meu[fim + n - 1]! >= 0 && !mov[fim + n - 1] && k[i + n - 1] === k[fim + n - 1] && !this.#muda(ps, fim + n - 1) && (n === 1 || meu[fim + n - 1] === meu[fim + n - 2]! + 1); n++) {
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

  casarNoLugar() {
    const correnteDe = (d: Emendado, i: number) => d.correntes.findIndex(([de, ate]) => i >= de && i < ate);
    casarNoLugar(this.a, this.b, this.paginasDoNovo(true), this, (i, j) => !this.movA[i] && !this.movB[j] && correnteDe(this.da, i) === correnteDe(this.db, j));
  }

  /** As metades de linha que só se leram em outra ordem. Ficam fora da ordem do texto, e não mudaram de lugar. */
  completar(): Set<number> {
    const pares = completarLinhas(this.a, this.b, this.par, this.rap);
    for (const [i, j] of pares) {
      this.#casa(i, j);
      this.movA[i] = this.movB[j] = 1;
    }
    return new Set(pares.map(([i]) => i));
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
    for (const t of juntos.map((o) => this.crescer(o))) {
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
  crescer({ a0, a1, b0, b1 }: Trecho): Trecho {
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
    const texto = (ps: Palavra[], hifen: boolean) => ps.map((p, i) => (hifen && p.chave === "-" && p.colada ? "" : (i && !(hifen && ps[i - 1]!.chave === "-" && p.colada) && p.letras && ps[i - 1]!.letras ? " " : "") + comoSeLe(p))).join("");
    if (texto(daqui, false) === texto(dela, false)) return true;
    if ([...daqui, ...dela].some((p) => p.partida || p.caixas.length > 1) && texto(daqui, true) === texto(dela, true)) return true;
    // "C O N T R A T O": cada letra virou uma palavra.
    const espacadas = (ps: Palavra[]) => ps.filter((p) => p.letras).length >= 4 && ps.every((p) => !p.letras || [...p.chave].length === 1);
    const semEspaco = (ps: Palavra[]) => ps.map((p) => p.chave).join("");
    return (espacadas(daqui) || espacadas(dela)) && semEspaco(daqui) === semEspaco(dela) && mesmosVaos(daqui, dela);
  }

  /** Os endereços que já se disseram: os que mudaram, e os que estão no texto que entrou ou saiu. */
  linksDitos(mudancas: readonly Mudanca[]): Set<string> {
    const doTexto = (ps: readonly Palavra[], par: Int32Array) => ps.flatMap((p, i) => (par[i]! < 0 ? (paraFora(p) ?? []) : []));
    return new Set([...mudancas.flatMap((m) => (m.tipo === "link" ? [m.antigo.texto, m.novo.texto] : [])), ...doTexto(this.a, this.par), ...doTexto(this.b, this.rap)]);
  }

  /** As páginas que entraram ou saíram inteiras: têm palavras, e nenhuma delas está no outro. */
  paginasInteiras(): { a: ReadonlySet<number>; b: ReadonlySet<number> } {
    const de = (ps: readonly Palavra[], par: Int32Array) => {
      const saida = new Set(ps.flatMap((p) => (p.letras ? [p.pagina] : [])));
      ps.forEach((p, i) => p.letras && par[i]! >= 0 && saida.delete(p.pagina));
      return saida;
    };
    return { a: de(this.a, this.par), b: de(this.b, this.rap) };
  }

  /** Todas as que não casaram, neste trecho, estão à vista no mesmo lugar do outro. */
  veemSeIguais(t: Trecho, mesmas: Vistas["mesmas"]): boolean {
    const todas = (de: number, ate: number, par: Int32Array, quais: ReadonlySet<number>) => {
      for (let i = de; i < ate; i++) if (par[i]! < 0 && !quais.has(i)) return false;
      return true;
    };
    return todas(t.a0, t.a1, this.par, mesmas.a) && todas(t.b0, t.b1, this.rap, mesmas.b);
  }

  /** Tudo o que há neste trecho está em linhas que não mudaram, no mesmo lugar das duas páginas: só se leu em outra ordem. */
  /**
   * Os dois lidos do começo ao fim: a primeira linha em que o texto deixa de ser o mesmo. `null`: é o mesmo, ou cada palavra está numa
   * linha igual, e no mesmo lugar da página.
   */
  ondeDivergem(iguais: { a: ReadonlySet<number>; b: ReadonlySet<number> } | null): [Palavra[], Palavra[]] | null {
    // Um cabeçalho pode estar tirado num deles, e no texto do outro; e uma linha comum pode abrir duas páginas, e passar por cabeçalho.
    // Se os dois a têm o mesmo tanto de vezes, conta onde está. O que está em quase todas as páginas, ou em páginas seguidas, é cabeçalho.
    const doAlto = new Map(this.margens.flat(2).filter((l) => l.length > 2).map((l) => [chaveDe(l), l]));
    for (const ms of this.margens) for (const c of doAlto.keys()) {
      const onde = ms.flatMap((ls, p) => (ls.some((l) => chaveDe(l) === c) ? [p] : []));
      if (onde.length > ms.length / 2 || (onde.length > 1 && onde.at(-1)! - onde[0]! < onde.length)) doAlto.delete(c);
    }
    const linhas = new Map([...this.#contadas.map((l) => [chaveDe(l), l] as const), ...doAlto]);
    const vezes = ([this.da, this.db] as const).map(({ doc }, q) => new Map([...linhas].map(([c, l]) => [c, [...this.iguaisPorFolha(q as 0 | 1, l).flat(), ...doc.cabecalhos.filter((o) => chaveDe(o) === c)]])));
    const contam = [...linhas.keys()].filter((c) => vezes[0]!.get(c)!.length === vezes[1]!.get(c)!.length);
    const ler = (q: 0 | 1, ps: readonly Palavra[], contadas: Uint8Array) => {
      const [de, ate] = (q ? this.db : this.da).correntes[1]!;
      const doTexto = new Set(ps.slice(de, ate));
      const delas = contam.flatMap((c) => vezes[q]!.get(c)!);
      const dentro = new Set(delas.flat());
      const seguidas = ps.slice(de, ate).filter((p, i) => !contadas[de + i] || dentro.has(p));
      for (const l of delas) if (!doTexto.has(l[0]!)) {
        const [pagina, y] = [l[0]!.pagina, l[0]!.caixas[0]!.y1];
        const i = seguidas.findIndex((p) => p.pagina > pagina || (p.pagina === pagina && p.caixas[0]!.y1 > y));
        seguidas.splice(i < 0 ? seguidas.length : i, 0, ...l);
      }
      const letras = [...seguidas, ...[...ps.slice(0, de), ...ps.slice(ate)].filter((p) => !dentro.has(p))].filter((p) => p.letras);
      return { letras, texto: letras.map((p) => soLetras(comoSeLe(p))).join("") };
    };
    const [x, y] = [ler(0, this.a, this.contadas.a), ler(1, this.b, this.contadas.b)];
    if (x.texto === y.texto || deAltoABaixo(x.letras) === deAltoABaixo(y.letras)) return null;
    const noLugar = (ps: readonly Palavra[], contadas: Uint8Array, quais: ReadonlySet<number>) => ps.every((p, i) => !p.letras || contadas[i] || quais.has(i));
    if (iguais && noLugar(this.a, this.contadas.a, iguais.a) && noLugar(this.b, this.contadas.b, iguais.b)) return null;
    let n = 0;
    while (x.texto[n] === y.texto[n]) n++;
    const linhaDe = (ps: readonly Palavra[]) => {
      let k = 0;
      for (let ate = 0; k < ps.length && (ate += soLetras(comoSeLe(ps[k]!)).length) <= n; ) k++;
      return ps.filter((p, i) => Math.abs(i - k) < 40 && p.pagina === ps[k]?.pagina && Math.abs(p.caixas[0]!.y2 - ps[k]!.caixas[0]!.y2) < 1.5);
    };
    return [linhaDe(x.letras), linhaDe(y.letras)];
  }
  temAlguma(t: Trecho, quais: { a: ReadonlySet<number>; b: ReadonlySet<number> }): boolean {
    for (let i = t.a0; i < t.a1; i++) if (quais.a.has(i)) return true;
    for (let j = t.b0; j < t.b1; j++) if (quais.b.has(j)) return true;
    return false;
  }
  naMesmaLinha(t: Trecho, iguais: { a: ReadonlySet<number>; b: ReadonlySet<number> }): boolean {
    const todas = (de: number, ate: number, quais: ReadonlySet<number>) => {
      for (let i = de; i < ate; i++) if (!quais.has(i)) return false;
      return true;
    };
    return todas(t.a0, t.a1, iguais.a) && todas(t.b0, t.b1, iguais.b);
  }

  /** Tudo o que há neste trecho está em páginas com as mesmas letras, nos mesmos lugares: só a ordem em que se leram é outra. */
  naMesmaFolha(t: Omit<Trecho, "tipo">, identicas: Vistas["identicas"]): boolean {
    const paginas = (ps: readonly Palavra[], de: number, ate: number) => new Set(ps.slice(de, ate).flatMap((p) => p.caixas.map((k) => k.pagina)));
    const [pa, pb] = [paginas(this.a, t.a0, t.a1), paginas(this.b, t.b0, t.b1)];
    return pa.size + pb.size > 0 && [...pa].every((p) => identicas.antigo.has(p)) && [...pb].every((q) => identicas.novo.has(q));
  }

  /** A caixinha no fim de um trecho novo é da linha que vem depois, e que já estava: o que mudou nela diz-se à parte. */
  semOSinalDoFim(t: Trecho): Trecho[] {
    if (t.tipo) return [t];
    let { a1, b1 } = t;
    while (a1 > t.a0 && eSinal(this.a[a1 - 1]!)) a1--;
    while (b1 > t.b0 && eSinal(this.b[b1 - 1]!)) b1--;
    // Uma caixinha que virou "x" continua a ser uma troca.
    const doMesmo = (a1 > t.a0 && a1 < t.a1) || (b1 > t.b0 && b1 < t.b1);
    return doMesmo && this.par[t.a1] === t.b1 ? [{ ...t, a1, b1 }, { ...t, a0: a1, b0: b1 }] : [t];
  }

  /** Quase tudo o que há neste trecho está desenhado no outro, no mesmo lugar: numa folha escaneada, deve ser a leitura que errou. */
  veemSeParecidas(t: Trecho, parecidas: Vistas["parecidas"]): boolean {
    const [daqui, dela] = [this.a.slice(t.a0, t.a1), this.b.slice(t.b0, t.b1)].map((ps) => ps.reduce((n, p) => n + p.chave.length, 0)) as [number, number];
    const vistas = this.a.slice(t.a0, t.a1).reduce((n, p, k) => n + (parecidas.a.has(t.a0 + k) ? p.chave.length : 0), 0) + this.b.slice(t.b0, t.b1).reduce((n, p, k) => n + (parecidas.b.has(t.b0 + k) ? p.chave.length : 0), 0);
    return vistas > (daqui + dela) * 0.85;
  }

  /** Só a bolinha ou o quadradinho de uma linha: sozinhos não dizem nada a ninguém. Vai com o que está escrito ao lado. */
  soSinal(t: Trecho): Achado | null {
    if ((t.a0 < t.a1) === (t.b0 < t.b1) || ![...this.a.slice(t.a0, t.a1), ...this.b.slice(t.b0, t.b1)].every(eSinal)) return null;
    // Uma bolinha cheia dentro de outra vazia são duas: a que ficou também se pula.
    let [i, j] = [t.a1, t.b1];
    while (this.par[i] === j && eSinal(this.a[i]!)) [i, j] = [i + 1, j + 1];
    if (this.par[i] !== j || !this.a[i]?.letras) return null;
    let n = 1;
    while (n < 12 && this.par[i + n] === j + n && !this.a[i + n]!.abre && this.a[i + n]!.caixas[0]!.y1 === this.a[i]!.caixas[0]!.y1) n++;
    // No que não o tem, a marca vai para onde ele estaria.
    const [tem, de, ate, x, y] = t.a0 < t.a1 ? [this.a, t.a0, t.a1, this.a[i]!, this.b[j]!] : [this.b, t.b0, t.b1, this.b[j]!, this.a[i]!];
    const minhas = tem.slice(de, ate).flatMap((p) => p.caixas);
    const [cx, cy] = [x.caixas[0]!, y.caixas[0]!];
    const la = minhas.map((k): NaPagina => ({ pagina: cy.pagina, x1: k.x1 + cy.x1 - cx.x1, x2: k.x2 + cy.x1 - cx.x1, y1: k.y1 + cy.y1 - cx.y1, y2: k.y2 + cy.y1 - cx.y1 }));
    return { tipo: "sinal", a0: i, a1: i + n, b0: j, b1: j + n, caixas: tem === this.a ? [minhas, la] : [la, minhas], ...(this.podeSerDaLeitura(t) ? { duvida: "leitura" } : {}) };
  }

  /** Uma figura pequena ao lado do texto é um sinal dele, e já se conferiu na foto da página. */
  eSinal({ antiga, nova }: FiguraMudada): boolean {
    const pequena = (f: Figura | undefined, ps: Palavra[]) => !f || (Math.max(f.caixa.x2 - f.caixa.x1, f.caixa.y2 - f.caixa.y1) <= SINAL && ps.some((p) => p.pagina === f.pagina));
    return pequena(antiga, this.a) && pequena(nova, this.b);
  }

  /** Tem no meio uma página que não se leu: não se sabe se mudou. */
  naPaginaDeFora(t: Trecho): boolean {
    const tem = (ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).some((p) => p.chave.startsWith(FORA));
    if (tem(this.a, t.a0, t.a1) || tem(this.b, t.b0, t.b1)) return true;
    // O cabeçalho que só se vê num deles, quando do outro quase nada se leu.
    return (t.b0 === t.b1 && t.a1 <= this.da.correntes[0]![1] && this.#quaseTodaFora(this.db)) || (t.a0 === t.a1 && t.b1 <= this.db.correntes[0]![1] && this.#quaseTodaFora(this.da));
  }

  /** As palavras que se leram e ficaram no mesmo vão que uma página de fora, e as que são demais para terem ido parar nela. */
  aoLadoDaDeFora(t: Trecho): Trecho[] {
    const deFora = (p: Palavra) => p.chave.startsWith(FORA);
    const quantas = (ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).filter(deFora).length;
    const pedacos = (e: Emendado, outra: Emendado, de: number, ate: number, foraNaOutra: number) => {
      const ps = e.palavras;
      const inicio = quantas(ps, de, ate) ? de : this.#depoisDe(e, de, ate, this.#quaseTodaFora(outra) ? Infinity : foraNaOutra);
      const saida: [number, number][] = [];
      for (let i = inicio; i < ate; i++) {
        if (deFora(ps[i]!)) continue;
        const u = saida.at(-1);
        if (u?.[1] === i && ps[i]!.pagina === ps[u[0]]!.pagina) u[1]++;
        else saida.push([i, i + 1]);
      }
      return saida.filter(([x, y]) => letras(ps, x, y));
    };
    return [
      ...pedacos(this.da, this.db, t.a0, t.a1, quantas(this.b, t.b0, t.b1)).map(([a0, a1]) => ({ a0, a1, b0: t.b1, b1: t.b1 })),
      ...pedacos(this.db, this.da, t.b0, t.b1, quantas(this.a, t.a0, t.a1)).map(([b0, b1]) => ({ a0: t.a1, a1: t.a1, b0, b1 })),
    ];
  }

  #quaseTodaFora = (e: Emendado) => e.doc.folhas.filter((f) => f.fora).length > e.doc.folhas.length / 2;

  /** Uma página que não abriu não explica o sumiço de três: onde começa, num trecho, o que passa de `paginas` cheias. */
  #depoisDe({ palavras: ps }: Emendado, de: number, ate: number, paginas: number): number {
    const daPagina = new Map<number, number>();
    for (const p of ps) daPagina.set(p.pagina, (daPagina.get(p.pagina) ?? 0) + 1);
    const cheias = (fim: number) => ps.slice(de, fim).reduce((n, p) => n + 1 / daPagina.get(p.pagina)!, 0);
    if (cheias(ate) < paginas + 0.25) return ate;
    let i = de;
    for (let n = 0; i < ate && (n < paginas - 0.01 || !ps[i]!.abre); i++) n += 1 / daPagina.get(ps[i]!.pagina)!;
    return i;
  }

  /** Uma diferença pequena numa página que era imagem pode ser só uma letra lida errado. */
  podeSerDaLeitura(t: Trecho): boolean {
    const lida = (e: Emendado, ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).some((p) => e.doc.folhas[p.pagina]!.separada.reconhecida);
    // Com um lado vazio, conta a página em que ele está: o que falta ali pode ter ficado sem ler.
    const [a0, a1] = t.a0 < t.a1 ? [t.a0, t.a1] : [Math.max(0, t.a0 - 1), t.a0 + 1];
    const [b0, b1] = t.b0 < t.b1 ? [t.b0, t.b1] : [Math.max(0, t.b0 - 1), t.b0 + 1];
    if (!lida(this.da, this.a, a0, a1) && !lida(this.db, this.b, b0, b1)) return false;
    const so = (ps: Palavra[], de: number, ate: number) => ps.slice(de, ate).filter((p) => p.letras).map((p) => (p.chave.startsWith("\u0001") ? p.texto : p.chave)).join("").toLowerCase().normalize("NFD").replace(/[\p{M}^]/gu, "");
    const [x, y] = [so(this.a, t.a0, t.a1), so(this.b, t.b0, t.b1)];
    if (!x || !y) return (x || y).length < 3;
    return distancia(x, y) <= Math.max(1, Math.max(x.length, y.length) * 0.34);
  }

  /** Para pôr em ordem: a posição no texto do novo. O que está nas margens e nas notas vai para a página em que está. */
  posicao(t: Omit<Trecho, "tipo">): number {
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

  /** Onde começa, no texto do novo, uma página dele. */
  comecoDaPagina(pagina: number): number {
    const [t0, t1] = this.db.correntes[1]!;
    let i = t0;
    while (i < t1 && this.b[i]!.pagina < pagina) i++;
    return i;
  }

  /** Para cada página do novo, as do antigo em que está o texto dela. */
  paginasDoNovo(aMaiorPrimeiro = false, identicas?: ReadonlyMap<number, number>): number[][] {
    const [antigas, novas] = [this.da.doc.folhas.length, this.db.doc.folhas.length];
    const vezes = Array.from({ length: novas }, () => new Map<number, number>());
    const [t0, t1] = this.db.correntes[1]!;
    for (let j = t0; j < t1; j++) {
      const i = this.rap[j]!;
      if (i < 0 || this.movB[j]) continue;
      const v = vezes[this.b[j]!.pagina]!;
      v.set(this.a[i]!.pagina, (v.get(this.a[i]!.pagina) ?? 0) + 1);
    }
    return vezes.map((v, q) => {
      const mais = Math.max(0, ...v.values());
      if (!mais) return antigas === novas ? [q] : [];
      return [...v].filter(([, n]) => n > mais * 0.1).sort((x, y) => (aMaiorPrimeiro ? y[1] - x[1] : 0)).map(([p]) => p);
    }).map((ps, q) => {
      const p = identicas?.get(q);
      return p === undefined || ps.includes(p) ? ps : [...ps, p];
    });
  }

  /** A primeira palavra do texto que vem depois de uma figura. */
  depoisDa(qual: Qual, { pagina, caixa }: Figura): number {
    const e = qual === "novo" ? this.db : this.da;
    const [t0, t1] = e.correntes[1]!;
    let i = t0;
    while (i < t1 && (e.palavras[i]!.pagina < pagina || (e.palavras[i]!.pagina === pagina && e.palavras[i]!.caixas[0]!.y1 < caixa.y1))) i++;
    return i;
  }

  /**
   * A mesma figura não está mais entre as mesmas linhas, ou andou para o lado, ou mudou de tamanho: o carimbo que estava na linha de
   * cima. A que só passou de uma página para a outra continua depois da mesma linha.
   */
  foiParaOutroLugar({ antiga, nova }: FiguraMudada, { soPalavras, mesmasFiguras }: Vistas): boolean {
    if (!antiga || !nova) return false;
    const [c, k] = [antiga.caixa, nova.caixa];
    const FOLGA = 4;
    // Com outra letra não se sabe onde cada figura devia estar, a não ser que o texto todo da folha esteja onde estava.
    if (soPalavras.antigo.has(antiga.pagina) || soPalavras.novo.has(nova.pagina)) return Math.max(Math.abs(c.x1 - k.x1), Math.abs(c.y1 - k.y1)) > FOLGA * 3 && this.#textoParado(antiga.pagina, nova.pagina, FOLGA);
    if (Math.abs(c.x2 - c.x1 - (k.x2 - k.x1)) > FOLGA || Math.abs(c.y2 - c.y1 - (k.y2 - k.y1)) > FOLGA) return true;
    const casadas = (qual: Qual) => {
      const [ps, par, f] = qual === "antigo" ? ([this.a, this.par, antiga] as const) : ([this.b, this.rap, nova] as const);
      const meio = (f.caixa.y1 + f.caixa.y2) / 2;
      let [antes, depois, perto]: (number | null)[] = [null, null, null];
      const longe = (i: number) => ateLa(ps[i]!.caixas[0]!, f.caixa);
      const naPagina = ps.flatMap((p, i) => (par[i]! >= 0 && p.pagina === f.pagina && p.letras && !p.torta ? [i] : []));
      for (const i of naPagina) {
        const acima = (ps[i]!.caixas[0]!.y1 + ps[i]!.caixas[0]!.y2) / 2 <= meio;
        if (perto === null || longe(i) < longe(perto)) perto = i;
        if (acima && (antes === null || longe(i) < longe(antes))) antes = i;
        if (!acima && (depois === null || longe(i) < longe(depois))) depois = i;
      }
      const noAlto = antes === null;
      // No alto, ou no pé, a linha de antes é a última da página anterior, e a de depois, a primeira da seguinte.
      antes ??= ps.findLastIndex((p, i) => par[i]! >= 0 && p.pagina < f.pagina);
      if (depois === null) depois = ps.findIndex((p, i) => par[i]! >= 0 && p.pagina > f.pagina);
      return { antes, depois, perto, noAlto };
    };
    const [x, y] = [casadas("antigo"), casadas("novo")];
    // O emblema do alto das páginas fica onde estava, seja qual for o texto que vem embaixo.
    if (x.perto === null || y.perto === null || (x.noAlto && y.noAlto)) {
      const aqui = (o: Caixa) => Math.abs(o.x1 - k.x1) < FOLGA && Math.abs(o.y1 - k.y1) < FOLGA;
      // Os selos de duas folhas trocaram de lugar: um passou à frente do outro, o que texto nenhum faz.
      return !aqui(c) || mesmasFiguras.some(([o, u]) => aqui(o) && aqui(u) && (o.pagina - antiga.pagina) * (u.pagina - nova.pagina) < 0);
    }
    const j = y.perto;
    if (Math.abs(c.x1 - k.x1 - (this.a[this.rap[j]!]!.caixas[0]!.x1 - this.b[j]!.caixas[0]!.x1)) > FOLGA && Math.abs(c.x1 - k.x1) > FOLGA) return true;
    const mesma = (i: number, o: number) => {
      if (i < 0 || o < 0) return i === o;
      const [u, v] = [this.b[this.par[i]!]!.caixas[0]!, this.b[o]!.caixas[0]!];
      return u.pagina === v.pagina && Math.min(u.y2, v.y2) - Math.max(u.y1, v.y1) > 0;
    };
    return !mesma(x.antes, y.antes) && !mesma(x.depois, y.depois);
  }

  /** Quase todas as palavras que estão nas duas folhas estão, nas duas, no mesmo ponto. */
  #textoParado(p: number, q: number, folga: number): boolean {
    let [todas, paradas] = [0, 0];
    this.par.forEach((j, i) => {
      const [c, k] = [this.a[i]!.caixas[0]!, this.b[j]?.caixas[0]];
      if (!k || c.pagina !== p || k.pagina !== q) return;
      todas++;
      if (Math.abs(c.x1 - k.x1) < folga && Math.abs(c.y1 - k.y1) < folga) paradas++;
    });
    return todas > 10 && paradas > todas * 0.8;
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
    const [e, minhas] = aqui === "novo" ? [this.db, this.a] : [this.da, this.b];
    const depois = this.depoisDa(la, figura);
    // No pé da página, a palavra que vem depois já é de outra.
    const k = this.parDe(la, minhas[depois]?.pagina !== figura.pagina && minhas[depois - 1]?.pagina === figura.pagina ? depois - 1 : depois);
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

/** Onde uma tem um espaço, a outra tem um vão maior que o de entre as letras: "A B C D E" não é "AB CD E". */
function mesmosVaos(a: readonly Palavra[], b: readonly Palavra[]): boolean {
  // Quanto falta de uma letra à outra, contado em letras do texto: só se compara onde as duas podem ter um espaço.
  const vaos = (ps: readonly Palavra[]) => {
    const saida = new Map<number, number>();
    let n = 0;
    ps.forEach((p, i) => {
      const [k, u] = [p.caixas[0]!, ps[i - 1]?.caixas.at(-1)];
      if (u) saida.set(n, u.pagina === k.pagina && k.x1 >= u.x2 - 1 ? k.x1 - u.x2 : Infinity);
      n += p.chave.length;
    });
    return saida;
  };
  const [va, vb] = [vaos(a), vaos(b)];
  const largos = (deUma: Map<number, number>, daOutra: Map<number, number>) => {
    const certos = [...deUma].filter(([, v]) => v < Infinity).map(([, v]) => v).sort((x, y) => x - y);
    const comum = certos[Math.floor(certos.length / 2)] ?? 0;
    // O espaço que só esta tem é o de entre as letras; um igual a ele, onde a outra também tem um, seria espaço de verdade.
    return [...deUma].every(([n, v]) => (daOutra.has(n) ? v > comum * 1.4 : v <= comum * 1.4));
  };
  return a.length > b.length ? largos(va, vb) : largos(vb, va);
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

/** Tudo o que há num documento, como um lado só. */
export const ladoInteiro = (doc: Documento): Lado => lado(doc, doc.palavras, 0, doc.palavras.length);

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
