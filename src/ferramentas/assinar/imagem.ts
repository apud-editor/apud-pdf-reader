// UMA ASSINATURA, desenhada, digitada ou fotografada: uma cor só e, em cada ponto, quanto ela cobre. A tela, a miniatura e
// o PDF desenham a mesma coisa.

export type Cor = readonly [vermelho: number, verde: number, azul: number];

export interface Imagem {
  cor: Cor;
  largura: number;
  altura: number;
  /** De 0 (nada) a 255 (a cor inteira), do alto para baixo, uma linha depois da outra. */
  alfa: Uint8Array;
}

/** Qual das duas: a de assinar, ou a curta, que se põe em cada página. */
export type Qual = "assinatura" | "rubrica";

/** As do protótipo. Moram aqui, e não em tema.css: são a cor que vai para dentro do PDF, igual em qualquer tema. */
export const TINTAS = { azul: [0x1d, 0x2f, 0x5c], preta: [0x26, 0x26, 0x26] } as const satisfies Record<string, Cor>;
export type Tinta = keyof typeof TINTAS;

export const emCss = (cor: Cor) => `rgb(${cor.join(" ")})`;

/** Uma imagem maior que isto não fica mais nítida no papel. */
export const MAIOR_LARGURA = 1600;

/** O menor retângulo com tudo o que se vê. Nulo quando não há nada. */
export function oQueSeVe(alfa: ArrayLike<number>, largura: number, altura: number): { x: number; y: number; largura: number; altura: number } | null {
  let [x1, y1, x2, y2] = [largura, altura, -1, -1];
  for (let y = 0, i = 0; y < altura; y++)
    for (let x = 0; x < largura; x++, i++) {
      if (!alfa[i]) continue;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      y2 = y;
    }
  return x2 < 0 ? null : { x: x1, y: y1, largura: x2 - x1 + 1, altura: y2 - y1 + 1 };
}

/** A imagem como ela sai de um desenho feito numa tela, recortada rente. Nula quando não há nada nela. */
export function recortar(alfa: ArrayLike<number>, largura: number, altura: number, cor: Cor): Imagem | null {
  const visto = oQueSeVe(alfa, largura, altura);
  if (!visto) return null;
  const { largura: l, altura: a } = visto;
  const rente = new Uint8Array(l * a);
  for (let y = 0; y < a; y++) for (let x = 0; x < l; x++) rente[y * l + x] = alfa[(y + visto.y) * largura + x + visto.x]!;
  return { cor, largura: l, altura: a, alfa: rente };
}

/** Desenha fora da tela, em pontos de `largura` por `altura`, e fica com o que foi pintado, seja de que cor for. */
export function pintar(largura: number, altura: number, cor: Cor, desenhar: (pincel: CanvasRenderingContext2D) => void): Imagem | null {
  const tela = document.createElement("canvas");
  tela.width = Math.ceil(largura);
  tela.height = Math.ceil(altura);
  const pincel = tela.getContext("2d", { willReadFrequently: true });
  if (!pincel) return null;
  desenhar(pincel);
  const { data } = pincel.getImageData(0, 0, tela.width, tela.height);
  const alfa = new Uint8Array(tela.width * tela.height);
  for (let i = 0; i < alfa.length; i++) alfa[i] = data[4 * i + 3]!;
  return recortar(alfa, tela.width, tela.height, cor);
}

export const emBase64 = (bytes: Uint8Array) => {
  let texto = "";
  // De pedaço em pedaço: a lista inteira de uma vez não cabe nos argumentos de uma função.
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
};

/** Como ela fica guardada no computador. O alfa vai em pares: o valor, e quantas vezes ele se repete. */
export interface Guardada {
  cor: Cor;
  largura: number;
  altura: number;
  alfa: string;
}

export function paraGuardar({ alfa, ...resto }: Imagem): Guardada {
  const pares: number[] = [];
  for (let i = 0; i < alfa.length; ) {
    let fim = i + 1;
    while (fim < alfa.length && alfa[fim] === alfa[i] && fim - i < 255) fim++;
    pares.push(alfa[i]!, fim - i);
    i = fim;
  }
  return { ...resto, alfa: emBase64(Uint8Array.from(pares)) };
}

const inteiro = (n: unknown, ate: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= ate;

/** Nula quando o que estava guardado não é uma assinatura inteira. */
export function lerGuardada(lido: unknown): Imagem | null {
  const { cor, largura, altura, alfa } = (lido ?? {}) as Partial<Guardada>;
  if (!Array.isArray(cor) || cor.length !== 3 || !cor.every((c) => inteiro(c, 255)) || typeof alfa !== "string") return null;
  if (!inteiro(largura, 4000) || !inteiro(altura, 4000) || !largura || !altura) return null;
  let pares: string;
  try {
    pares = atob(alfa);
  } catch {
    return null;
  }
  const pontos = new Uint8Array(largura * altura);
  let feitos = 0;
  for (let i = 0; i + 1 < pares.length; i += 2) {
    const vezes = pares.charCodeAt(i + 1);
    pontos.fill(pares.charCodeAt(i), feitos, feitos + vezes);
    feitos += vezes;
  }
  return feitos === pontos.length ? { cor: cor as unknown as Cor, largura, altura, alfa: pontos } : null;
}

const enderecos = new WeakMap<Imagem, string>();

/** O endereço para mostrar a imagem numa `<img>`. O desenho é um só, por mais páginas em que ela apareça. */
export function enderecoDe(imagem: Imagem): string | undefined {
  const ja = enderecos.get(imagem);
  if (ja) return ja;
  const { cor, largura, altura, alfa } = imagem;
  const tela = document.createElement("canvas");
  tela.width = largura;
  tela.height = altura;
  const pincel = tela.getContext("2d");
  if (!pincel) return undefined;
  const pontos = pincel.createImageData(largura, altura);
  for (let i = 0; i < alfa.length; i++) pontos.data.set([...cor, alfa[i]!], i * 4);
  pincel.putImageData(pontos, 0, 0);
  const endereco = tela.toDataURL();
  enderecos.set(imagem, endereco);
  return endereco;
}
