// QUE PEDAÇO DO PDF MOSTRAR para um link de dentro. Se o destino é uma figura ou uma tabela, ela com a legenda; se não
// dá para saber, a faixa da página que começa no destino.
//
// O PDF não diz onde estão as figuras. Aqui se junta o que se sabe: o texto da página (a legenda "Figura 1.", os
// parágrafos) e a tinta (o que há desenhado, num retrato pequeno da página). As contas são todas na página virada de
// modo que o texto fique em pé, com 1 pixel por ponto e o zero no alto, à esquerda.
import type { Giro, Lugar, Pagina, PdfAberto, Quadro, Trecho } from "../../contratos/pdf.ts";
import { pontoNaTela, quadroNaPagina, quadroNaTela, tamanhoNaTela } from "../medidas.ts";

export interface Recorte {
  pagina: number;
  quadro: Quadro;
  /** "Figura 1", quando é uma. */
  nome: string | null;
}

export interface Caixa {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Um pedaço de linha sem buraco no meio: uma linha de parágrafo, ou uma casa de tabela. */
export interface Corrida extends Caixa {
  texto: string;
}

/** Onde há algo desenhado. `escala`: pixels do retrato por ponto. */
export interface Tinta {
  largura: number;
  altura: number;
  escala: number;
  pontos: Uint8Array;
}

/** O respiro em volta do recorte. */
const FOLGA = 10;
/** A altura da faixa, quando não há figura. */
const FAIXA = 190;
/** Um branco maior que este separa a figura do que não é dela. */
const VAO_DA_FIGURA = 36;
const VAO_DA_TABELA = 26;

const PALAVRAS = "figura|figure|fig|imagem|image|foto|fotografia|ilustração|gráfico|chart|graph|mapa|diagrama|esquema|tabela|table|tab|quadro";
const NUMERO = String.raw`(?:n[º°o]\.?\s*)?(\d+(?:[.\-–]\d+)*)`;
/** Uma legenda começa a linha, e o que vem depois do número não continua a frase ("Figura 1 mostra…" não é uma). */
const LEGENDA = new RegExp(String.raw`^\s*(${PALAVRAS})\.?\s*${NUMERO}[a-z]?\s*(?:[.:–—\-)|]|$|(?=\s\p{Lu}))`, "iu");
const NO_LINK = new RegExp(String.raw`(?<!\p{L})(${PALAVRAS})s?\.?\s*${NUMERO}`, "iu");
const eTabela = (palavra: string) => /^(tab|quadro)/i.test(palavra);

const altura = (c: Caixa) => c.y2 - c.y1;
const largura = (c: Caixa) => c.x2 - c.x1;
const cruza = (a: Caixa, b: { x1: number; x2: number }) => a.x1 < b.x2 && b.x1 < a.x2;
const juntas = (caixas: readonly Caixa[]): Caixa => ({
  x1: Math.min(...caixas.map((c) => c.x1)),
  y1: Math.min(...caixas.map((c) => c.y1)),
  x2: Math.max(...caixas.map((c) => c.x2)),
  y2: Math.max(...caixas.map((c) => c.y2)),
});

/** Junta os trechos da mesma linha que estão lado a lado. De cima para baixo. */
export function corridas(trechos: readonly (Caixa & { texto: string })[]): Corrida[] {
  const prontas: Corrida[] = [];
  const daEsquerda = trechos.filter((t) => t.texto.trim()).sort((a, b) => a.x1 - b.x1);
  for (const t of daEsquerda) {
    const h = altura(t);
    const lado = prontas.find((c) => {
      const comum = Math.min(c.y2, t.y2) - Math.max(c.y1, t.y1);
      const vao = t.x1 - c.x2;
      return comum > 0.5 * Math.min(h, altura(c)) && vao < 0.9 * Math.max(h, altura(c)) && vao > -h;
    });
    if (!lado) prontas.push({ x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2, texto: t.texto });
    else {
      const espaco = t.x1 - lado.x2 > 0.12 * h && !/\s$/.test(lado.texto) && !/^\s/.test(t.texto) ? " " : "";
      Object.assign(lado, juntas([lado, t]), { texto: lado.texto + espaco + t.texto });
    }
  }
  return prontas.sort((a, b) => a.y1 - b.y1);
}

/** As linhas dos parágrafos, com a última, curta, de cada um: é nelas que uma figura acaba. E o vão comum entre elas. */
function paragrafos(linhas: readonly Corrida[]): { corpo: Set<Corrida>; vaoComum: number } {
  const compridas = linhas.filter((c) => c.texto.length >= 25).map(largura).sort((a, b) => a - b);
  const coluna = compridas[Math.floor(compridas.length * 0.9)] ?? Infinity;
  const cheias = linhas.filter((c) => c.texto.length >= 25 && largura(c) >= 0.6 * coluna);
  const corpo = new Set(cheias);
  const mesmaLetra = (c: Corrida, p: Corrida) => Math.abs(altura(c) - altura(p)) < 0.2 * altura(p) && Math.abs(c.x1 - p.x1) < 2 * altura(p);
  // O vão entre as linhas de cada parágrafo. Num trabalho com espaço duplo, ele é maior que a letra.
  const vaos = new Map<Corrida, number>();
  for (const [i, p] of cheias.entries()) {
    const deCima = cheias.slice(0, i).findLast((o) => mesmaLetra(p, o) && o.y2 < p.y1 + 0.5 * altura(p));
    if (deCima && p.y1 - deCima.y2 < 2 * altura(p)) vaos.set(p, p.y1 - deCima.y2);
  }
  const vaoComum = [...vaos.values()].sort((a, b) => a - b)[vaos.size >> 1] ?? 0;
  for (const c of linhas) {
    if (corpo.has(c)) continue;
    for (const p of corpo) {
      const vao = c.y1 - p.y2;
      const cabe = Math.max(0.9 * altura(c), cheias.includes(p) ? (vaos.get(p) ?? vaoComum) + 0.3 * altura(c) : 0);
      if (vao > -0.5 * altura(c) && vao < cabe && mesmaLetra(c, p)) {
        corpo.add(c);
        break;
      }
    }
  }
  return { corpo, vaoComum };
}

export interface Legenda extends Caixa {
  palavra: string;
  numero: string;
}

function legendas(linhas: readonly Corrida[], corpo: Set<Corrida>, vaoComum: number): Legenda[] {
  const achadas: Legenda[] = [];
  for (const [i, c] of linhas.entries()) {
    const m = LEGENDA.exec(c.texto);
    if (!m) continue;
    // No meio de um parágrafo, "Figura 1." é só o fim de uma frase.
    if (linhas.some((p) => p !== c && corpo.has(p) && cruza(p, c) && c.y1 - p.y2 < 0.45 * altura(c) && c.y1 > p.y1 && Math.abs(altura(p) - altura(c)) < 0.1 * altura(c))) continue;
    let bloco: Caixa = c;
    let ultima = c;
    corpo.delete(c);
    // A legenda comprida continua nas linhas de baixo, coladas nela.
    for (const l of linhas.slice(i + 1)) {
      const vao = l.y1 - bloco.y2;
      // Com as linhas abertas, a de baixo só é da legenda se a de cima foi até o fim.
      const colada = vao <= 0.6 * altura(c) || (vao < vaoComum + 0.1 * altura(c) && largura(ultima) > 0.9 * largura(l));
      if (!colada || altura(bloco) > 7 * altura(c)) break;
      if (vao < -0.3 * altura(c) || !cruza(l, bloco) || Math.abs(altura(l) - altura(c)) > 0.2 * altura(c)) continue;
      bloco = juntas([bloco, l]);
      ultima = l;
      corpo.delete(l);
    }
    achadas.push({ x1: bloco.x1, y1: bloco.y1, x2: bloco.x2, y2: bloco.y2, palavra: m[1]!, numero: m[2]! });
  }
  return achadas;
}

/** O que o texto da página diz: as linhas dela, quais são de parágrafo e quais são legendas. */
export function doTexto(trechos: readonly (Caixa & { texto: string })[]): { linhas: Corrida[]; corpo: Set<Corrida>; legendas: Legenda[] } {
  const linhas = corridas(trechos);
  const { corpo, vaoComum } = paragrafos(linhas);
  return { linhas, corpo, legendas: legendas(linhas, corpo, vaoComum) };
}

/** O que há desenhado dentro de um retângulo, bem justo. Nulo: nada. */
export function justo(t: Tinta, c: Caixa): Caixa | null {
  const [de, ate] = [(v: number, max: number) => Math.max(0, Math.min(max, Math.floor(v * t.escala))), (v: number, max: number) => Math.max(0, Math.min(max, Math.ceil(v * t.escala)))];
  let [x1, y1, x2, y2] = [Infinity, Infinity, -1, -1];
  for (let y = de(c.y1, t.altura); y < ate(c.y2, t.altura); y++) {
    for (let x = de(c.x1, t.largura); x < ate(c.x2, t.largura); x++) {
      if (!t.pontos[y * t.largura + x]) continue;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      y2 = y;
    }
  }
  return y2 < 0 ? null : { x1: x1 / t.escala, y1: y1 / t.escala, x2: (x2 + 1) / t.escala, y2: (y2 + 1) / t.escala };
}

/** A partir de uma borda, segue o desenho até um branco grande. Devolve o que achou, justo. */
function seguido(t: Tinta, zona: Caixa, sentido: "cima" | "baixo", vao: number): Caixa | null {
  const passo = 1 / t.escala;
  const linha = (y: number) => justo(t, { ...zona, y1: y, y2: y + passo * 0.5 }) !== null;
  let branco = 0;
  let fim: number | null = null;
  // Só o que cabe inteiro na zona: meio passo a mais traria um fio da linha de texto que a fecha.
  for (let i = 0; i < Math.floor(altura(zona) / passo); i++) {
    const y = sentido === "cima" ? zona.y2 - (i + 1) * passo : zona.y1 + i * passo;
    if (linha(y)) {
      branco = 0;
      fim = y;
    } else if ((branco += passo) > vao) break;
  }
  if (fim === null) return null;
  return justo(t, sentido === "cima" ? { ...zona, y1: fim } : { ...zona, y2: fim + passo });
}

export interface ParaRecortar {
  largura: number;
  altura: number;
  trechos: readonly (Caixa & { texto: string })[];
  tinta: Tinta;
  /** O destino do link. Sem `y`, ele só diz a página. */
  alvo: { x?: number; y?: number };
  /** O que está escrito no link. */
  texto: string;
}

export function recortar({ largura: L, altura: A, trechos, tinta, alvo, texto }: ParaRecortar): Caixa & { nome: string | null } {
  const { linhas, corpo, legendas: todas } = doTexto(trechos);
  const h = [...linhas].map(altura).sort((a, b) => a - b)[linhas.length >> 1] ?? 12;

  const comFolga = (c: Caixa): Caixa => ({ x1: Math.max(0, c.x1 - FOLGA), y1: Math.max(0, c.y1 - FOLGA), x2: Math.min(L, c.x2 + FOLGA), y2: Math.min(A, c.y2 + FOLGA) });

  /** A largura em que a figura pode estar: a da página, ou a da coluna, quando há outra ao lado. */
  const zonaDe = (c: { x1: number; x2: number }): { x1: number; x2: number } => {
    let minha = { x1: c.x1, x2: c.x2 };
    const daColuna = [...corpo].filter((p) => cruza(p, c));
    if (daColuna.length) minha = juntas([{ ...minha, y1: 0, y2: 0 }, ...daColuna]);
    const outras = [...corpo].filter((p) => !cruza(p, minha));
    const antes = Math.max(0, ...outras.filter((p) => p.x2 <= minha.x1).map((p) => (p.x2 + minha.x1) / 2));
    const depois = Math.min(L, ...outras.filter((p) => p.x1 >= minha.x2).map((p) => (p.x1 + minha.x2) / 2));
    return { x1: antes, x2: depois };
  };

  const doLink = NO_LINK.exec(texto);
  const pelaLegenda = (l: Legenda, exata: boolean): (Caixa & { nome: string }) | null => {
    const lados = zonaDe(l);
    const outras = [...corpo, ...todas.filter((o) => o !== l)].filter((p) => cruza(p, lados));
    // A perna do "p" passa do quadro da linha: é dela, e não da figura.
    const emCima: Caixa = { ...lados, y1: Math.max(0, ...outras.filter((p) => p.y2 <= l.y1 + 1).map((p) => p.y2 + 0.15 * altura(p))), y2: l.y1 };
    const embaixo: Caixa = { ...lados, y1: l.y2, y2: Math.min(A, ...outras.filter((p) => p.y1 >= l.y2 - 1).map((p) => p.y1)) };
    // O link leva a esta legenda se diz o nome dela, se cai nela ou no alto do que está logo acima.
    const naLegenda = alvo.y !== undefined && alvo.y > l.y1 - 2.5 * h && alvo.y < l.y2 + 0.5 * h;
    const acima = alvo.y !== undefined && alvo.y >= emCima.y1 - h && alvo.y <= l.y1;
    if (!exata && !naLegenda && !acima) return null;

    const tenta = (lado: "cima" | "baixo") => {
      const c = lado === "cima" ? seguido(tinta, emCima, "cima", VAO_DA_FIGURA) : seguido(tinta, embaixo, "baixo", VAO_DA_TABELA);
      return c && altura(c) > 1.5 * h ? c : null;
    };
    const primeiro = acima && !naLegenda ? "cima" : eTabela(l.palavra) ? "baixo" : "cima";
    const corpoDela = tenta(primeiro) ?? tenta(primeiro === "cima" ? "baixo" : "cima");
    if (!corpoDela) return null;
    const recorte = comFolga(juntas([corpoDela, l]));
    // O respiro não alcança o parágrafo de cima.
    return { ...recorte, y1: Math.max(recorte.y1, Math.min(emCima.y1, corpoDela.y1)), nome: `${l.palavra[0]!.toUpperCase()}${l.palavra.slice(1).toLowerCase()} ${l.numero}` };
  };

  const chamada = doLink && todas.find((l) => l.numero === doLink[2] && eTabela(l.palavra) === eTabela(doLink[1]!));
  const achada = chamada && pelaLegenda(chamada, true);
  if (achada) return achada;
  if (!doLink && alvo.y !== undefined) {
    const perto = [...todas].sort((a, b) => Math.abs(a.y1 - alvo.y!) - Math.abs(b.y1 - alvo.y!));
    for (const l of perto) {
      const c = pelaLegenda(l, false);
      if (c) return c;
    }
  }

  // A faixa: do destino para baixo, sem cortar uma linha ao meio.
  const lados = zonaDaFaixa(corpo, alvo.x, L);
  const daZona = linhas.filter((c) => cruza(c, lados));
  let y1 = alvo.y === undefined ? (justo(tinta, { ...lados, y1: 0, y2: A })?.y1 ?? 0) : Math.max(0, Math.min(alvo.y, A - 40));
  const partida = daZona.find((c) => c.y1 < y1 && c.y2 > y1 + 0.3 * altura(c));
  if (partida) y1 = partida.y1;
  // Um destino no pé da página: a faixa sobe, para não ficar só um fio dela.
  y1 = Math.max(0, Math.min(y1, A - FAIXA));
  const cortadaEmCima = daZona.find((c) => c.y1 < y1 - 0.5 && c.y2 > y1 + 0.5);
  if (cortadaEmCima) y1 = cortadaEmCima.y1;
  let y2 = Math.min(A, y1 + FAIXA);
  const cortada = daZona.filter((c) => c.y1 < y2 && c.y2 > y2);
  if (cortada.length) {
    const antes = Math.min(...cortada.map((c) => c.y1)) - 1;
    if (antes > y1 + 60) y2 = antes;
  }
  const dentro = justo(tinta, { ...lados, y1, y2 });
  if (!dentro) return { x1: 0, y1, x2: L, y2, nome: null };
  // O respiro de cima não alcança a linha de antes.
  const topo = Math.max(0, y1 - 4, ...daZona.filter((c) => c.y2 <= y1 + 0.5).map((c) => c.y2));
  return { x1: Math.max(0, dentro.x1 - FOLGA), y1: topo, x2: Math.min(L, dentro.x2 + FOLGA), y2: Math.min(A, Math.max(dentro.y2 + 4, y1 + 60)), nome: null };
}

/** A coluna do destino, quando a página tem mais de uma e o destino diz de que lado está. */
function zonaDaFaixa(corpo: Set<Corrida>, x: number | undefined, L: number): { x1: number; x2: number } {
  const tudo = { x1: 0, x2: L };
  if (!x) return tudo;
  const colunas: { x1: number; x2: number }[] = [];
  for (const c of [...corpo].sort((a, b) => a.x1 - b.x1)) {
    const ultima = colunas.at(-1);
    if (ultima && c.x1 < ultima.x2) ultima.x2 = Math.max(ultima.x2, c.x2);
    else colunas.push({ x1: c.x1, x2: c.x2 });
  }
  if (colunas.length < 2) return tudo;
  const i = Math.max(0, colunas.findLastIndex((c) => c.x1 - 24 <= x));
  const [antes, esta, depois] = [colunas[i - 1], colunas[i]!, colunas[i + 1]];
  return { x1: antes ? (antes.x2 + esta.x1) / 2 : 0, x2: depois ? (esta.x2 + depois.x1) / 2 : L };
}

/** O lado maior do retrato da página. */
export const RETRATO = 900;

/** O que difere do fundo. O fundo é a cor que mais aparece. */
export function lerTinta(tela: HTMLCanvasElement, escala: number): Tinta {
  const { width: largura, height: altura } = tela;
  const { data } = tela.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, largura, altura);
  const contas = new Map<number, number>();
  for (let i = 0; i < data.length; i += 4 * 13) {
    const cor = ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3);
    contas.set(cor, (contas.get(cor) ?? 0) + 1);
  }
  const fundo = [...contas].reduce((a, b) => (b[1] > a[1] ? b : a), [0x7fff, 0])[0];
  const [r, g, b] = [((fundo >> 10) & 31) * 8 + 4, ((fundo >> 5) & 31) * 8 + 4, (fundo & 31) * 8 + 4];
  const pontos = new Uint8Array(largura * altura);
  for (let i = 0, p = 0; p < pontos.length; i += 4, p++) {
    if (Math.abs(data[i]! - r) + Math.abs(data[i + 1]! - g) + Math.abs(data[i + 2]! - b) > 48) pontos[p] = 1;
  }
  return { largura, altura, escala, pontos };
}

/** O mesmo retrato, virado no sentido do relógio. */
export function virar(t: Tinta, graus: number): Tinta {
  if (!graus) return t;
  const { largura: L, altura: A, pontos } = t;
  const [largura, altura] = graus === 180 ? [L, A] : [A, L];
  const virados = new Uint8Array(pontos.length);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const [linha, coluna] = graus === 90 ? [A - 1 - x, y] : graus === 180 ? [A - 1 - y, L - 1 - x] : [x, L - 1 - y];
      virados[y * largura + x] = pontos[linha * L + coluna]!;
    }
  }
  return { largura, altura, escala: t.escala, pontos: virados };
}

/** Quanto a página teria de girar para a maior parte do texto ficar em pé. Sem texto, o giro que ela já tem. */
function giroDoTexto(p: Pagina, trechos: readonly Trecho[]): Giro {
  const letras = new Map<Giro, number>();
  for (const t of trechos) {
    const giro = (((Math.round((t.inclinado?.angulo ?? 0) / 90) * 90) % 360) + 360) % 360 as Giro;
    letras.set(giro, (letras.get(giro) ?? 0) + t.texto.trim().length);
  }
  return [...letras].reduce<[Giro, number]>((a, b) => (b[1] > a[1] ? b : a), [p.giro, 0])[0];
}

/** A página de pé, com o texto e a tinta dela nas mesmas medidas. */
export interface DePe {
  /** A página, com o giro que deixa o texto em pé. */
  pagina: Pagina;
  trechos: (Caixa & { texto: string })[];
  tinta: Tinta;
}

/** `tela` é a página inteira já desenhada, nesta escala. */
export function porDePe(p: Pagina, trechos: readonly Trecho[], tela: HTMLCanvasElement, escala: number): DePe {
  const pagina: Pagina = { ...p, giro: giroDoTexto(p, trechos) };
  return {
    pagina,
    trechos: trechos.map((t) => {
      const q = quadroNaTela(pagina, 1, t.quadro);
      return { x1: q.left, y1: q.top, x2: q.left + q.width, y2: q.top + q.height, texto: t.texto };
    }),
    tinta: virar(lerTinta(tela, escala), (pagina.giro - p.giro + 360) % 360),
  };
}

/** O pedaço da página para onde um link leva. Rejeita quando a página não abre. */
export async function recorteDe(pdf: PdfAberto, lugar: Lugar, texto: string, novaTela = () => document.createElement("canvas")): Promise<Recorte> {
  const p = await pdf.pagina(lugar.pagina);
  const comoSeVe = tamanhoNaTela(p, 1);
  const escala = Math.min(1, RETRATO / Math.max(comoSeVe.largura, comoSeVe.altura));
  const tela = novaTela();
  const [trechos] = await Promise.all([pdf.texto(lugar.pagina), pdf.desenhar(lugar.pagina, tela, escala)]);
  const { pagina: emPe, ...dePe } = porDePe(p, trechos, tela, escala);
  tela.width = tela.height = 0;

  const ponto = pontoNaTela(emPe, 1, { x: lugar.x ?? p.origem?.x ?? 0, y: lugar.y ?? p.origem?.y ?? 0 });
  // Com o texto de lado na página, quem diz a altura é o `x`.
  const [aoLongo, aAltura] = emPe.giro % 180 ? [lugar.y, lugar.x] : [lugar.x, lugar.y];
  const { nome, ...c } = recortar({
    ...tamanhoNaTela(emPe, 1),
    ...dePe,
    alvo: { x: aoLongo === undefined ? undefined : ponto.x, y: aAltura === undefined ? undefined : ponto.y },
    texto,
  });
  return { pagina: lugar.pagina, quadro: quadroNaPagina(emPe, 1, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }), nome };
}
