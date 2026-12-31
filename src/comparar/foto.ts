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

const QUADRADO = 8;
/** Diferença de tinta que ainda é a mesma: 1 é um ponto preto. */
const QUASE = 0.16;
/** O que sobra, num quadrado, quando o desenho é outro… */
const SOBRA = 0.45;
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

/** Encaixa `A` em `B`, um quadrado de cada vez, e devolve se sobrou desenho. `naoConta` está nas medidas de `B`. */
function encaixe(A: Tinta, B: Tinta, sx: number, sy: number, naoConta: Uint8Array | null, meio = 0) {
  const [la, lb] = [A.largura, B.largura];
  const sobra = (x0: number, y0: number, dx: number, dy: number, basta: number) => {
    const [ix, iy] = [Math.floor(dx), Math.floor(dy)];
    const [fx, fy] = [dx - ix, dy - iy];
    let soma = 0;
    for (let y = y0; y < y0 + QUADRADO; y++) {
      const ay = Math.max(0, Math.min(A.altura - 2, y + sy + iy));
      if (y >= B.altura) break;
      for (let x = x0; x < x0 + QUADRADO && x < lb; x++) {
        const k = y * lb + x;
        if (naoConta?.[k]) continue;
        const i = ay * la + Math.max(0, Math.min(la - 2, x + sx + ix));
        const va = fx || fy ? (A.tinta[i]! * (1 - fx) + A.tinta[i + 1]! * fx) * (1 - fy) + (A.tinta[i + la]! * (1 - fx) + A.tinta[i + la + 1]! * fx) * fy : A.tinta[i]!;
        const d = Math.abs(va - B.tinta[k]!);
        if (d > QUASE) soma += d;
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
    return true;
  };
}

/** A palavra é a mesma, e a letra também: o desenho é outro? O fundo não conta: a faixa clara de uma linha de tabela anda com ela. */
export function outroDesenho(A: Foto, B: Foto, ca: Caixa, cb: Caixa): boolean {
  const pedaco = (F: Foto, c: Caixa): Tinta & { x: number; y: number } => {
    const r = naFoto(F, c, 0);
    const [l, h] = [r.x2 - r.x1, r.y2 - r.y1];
    const contas = new Uint32Array(256);
    for (let y = r.y1; y < r.y2; y++) for (let x = r.x1; x < r.x2; x++) contas[F.pontos[y * F.largura + x]!]!++;
    const fundo = contas.indexOf(Math.max(...contas));
    const inteira = Math.max(fundo, 255 - fundo);
    // Dois pontos a mais de cada lado: servem ao encaixe, e não se comparam.
    const tinta = new Float32Array((l + 4) * (h + 4));
    for (let y = Math.max(0, 2 - r.y1); y < h + 4 && r.y1 + y - 2 < F.altura; y++) for (let x = Math.max(0, 2 - r.x1); x < l + 4 && r.x1 + x - 2 < F.largura; x++) tinta[y * (l + 4) + x] = Math.abs(F.pontos[(r.y1 + y - 2) * F.largura + r.x1 + x - 2]! - fundo) / inteira;
    const borrada = borrar(l + 4, h + 4, tinta);
    return { ...borrada, x: r.x1, y: r.y1 };
  };
  const [a, b] = [pedaco(A, ca), pedaco(B, cb)];
  const [d, basta] = [B.densidade, sobraDaLetra(tamanhoDe(cb))];
  // Onde a palavra começa mesmo, entre os pontos de cada foto.
  const deslocada = (ca.x1 * d - a.x) - (cb.x1 * d - b.x);
  const riscos = new Uint8Array(b.largura * b.altura);
  // A beirada da caixa pega um pouco da letra ao lado, e corta a perna do "g".
  for (let y = 0; y < b.altura; y++) for (let x = 0; x < b.largura; x++) if (x < 3 || y < 3 || x >= b.largura - 3 || y >= b.altura - 3) riscos[y * b.largura + x] = 1;
  for (const p of [a, b]) riscosDoPedaco(p, riscos, b);
  const outro = encaixe(a, b, 0, 0, riscos, Math.max(-1, Math.min(1, Math.round(deslocada / PASSO) * PASSO)));
  for (let y = 0; y < b.altura - QUADRADO / 2; y += QUADRADO / 2) for (let x = 0; x < b.largura - QUADRADO / 2; x += QUADRADO / 2) if (outro(x, y, basta)) return true;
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
const COMPRIDO = 40;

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
 * Os quadrados que se encostam são um lugar só. `so`: apenas neste pedaço.
 */
export function faltas(a: Preparada, b: Preparada, regra: Uint8Array | null, dx: number, dy: number, so?: Caixa): Caixa[] {
  const { largura: l, altura: h, densidade: d } = b.foto;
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
  const outro = encaixe(a.tinta, b.tinta, sx, sy, fora);
  // Quase tudo já está igual sem encaixar nada: uma passada só diz onde é que não está.
  const cruas = new Float32Array(colunas * linhas);
  const [ta, tb, la, ha] = [a.tinta.tinta, b.tinta.tinta, a.foto.largura, a.foto.altura];
  for (let y = r.y1; y < r.y2; y++) {
    const ay = Math.max(0, Math.min(ha - 1, y + sy)) * la;
    const cy = Math.floor(y / lado) * colunas;
    for (let x = r.x1, i = y * l + r.x1; x < r.x2; x++, i++) {
      if (fora[i]) continue;
      const f = Math.abs(ta[ay + Math.max(0, Math.min(la - 1, x + sx))]! - tb[i]!);
      if (f > QUASE) cruas[cy + Math.floor(x / lado)]! += f;
    }
  }
  const daRegra = (x: number, y: number) => {
    let mais = 0;
    for (const [dx, dy] of [[4, 4], [1, 1], [6, 1], [1, 6], [6, 6]] as const) if (x + dx < l && y + dy < h) mais = Math.max(mais, regra?.[(y + dy) * l + x + dx] ?? 0);
    return mais > 1 ? (mais - 2) / 50 : SOBRA;
  };
  const saida: Caixa[] = [];
  for (let m = Math.floor(r.y1 / lado); m * lado < r.y2; m++) for (let k = Math.floor(r.x1 / lado); k * lado < r.x2; k++) {
    const [aqui, abaixo] = [m * colunas + k, (m + 1) * colunas + k];
    const crua = cruas[aqui]! + (cruas[aqui + 1] ?? 0) + (cruas[abaixo] ?? 0) + (cruas[abaixo + 1] ?? 0);
    if (riscos[aqui]! < TINTA && (crua <= MENOR_SOBRA || !outro(k * lado, m * lado, daRegra(k * lado, m * lado)))) continue;
    const [x, y] = [k * lado, m * lado];
    let caixa: Caixa = { x1: x / d, y1: y / d, x2: Math.min(l, x + QUADRADO) / d, y2: Math.min(h, y + QUADRADO) / d };
    for (let n = saida.length - 1; n >= 0; n--) {
      const o = saida[n]!;
      if (Math.max(o.x1 - caixa.x2, caixa.x1 - o.x2, o.y1 - caixa.y2, caixa.y1 - o.y2) > 2) continue;
      caixa = { x1: Math.min(o.x1, caixa.x1), y1: Math.min(o.y1, caixa.y1), x2: Math.max(o.x2, caixa.x2), y2: Math.max(o.y2, caixa.y2) };
      saida.splice(n, 1);
    }
    saida.push(caixa);
  }
  return saida;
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
