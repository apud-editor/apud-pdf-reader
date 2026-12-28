// O motor da tela, feito com o PDF.js. O resto do programa só conhece src/contratos/pdf.ts.
//
// O JavaScript de dentro do PDF não roda: a peça do PDF.js que o rodaria (pdf.sandbox, com o quickjs) não é importada
// nem vai no programa, e os campos que o chamariam nunca são ligados.
import type { PDFDocumentProxy, PDFPageProxy, PDFWorker } from "pdfjs-dist";
import {
  ErroAoAbrir,
  ErroDaPagina,
  type Estrutura,
  type Giro,
  type Informacoes,
  type ItemDoSumario,
  type Link,
  type Lugar,
  type MotorDeTela,
  type Pagina,
  type PdfAberto,
  type Quadro,
  type Trecho,
} from "../../contratos/pdf.ts";
import { quadroNaPagina, quadroNaTela } from "../medidas.ts";
import { falaDeEstrago } from "./avisos.ts";
import { emEstrutura, type ComMarcas, type No } from "./estrutura.ts";
import { semMarcas } from "./marcas.ts";
import { emTrechos, type Letras, type Pedaco } from "./trechos.ts";

type Pdfjs = typeof import("pdfjs-dist");

/** Quem lê o PDF fora da tela. Cada PDF aberto tem o seu: fechar um devolve toda a memória dele. */
export interface Trabalhador {
  worker: PDFWorker;
  /** Os resmungos do PDF.js, na ordem em que saem. */
  ouvir(aviso: (texto: string) => void): void;
  /** Só rejeita, e só quando o trabalhador não pôde começar. */
  quebrou: Promise<never>;
  fechar(): void;
}

export interface Pecas {
  pdfjs: Pdfjs;
  /** O endereço das pastas do PDF.js, com a barra no fim. */
  pastas: string;
  /** `verbosity`: quanto o PDF.js resmunga. Vai já no começo: depois, o primeiro PDF não resmungaria. */
  novoTrabalhador(verbosity: number): Trabalhador;
}

/** Quantas páginas desenhadas guardam as figuras já abertas, para voltar depressa. */
const PAGINAS_QUENTES = 6;
const TUDO = 5;

export function criarMotor({ pdfjs, pastas, novoTrabalhador }: Pecas): MotorDeTela {
  return {
    async abrir(dados, senha, parar) {
      const trabalhador = novoTrabalhador(TUDO);
      const estragos = { quantos: 0 };
      trabalhador.ouvir((texto) => {
        if (falaDeEstrago(texto)) estragos.quantos++;
      });
      // O PDF.js fica com os bytes que recebe: vai uma cópia, para quem chamou poder tentar de novo com a senha.
      const tarefa = pdfjs.getDocument({
        data: new Uint8Array(dados.slice(0)),
        worker: trabalhador.worker,
        verbosity: TUDO,
        wasmUrl: `${pastas}wasm/`,
        cMapUrl: `${pastas}cmaps/`,
        standardFontDataUrl: `${pastas}standard_fonts/`,
        iccUrl: `${pastas}iccs/`,
      });
      let temSenha = false;
      let daSenha: ErroAoAbrir | null = null;
      tarefa.onPassword = (tenta: (s: string | Error) => void, motivo: number) => {
        temSenha = true;
        if (motivo === pdfjs.PasswordResponses.INCORRECT_PASSWORD) daSenha = new ErroAoAbrir("senha-errada");
        else if (senha === undefined) daSenha = new ErroAoAbrir("pede-senha");
        tenta(daSenha ?? senha!);
      };
      try {
        const parou = new Promise<never>((_, rejeita) => parar?.addEventListener("abort", () => rejeita(new Error("Desistiu de abrir")), { once: true }));
        const doc = await Promise.race([tarefa.promise, trabalhador.quebrou, parou]);
        return new PdfDoPdfjs(pdfjs, doc, temSenha, trabalhador, estragos);
      } catch (erro) {
        void tarefa.destroy().catch(() => {});
        trabalhador.fechar();
        throw daSenha ?? new ErroAoAbrir(motivoDe(erro), erro instanceof Error ? erro.message : String(erro));
      }
    },
  };
}

function motivoDe(erro: unknown) {
  const { name = "", message = "" } = (erro ?? {}) as Error;
  if (name === "InvalidPDFException") return "estragado";
  // O PDF.js leu o arquivo e tropeçou no meio. Uma trava que ele não conhece não é estrago.
  if (name === "UnknownErrorException" && !/encrypt|unsupported/i.test(message)) return "estragado";
  return "outro";
}

class PdfDoPdfjs implements PdfAberto {
  readonly paginas: number;
  #paginas = new Map<number, Promise<PDFPageProxy>>();
  /** Quantos estragos já se ouviram quando cada página foi pedida pela primeira vez. */
  #pedidas = new Map<number, number>();
  #perdidas = new Set<number>();
  #quentes: number[] = [];
  #fotos = new Map<number, Quadro[]>();

  constructor(
    private readonly pdfjs: Pdfjs,
    private readonly doc: PDFDocumentProxy,
    readonly temSenha: boolean,
    private readonly trabalhador: Trabalhador,
    private readonly estragos: { quantos: number },
  ) {
    this.paginas = doc.numPages;
  }

  async #pega(numero: number): Promise<PDFPageProxy> {
    if (this.#perdidas.has(numero)) throw new ErroDaPagina(numero);
    let pagina = this.#paginas.get(numero);
    if (!pagina) this.#paginas.set(numero, (pagina = this.doc.getPage(numero)));
    try {
      return await pagina;
    } catch (erro) {
      this.#perdidas.add(numero);
      throw daPagina(numero, erro);
    }
  }

  async pagina(numero: number): Promise<Pagina> {
    const { view, rotate, userUnit } = await this.#pega(numero);
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = view;
    const pagina: Pagina = { numero, largura: x2 - x1, altura: y2 - y1, giro: ((((Math.round(rotate / 90) * 90) % 360) + 360) % 360) as Giro };
    if (x1 || y1) pagina.origem = { x: x1, y: y1 };
    if (userUnit && userUnit !== 1) pagina.unidade = userUnit;
    return pagina;
  }

  async desenhar(numero: number, tela: HTMLCanvasElement, escala: number, parar?: AbortSignal, parte?: Quadro, semEstas: readonly string[] = []): Promise<void> {
    const pagina = await this.#pega(numero);
    if (parar?.aborted) return;
    if (!this.#pedidas.has(numero)) this.#pedidas.set(numero, this.estragos.quantos);

    let vista = pagina.getViewport({ scale: escala });
    if (parte) {
      const c = quadroNaTela(await this.pagina(numero), escala, parte);
      tela.width = Math.max(1, Math.round(c.width));
      tela.height = Math.max(1, Math.round(c.height));
      vista = pagina.getViewport({ scale: escala, offsetX: -c.left, offsetY: -c.top });
    } else {
      tela.width = Math.max(1, Math.round(vista.width));
      tela.height = Math.max(1, Math.round(vista.height));
    }

    let desenhouAlgo = false;
    // As anotações vêm no fim da lista do que desenhar, cada uma entre um "começa" e um "acaba": pula-se da que não se
    // quer até o "acaba" dela. (O outro caminho do PDF.js, `annotationStorage` com `noView`, lê a página de novo a cada
    // mudança, e duas leituras da mesma página ao mesmo tempo, a folha e a miniatura, perdem pedaços das anotações.)
    const { beginAnnotation, endAnnotation } = this.pdfjs.OPS;
    const fora = new Set(semEstas);
    let pulando = false;
    const anotaAsFotos = !parte && !this.#fotos.has(numero);
    const tarefa = pagina.render({
      canvas: tela,
      viewport: vista,
      recordImages: anotaAsFotos,
      operationsFilter: (i, { fnArray, argsArray }) => {
        desenhouAlgo = true;
        if (fnArray[i] === beginAnnotation && fora.has(argsArray[i][0])) pulando = true;
        const pula = pulando;
        if (fnArray[i] === endAnnotation) pulando = false;
        return !pula;
      },
    });
    const cancela = () => tarefa.cancel();
    parar?.addEventListener("abort", cancela, { once: true });
    try {
      await tarefa.promise;
    } catch (erro) {
      if (parar?.aborted || erro instanceof this.pdfjs.RenderingCancelledException) return;
      throw daPagina(numero, erro);
    } finally {
      parar?.removeEventListener("abort", cancela);
    }
    // Uma página em branco de verdade sai vazia sem resmungo nenhum.
    if (!desenhouAlgo && this.estragos.quantos > this.#pedidas.get(numero)!) {
      this.#perdidas.add(numero);
      throw new ErroDaPagina(numero);
    }
    if (anotaAsFotos) this.#fotos.set(numero, await this.#ondeEstao(numero, escala, tela, tarefa.imageCoordinates ?? pagina.imageCoordinates));
    this.#esquenta(numero);
  }

  fotos = (numero: number) => this.#fotos.get(numero) ?? null;

  /** O PDF.js dá três cantos de cada foto, em frações da tela. */
  async #ondeEstao(numero: number, escala: number, tela: HTMLCanvasElement, cantos: ArrayLike<number> | null): Promise<Quadro[]> {
    const pagina = await this.pagina(numero);
    const quadros: Quadro[] = [];
    for (let i = 0; cantos && i + 6 <= cantos.length; i += 6) {
      const [ax, ay, bx, by, cx, cy] = Array.from({ length: 6 }, (_, k) => cantos[i + k]! * (k % 2 ? tela.height : tela.width)) as [number, number, number, number, number, number];
      const [xs, ys] = [[ax, bx, cx, bx + cx - ax], [ay, by, cy, by + cy - ay]];
      quadros.push(quadroNaPagina(pagina, escala, { x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }));
    }
    return quadros;
  }

  primeiraSozinha = async () => /^Two(Column|Page)Right$/.test(await this.doc.getPageLayout());

  /** As figuras abertas de uma página pesam muito mais que ela. Só as últimas ficam. */
  #esquenta(numero: number) {
    this.#quentes = [numero, ...this.#quentes.filter((n) => n !== numero)];
    for (const fria of this.#quentes.splice(PAGINAS_QUENTES)) {
      void this.#paginas.get(fria)?.then((p) => p.cleanup());
    }
  }

  async texto(numero: number): Promise<Trecho[]> {
    const pagina = await this.#pega(numero);
    const { items, styles } = await pagina.getTextContent();
    return emTrechos(items.filter((i) => "str" in i) as Pedaco[], styles as unknown as Letras);
  }

  async estrutura(numero: number): Promise<Estrutura | null> {
    const pagina = await this.#pega(numero);
    const raiz = (await pagina.getStructTree()) as No | null;
    if (!raiz) return null;
    const { items } = await pagina.getTextContent({ includeMarkedContent: true });
    return emEstrutura(raiz, items as ComMarcas[]);
  }

  async links(numero: number): Promise<Link[]> {
    const pagina = await this.#pega(numero);
    const links: Link[] = [];
    for (const a of await pagina.getAnnotations()) {
      if (a.subtype !== "Link") continue;
      let alvo: { tipo: "dentro"; lugar: Lugar } | { tipo: "fora"; endereco: string } | null = null;
      if (typeof a.url === "string" && /^(https?|mailto):/i.test(a.url)) alvo = { tipo: "fora", endereco: a.url };
      else if (a.dest) {
        const lugar = await this.#lugar(a.dest);
        if (lugar) alvo = { tipo: "dentro", lugar };
      }
      if (alvo) for (const quadro of quadrosDe(a.rect, a.quadPoints)) links.push({ quadro, ...alvo });
    }
    return links;
  }

  async anotacoesDoArquivo(numero: number): Promise<{ nome: string; quadro: Quadro }[]> {
    const pagina = await this.#pega(numero);
    return (await pagina.getAnnotations()).map((a) => ({ nome: a.id as string, quadro: quadrosDe(a.rect)[0]! }));
  }

  async sumario(): Promise<ItemDoSumario[]> {
    type No = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];
    const passa = (nos: No[]): Promise<ItemDoSumario[]> =>
      Promise.all(nos.map(async (no) => ({ titulo: no.title.trim(), lugar: no.dest ? await this.#lugar(no.dest) : null, filhos: await passa(no.items ?? []) })));
    return semMarcas(await passa((await this.doc.getOutline()) ?? []));
  }

  /** Um destino quebrado não derruba os outros: o item só não leva a lugar nenhum. */
  async #lugar(destino: string | unknown[]): Promise<Lugar | null> {
    try {
      const d = typeof destino === "string" ? await this.doc.getDestination(destino) : destino;
      if (!Array.isArray(d)) return null;
      const [alvo, jeito, ...n] = d as [unknown, { name?: string } | undefined, ...(number | null)[]];
      const indice = typeof alvo === "number" ? alvo : await this.doc.getPageIndex(alvo as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
      if (!(indice >= 0 && indice < this.paginas)) return null;
      const lugar: Lugar = { pagina: indice + 1 };
      const [x, y] = jeito?.name === "XYZ" ? [n[0], n[1]] : jeito?.name === "FitR" ? [n[0], n[3]] : /^FitB?H$/.test(jeito?.name ?? "") ? [null, n[0]] : [];
      if (typeof x === "number") lugar.x = x;
      if (typeof y === "number") lugar.y = y;
      return lugar;
    } catch {
      return null;
    }
  }

  async informacoes(): Promise<Informacoes> {
    const info = (await this.doc.getMetadata()).info as Record<string, unknown>;
    const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const data = (v: unknown) => this.pdfjs.PDFDateString.toDateObject(texto(v) ?? "")?.toISOString() ?? null;
    return { titulo: texto(info.Title), autor: texto(info.Author), criado: data(info.CreationDate), mudado: data(info.ModDate), idioma: texto(info.Language) };
  }

  bytes = (): Promise<Uint8Array> => this.doc.getData();

  async fechar(): Promise<void> {
    await this.doc.loadingTask.destroy();
    this.trabalhador.fechar();
  }
}

function daPagina(numero: number, causa: unknown) {
  const erro = new ErroDaPagina(numero);
  erro.cause = causa;
  return erro;
}

/** Um link que quebra a linha tem um quadro em cada uma. */
function quadrosDe(rect: number[], pontos?: ArrayLike<number> | null): Quadro[] {
  const emVolta = (xs: number[], ys: number[]) => ({ x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) });
  const lista = Array.from(pontos ?? []);
  if (lista.length < 8) return [emVolta([rect[0]!, rect[2]!], [rect[1]!, rect[3]!])];
  const quadros: Quadro[] = [];
  for (let i = 0; i + 8 <= lista.length; i += 8) {
    const q = lista.slice(i, i + 8);
    quadros.push(emVolta(q.filter((_, k) => k % 2 === 0), q.filter((_, k) => k % 2 === 1)));
  }
  return quadros;
}
