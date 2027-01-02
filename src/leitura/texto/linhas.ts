// O texto de uma página, arrumado em linhas e blocos, e as duas contas da seleção: que letra está neste ponto, e que
// pedaço da página cobre este trecho. Tudo nas medidas da página (ver ../medidas.ts); a tela não entra aqui.
import type { Quadro, Trecho } from "../../contratos/pdf.ts";
import type { Ponto } from "../medidas.ts";

/** Um trecho no texto da página. O texto da página é a soma dos trechos, sem nada no meio. */
export interface Parte {
  texto: string;
  /** Onde ele começa no texto da página. */
  desvio: number;
  letra: NonNullable<Trecho["letra"]>;
  /** De onde até onde vai, ao longo da linha. */
  de: number;
  ate: number;
}

export interface Linha {
  desvio: number;
  tamanho: number;
  texto: string;
  partes: Parte[];
  /** Quanto a linha é inclinada, em radianos. */
  angulo: number;
  /** Ao longo da linha e para cima dela, já desinclinada. */
  de: number;
  ate: number;
  baixo: number;
  alto: number;
  bloco: number;
}

export interface TextoDaPagina {
  tamanho: number;
  linhas: Linha[];
  /** O texto que anda junto: um parágrafo, uma coluna, uma legenda. */
  blocos: { angulo: number; de: number; ate: number; baixo: number; alto: number; linhas: Linha[] }[];
}

/** Quanto mede um texto. Só a proporção entre as letras importa. */
export type Regua = (texto: string, letra: Parte["letra"]) => number;

const gira = (p: Ponto, a: number): Ponto => (a ? { x: p.x * Math.cos(a) + p.y * Math.sin(a), y: p.y * Math.cos(a) - p.x * Math.sin(a) } : p);

export function arrumar(trechos: readonly Trecho[]): TextoDaPagina {
  const linhas: Linha[] = [];
  let atual: Linha | null = null;
  let desvio = 0;
  for (const t of trechos) {
    if (!t.texto) continue;
    const angulo = ((t.inclinado?.angulo ?? 0) * Math.PI) / 180;
    const canto = t.inclinado ? gira(t.inclinado, angulo) : { x: t.quadro.x1, y: t.quadro.y1 };
    const comprimento = t.inclinado?.comprimento ?? t.quadro.x2 - t.quadro.x1;
    const altura = t.inclinado?.altura ?? t.quadro.y2 - t.quadro.y1;
    atual ??= { desvio, tamanho: 0, texto: "", partes: [], angulo, de: Infinity, ate: -Infinity, baixo: Infinity, alto: -Infinity, bloco: 0 };
    atual.partes.push({ texto: t.texto, desvio, letra: t.letra ?? "sans-serif", de: canto.x, ate: canto.x + comprimento });
    atual.texto += t.texto;
    atual.tamanho += t.texto.length;
    atual.de = Math.min(atual.de, canto.x);
    atual.ate = Math.max(atual.ate, canto.x + comprimento);
    atual.baixo = Math.min(atual.baixo, canto.y);
    atual.alto = Math.max(atual.alto, canto.y + altura);
    desvio += t.texto.length;
    if (t.fimDaLinha) {
      linhas.push(atual);
      atual = null;
    }
  }
  if (atual) linhas.push(atual);

  const blocos: TextoDaPagina["blocos"] = [];
  for (const [i, l] of linhas.entries()) {
    const antes = linhas[i - 1];
    if (antes && !continuaOBloco(antes, l)) blocos.push(novoBloco(l));
    else if (!antes) blocos.push(novoBloco(l));
    const b = blocos.at(-1)!;
    l.bloco = blocos.length - 1;
    b.linhas.push(l);
    b.de = Math.min(b.de, l.de);
    b.ate = Math.max(b.ate, l.ate);
    b.baixo = Math.min(b.baixo, l.baixo);
    b.alto = Math.max(b.alto, l.alto);
  }
  return { tamanho: desvio, linhas, blocos };
}

const novoBloco = (l: Linha) => ({ angulo: l.angulo, de: l.de, ate: l.ate, baixo: l.baixo, alto: l.alto, linhas: [] as Linha[] });

/** A linha de baixo é do mesmo bloco se vem logo depois, embaixo, com letra parecida, e as duas se cruzam de lado. */
function continuaOBloco(antes: Linha, l: Linha) {
  const altura = Math.max(antes.alto - antes.baixo, l.alto - l.baixo);
  const menor = Math.min(antes.alto - antes.baixo, l.alto - l.baixo);
  const desceu = antes.baixo - l.alto;
  return Math.abs(antes.angulo - l.angulo) < 0.02 && menor > altura * 0.6 && desceu > -altura * 0.6 && desceu < altura && l.alto < antes.alto && l.de < antes.ate && antes.de < l.ate;
}

const fora = (v: number, de: number, ate: number) => Math.max(de - v, 0, v - ate);

/** A letra mais perto do ponto, contada no texto da página. Nulo se a página não tem texto. */
export function letraNoPonto(t: TextoDaPagina, ponto: Ponto, regua: Regua): number | null {
  if (!t.linhas.length) return null;
  // Primeiro o bloco, depois a linha dentro dele: assim, passar pelo branco ao lado de uma linha curta, ou entre as
  // colunas, não joga a seleção para outro canto da página.
  let bloco = t.blocos[0]!;
  let menor = Infinity;
  for (const b of t.blocos) {
    const p = gira(ponto, b.angulo);
    const longe = Math.hypot(fora(p.x, b.de, b.ate), fora(p.y, b.baixo, b.alto));
    if (longe < menor) [bloco, menor] = [b, longe];
  }
  const p = gira(ponto, bloco.angulo);
  let linha = bloco.linhas[0]!;
  let altura = Infinity;
  for (const l of bloco.linhas) {
    const longe = Math.abs(p.y - (l.baixo + l.alto) / 2);
    if (longe < altura) [linha, altura] = [l, longe];
  }
  return linha.desvio + naLinha(linha, p.x, regua);
}

/** A divisa entre duas letras de uma linha mais perto de `x`, medido ao longo dela. Conta a partir do começo da linha. */
export function naLinha(l: Linha, x: number, regua: Regua): number {
  let parte = l.partes[0]!;
  let menor = Infinity;
  for (const p of l.partes) {
    const longe = fora(x, p.de, p.ate);
    if (longe < menor) [parte, menor] = [p, longe];
  }
  const inicio = parte.desvio - l.desvio;
  if (x <= parte.de) return inicio;
  if (x >= parte.ate) return inicio + parte.texto.length;
  // A divisa entre duas letras mais perto do ponto, sem cair no meio de uma letra feita de dois códigos.
  let [de, ate] = [0, parte.texto.length];
  while (ate - de > 1) {
    const meio = (de + ate) >> 1;
    if (posicao(parte, meio, regua) <= x) de = meio;
    else ate = meio;
  }
  const perto = x - posicao(parte, de, regua) < posicao(parte, ate, regua) - x ? de : ate;
  return inicio + inteiro(parte.texto, perto);
}

const inteiro = (texto: string, i: number) => {
  const c = texto.charCodeAt(i);
  return c >= 0xdc00 && c <= 0xdfff ? i + 1 : i;
};

/** Onde começa a letra `i` do trecho, ao longo da linha. */
export function posicao(p: Parte, i: number, regua: Regua): number {
  if (i <= 0) return p.de;
  if (i >= p.texto.length) return p.ate;
  const tudo = regua(p.texto, p.letra);
  return p.de + (p.ate - p.de) * (tudo ? regua(p.texto.slice(0, i), p.letra) / tudo : i / p.texto.length);
}

/** O trecho partido nestas letras do texto da página, cada pedaço no lugar em que as letras dele já estavam. */
export function partir(p: Parte, letras: readonly number[], regua: Regua): Parte[] {
  const cortes = [...new Set(letras)].map((l) => l - p.desvio).filter((i) => i > 0 && i < p.texto.length).sort((a, b) => a - b);
  if (!cortes.length) return [p];
  return [0, ...cortes].map((de, i) => {
    const ate = cortes[i] ?? p.texto.length;
    return { ...p, texto: p.texto.slice(de, ate), desvio: p.desvio + de, de: posicao(p, de, regua), ate: posicao(p, ate, regua) };
  });
}

/** Uma faixa por linha, na medida da página: `angulo` em graus, contra o relógio, em volta do canto (x, y). */
export interface Faixa {
  x: number;
  y: number;
  comprimento: number;
  altura: number;
  angulo: number;
}

/**
 * Até onde a faixa de uma linha vai, para baixo e para cima: até encontrar a da linha vizinha, no meio do vão. Assim
 * duas linhas seguidas ficam cobertas sem um risco branco entre elas nem um pedaço pintado duas vezes.
 */
function alturaDaFaixa(l: Linha, bloco: readonly Linha[]): [baixo: number, alto: number] {
  const i = bloco.indexOf(l);
  const vao = (deCima?: Linha, deBaixo?: Linha) => {
    if (!deCima || !deBaixo) return null;
    const v = deCima.baixo - deBaixo.alto;
    return Math.abs(v) < 0.7 * (l.alto - l.baixo) ? v / 2 : null;
  };
  const embaixo = vao(l, bloco[i + 1]);
  const emCima = vao(bloco[i - 1], l);
  return [l.baixo - (embaixo ?? emCima ?? 0), l.alto + (emCima ?? embaixo ?? 0)];
}

/** O que cobre o texto de `de` até `ate`: uma faixa por linha. */
export function faixas(t: TextoDaPagina, de: number, ate: number, regua: Regua): Faixa[] {
  const saida: Faixa[] = [];
  for (const l of t.linhas) {
    if (l.desvio + l.tamanho <= de || l.desvio >= ate) continue;
    const borda = (desvio: number) => {
      const p = l.partes.findLast((q) => q.desvio <= desvio) ?? l.partes[0]!;
      return posicao(p, desvio - p.desvio, regua);
    };
    const [x1, x2] = [de <= l.desvio ? l.de : borda(de), ate >= l.desvio + l.tamanho ? l.ate : borda(ate)];
    if (x2 - x1 < 0.01) continue;
    const [baixo, alto] = alturaDaFaixa(l, t.blocos[l.bloco]!.linhas);
    const canto = gira({ x: x1, y: baixo }, -l.angulo);
    saida.push({ ...canto, comprimento: x2 - x1, altura: alto - baixo, angulo: (l.angulo * 180) / Math.PI });
  }
  return saida;
}

/** O retângulo reto em volta de uma faixa: é o que uma anotação guarda. */
export function emVolta(f: Faixa): Quadro {
  const a = (f.angulo * Math.PI) / 180;
  const cantos = [
    [0, 0],
    [f.comprimento, 0],
    [0, f.altura],
    [f.comprimento, f.altura],
  ].map(([x = 0, y = 0]) => gira({ x, y }, -a));
  const xs = cantos.map((c) => f.x + c.x);
  const ys = cantos.map((c) => f.y + c.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}
