// AS FIGURAS. A mesma imagem, salva por outro programa ou em outro tamanho, nunca é igual ponto por ponto: as duas são postas no
// mesmo tamanho, um pouco borradas, e um ponto só conta como diferente se nada em volta dele, na outra, se parece com ele. Uma
// diferença de verdade (um número que mudou na planta) fica junta num canto; o que sobra de salvar de novo fica espalhado e fraco.
import type { Caixa } from "../conversor/ler/tipos.ts";
import type { Imagem } from "../conversor/ler/index.ts";

export interface Figura {
  /** A posição da página na lista, e o lugar nela, nas medidas da leitura. */
  pagina: number;
  caixa: Caixa;
  imagem: Imagem;
}

/** Pontos em vermelho, verde e azul, linha por linha. */
export interface Pontos {
  largura: number;
  altura: number;
  dados: Uint8ClampedArray;
}

export interface FiguraMudada {
  antiga?: Figura;
  nova?: Figura;
  /** Pode ser só a foto que foi salva de novo, menor ou mais apertada: a pessoa confere. */
  duvida?: boolean;
}

/** Uma figura aberta, sem a beirada branca: cada programa deixa a sua, e ela tiraria as duas do lugar. */
export interface Aberta {
  largura: number;
  altura: number;
  no(largura: number, altura: number): Pontos;
}

/** Quem abre as imagens. No programa, o navegador; nos testes, qualquer coisa que dê os pontos no tamanho pedido. */
export type AbrirImagem = (figura: Figura) => Promise<Aberta>;

const MINI = 16;
/** O lado maior com que se comparam. Um número escrito numa planta de meia folha tem uns quinze pontos de altura. */
const LADO = 720;

/** Quanto, em média, as duas miniaturas diferem: 0 é igual, 255 é preto contra branco. */
export function longe(a: Pontos, b: Pontos): number {
  let soma = 0;
  for (let i = 0; i < a.dados.length; i++) soma += Math.abs(a.dados[i]! - b.dados[i]!);
  return soma / a.dados.length;
}

function borrar({ largura: l, altura: h, dados }: Pontos): Float32Array[] {
  return [0, 1, 2].map((c) => {
    const deitado = new Float32Array(l * h);
    const saida = new Float32Array(l * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      const em = (k: number) => dados[(y * l + Math.max(0, Math.min(l - 1, k))) * 3 + c]!;
      deitado[y * l + x] = (em(x - 1) + 2 * em(x) + em(x + 1)) / 4;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      const em = (k: number) => deitado[Math.max(0, Math.min(h - 1, k)) * l + x]!;
      saida[y * l + x] = (em(y - 1) + 2 * em(y) + em(y + 1)) / 4;
    }
    return saida;
  });
}

/** Menos que isto é o que sobra de uma foto salva de novo. */
const DIFERENTE = 38;
/** Num quadrado deste lado, quantos pontos diferentes já são uma mudança. */
const QUADRADO = 10;
/** Até aqui, é a mesma. */
const MESMA = 9;
/** Um número trocado numa planta dá uns 50. Uma foto cheia de folhas, salva com metade dos pontos, chega a 16. */
const OUTRA = 24;

/** O pedaço em que as duas, do mesmo tamanho, mais diferem: quantos pontos dele. */
export function diferem(a: Pontos, b: Pontos): number {
  const { largura: l, altura: h } = a;
  const [pa, pb] = [borrar(a), borrar(b)];
  /** O ponto de `x` tem em volta, em `y`, alguém parecido? */
  const falta = (x: Float32Array[], y: Float32Array[], px: number, py: number) => {
    const i = py * l + px;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const [qx, qy] = [px + dx, py + dy];
      if (qx < 0 || qy < 0 || qx >= l || qy >= h) continue;
      const j = qy * l + qx;
      if (Math.abs(x[0]![i]! - y[0]![j]!) < DIFERENTE && Math.abs(x[1]![i]! - y[1]![j]!) < DIFERENTE && Math.abs(x[2]![i]! - y[2]![j]!) < DIFERENTE) return false;
    }
    return true;
  };
  const colunas = Math.ceil(l / (QUADRADO / 2)) + 1;
  let mais = 0;
  const quantos = new Uint16Array(colunas * (Math.ceil(h / (QUADRADO / 2)) + 1));
  // Quadrados que se sobrepõem pela metade: a mudança que cai entre dois conta inteira num terceiro.
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
    if (!falta(pa, pb, x, y) && !falta(pb, pa, x, y)) continue;
    const [cx, cy] = [Math.floor(x / (QUADRADO / 2)), Math.floor(y / (QUADRADO / 2))];
    for (const [k, m] of [[cx, cy], [cx - 1, cy], [cx, cy - 1], [cx - 1, cy - 1]] as const) if (k >= 0 && m >= 0) mais = Math.max(mais, ++quantos[m * colunas + k]!);
  }
  return mais;
}

const parecida = (a: ComMini, b: ComMini) => Math.abs(Math.log(a.proporcao / b.proporcao)) < 0.12;

/** As que mudaram, entraram ou saíram. `null` quando uma delas não se deixou abrir: não dá para dizer nada. */
export async function compararFiguras(antigas: readonly Figura[], novas: readonly Figura[], abrir: AbrirImagem): Promise<FiguraMudada[] | null> {
  try {
    const mini = (fs: readonly Figura[]) =>
      emFila(fs, async (f): Promise<ComMini> => {
        const aberta = await abrir(f);
        return { f, mini: aberta.no(MINI, MINI), proporcao: aberta.largura / aberta.altura };
      });
    const [a, b] = [semRepetir(await mini(antigas)), semRepetir(await mini(novas))];
    const quanto = async (x: ComMini, y: ComMini) => {
      const p = Math.sqrt(x.proporcao * y.proporcao);
      const [l, h] = p > 1 ? [LADO, Math.max(8, Math.round(LADO / p))] : [Math.max(8, Math.round(LADO * p)), LADO];
      return diferem((await abrir(x.f)).no(l, h), (await abrir(y.f)).no(l, h));
    };
    // Primeiro as que são a mesma, estejam onde estiverem: uma figura solta muda de lugar com o texto.
    const [livresA, livresB] = [new Set(a), new Set(b)];
    const saida: FiguraMudada[] = [];
    const duvidas: { x: ComMini; y: ComMini; d: number }[] = [];
    for (const x of a) {
      const perto = [...livresB].filter((y) => parecida(x, y) && longe(x.mini, y.mini) <= 24).sort((y, z) => longe(x.mini, y.mini) - longe(x.mini, z.mini));
      for (const y of perto.slice(0, 6)) {
        const d = await quanto(x, y);
        if (d >= MESMA && d < OUTRA) duvidas.push({ x, y, d });
        if (d >= MESMA) continue;
        livresA.delete(x);
        livresB.delete(y);
        break;
      }
    }
    for (const { x, y } of duvidas.sort((p, q) => p.d - q.d)) if (livresA.has(x) && livresB.has(y)) {
      livresA.delete(x);
      livresB.delete(y);
      saida.push({ antiga: x.f, nova: y.f, duvida: true });
    }
    // Das que sobraram, a mais parecida é a que mudou. Sem nada que se pareça, vale a ordem.
    const casar = (serve: (x: ComMini, y: ComMini) => boolean) => {
      const pares = [...livresA].flatMap((x) => [...livresB].filter((y) => serve(x, y)).map((y) => ({ x, y, d: longe(x.mini, y.mini) + Math.abs(a.indexOf(x) / a.length - b.indexOf(y) / b.length) * 10 }))).sort((p, q) => p.d - q.d);
      for (const { x, y } of pares) {
        if (!livresA.has(x) || !livresB.has(y)) continue;
        livresA.delete(x);
        livresB.delete(y);
        saida.push({ antiga: x.f, nova: y.f });
      }
    };
    casar((x, y) => parecida(x, y) && longe(x.mini, y.mini) < 60);
    const onde = (x: ComMini, todas: ComMini[], casadas: Set<Figura | undefined>) => todas.slice(0, todas.indexOf(x)).filter((o) => casadas.has(o.f)).length;
    const [jaA, jaB] = [new Set(a.filter((x) => !livresA.has(x)).map((x) => x.f)), new Set(b.filter((y) => !livresB.has(y)).map((y) => y.f))];
    casar((x, y) => onde(x, a, jaA) === onde(y, b, jaB));
    for (const x of livresA) saida.push({ antiga: x.f });
    for (const y of livresB) saida.push({ nova: y.f });
    return saida;
  } catch (erro) {
    console.error("comparar as figuras:", erro);
    return null;
  }
}

interface ComMini {
  f: Figura;
  mini: Pontos;
  /** A largura para a altura. */
  proporcao: number;
}

/** O emblema que está no alto de todas as páginas é um só. */
function semRepetir(fs: ComMini[]): ComMini[] {
  const ficam: ComMini[] = [];
  for (const o of fs) {
    const { caixa: c, pagina } = o.f;
    const outra = ficam.some((u) => u.f.pagina !== pagina && Math.abs(u.f.caixa.x1 - c.x1) < 4 && Math.abs(u.f.caixa.y1 - c.y1) < 4 && Math.abs(u.f.caixa.x2 - c.x2) < 4 && Math.abs(u.f.caixa.y2 - c.y2) < 4 && longe(u.mini, o.mini) < 1.5);
    if (!outra) ficam.push(o);
  }
  return ficam;
}

/** Uma de cada vez: abrir todas juntas encheria a memória. */
async function emFila<T, R>(itens: readonly T[], fazer: (item: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = [];
  for (const i of itens) saida.push(await fazer(i));
  return saida;
}

/** Com o que há em qualquer navegador, também num trabalhador. */
export const abrirNoNavegador: AbrirImagem = async ({ imagem }) => {
  const bitmap = await createImageBitmap(new Blob([imagem.dados as Uint8Array<ArrayBuffer>], { type: imagem.tipo === "jpg" ? "image/jpeg" : "image/png" }));
  const { width: l, height: h } = bitmap;
  const tela = new OffscreenCanvas(l, h);
  const c = tela.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(bitmap, 0, 0);
  bitmap.close();
  const r = semBeirada({ data: c.getImageData(0, 0, l, h).data, largura: l, altura: h });
  return {
    largura: r.x2 - r.x1,
    altura: r.y2 - r.y1,
    no(largura, altura) {
      const outra = new OffscreenCanvas(largura, altura);
      const o = outra.getContext("2d", { willReadFrequently: true })!;
      o.imageSmoothingQuality = "high";
      o.fillStyle = "#ffffff";
      o.fillRect(0, 0, largura, altura);
      o.drawImage(tela, r.x1, r.y1, r.x2 - r.x1, r.y2 - r.y1, 0, 0, largura, altura);
      const { data } = o.getImageData(0, 0, largura, altura);
      const dados = new Uint8ClampedArray(largura * altura * 3);
      for (let i = 0, j = 0; i < data.length; i += 4) {
        dados[j++] = data[i]!;
        dados[j++] = data[i + 1]!;
        dados[j++] = data[i + 2]!;
      }
      return { largura, altura, dados };
    },
  };
};

/** A menor caixa com tudo o que não é branco. Uma figura toda branca fica inteira. */
export function semBeirada({ data, largura: l, altura: h }: { data: Uint8ClampedArray; largura: number; altura: number }): Caixa {
  let [x1, y1, x2, y2] = [l, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
    const i = (y * l + x) * 4;
    if (data[i]! > 247 && data[i + 1]! > 247 && data[i + 2]! > 247) continue;
    [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x + 1), Math.max(y2, y + 1)];
  }
  return x2 > x1 ? { x1, y1, x2, y2 } : { x1: 0, y1: 0, x2: l, y2: h };
}
