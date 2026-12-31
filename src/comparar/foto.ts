// A FOTO DE CADA PÁGINA: guardada apertada (seiscentas delas soltas não caberiam na memória), e o que se conta nos pontos dela.
import type { Foto } from "../conversor/ler/index.ts";
import type { Caixa } from "../conversor/ler/tipos.ts";

export type FotoGuardada = Omit<Foto, "pontos"> & { apertada: Uint8Array };

const passar = async (dados: Uint8Array, por: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([dados as Uint8Array<ArrayBuffer>]).stream().pipeThrough(por)).arrayBuffer());

export async function apertar({ pontos, ...resto }: Foto): Promise<FotoGuardada> {
  return { ...resto, apertada: await passar(pontos, new CompressionStream("deflate-raw")) };
}
export async function abrirFoto({ apertada, ...resto }: FotoGuardada): Promise<Foto> {
  return { ...resto, pontos: await passar(apertada, new DecompressionStream("deflate-raw")) };
}

/** Ponto por ponto a mesma: apertadas do mesmo jeito, duas fotos iguais dão os mesmos bytes. */
export const identicas = (a: FotoGuardada, b: FotoGuardada) => a.largura === b.largura && a.altura === b.altura && a.apertada.length === b.apertada.length && a.apertada.every((v, i) => v === b.apertada[i]);

/** O tamanho da letra, pela caixa de uma palavra. */
export const tamanhoDe = (c: Caixa) => (c.y2 - c.y1) / 0.97;

/** Quanto uma palavra pode ter a mais, ou a menos, de largura, em partes do tamanho da letra: há programas que mexem um nadinha em cada uma. */
const NADINHA = 0.03;

/** A mesma letra, no mesmo tamanho: a palavra tem a mesma largura. */
export const mesmaLetra = (a: Caixa, b: Caixa) => {
  const [la, lb] = [a.x2 - a.x1, b.x2 - b.x1];
  return Math.abs(tamanhoDe(a) - tamanhoDe(b)) < 0.05 && (Math.abs(lb / la - 1) < 0.004 || Math.abs(lb - la) < tamanhoDe(a) * NADINHA);
};

/** A mesma letra, posta por outro programa: a largura e o tamanho quase são os mesmos, e não são. */
export const letrasSoltas = (a: Caixa, b: Caixa) => mesmaLetra(a, b) && (Math.abs(b.x2 - b.x1 - (a.x2 - a.x1)) > 0.01 || Math.abs(tamanhoDe(a) - tamanhoDe(b)) > 0.002);

/** Quantos pontos da foto uma folha escaneada pode estar mais para lá ou para cá, em volta de uma palavra que está nas duas. */
const TORTA = 4;
/**
 * Numa folha escaneada nada é igual ponto por ponto. O quanto o desenho deste lugar de `a` é, de longe, o deste lugar de `b`, com o papel
 * mais claro ou mais escuro, e um pouco torto: 1 é o mesmo, 0 não tem nada a ver.
 */
export function parecenca(a: Foto, ca: Caixa, b: Foto, dx: number, dy: number): number {
  const r = naFoto(a, ca, 2);
  const [l, h] = [r.x2 - r.x1, r.y2 - r.y1];
  if (l < 3 || h < 3 || a.densidade !== b.densidade) return 0;
  const [ox, oy] = [Math.round(dx * a.densidade), Math.round(dy * a.densidade)];
  const media = (f: Foto, x1: number, y1: number) => {
    let soma = 0;
    for (let y = y1; y < y1 + h; y++) for (let x = x1; x < x1 + l; x++) soma += f.pontos[y * f.largura + x]!;
    return soma / (l * h);
  };
  const ma = media(a, r.x1, r.y1);
  const em = (sx: number, sy: number) => {
    const [x1, y1] = [r.x1 + ox + sx, r.y1 + oy + sy];
    if (x1 < 0 || y1 < 0 || x1 + l > b.largura || y1 + h > b.altura) return 0;
    const mb = media(b, x1, y1);
    let [ab, aa, bb] = [0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      const [u, v] = [a.pontos[(r.y1 + y) * a.largura + r.x1 + x]! - ma, b.pontos[(y1 + y) * b.largura + x1 + x]! - mb];
      ab += u * v;
      aa += u * u;
      bb += v * v;
    }
    return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
  };
  // Primeiro de dois em dois pontos; depois, em volta do melhor.
  let [melhor, mx, my] = [0, 0, 0];
  const tentar = (sx: number, sy: number) => {
    const v = em(sx, sy);
    if (v > melhor) [melhor, mx, my] = [v, sx, sy];
  };
  for (let sy = -TORTA; sy <= TORTA; sy += 2) for (let sx = -TORTA; sx <= TORTA; sx += 2) tentar(sx, sy);
  const [cx, cy] = [mx, my];
  if (melhor > 0.4) for (let sy = -1; sy <= 1; sy++) for (let sx = -1; sx <= 1; sx++) if (sx || sy) tentar(cx + sx, cy + sy);
  return melhor;
}

/** Das medidas da leitura para os pontos da foto, sem sair dela. */
export function naFoto({ densidade: d, largura, altura }: Foto, c: Caixa, folga = 0): Caixa {
  const dentro = (v: number, ate: number) => Math.max(0, Math.min(ate, v));
  return { x1: dentro(Math.floor(c.x1 * d - folga), largura), y1: dentro(Math.floor(c.y1 * d - folga), altura), x2: dentro(Math.ceil(c.x2 * d + folga), largura), y2: dentro(Math.ceil(c.y2 * d + folga), altura) };
}

/** O mais claro menos o mais escuro: perto de zero, ali não se vê nada. */
export function contraste(f: Foto, c: Caixa): number {
  const { x1, y1, x2, y2 } = naFoto(f, c);
  let [menor, maior] = [255, 0];
  for (let y = y1; y < y2; y++) for (let i = y * f.largura + x1; i < y * f.largura + x2; i++) {
    const v = f.pontos[i]!;
    if (v < menor) menor = v;
    if (v > maior) maior = v;
  }
  return Math.max(0, maior - menor);
}

// ─── uma contra a outra ──────────────────────────────────────────────────────────────────────────────────────────
//
// A mesma letra nunca cai duas vezes no mesmo lugar entre os pontos da foto, e cada vez sai com outro cinza. Por isso as duas se
// encaixam antes: num quadrado do tamanho de uma letra, procura-se o deslocamento (até ponto e meio, de quarto em quarto) em que uma mais
// se parece com a outra, e o que sobra é a diferença. Medido em duas letras, finas e grossas, em sete lugares: no tamanho 8, a mesma
// letra deixa até 0,17, e dois algarismos (mesmo o 6 e o 8) de 0,53 para cima; no 10, 0,69 e 2,01; no 12, 0,82 e 3,09. Menor que 8, um
// algarismo já não se distingue de outro.

export const QUADRADO = 8;
/** Diferença de tinta que ainda é a mesma: 1 é um ponto preto. */
const QUASE = 0.16;
/** O que sobra, num quadrado, quando o desenho é outro… */
const SOBRA = 0.45;
/** …quando ele andou um tanto quebrado, e cada risco dele se repartiu de outro jeito entre os pontos… */
const SOBRA_QUEBRADA = 0.7;
const MENOR_SOBRA = 0.4;
/** …e quando a letra deste tamanho é outra. */
export const sobraDaLetra = (tamanho: number) => Math.max(MENOR_SOBRA, Math.min(3, 0.4 + (tamanho - 8) * 0.4));

/** Um pedaço de foto, em tinta (0 é papel), um pouco borrado: é o que deixa encaixar meio ponto para o lado. */
interface Tinta {
  largura: number;
  altura: number;
  tinta: Float32Array;
}

/** Borra, em cima dela mesma, a tinta de um pedaço. */
function borrar(largura: number, altura: number, tinta: Float32Array): Tinta {
  for (let y = 0; y < altura; y++) {
    const inicio = y * largura;
    let [antes, aqui] = [tinta[inicio]!, tinta[inicio]!];
    for (let i = inicio; i < inicio + largura; i++) {
      const depois = i + 1 < inicio + largura ? tinta[i + 1]! : aqui;
      tinta[i] = (antes + 2 * aqui + depois) / 4;
      antes = aqui;
      aqui = depois;
    }
  }
  const linha = tinta.slice(0, largura);
  for (let y = 0; y < altura; y++) {
    const [inicio, baixo] = [y * largura, Math.min(altura - 1, y + 1) * largura];
    for (let x = 0; x < largura; x++) {
      const aqui = tinta[inicio + x]!;
      tinta[inicio + x] = (linha[x]! + 2 * aqui + tinta[baixo + x]!) / 4;
      linha[x] = aqui;
    }
  }
  return { largura, altura, tinta };
}

const PASSO = 0.25;
/** Os deslocamentos, do menor para o maior. */
const PASSOS = Array.from({ length: 169 }, (_, k) => [((k % 13) - 6) * PASSO, (Math.floor(k / 13) - 6) * PASSO] as const).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

/** Quase sempre basta um destes. */
const PRIMEIROS = PASSOS.slice(0, 5);
const PERTO = PASSOS.filter(([dx, dy]) => Math.hypot(dx, dy) <= 1.05);

/** Encaixa `A` em `B`, um quadrado de cada vez, e devolve se sobrou desenho. `naoConta` está nas medidas de `B`; `soltas`, em `emDuasLetras`. */
function encaixe(A: Tinta, B: Tinta, sx: number, sy: number, naoConta: Uint8Array | null, meio = 0, soltas = false) {
  const [la, lb] = [A.largura, B.largura];
  const sobra = (x0: number, y0: number, dx: number, dy: number, basta: number, de = 0, ate = QUADRADO, colunas?: Float32Array) => {
    const [ix, iy] = [Math.floor(dx), Math.floor(dy)];
    const [fx, fy] = [dx - ix, dy - iy];
    let soma = 0;
    for (let y = y0 + de; y < y0 + ate; y++) {
      const ay = Math.max(0, Math.min(A.altura - 2, y + sy + iy));
      if (y >= B.altura) break;
      for (let x = x0; x < x0 + QUADRADO && x < lb; x++) {
        const k = y * lb + x;
        if (naoConta?.[k]) continue;
        const i = ay * la + Math.max(0, Math.min(la - 2, x + sx + ix));
        const va = fx || fy ? (A.tinta[i]! * (1 - fx) + A.tinta[i + 1]! * fx) * (1 - fy) + (A.tinta[i + la]! * (1 - fx) + A.tinta[i + la + 1]! * fx) * fy : A.tinta[i]!;
        const d = Math.abs(va - B.tinta[k]!);
        if (d <= QUASE) continue;
        soma += d;
        if (colunas) colunas[x - x0]! += d;
      }
      if (soma > basta) return soma;
    }
    return soma;
  };
  // O vizinho quase sempre está deslocado o mesmo tanto: começa-se por ele.
  let ultimo: readonly [number, number] = [meio, 0];
  return (x0: number, y0: number, basta: number): boolean => {
    if (sobra(x0, y0, 0, 0, basta) <= basta || sobra(x0, y0, ultimo[0], ultimo[1], basta) <= basta) return false;
    for (const p of PASSOS) if (sobra(x0, y0, p[0], p[1], basta) <= basta) {
      ultimo = p;
      return false;
    }
    if (soltas && emDuasLetras((dx, dy, colunas) => sobra(x0, y0, dx, dy, Infinity, 0, QUADRADO, colunas), basta)) return false;
    return !emDuasPartes((dx, dy, cabe, de, ate) => sobra(x0, y0, dx, dy, cabe, de, ate), tintaDe(A, x0 + sx, y0 + sy), basta);
  };
}

/** Quanto uma letra pode ter chegado para perto da vizinha, em pontos da foto. */
const SOLTA = 0.5;

/**
 * Há programas que, ao salvar de novo, põem cada letra um nadinha para um lado ou para o outro. Num quadrado com o fim de uma letra e o
 * começo da seguinte, a primeira se encaixa de um jeito, e a segunda de outro.
 */
function emDuasLetras(porColuna: (dx: number, dy: number, colunas: Float32Array) => number, basta: number): boolean {
  const vistas = PERTO.map(([dx, dy]) => {
    const colunas = new Float32Array(QUADRADO);
    porColuna(dx, dy, colunas);
    return { dx, dy, colunas };
  });
  return vistas.some((x) => vistas.some((y) => {
    if (x.dy !== y.dy || Math.abs(x.dx - y.dx) > SOLTA) return false;
    let soma = y.colunas.reduce((n, v) => n + v, 0);
    return x.colunas.some((v, k) => (soma += v - y.colunas[k]!) <= basta);
  }));
}

/**
 * As letras caem em pontos inteiros, e o sublinhado delas não: num quadrado com os dois, um pode andar um ponto e o outro não. Encaixa-se o
 * de cima de um jeito, e o de baixo de outro. `pulada`: a tinta das linhas que ficariam entre um e outro, sem ninguém dar por ela.
 */
function emDuasPartes(sobra: (dx: number, dy: number, basta: number, de: number, ate: number) => number, pulada: (de: number, ate: number) => number, basta: number): boolean {
  /** Para cada tanto que se anda na altura, o que menos sobra. */
  const menores = (de: number, ate: number) => {
    const saida = new Map<number, number>();
    for (const [dx, dy] of PERTO) {
      const ja = saida.get(dy) ?? Infinity;
      if (ja > 0) saida.set(dy, Math.min(ja, sobra(dx, dy, Math.min(basta, ja), de, ate)));
    }
    return [...saida].filter(([, v]) => v <= basta);
  };
  for (let corte = 1; corte < QUADRADO; corte++) {
    const cima = menores(0, corte);
    if (!cima.length) continue;
    const baixo = menores(corte, QUADRADO);
    for (const [y1, v1] of cima) for (const [y2, v2] of baixo) if (v1 + v2 <= basta && v1 + v2 + pulada(Math.ceil(corte - 1 + y1) + 1, Math.floor(corte + y2)) <= basta) return true;
  }
  return false;
}

/** A tinta de algumas linhas de um quadrado. */
const tintaDe = ({ largura: l, altura: h, tinta }: Tinta, x0: number, y0: number) => (de: number, ate: number) => {
  let soma = 0;
  for (let y = Math.max(0, y0 + de); y < Math.min(h, y0 + ate); y++) for (let x = Math.max(0, x0); x < Math.min(l, x0 + QUADRADO); x++) if (tinta[y * l + x]! > QUASE) soma += tinta[y * l + x]!;
  return soma;
};

/** Tanta tinta a mais, ou a menos, na mesma palavra: ela é de outra cor. O arredondamento, numa palavra miúda, pesa mais. */
const OUTRA_COR = (tinta: number) => 5 + tinta * 0.06;

interface Pedaco extends Tinta {
  x: number;
  y: number;
  /** A cor do papel nele. */
  fundo: number;
}
/** Quanto o papel, de 0 a 255, pode estar mais claro ou mais escuro. */
const OUTRO_FUNDO = 8;

/** O pedaço da foto com uma palavra. O fundo não conta: a faixa clara de uma linha de tabela anda com ela. */
function pedacoDe(F: Foto, c: Caixa): Pedaco {
  const r = naFoto(F, c, 0);
  const [l, h] = [r.x2 - r.x1, r.y2 - r.y1];
  const contas = new Uint32Array(256);
  for (let y = r.y1; y < r.y2; y++) for (let x = r.x1; x < r.x2; x++) contas[F.pontos[y * F.largura + x]!]!++;
  const fundo = contas.indexOf(Math.max(...contas));
  const inteira = Math.max(fundo, 255 - fundo);
  // Dois pontos a mais de cada lado: servem ao encaixe, e não se comparam.
  const tinta = new Float32Array((l + 4) * (h + 4));
  for (let y = Math.max(0, 2 - r.y1); y < h + 4 && r.y1 + y - 2 < F.altura; y++) for (let x = Math.max(0, 2 - r.x1); x < l + 4 && r.x1 + x - 2 < F.largura; x++) tinta[y * (l + 4) + x] = Math.abs(F.pontos[(r.y1 + y - 2) * F.largura + r.x1 + x - 2]! - fundo) / inteira;
  return { ...borrar(l + 4, h + 4, tinta), x: r.x1, y: r.y1, fundo };
}

/** Uma linha da foto cheia de ponta a ponta. Num traço, a tinta é uma só; no pé das letras de "até", que quase se tocam, ela sobe e desce. */
function eTraco(linha: Float32Array, quanta: number, parecida: number): boolean {
  linha.sort();
  const menor = linha[Math.floor(linha.length * 0.05)]!;
  return menor > quanta && menor >= linha[linha.length >> 1]! * parecida;
}

/** A mesma palavra, com a mesma letra, tem noutra cor mais tinta, ou menos. */
export const outraCor = (A: Foto, B: Foto, ca: Caixa, cb: Caixa) => deOutraCor(pedacoDe(A, ca), pedacoDe(B, cb));

function deOutraCor(a: Pedaco, b: Pedaco): boolean {
  if (Math.abs(a.fundo - b.fundo) > OUTRO_FUNDO) return true;
  // O sublinhado e a linha da tabela não contam, que num dos dois podem cair um ponto para fora da caixa: só se olha acima deles.
  const risco = ({ largura: l, altura: h, tinta }: Tinta) => {
    let y = Math.floor(h * 0.6);
    while (y < h && (l <= h || !eTraco(tinta.slice(y * l + 3, (y + 1) * l - 3), 0.12, 0.5))) y++;
    return y < h ? y - 1 : Infinity;
  };
  const corte = Math.min(risco(a), risco(b));
  const quanta = ({ largura: l, altura: h, tinta }: Tinta, beirada: number, ate: number) => {
    let total = 0;
    for (let y = beirada; y < Math.min(h - beirada, ate); y++) for (let x = beirada; x < l - beirada; x++) total += tinta[y * l + x]!;
    return total;
  };
  // Na beirada pode estar o fim da letra ao lado, ou do fundo da casa: vale a que menos difere, com ela e sem ela.
  return [1, 4].every((beirada) => {
    const sb = quanta(b, beirada, corte);
    // A letra pode ter caído um ponto mais acima, ou mais abaixo, do que o risco.
    return (corte < Infinity ? [0, -1, 1] : [0]).every((k) => {
      const sa = quanta(a, beirada, corte + k);
      return Math.abs(sa - sb) > OUTRA_COR(Math.max(sa, sb));
    });
  });
}

/** A palavra é a mesma, e a letra também: o desenho é outro? */
export function outroDesenho(A: Foto, B: Foto, ca: Caixa, cb: Caixa): boolean {
  // O alto de um "5" também vai de um lado ao outro dele.
  if (perdeuSublinhado(A, B, ca, cb)) return true;
  const [a, b] = [pedacoDe(A, ca), pedacoDe(B, cb)];
  if (deOutraCor(a, b)) return true;
  const [d, basta] = [B.densidade, sobraDaLetra(tamanhoDe(cb))];
  // Onde a palavra começa mesmo, entre os pontos de cada foto.
  const deslocada = (ca.x1 * d - a.x) - (cb.x1 * d - b.x);
  const riscos = new Uint8Array(b.largura * b.altura);
  // A beirada da caixa pega um pouco da letra ao lado, e corta a perna do "g".
  for (let y = 0; y < b.altura; y++) for (let x = 0; x < b.largura; x++) if (x < 3 || y < 3 || x >= b.largura - 3 || y >= b.altura - 3) riscos[y * b.largura + x] = 1;
  for (const p of [a, b]) riscosDoPedaco(p, riscos, b);
  const outro = encaixe(a, b, 0, 0, riscos, Math.max(-1, Math.min(1, Math.round(deslocada / PASSO) * PASSO)), letrasSoltas(ca, cb));
  for (let y = 0; y < b.altura - QUADRADO / 2; y += QUADRADO / 2) for (let x = 0; x < b.largura - QUADRADO / 2; x += QUADRADO / 2) if (outro(x, y, basta)) return true;
  return false;
}

const perdeuSublinhado = (A: Foto, B: Foto, ca: Caixa, cb: Caixa) => cb.x2 - cb.x1 > tamanhoDe(cb) * 0.9 && (faltaSublinhado(A, B, ca, cb) || faltaSublinhado(B, A, cb, ca));

/** O mesmo, sem saber se a letra é a mesma: só o que letra nenhuma explica, que é o sublinhado, o fundo, e a tinta muito mais clara. */
export function outroSemALetra(A: Foto, B: Foto, ca: Caixa, cb: Caixa): boolean {
  const [a, b] = [pedacoDe(A, ca), pedacoDe(B, cb)];
  const [ta, tb] = [a, b].map(({ tinta }) => tinta.reduce((soma, v) => soma + v, 0)) as [number, number];
  return perdeuSublinhado(A, B, ca, cb) || Math.abs(a.fundo - b.fundo) > OUTRO_FUNDO || Math.min(ta, tb) < Math.max(ta, tb) * 0.6;
}

/** Um traço que vai de um lado ao outro da palavra, em `A`, e que em `B` não está, nem quase. */
function faltaSublinhado(A: Foto, B: Foto, ca: Caixa, cb: Caixa): boolean {
  const traco = (F: Foto, c: Caixa, y: number, quanta: number) => {
    const { x1, x2 } = naFoto(F, c);
    if (y < 0 || y >= F.altura || x2 - x1 < 6) return 0;
    let n = 0;
    for (let x = x1 + 1; x < x2 - 1; x++) if (255 - F.pontos[y * F.largura + x]! > quanta) n++;
    return n / (x2 - x1 - 2);
  };
  const [ra, d] = [naFoto(A, ca), A.densidade];
  for (let y = ra.y1 + 1; y < ra.y2; y++) {
    // Entre duas faixas claras: o fundo de uma linha de tabela não é um traço.
    if (ra.x2 - ra.x1 < 6 || !eTraco(Float32Array.from(A.pontos.subarray(y * A.largura + ra.x1 + 1, y * A.largura + ra.x2 - 1), (v) => 255 - v), 60, 0.75) || traco(A, ca, y - 3, 60) > 0.9 || traco(A, ca, y + 3, 60) > 0.9) continue;
    const la = Math.round((y / d - ca.y1 + cb.y1) * d);
    // O pé das letras de "do" também quase vai de um lado ao outro: em `A` ele está no mesmo lugar, solto do traço.
    const eOPe = (k: number) => k < 0 && [-4, -3, -2].some((n) => Math.abs(n - k) < 2 && traco(A, ca, y + n, 25) > 0.85 && Array.from({ length: -n - 1 }, (_, m) => traco(A, ca, y - 1 - m, 25)).some((v) => v <= 0.85));
    if (![0, -1, 1, -2, 2].some((k) => traco(B, cb, la + k, 25) > 0.85 && !eOPe(k))) return true;
  }
  return false;
}

/** A linha da tabela e o sublinhado que passam pela caixa de uma palavra vão de um lado ao outro dela, o que letra nenhuma faz. */
function riscosDoPedaco({ largura: l, altura: h, tinta }: Tinta, saida: Uint8Array, para: Tinta) {
  // Dois pontos de folga em volta do pedaço, e o risco já vem borrado para os lados.
  const cheia = (n: number, de: number, passo: number) => {
    let vazios = 0;
    for (let k = 3; k < n - 3; k++) if (tinta[de + k * passo]! < 0.12) vazios++;
    return n > 9 && vazios < (n - 6) * 0.12;
  };
  for (let y = 2; y < h - 2; y++) if (cheia(l, y * l, 1)) for (let m = Math.max(0, y - 1); m <= Math.min(para.altura - 1, y + 1); m++) saida.fill(1, m * para.largura, (m + 1) * para.largura);
  for (let x = 2; x < l - 2; x++) if (cheia(h, x, l)) for (let m = Math.max(0, x - 1); m <= Math.min(para.largura - 1, x + 1); m++) for (let y = 0; y < para.altura; y++) saida[y * para.largura + m] = 1;
}

/** Uma página inteira, pronta para se comparar. */
export interface Preparada {
  foto: Foto;
  tinta: Tinta;
  /** Os riscos compridos, e um ponto em volta deles. */
  riscos: Uint8Array;
}
export function preparar(foto: Foto): Preparada {
  const { largura: l, altura: h, pontos } = foto;
  const tinta = new Float32Array(l * h);
  for (let i = 0; i < tinta.length; i++) tinta[i] = 1 - pontos[i]! / 255;
  return { foto, tinta: borrar(l, h, tinta), riscos: riscosDe(foto) };
}

/** Menor que isto, em pontos da foto, um risco pode ser o de uma letra. */
const COMPRIDO = 27;

/**
 * Os riscos compridos, finos e retos: linhas de tabela, sublinhados. Cada programa os desenha um pouco mais grossos, ou mais finos, e
 * isso não é mudança nenhuma. Por isso não entram no encaixe: deles só se pergunta se estão lá.
 */
function riscosDe({ largura: l, altura: h, pontos }: Foto): Uint8Array {
  const saida = new Uint8Array(l * h);
  const marcar = (x1: number, y1: number, x2: number, y2: number) => {
    for (let y = Math.max(0, y1 - 1); y <= Math.min(h - 1, y2 + 1); y++) saida.fill(1, y * l + Math.max(0, x1 - 1), y * l + Math.min(l, x2 + 2));
  };
  // De cada coluna: onde começou o risco em pé que passa por ela, e em quantos pontos ele é fino.
  const [de, finos] = [new Int32Array(l).fill(-1), new Int32Array(l)];
  for (let y = 0; y <= h; y++) {
    let [deitado, finosDele] = [-1, 0];
    for (let x = 0, i = y * l; x <= l; x++, i++) {
      const v = y < h && x < l ? pontos[i]! : 255;
      if (v < 225) {
        // Fino: dois pontos para cada lado, já é bem mais claro. Onde cruza com outro risco, não é.
        const claro = v + (255 - v) * 0.4;
        if (deitado < 0) [deitado, finosDele] = [x, 0];
        if ((y < 2 || pontos[i - 2 * l]! > claro) && (y >= h - 2 || pontos[i + 2 * l]! > claro)) finosDele++;
        if (de[x]! < 0) {
          de[x] = y;
          finos[x] = 0;
        }
        if ((x < 2 || pontos[i - 2]! > claro) && (x >= l - 2 || pontos[i + 2]! > claro)) finos[x]!++;
        continue;
      }
      if (deitado >= 0 && x - deitado >= COMPRIDO && finosDele > (x - deitado) * 0.78) marcar(deitado, y, x - 1, y);
      deitado = -1;
      if (x < l && de[x]! >= 0) {
        if (y - de[x]! >= COMPRIDO && finos[x]! > (y - de[x]!) * 0.78) marcar(x, de[x]!, x, y - 1);
        de[x] = -1;
      }
    }
  }
  return saida;
}

/** Para `regra`: um ponto da caixa de uma palavra com letra deste tamanho. */
export const deLetra = (tamanho: number) => 2 + Math.round(sobraDaLetra(tamanho) * 50);

/** As duas fotos caem uma em cima da outra sem quebrar um ponto ao meio. */
export const emPontosInteiros = (d: number, ...andou: number[]) => andou.every((v) => Math.abs(v * d - Math.round(v * d)) < 0.02);

/** Quanto dois pedaços de papel, sem nada escrito, podem diferir na cor. */
const CLARA = 0.03;

/** Quanto da parte livre de um quadrado tem de ser mais clara, ou mais escura, para o papel ali ser de outra cor. */
const QUASE_TODA = 0.75;

/** Falta um risco num dos dois: num quadrado, tanta tinta a mais, ou a menos. */
const TINTA = 1.6;

/** Quanto falta de um risco no lugar em que o outro tem um. Mais grosso, ou um ponto ao lado, é o mesmo risco. */
function faltaDoRisco(A: Foto, B: Foto, sx: number, sy: number) {
  const emVolta = (F: Foto, x: number, y: number) => {
    let soma = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const [px, py] = [x + dx, y + dy];
      if (px >= 0 && py >= 0 && px < F.largura && py < F.altura) soma += 255 - F.pontos[py * F.largura + px]!;
    }
    return soma / 255;
  };
  return (x: number, y: number): number => {
    const b = emVolta(B, x, y);
    let falta = Infinity;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const a = emVolta(A, x + sx + dx, y + sy + dy);
      if (Math.abs(a - b) < Math.max(a, b) * 0.4) return 0;
      falta = Math.min(falta, Math.abs(a - b) / 5);
    }
    return falta;
  };
}

/**
 * Os lugares em que duas páginas com tudo no mesmo ponto não são iguais. Nas medidas de `b`.
 * `regra`, de cada ponto: 1, já se sabe dele; de 2 em diante, é de uma letra (`deLetra`).
 * Os quadrados que se encostam são um lugar só. `so`: apenas neste pedaço. `folga`: quantas vezes mais pode sobrar. `soltas`, em `emDuasLetras`.
 */
export function faltas(a: Preparada, b: Preparada, regra: Uint8Array | null, dx: number, dy: number, so?: Caixa, folga = 1, soltas = false): Caixa[] {
  const { largura: l, altura: h, densidade: d } = b.foto;
  const lugares = juntarQuadrados(d, l, h);
  const [sx, sy] = [Math.round(dx * d), Math.round(dy * d)];
  const lado = QUADRADO / 2;
  const colunas = Math.ceil(l / lado) + 1;
  const linhas = Math.ceil(h / lado) + 1;
  const riscos = new Float32Array(colunas * linhas);
  const falta = faltaDoRisco(a.foto, b.foto, sx, sy);
  const r = so ? naFoto(b.foto, so) : { x1: 0, y1: 0, x2: l, y2: h };
  const fora = new Uint8Array(l * h);
  regra?.forEach((v, i) => v === 1 && (fora[i] = 1));
  // Uma imagem do tamanho da folha acaba um ponto antes, ou depois, dela.
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x += x === 1 && y > 1 && y < h - 2 ? l - 3 : 1) fora[y * l + x] = 1;
  for (let y = r.y1; y < r.y2; y++) for (let x = r.x1, i = y * l + r.x1; x < r.x2; x++, i++) {
    if (fora[i]) continue;
    const [ax, ay] = [x + sx, y + sy];
    const noOutro = ax >= 0 && ay >= 0 && ax < a.foto.largura && ay < a.foto.altura && a.riscos[ay * a.foto.largura + ax];
    if (!b.riscos[i] && !noOutro) continue;
    fora[i] = 1;
    const f = falta(x, y);
    if (!f) continue;
    const [cx, cy] = [Math.floor(x / lado), Math.floor(y / lado)];
    // Quadrados que se sobrepõem pela metade: a mudança que cai entre dois conta inteira num terceiro.
    for (const [k, m] of [[cx, cy], [cx - 1, cy], [cx, cy - 1], [cx - 1, cy - 1]] as const) if (k >= 0 && m >= 0) riscos[m * colunas + k]! += f;
  }
  const outro = encaixe(a.tinta, b.tinta, sx, sy, fora, 0, soltas);
  // Quase tudo já está igual sem encaixar nada: uma passada só diz onde é que não está.
  const cruas = new Float32Array(colunas * linhas);
  // Um carimbo quase da cor do papel não tem desenho que se encaixe: conta a cor, onde não há mais nada.
  const [deA, deB, claros] = [new Float32Array(colunas * linhas), new Float32Array(colunas * linhas), new Uint16Array(colunas * linhas)];
  const [ta, tb, la, ha] = [a.tinta.tinta, b.tinta.tinta, a.foto.largura, a.foto.altura];
  for (let y = r.y1; y < r.y2; y++) {
    const ay = Math.max(0, Math.min(ha - 1, y + sy)) * la;
    const cy = Math.floor(y / lado) * colunas;
    for (let x = r.x1, i = y * l + r.x1; x < r.x2; x++, i++) {
      if (fora[i]) continue;
      const va = ta[ay + Math.max(0, Math.min(la - 1, x + sx))]!;
      const f = Math.abs(va - tb[i]!);
      const c = cy + Math.floor(x / lado);
      if (f > QUASE) cruas[c]! += f;
      if (va < 0.3 && tb[i]! < 0.3 && !(regra && regra[i]! > 1)) {
        claros[c]!++;
        deA[c]! += va;
        deB[c]! += tb[i]!;
      }
    }
  }
  const minimo = emPontosInteiros(d, dx, dy) ? SOBRA : SOBRA_QUEBRADA;
  const daRegra = (x: number, y: number) => (regra ? bastaEm(regra, l, h, x, y, minimo) : minimo) * folga;
  for (let m = Math.floor(r.y1 / lado); m * lado < r.y2; m++) for (let k = Math.floor(r.x1 / lado); k * lado < r.x2; k++) {
    const [aqui, abaixo] = [m * colunas + k, (m + 1) * colunas + k];
    const crua = cruas[aqui]! + (cruas[aqui + 1] ?? 0) + (cruas[abaixo] ?? 0) + (cruas[abaixo + 1] ?? 0);
    const quais = [aqui, aqui + 1, abaixo, abaixo + 1];
    const soma = (de: ArrayLike<number>) => quais.reduce((n, c) => n + (de[c] ?? 0), 0);
    const outraClara = soma(claros) === QUADRADO * QUADRADO && Math.abs(soma(deA) - soma(deB)) > QUADRADO * QUADRADO * CLARA;
    if (!outraClara && riscos[aqui]! < TINTA * folga && (crua <= MENOR_SOBRA || !outro(k * lado, m * lado, daRegra(k * lado, m * lado)))) continue;
    lugares.mais(k * lado, m * lado);
  }
  return lugares.todos;
}

/** Os quadrados que se encostam são um lugar só. */
export function juntarQuadrados(d: number, l: number, h: number) {
  const todos: Caixa[] = [];
  return {
    todos,
    mais(x: number, y: number) {
      let caixa: Caixa = { x1: x / d, y1: y / d, x2: Math.min(l, x + QUADRADO) / d, y2: Math.min(h, y + QUADRADO) / d };
      for (let n = todos.length - 1; n >= 0; n--) {
        const o = todos[n]!;
        if (Math.max(o.x1 - caixa.x2, caixa.x1 - o.x2, o.y1 - caixa.y2, caixa.y1 - o.y2) > 2) continue;
        caixa = { x1: Math.min(o.x1, caixa.x1), y1: Math.min(o.y1, caixa.y1), x2: Math.max(o.x2, caixa.x2), y2: Math.max(o.y2, caixa.y2) };
        todos.splice(n, 1);
      }
      todos.push(caixa);
    },
  };
}

/** Quanta diferença, ponto por ponto, têm um quadrado de `b` e o mesmo, sem encaixar nada, de `a`. */
export function diferenca(a: Foto, b: Foto, sx: number, sy: number, c: Caixa): number {
  const r = naFoto(b, c);
  let soma = 0;
  for (let y = r.y1; y < r.y2; y++) for (let x = r.x1; x < r.x2; x++) {
    const [ax, ay] = [x + sx, y + sy];
    soma += Math.abs((ax >= 0 && ay >= 0 && ax < a.largura && ay < a.altura ? a.pontos[ay * a.largura + ax]! : 255) - b.pontos[y * b.largura + x]!);
  }
  return soma / 255;
}

/**
 * Quando dois PDFs saíram do mesmo programa, quase tudo cai nos mesmos pontos, com o mesmo cinza. O que não cai é outra coisa, por
 * pequeno que seja: a vírgula que virou ponto, a palavra em azul-escuro, um carimbo quase da cor do papel.
 */
export function faltasExatas(a: Foto, b: Foto, regra: Uint8Array | null, sx: number, sy: number): Caixa[] {
  const { largura: l, altura: h, densidade: d } = b;
  const lado = QUADRADO / 2;
  const colunas = Math.ceil(l / lado) + 1;
  const somas = new Float32Array(colunas * (Math.ceil(h / lado) + 1));
  const [quantos, maior] = [new Uint8Array(somas.length), new Uint8Array(somas.length)];
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * l + 1; x < l - 1; x++, i++) {
    if (regra?.[i] === 1) continue;
    const [ax, ay] = [x + sx, y + sy];
    const f = Math.abs((ax >= 0 && ay >= 0 && ax < a.largura && ay < a.altura ? a.pontos[ay * a.largura + ax]! : 255) - b.pontos[i]!);
    if (f <= 3) continue;
    const k = Math.floor(y / lado) * colunas + Math.floor(x / lado);
    somas[k]! += f / 255;
    quantos[k]!++;
    maior[k] = Math.max(maior[k]!, f);
  }
  const lugares = juntarQuadrados(d, l, h);
  somas.forEach((v, i) => {
    if (v > 0.12 && !(quantos[i]! <= TREMIDOS && maior[i]! < FRACO)) lugares.mais((i % colunas) * lado, Math.floor(i / colunas) * lado);
  });
  return lugares.todos;
}
/** A mesma página, desenhada duas vezes pelo mesmo navegador, sai de vez em quando com um a três pontos de uma curva um pouco mais claros. */
const TREMIDOS = 3;
const FRACO = 56;

/**
 * Um quadrado de `b`, ou só as linhas `de` até `ate` dele, tem o seu desenho em `a`, neste lugar? `foraA`, `foraB`: o que se confere de outro
 * jeito, ou já se disse. `depressa`: o "não" ainda não é certo.
 */
export function conferidor(a: Preparada, b: Preparada, foraA: Uint8Array, foraB: Uint8Array) {
  const [la, ha, lb, hb] = [a.foto.largura, a.foto.altura, b.foto.largura, b.foto.altura];
  const conta = new Uint8Array(QUADRADO * QUADRADO);
  const pontos = new Float32Array(QUADRADO * QUADRADO);
  const [ta, tb] = [a.tinta.tinta, b.tinta.tinta];
  return (sx: number, sy: number, x0: number, y0: number, basta: number, depressa = false, de = 0, ate = QUADRADO): boolean => {
    const falta = faltaDoRisco(a.foto, b.foto, sx, sy);
    let [riscos, quantos, maior, sa, sb, claras, escuras] = [0, 0, 0, 0, 0, 0, 0];
    for (let v = 0, k = 0; v < QUADRADO; v++) for (let u = 0; u < QUADRADO; u++, k++) {
      const [x, y] = [x0 + u, y0 + v];
      conta[k] = 0;
      if (v < de || v >= ate || x >= lb || y >= hb || foraB[y * lb + x]) continue;
      const [ax, ay] = [x + sx, y + sy];
      const ia = ax >= 0 && ay >= 0 && ax < la && ay < ha ? ay * la + ax : -1;
      if (ia >= 0 && foraA[ia]) continue;
      const i = y * lb + x;
      if (b.riscos[i] || (ia >= 0 && a.riscos[ia])) {
        riscos += falta(x, y);
        continue;
      }
      conta[k] = 1;
      pontos[k] = tb[i]!;
      const va = ia < 0 ? 0 : ta[ia]!;
      quantos++;
      sa += va;
      sb += tb[i]!;
      maior = Math.max(maior, va, tb[i]!);
      if (va > tb[i]! + CLARA) escuras++;
      else if (tb[i]! > va + CLARA) claras++;
    }
    if (riscos >= TINTA) return false;
    if (!quantos) return true;
    if (maior < 0.3 && quantos >= conta.length / 2 && Math.max(claras, escuras) > quantos * QUASE_TODA) return false;
    // Quase da cor do papel: conta a cor, e não o desenho. Encostado numa palavra, pode ser a beirada dela.
    if (maior < 0.3 && quantos === conta.length) return Math.abs(sa - sb) <= quantos * CLARA;
    const sobra = (dx: number, dy: number, basta: number, de = 0, ate = QUADRADO) => {
      const [ix, iy] = [Math.floor(dx), Math.floor(dy)];
      const [fx, fy] = [dx - ix, dy - iy];
      let soma = 0;
      for (let v = de, k = de * QUADRADO; v < ate; v++) {
        const linha = Math.max(0, Math.min(ha - 2, y0 + v + sy + iy)) * la;
        for (let u = 0; u < QUADRADO; u++, k++) {
          if (!conta[k]) continue;
          const i = linha + Math.max(0, Math.min(la - 2, x0 + u + sx + ix));
          const va = fx || fy ? (ta[i]! * (1 - fx) + ta[i + 1]! * fx) * (1 - fy) + (ta[i + la]! * (1 - fx) + ta[i + la + 1]! * fx) * fy : ta[i]!;
          const f = Math.abs(va - pontos[k]!);
          if (f > QUASE) soma += f;
        }
        if (soma > basta) return soma;
      }
      return soma;
    };
    if (depressa) return PRIMEIROS.some((p) => sobra(p[0], p[1], basta) <= basta);
    return PASSOS.some((p) => sobra(p[0], p[1], basta) <= basta) || emDuasPartes(sobra, tintaDe(a.tinta, x0 + sx, y0 + sy), basta);
  };
}

/** Para dois PDFs do mesmo programa: os quadrados de `b` que em `a`, neste lugar, são os mesmos ponto por ponto. Todos de uma vez. */
export function mesmosQuadrados(a: Foto, b: Foto, foraA: Uint8Array, foraB: Uint8Array, sx: number, sy: number, dentroA = miolo(foraA, a.largura)): (x: number, y: number) => boolean {
  const { largura: l, altura: h } = b;
  const lado = QUADRADO / 2;
  const colunas = Math.ceil(l / lado) + 1;
  const somas = new Uint32Array(colunas * (Math.ceil(h / lado) + 1));
  for (let y = 0; y < h; y++) {
    const ay = y + sy;
    const dentro = ay >= 0 && ay < a.altura;
    for (let x = 0, i = y * l; x < l; x++, i++) {
      if (foraB[i]) continue;
      const ax = x + sx;
      const ia = dentro && ax >= 0 && ax < a.largura ? ay * a.largura + ax : -1;
      // No meio do que lá é uma palavra, não se vê se isto lá está.
      if (ia >= 0 && foraA[ia] && !dentroA[ia]) continue;
      const f = b.pontos[i]! - (ia < 0 || foraA[ia] ? 255 : a.pontos[ia]!);
      if (f) somas[Math.floor(y / lado) * colunas + Math.floor(x / lado)]! += Math.abs(f);
    }
  }
  return (x, y) => {
    const i = Math.floor(y / lado) * colunas + Math.floor(x / lado);
    return somas[i]! + somas[i + 1]! + (somas[i + colunas] ?? 0) + (somas[i + colunas + 1] ?? 0) < IDENTICO;
  };
}
/** Um ponto ou dois, um quase nada mais claros. */
const IDENTICO = 12;

/** A cedilha e o til passam um pouco da caixa da palavra, e cada programa arredonda a caixa para um lado. */
const BEIRA = 3;
const miolos = new WeakMap<Uint8Array, Uint8Array>();
/** De uma máscara, o que está bem dentro dela. */
export function miolo(fora: Uint8Array, l: number): Uint8Array {
  const ja = miolos.get(fora);
  if (ja) return ja;
  /** Tira de cada fila de pontos seguidos os que estão perto de uma das pontas. */
  const encolher = (de: Uint8Array, filas: number, tamanho: number, fila: number, passo: number) => {
    const para = new Uint8Array(de.length);
    for (let f = 0; f < filas; f++) for (let k = 0, comeco = 0; k <= tamanho; k++) {
      if (k < tamanho && de[f * fila + k * passo]) continue;
      for (let m = comeco + BEIRA; m < k - BEIRA; m++) para[f * fila + m * passo] = 1;
      comeco = k + 1;
    }
    return para;
  };
  const h = fora.length / l;
  const saida = encolher(encolher(fora, h, l, l, 1), l, h, 1, l);
  miolos.set(fora, saida);
  return saida;
}

/** Um fundo claro atrás das palavras não é um desenho: conta o que é mais escuro que ele tanto assim. */
const TRACO = 40;

/**
 * Neste lugar de `a` há palavras, que se conferem de outro jeito, por cima da maior parte do que está desenhado neste quadrado de `b`: disso, ali, não se
 * sabe. As letras de `b` não contam: o que está escrito já se comparou.
 */
export function tapado(a: Foto, b: Foto, dentroA: Uint8Array, foraB: Uint8Array, letrasB: Uint8Array, sx: number, sy: number, x0: number, y0: number): boolean {
  const [ate, fim] = [Math.min(b.largura, x0 + QUADRADO), Math.min(b.altura, y0 + QUADRADO)];
  let fundo = 0;
  for (let y = y0; y < fim; y++) for (let i = y * b.largura + x0; i < y * b.largura + ate; i++) if (!foraB[i] && b.pontos[i]! > fundo) fundo = b.pontos[i]!;
  let [todo, atras] = [0, 0];
  for (let y = y0; y < fim; y++) for (let x = x0; x < ate; x++) {
    const i = y * b.largura + x;
    const quanto = fundo - b.pontos[i]!;
    if (foraB[i] || letrasB[i] || quanto < TRACO) continue;
    todo += quanto;
    const [ax, ay] = [x + sx, y + sy];
    if (ax >= 0 && ay >= 0 && ax < a.largura && ay < a.altura && dentroA[ay * a.largura + ax]) atras += quanto;
  }
  return atras > todo * 0.6;
}

/** Os quadrados com alguma tinta fora de `fora`. */
export function comTinta({ foto: { largura: l, altura: h }, tinta: { tinta } }: Preparada, fora: Uint8Array): [x: number, y: number][] {
  const lado = QUADRADO / 2;
  const colunas = Math.ceil(l / lado) + 1;
  const linhas = Math.ceil(h / lado) + 1;
  const somas = new Float32Array(colunas * linhas);
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * l + 1; x < l - 1; x++, i++) if (tinta[i]! > 0.02 && !fora[i]) somas[Math.floor(y / lado) * colunas + Math.floor(x / lado)]! += tinta[i]!;
  const saida: [number, number][] = [];
  for (let m = 0; m < linhas - 1; m++) for (let k = 0; k < colunas - 1; k++) {
    const i = m * colunas + k;
    if (somas[i]! + somas[i + 1]! + somas[i + colunas]! + somas[i + colunas + 1]! > 0.6) saida.push([k * lado, m * lado]);
  }
  return saida;
}

/** Quanto pode sobrar num quadrado: mais onde há letra, e tanto mais quanto maior ela for. */
export function bastaEm(regra: Uint8Array, l: number, h: number, x: number, y: number, minimo = SOBRA): number {
  let mais = 0;
  for (const [dx, dy] of [[4, 4], [1, 1], [6, 1], [1, 6], [6, 6]] as const) if (x + dx < l && y + dy < h) mais = Math.max(mais, regra[(y + dy) * l + x + dx]!);
  return mais > 1 ? (mais - 2) / 50 : minimo;
}

// ─── os sinais desenhados ────────────────────────────────────────────────────────────────────────────────────────

/** Um sinal junto do texto: uma bolinha, um quadradinho, um X. Maior que isto é uma figura, ou um risco da página. */
export const SINAL = 40;
const MINI = 10;

export interface Sinal {
  caixa: Caixa;
  /** O desenho, posto num quadradinho sempre do mesmo tamanho: 0 é papel, 1 é tinta. */
  mini: Float32Array;
}

/** O mesmo sinal, ainda que um pouco maior, ou desenhado por outro programa. */
export function parecidos(s: Sinal, o: Sinal, maior: number): boolean {
  const lados = [(o.caixa.x2 - o.caixa.x1) / ((s.caixa.x2 - s.caixa.x1) * maior), (o.caixa.y2 - o.caixa.y1) / ((s.caixa.y2 - s.caixa.y1) * maior)];
  const folga = 1 / Math.max(2, Math.min(s.caixa.x2 - s.caixa.x1, s.caixa.y2 - s.caixa.y1));
  if (lados.some((v) => v < 0.65 - folga || v > 1.5 + folga)) return false;
  let soma = 0;
  for (let i = 0; i < s.mini.length; i++) soma += Math.abs(s.mini[i]! - o.mini[i]!);
  return soma / s.mini.length < 0.24;
}

/** As manchas de tinta fora de `mascara`: cada uma com os pontos que se encostam. */
export function sinaisDe({ largura: l, altura: h, densidade: d, pontos }: Foto, mascara: Uint8Array): Sinal[] {
  // Por ver: tinta que não está em `mascara` e que ainda não é de mancha nenhuma.
  const porVer = new Uint8Array(l * h);
  for (let i = 0; i < porVer.length; i++) porVer[i] = pontos[i]! < 170 && !mascara[i] ? 1 : 0;
  const saida: Sinal[] = [];
  const maior = SINAL * d;
  const fila = new Int32Array(l * h);
  for (let comeco = porVer.indexOf(1); comeco >= 0; comeco = porVer.indexOf(1, comeco + 1)) {
    let [x1, y1, x2, y2] = [l, h, 0, 0];
    fila[0] = comeco;
    porVer[comeco] = 0;
    let quantos = 1;
    for (let k = 0; k < quantos; k++) {
      const i = fila[k]!;
      const x = i % l;
      const y = (i - x) / l;
      if (x < x1) x1 = x;
      if (x >= x2) x2 = x + 1;
      if (y < y1) y1 = y;
      if (y >= y2) y2 = y + 1;
      for (let ny = y > 0 ? y - 1 : 0; ny <= y + 1 && ny < h; ny++) for (let n = ny * l + (x > 0 ? x - 1 : 0); n <= ny * l + x + 1 && n < (ny + 1) * l; n++) if (porVer[n]) {
        porVer[n] = 0;
        fila[quantos++] = n;
      }
    }
    if (x2 - x1 > maior || y2 - y1 > maior || quantos < 5 || Math.min(x2 - x1, y2 - y1) < 3) continue;
    // O fundo colorido de uma linha de tabela, visto entre duas palavras, continua debaixo delas: não é um sinal.
    const segue = (de: number, passo: number, n: number, dentro: boolean) => dentro && Array.from({ length: n }, (_, k) => pontos[de + k * passo]!).filter((v) => v < 170).length > n * 0.6;
    if (segue(y1 * l + x1 - 1, l, y2 - y1, x1 > 0) || segue(y1 * l + x2, l, y2 - y1, x2 < l) || segue((y1 - 1) * l + x1, 1, x2 - x1, y1 > 0) || segue(y2 * l + x1, 1, x2 - x1, y2 < h)) continue;
    const mini = new Float32Array(MINI * MINI);
    const contas = new Uint16Array(MINI * MINI);
    for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) {
      const k = Math.floor(((y - y1) / (y2 - y1)) * MINI) * MINI + Math.floor(((x - x1) / (x2 - x1)) * MINI);
      mini[k]! += 1 - pontos[y * l + x]! / 255;
      contas[k]!++;
    }
    for (let k = 0; k < mini.length; k++) if (contas[k]) mini[k]! /= contas[k]!;
    // Um sinal menor que o quadradinho deixa casas vazias: valem o que vale a vizinha.
    for (let k = 0; k < mini.length; k++) if (!contas[k]) mini[k] = mini[k % MINI ? k - 1 : Math.max(0, k - MINI)]!;
    saida.push({ caixa: { x1: x1 / d, y1: y1 / d, x2: x2 / d, y2: y2 / d }, mini });
  }
  return saida;
}
