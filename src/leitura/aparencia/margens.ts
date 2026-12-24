// AS MARGENS CORTADAS. Acha o que está escrito em cada página olhando para ela desenhada em pequeno: assim entra na
// conta tudo o que se vê (número, nota, figura, anotação), venha de onde vier. Na dúvida, não corta.
import type { Pagina, PdfAberto, Quadro } from "../../contratos/pdf.ts";
import { folhaInteira, quadroNaPagina, tamanhoNaTela } from "../medidas.ts";

/** O maior lado do desenho pequeno, em pixels. */
const LADO = 460;
/** Quanto uma cor precisa se afastar da do papel para ser tinta (de 0 a 255). Um fio bem fino sai cinza-claro. */
const TINTA = 10;
/** O branco que fica em volta do que está escrito, em pontos. */
export const RESPIRO = 20;
/** O corte vai de tanto em tanto, para uma página quase igual às outras não mudar o tamanho de todas. */
const DEGRAU = 4;
/** De cada lado sai no máximo esta parte da folha: uma carta de três linhas continua parecendo uma folha. */
const NO_MAXIMO = 0.18;
/** Quantas páginas, espalhadas pelo PDF, dizem qual é o corte comum. As outras se medem quando a pessoa chega perto. */
const AMOSTRA = 40;

export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/**
 * O retângulo, em pixels, de tudo o que se destaca do papel. `vazia`: não há nada. `cheia`: não dá para saber qual é a
 * cor do papel (foto de página inteira, borda preta de escâner), e a folha não se corta.
 */
export function acharTinta({ data, width: l, height: a }: Pixels): { x1: number; y1: number; x2: number; y2: number } | "vazia" | "cheia" {
  const em = (x: number, y: number) => (y * l + x) * 4;
  const canto = em(1, 1);
  const [r, g, b] = [data[canto]!, data[canto + 1]!, data[canto + 2]!];
  const tinta = (i: number) => Math.abs(data[i]! - r) > TINTA || Math.abs(data[i + 1]! - g) > TINTA || Math.abs(data[i + 2]! - b) > TINTA;
  if ([em(l - 2, 1), em(1, a - 2), em(l - 2, a - 2)].some(tinta)) return "cheia";
  let [x1, y1, x2, y2] = [l, a, -1, -1];
  for (let y = 0; y < a; y++) {
    const naLinha = (x: number) => tinta(em(x, y));
    let de = 0;
    while (de < l && !naLinha(de)) de++;
    if (de === l) continue;
    let ate = l - 1;
    while (!naLinha(ate)) ate--;
    if (y1 === a) y1 = y;
    y2 = y + 1;
    x1 = Math.min(x1, de);
    x2 = Math.max(x2, ate + 1);
  }
  return y2 < 0 ? "vazia" : { x1, y1, x2, y2 };
}

/** O que está escrito numa página, em pontos do PDF. `null`: não deu para saber, e ela não se corta. */
export type Escrito = Quadro | "vazia" | null;

const LADOS = ["x1", "y1", "x2", "y2"] as const;
type Margens = Record<(typeof LADOS)[number], number>;

/** O branco de cada lado que dá para tirar, já com o respiro. */
function sobra(p: Pagina, e: Quadro): Margens {
  const q = folhaInteira(p);
  const respiro = RESPIRO / (p.unidade ?? 1);
  const branco: Margens = { x1: e.x1 - q.x1, y1: e.y1 - q.y1, x2: q.x2 - e.x2, y2: q.y2 - e.y2 };
  const certa = (v: number, lado: number) => Math.floor(Math.max(0, Math.min(v - respiro, lado * NO_MAXIMO)) / DEGRAU) * DEGRAU;
  return { x1: certa(branco.x1, p.largura), y1: certa(branco.y1, p.altura), x2: certa(branco.x2, p.largura), y2: certa(branco.y2, p.altura) };
}

const parecidas = (p: Pagina) => `${Math.round(p.largura)} ${Math.round(p.altura)} ${p.giro} ${p.unidade ?? 1}`;

/**
 * As páginas já cortadas. As parecidas (mesmo papel, mesmo giro) têm um corte só, o maior que serve para todas. A que
 * foge à regra (uma capa, uma nota na margem) não entra nessa conta: ela só não é cortada do lado em que não pode.
 */
export function cortar(inteiras: readonly Pagina[], escrito: ReadonlyMap<number, Escrito>): Pagina[] {
  const grupos = new Map<string, Margens[]>();
  const sobras = new Map<number, Margens>();
  for (const p of inteiras) {
    const e = escrito.get(p.numero);
    if (!e || e === "vazia") continue;
    const s = sobra(p, e);
    sobras.set(p.numero, s);
    const k = parecidas(p);
    grupos.set(k, [...(grupos.get(k) ?? []), s]);
  }
  const comuns = new Map([...grupos].map(([k, todas]) => [k, comum(todas)]));
  return inteiras.map((p) => {
    const c = comuns.get(parecidas(p));
    if (!c || escrito.get(p.numero) === null) return p;
    const s = sobras.get(p.numero) ?? c;
    const tira = (lado: keyof Margens) => Math.min(c[lado], s[lado]);
    const [x1, y1, x2, y2] = LADOS.map(tira) as [number, number, number, number];
    if (!(x1 || y1 || x2 || y2)) return p;
    const q = folhaInteira(p);
    return { ...p, origem: { x: q.x1 + x1, y: q.y1 + y1 }, largura: p.largura - x1 - x2, altura: p.altura - y1 - y2 };
  });
}

function comum(todas: Margens[]): Margens {
  const doLado = (lado: keyof Margens) => {
    const vs = todas.map((m) => m[lado]).sort((a, b) => a - b);
    const meio = vs[vs.length >> 1]!;
    return vs.find((v) => v >= meio / 2)!;
  };
  return { x1: doLado("x1"), y1: doLado("y1"), x2: doLado("x2"), y2: doLado("y2") };
}

/** Mede as páginas, uma por vez, sem disputar com as que a pessoa está vendo. */
export class Medidor {
  readonly escrito = new Map<number, Escrito>();
  #fila: Pagina[] = [];
  #medindo = false;
  #parado = false;

  constructor(
    private readonly pdf: Pick<PdfAberto, "desenhar" | "pagina">,
    private readonly aoMedir: () => void,
  ) {}

  /** Mede agora, e só volta quando acabar. */
  async medir(paginas: readonly Pagina[]) {
    for (const p of paginas) if (!this.#parado && !this.escrito.has(p.numero)) this.escrito.set(p.numero, await this.#olha(p));
  }

  /** Mede quando der. O pedido novo passa na frente do velho. */
  pedir(paginas: readonly Pagina[]) {
    const novas = paginas.filter((p) => !this.escrito.has(p.numero));
    if (!novas.length) return;
    this.#fila = [...novas, ...this.#fila.filter((p) => !novas.includes(p))];
    void this.#anda();
  }

  /** As folhas saíram da tela: espera elas voltarem. */
  pausar(sim: boolean) {
    this.#parado = sim;
    if (!sim) void this.#anda();
  }

  async #anda() {
    if (this.#medindo) return;
    this.#medindo = true;
    while (this.#fila.length && !this.#parado) {
      const p = this.#fila.shift()!;
      if (this.escrito.has(p.numero)) continue;
      const e = await this.#olha(p);
      if (this.#parado) break;
      this.escrito.set(p.numero, e);
      this.aoMedir();
    }
    this.#medindo = false;
  }

  async #olha({ numero }: Pagina): Promise<Escrito> {
    const tela = document.createElement("canvas");
    try {
      // A de quem pediu pode ser ainda a de mentira, do tamanho da primeira (ver `Mesa`).
      const p = await this.pdf.pagina(numero);
      const t = tamanhoNaTela(p, 1);
      const escala = LADO / Math.max(t.largura, t.altura);
      await this.pdf.desenhar(p.numero, tela, escala);
      const achado = acharTinta(tela.getContext("2d")!.getImageData(0, 0, tela.width, tela.height));
      if (achado === "cheia") return null;
      return achado === "vazia" ? achado : quadroNaPagina(p, escala, { x: achado.x1, y: achado.y1 }, { x: achado.x2, y: achado.y2 });
    } catch {
      return null; // Uma página que não abre fica como é; quem avisa é a folha.
    } finally {
      tela.width = tela.height = 0;
    }
  }
}

/** As páginas que dizem o corte de todas: as de perto da pessoa e outras, espalhadas pelo PDF inteiro. */
export function amostraDe(paginas: readonly Pagina[], perto: number): { ja: Pagina[]; depois: Pagina[] } {
  const quais = new Set<number>();
  for (let n = perto - 1; n <= perto + 2; n++) quais.add(n);
  const passo = Math.max(1, paginas.length / AMOSTRA);
  const espalhadas = Array.from({ length: Math.min(paginas.length, AMOSTRA) }, (_, i) => 1 + Math.floor(i * passo));
  // Uma em cada quatro já dá uma boa ideia; o resto vem com a leitura andando.
  for (const n of espalhadas.filter((_, i) => i % 4 === 0)) quais.add(n);
  const ja = [...quais].flatMap((n) => paginas[n - 1] ?? []);
  return { ja, depois: espalhadas.filter((n) => !quais.has(n)).flatMap((n) => paginas[n - 1] ?? []) };
}
