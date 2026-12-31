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
  /** Tem palavras escritas com uma letra que não veio no PDF. */
  deReserva?: boolean;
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
  /** É a mesma, e não está onde estava, ou não tem o tamanho que tinha. */
  outroLugar?: boolean;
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
const MENOR_LADO = 160;
/** Quantos pontos, no máximo, para cada medida da página. */
const AUMENTO = 4;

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

const parecida = (a: Grupo, b: Grupo) => Math.abs(Math.log(a.proporcao / b.proporcao)) < 0.12;

/** O que mais se sabe das figuras dos dois, além das que faltam conferir. */
export interface SobreAsFiguras {
  /** As que estão no mesmo lugar do texto, uma em cada PDF. */
  noMesmoLugar: readonly (readonly [antiga: Figura, nova: Figura])[];
  /** Todas, também as que já se viram iguais. */
  todas: readonly [antigas: readonly Figura[], novas: readonly Figura[]];
  paginas: readonly [antigo: number, novo: number];
  /** Avisa de cada uma que é a mesma nos dois, sem estar no mesmo lugar do texto. */
  mesmas?: (antiga: Figura, nova: Figura) => void;
}

/** As que mudaram, entraram ou saíram. `null` quando uma delas não se deixou abrir: não dá para dizer nada. */
export async function compararFiguras(antigas: readonly Figura[], novas: readonly Figura[], abrir: AbrirImagem, sobre: SobreAsFiguras = soEstas(antigas, novas)): Promise<FiguraMudada[] | null> {
  try {
    const [a, b] = [await emGrupos(antigas, abrir), await emGrupos(novas, abrir)];
    const jaVistas = new Map<string, number>();
    /** Quanto dois grupos diferem: até `MESMA`, são o mesmo desenho. */
    const quanto = async (x: Grupo, y: Grupo) => {
      if (!parecida(x, y) || longe(x.mini, y.mini) > 24) return Infinity;
      const chave = `${x.n} ${y.n}`;
      if (!jaVistas.has(chave)) {
        const p = Math.sqrt(x.proporcao * y.proporcao);
        // Um desenho pequeno, muito aumentado, mostraria o décimo de ponto que cada programa arredonda.
        const lado = Math.min(LADO, Math.max(MENOR_LADO, Math.round(Math.min(x.lado, y.lado) * AUMENTO)));
        const [l, h] = p > 1 ? [lado, Math.max(8, Math.round(lado / p))] : [Math.max(8, Math.round(lado * p)), lado];
        jaVistas.set(chave, diferem((await abrir(x.figuras[0]!)).no(l, h), (await abrir(y.figuras[0]!)).no(l, h)));
      }
      return jaVistas.get(chave)!;
    };
    const [deA, deB] = [donoDe(a), donoDe(b)];
    const saida: FiguraMudada[] = [];
    // ---- As que estão no mesmo lugar: ou são a mesma, ou uma tomou o lugar da outra ----
    const [livresA, livresB] = [new Set(antigas), new Set(novas)];
    const trocadas: { x: Figura; y: Figura; d: number }[] = [];
    for (const [x, y] of sobre.noMesmoLugar) {
      if (!livresA.has(x) || !livresB.has(y)) continue;
      livresA.delete(x);
      livresB.delete(y);
      const d = await quanto(deA.get(x)!, deB.get(y)!);
      if (d >= MESMA) trocadas.push({ x, y, d });
    }
    const igual = async (x: Figura, livres: Set<Figura>, daqui: Map<Figura, Grupo>, dela: Map<Figura, Grupo>, avesso: boolean) => {
      for (const y of livres) {
        const [p, q] = [daqui.get(x)!, dela.get(y)!];
        if ((await (avesso ? quanto(q, p) : quanto(p, q))) < MESMA) return y;
      }
      return undefined;
    };
    const inteiras = new Set<string>();
    for (const { x, y, d } of trocadas) {
      // Uma figura nova empurra as outras: a que estava aqui está mais adiante, e não mudou.
      const [la, ca] = [await igual(x, livresB, deA, deB, false), await igual(y, livresA, deB, deA, true)];
      if (la) livresB.delete(la);
      if (ca) livresA.delete(ca);
      // As duas trocaram de lugar uma com a outra: em cada um está agora a outra, e isso não é o texto que empurrou.
      if (la && ca && antigas.indexOf(x) < antigas.indexOf(ca) !== novas.indexOf(la) < novas.indexOf(y)) {
        saida.push({ antiga: x, nova: y }, { antiga: ca, nova: la });
        continue;
      }
      if (la) sobre.mesmas?.(x, la);
      if (ca) sobre.mesmas?.(ca, y);
      if (la && !ca) livresB.add(y);
      if (ca && !la) livresA.add(x);
      if (la || ca) continue;
      // O emblema de todas as páginas, quando muda em todas, muda uma vez.
      const [p, q] = [deA.get(x)!, deB.get(y)!];
      const emTodas = p.figuras.length > 1 && p.figuras.every((f) => trocadas.some((t) => t.x === f && deB.get(t.y) === q));
      const chave = `${p.n} ${q.n}`;
      if (emTodas && inteiras.has(chave)) continue;
      if (emTodas) inteiras.add(chave);
      saida.push({ antiga: x, nova: y, ...(d < OUTRA ? { duvida: true } : {}) });
    }
    // ---- As outras: primeiro as que são a mesma, estejam onde estiverem. Uma figura solta muda de lugar com o texto ----
    const soLivres = (grupos: Grupo[], livres: Set<Figura>) => grupos.map((g) => ({ ...g, figuras: g.figuras.filter((f) => livres.has(f)) })).filter((g) => g.figuras.length);
    const [la, lb] = [soLivres(a, livresA), soLivres(b, livresB)];
    const [restamA, restamB] = [new Set(la), new Set(lb)];
    const duvidas: { x: Grupo; y: Grupo; d: number }[] = [];
    /** De uma que se repete, as que são demais num dos dois, se não for só porque ele tem mais páginas. */
    const aMais = async (x: Grupo | null, y: Grupo | null) => {
      const [nx, ny] = [x?.figuras.length ?? 0, y?.figuras.length ?? 0];
      if (nx === ny) return;
      const [tem, qual] = nx > ny ? ([x!, 0] as const) : ([y!, 1] as const);
      const todas = await Promise.all(([0, 1] as const).map(async (k) => {
        const noLugar = sobre.todas[k].filter((f) => mesmoLugar(f, tem.figuras[0]!));
        const iguais: Figura[] = [];
        for (const g of await emGrupos(noLugar, abrir)) if ((k === qual ? longe(g.mini, tem.mini) < 1.5 : (await quanto(...((qual === 0 ? [tem, g] : [g, tem]) as [Grupo, Grupo]))) < MESMA)) iguais.push(...g.figuras);
        return iguais.length;
      }));
      if (todas[qual]! > 1 && sobre.paginas[0] - todas[0]! === sobre.paginas[1] - todas[1]!) return;
      // Sumiu, ou apareceu, em todas as páginas em que estava: diz-se uma vez.
      const sobram = tem.figuras.slice(Math.min(nx, ny));
      for (const f of sobram.length === todas[qual]! ? sobram.slice(0, 1) : sobram) saida.push(qual === 0 ? { antiga: f } : { nova: f });
    };
    for (const x of la) {
      const perto = [...restamB].filter((y) => parecida(x, y) && longe(x.mini, y.mini) <= 24).sort((y, z) => longe(x.mini, y.mini) - longe(x.mini, z.mini));
      for (const y of perto.slice(0, 6)) {
        const d = await quanto(x, y);
        if (d >= MESMA && d < OUTRA) duvidas.push({ x, y, d });
        if (d >= MESMA) continue;
        restamA.delete(x);
        restamB.delete(y);
        if (x.figuras.length === y.figuras.length) x.figuras.forEach((f, k) => sobre.mesmas?.(f, y.figuras[k]!));
        await aMais(x, y);
        break;
      }
    }
    const mudou = (x: Grupo, y: Grupo, duvida: boolean) => {
      restamA.delete(x);
      restamB.delete(y);
      saida.push({ antiga: x.figuras[0]!, nova: y.figuras[0]!, ...(duvida ? { duvida } : {}) });
    };
    for (const { x, y } of duvidas.sort((p, q) => p.d - q.d)) if (restamA.has(x) && restamB.has(y)) mudou(x, y, true);
    // Das que sobraram, a mais parecida é a que mudou. Sem nada que se pareça, vale a ordem.
    const casar = (serve: (x: Grupo, y: Grupo) => boolean) => {
      const pares = [...restamA].flatMap((x) => [...restamB].filter((y) => serve(x, y)).map((y) => ({ x, y, d: longe(x.mini, y.mini) + Math.abs(la.indexOf(x) / la.length - lb.indexOf(y) / lb.length) * 10 }))).sort((p, q) => p.d - q.d);
      for (const { x, y } of pares) if (restamA.has(x) && restamB.has(y)) mudou(x, y, false);
    };
    casar((x, y) => parecida(x, y) && longe(x.mini, y.mini) < 60);
    const antes = (x: Grupo, todas: Grupo[], restam: Set<Grupo>) => todas.slice(0, todas.indexOf(x)).filter((o) => !restam.has(o)).length;
    const [jaA, jaB] = [new Set(restamA), new Set(restamB)];
    casar((x, y) => antes(x, la, jaA) === antes(y, lb, jaB));
    for (const x of restamA) await aMais(x, null);
    for (const y of restamB) await aMais(null, y);
    // As palavras dela têm letra num dos dois PDFs, e no outro uma parecida: pode ser só isso.
    for (const m of saida) if (m.antiga && m.nova && !m.antiga.deReserva !== !m.nova.deReserva) m.duvida = true;
    return saida;
  } catch (erro) {
    console.error("comparar as figuras:", erro);
    return null;
  }
}

const soEstas = (antigas: readonly Figura[], novas: readonly Figura[]): SobreAsFiguras => ({ noMesmoLugar: [], todas: [antigas, novas], paginas: [antigas, novas].map((fs) => new Set(fs.map((f) => f.pagina)).size) as [number, number] });

/** A mesma imagem, ponto por ponto, no mesmo lugar de uma ou mais páginas: o emblema que está no alto de todas. */
interface Grupo {
  n: number;
  figuras: Figura[];
  mini: Pontos;
  /** A largura para a altura. */
  proporcao: number;
  /** O maior dos dois, nas medidas da página. */
  lado: number;
}

const mesmoLugar = ({ caixa: c }: Figura, { caixa: o }: Figura) => (["x1", "y1", "x2", "y2"] as const).every((k) => Math.abs(c[k] - o[k]) < 4);
const mesmosBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

let ultimo = 0;
async function emGrupos(fs: readonly Figura[], abrir: AbrirImagem): Promise<Grupo[]> {
  const saida: Grupo[] = [];
  // Uma de cada vez: abrir todas juntas encheria a memória.
  for (const f of fs) {
    const ja = saida.find(({ figuras: [o] }) => o!.pagina !== f.pagina && mesmoLugar(o!, f) && o!.imagem.dados.length > 0 && mesmosBytes(o!.imagem.dados, f.imagem.dados));
    if (ja) {
      ja.figuras.push(f);
      continue;
    }
    const aberta = await abrir(f);
    saida.push({ n: ultimo++, figuras: [f], mini: aberta.no(MINI, MINI), proporcao: aberta.largura / aberta.altura, lado: Math.max(f.caixa.x2 - f.caixa.x1, f.caixa.y2 - f.caixa.y1) });
  }
  return saida;
}
const donoDe = (grupos: readonly Grupo[]) => new Map(grupos.flatMap((g) => g.figuras.map((f) => [f, g] as const)));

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
