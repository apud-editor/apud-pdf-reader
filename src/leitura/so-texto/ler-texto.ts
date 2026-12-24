// O TEXTO DO PDF, AOS POUCOS. Quem lê e entende é o miolo do "PDF em Word" (src/conversor): a ordem das colunas, a palavra
// partida no fim da linha, o título, a lista, a nota. Aqui se escolhe o que ler: só algumas páginas de cada vez, as de
// perto da pessoa primeiro. Um livro comprido começa a aparecer tão depressa quanto um folheto.
import { emFila, type Bloco, type Documento, type NivelDaLista, type Paragrafo } from "../../conversor/entender/documento.ts";
import { entender } from "../../conversor/entender/index.ts";
import { separar, type PaginaSeparada } from "../../conversor/entender/separar.ts";
import { LeitorDoPdf, type Imagem } from "../../conversor/ler/index.ts";
import { abrir, type MotorDoPdf, type PdfAbertoParaLer } from "../../conversor/ler/pdfjs.ts";
import { comOTextoLido, type Lida } from "./lido.ts";

export type Peca =
  | { tipo: "bloco"; bloco: Bloco; /** O sinal ou o número do item, como estava escrito. */ marcador?: string }
  /** As notas de rodapé da página, depois do texto dela. */
  | { tipo: "nota"; numero: string; blocos: Paragrafo[] };

export interface PaginaEmTexto {
  numero: number;
  pecas: Peca[];
  /** A letra mais comum do texto, em pontos: é por ela que se sabe quanto um título é maior. */
  corpo: number;
  falhou: boolean;
}

/** Quantas páginas se entendem de uma vez, e quantas vizinhas ajudam: é nelas que um parágrafo começa ou acaba. */
export const JUNTAS = 6;
const VIZINHAS = 2;
/** Páginas lidas que ficam na memória. */
const GUARDADAS = 60;

type Separada = PaginaSeparada | null;

export class LeitorDeTexto {
  #pdf: Promise<PdfAbertoParaLer> | null = null;
  #leitor: LeitorDoPdf | null = null;
  #lidas = new Map<number, Separada>();
  #feitas = new Map<number, PaginaEmTexto>();
  /** As imagens que são só desenho, sem foto: na página escura, essas mudam com ela. */
  readonly #desenhos = new WeakSet<Imagem>();
  #fila: number[] = [];
  /** Os grupos em que uma página mudou. Se foi enquanto se entendia o grupo, ele se refaz. */
  #mudados = new Set<number>();
  #andando = false;
  #fechado = false;

  constructor(
    private readonly motor: MotorDoPdf,
    private readonly dados: () => Promise<ArrayBuffer>,
    private readonly senha: string | undefined,
    readonly paginas: number,
    private readonly aoLer: (paginas: readonly PaginaEmTexto[]) => void,
    private readonly aoFalhar: (erro: unknown) => void = () => {},
    /** O que já se leu de uma página que é imagem. */
    private readonly lido: (numero: number) => Promise<Lida | null> = async () => null,
  ) {}

  pagina = (numero: number) => this.#feitas.get(numero) ?? null;
  ehDesenho = (imagem: Imagem) => this.#desenhos.has(imagem);

  /** O que falta destas páginas, na ordem em que vêm. O pedido novo toma o lugar do velho. */
  pedir(paginas: readonly number[]) {
    const grupos = paginas.filter((n) => n >= 1 && n <= this.paginas && !this.#feitas.has(n)).map((n) => Math.floor((n - 1) / JUNTAS));
    this.#fila = [...new Set(grupos)];
    if (!this.#andando) void this.#anda();
  }

  /** A página era imagem, e foi lida. As vizinhas também se refazem: um parágrafo pode vir de uma para a outra. */
  refazer(numero: number) {
    const grupos = new Set([numero - VIZINHAS, numero, numero + VIZINHAS].map((n) => Math.floor((n - 1) / JUNTAS)));
    this.#lidas.delete(numero);
    for (const g of grupos) this.#mudados.add(g);
    const prontas = [...this.#feitas.keys()].filter((n) => grupos.has(Math.floor((n - 1) / JUNTAS)));
    for (const n of prontas) this.#feitas.delete(n);
    if (prontas.length) this.pedir([...prontas, ...this.#fila.map((g) => g * JUNTAS + 1)]);
  }

  fechar() {
    this.#fechado = true;
    this.#fila = [];
    void this.#pdf?.then((p) => p.fechar()).catch(() => {});
    this.#lidas.clear();
  }

  async #anda() {
    this.#andando = true;
    try {
      while (this.#fila.length && !this.#fechado) {
        const grupo = this.#fila.shift()!;
        const de = grupo * JUNTAS + 1;
        if (this.#feitas.has(de)) continue;
        this.#mudados.delete(grupo);
        const paginas = await this.#entende(de, Math.min(this.paginas, de + JUNTAS - 1));
        if (this.#fechado) return;
        if (this.#mudados.has(grupo)) {
          this.#fila.unshift(grupo);
          continue;
        }
        for (const p of paginas) this.#feitas.set(p.numero, p);
        this.aoLer(paginas);
      }
    } catch (erro) {
      if (!this.#fechado) this.aoFalhar(erro);
    } finally {
      this.#andando = false;
    }
  }

  async #entende(de: number, ate: number): Promise<PaginaEmTexto[]> {
    this.#pdf ??= this.dados().then((dados) => abrir(this.motor, dados, this.senha));
    const { doc } = await this.#pdf.catch((erro: unknown) => {
      // O arquivo pode voltar (um pen drive, uma pasta da rede): o próximo pedido tenta de novo.
      this.#pdf = null;
      throw erro;
    });
    this.#leitor ??= new LeitorDoPdf(this.motor.pdfjs, doc);
    const [primeira, ultima] = [Math.max(1, de - VIZINHAS), Math.min(this.paginas, ate + VIZINHAS)];
    const lidas: PaginaSeparada[] = [];
    for (let n = primeira; n <= ultima && !this.#fechado; n++) {
      const p = await this.#le(n, n >= de && n <= ate);
      if (p) lidas.push(copia(p));
    }
    if (this.#fechado) return [];
    const doc_ = lidas.length ? entender({ paginas: lidas, comentarios: [], sobre: await this.#leitor.sobre(), totalDoPdf: this.paginas, conferir: [] }) : null;
    this.#guardaSo(primeira);
    const paginas = porPagina(doc_, de, ate);
    for (const p of paginas) p.falhou = this.#lidas.get(p.numero) === null;
    return paginas;
  }

  /** `comFiguras`: as vizinhas só ajudam com o texto, e o desenho delas fica para a vez delas. */
  async #le(numero: number, comFiguras: boolean): Promise<Separada> {
    const guardada = this.#lidas.get(numero);
    if (guardada === null || (guardada && (!comFiguras || [...guardada.figuras, ...guardada.figurasDaGrade].every((f) => f.imagem)))) return guardada;
    try {
      const folha = await this.#leitor!.pagina(numero);
      try {
        const crua = separar(folha.lida);
        const lido = crua.ehImagem ? await this.lido(numero) : null;
        const p = lido ? comOTextoLido(crua, lido) : crua;
        // O que é da folha, e não do texto, fica nela: o fundo colorido, o rabisco que alguém fez por cima.
        if (!p.ehImagem) p.figuras = p.figuras.filter((f) => !f.solta);
        for (const f of comFiguras ? [...p.figuras, ...p.figurasDaGrade] : []) {
          if (this.#fechado) break;
          f.imagem = await folha.desenhar(f, f.oQue, { densidade: f.densidade, temFoto: f.temFoto, transparente: false }).catch(() => undefined);
          if (f.imagem && !f.temFoto && !p.ehImagem) this.#desenhos.add(f.imagem);
        }
        this.#lidas.set(numero, p);
        return p;
      } finally {
        folha.soltar();
      }
    } catch {
      this.#lidas.set(numero, null);
      return null;
    }
  }

  #guardaSo(perto: number) {
    const longe = [...this.#lidas.keys()].sort((a, b) => Math.abs(b - perto) - Math.abs(a - perto));
    for (const n of longe.slice(0, Math.max(0, longe.length - GUARDADAS))) this.#lidas.delete(n);
  }
}

/** Entender mexe nas páginas que recebe, e as vizinhas se usam duas vezes. */
const copia = (p: PaginaSeparada): PaginaSeparada => ({
  ...p,
  textos: p.textos.map((t) => ({ ...t })),
  grades: [...p.grades],
  quadros: [...p.quadros],
  reguas: [...p.reguas],
  figuras: p.figuras.map((f) => ({ ...f })),
  figurasDaGrade: p.figurasDaGrade.map((f) => ({ ...f })),
  tracosDaPagina: [...p.tracosDaPagina],
  fundosDaPagina: [...p.fundosDaPagina],
});

/** O documento entendido, repartido outra vez pelas páginas em que cada coisa começa. */
export function porPagina(d: Documento | null, de: number, ate: number): PaginaEmTexto[] {
  const corpo = d?.normal.estilo.tamanho || 11;
  const paginas = Array.from({ length: ate - de + 1 }, (_, i): PaginaEmTexto => ({ numero: de + i, pecas: [], corpo, falhou: false }));
  if (!d) return paginas;
  const contas = new Map<number, number[]>();
  const notas = new Map<number, Peca[]>();
  let [quantasNotas, daPagina] = [0, 0];
  const numeros = new Map<number, string>();
  const numera = (blocos: readonly Bloco[]) => {
    for (const b of blocos) {
      if (b.tipo === "tabela") numera(b.linhas.flatMap((l) => l.celulas.flatMap((c) => c.blocos)));
      if (b.tipo !== "paragrafo") continue;
      for (const t of b.trechos) {
        if (t.tipo !== "nota" || numeros.has(t.nota)) continue;
        if (d.numeracaoDasNotas.porPagina && b.pagina !== daPagina) quantasNotas = 0;
        daPagina = b.pagina;
        const numero = String((d.numeracaoDasNotas.porPagina ? 1 : d.numeracaoDasNotas.inicio) + quantasNotas++);
        numeros.set(t.nota, numero);
        const blocosDela = d.notas[t.nota]?.blocos ?? [];
        if (blocosDela.length) notas.set(b.pagina, [...(notas.get(b.pagina) ?? []), { tipo: "nota", numero, blocos: blocosDela }]);
      }
    }
  };
  for (const secao of d.secoes) {
    const blocos = emFila(secao.blocos);
    numera(blocos);
    for (const bloco of blocos) {
      const marcador = bloco.tipo === "paragrafo" && bloco.papel === "lista" ? marcadorDe(d.listas, bloco, contas) : undefined;
      const vazio = bloco.tipo === "paragrafo" && !bloco.trechos.some((t) => t.tipo === "nota" || (t.tipo === "texto" && t.texto.trim()));
      if (vazio) continue;
      paginas[bloco.pagina - de]?.pecas.push({ tipo: "bloco", bloco: comNotas(bloco, numeros), ...(marcador ? { marcador } : {}) });
    }
  }
  for (const [pagina, dela] of notas) paginas[pagina - de]?.pecas.push(...dela);
  return paginas;
}

/** No lugar da chamada fica o número dela, para quem desenha não precisar do documento. */
function comNotas(b: Bloco, numeros: ReadonlyMap<number, string>): Bloco {
  if (b.tipo === "figura") return b;
  if (b.tipo === "tabela") return { ...b, linhas: b.linhas.map((l) => ({ ...l, celulas: l.celulas.map((c) => ({ ...c, blocos: c.blocos.map((x) => comNotas(x, numeros)) })) })) };
  return { ...b, trechos: b.trechos.map((t) => (t.tipo === "nota" ? { tipo: "nota", nota: Number(numeros.get(t.nota) ?? t.nota + 1) } : t)) };
}

const ROMANOS: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
function romano(n: number) {
  let s = "";
  for (const [valor, letras] of ROMANOS) for (; n >= valor; n -= valor) s += letras;
  return s;
}

function escreve(n: number, formato: NivelDaLista["formato"]): string {
  if (formato === "decimal") return String(n);
  if (formato === "decimal0") return String(n).padStart(2, "0");
  const minusculo = /^r/i.test(formato) ? romano(n) : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
  return formato === formato.toUpperCase() ? minusculo.toUpperCase() : minusculo;
}

function marcadorDe(listas: Documento["listas"], p: Paragrafo, contas: Map<number, number[]>): string | undefined {
  const nivel = p.lista === undefined ? undefined : listas[p.lista]?.[p.nivel];
  if (!nivel) return undefined;
  if (nivel.sinal !== null) return nivel.sinal;
  const conta = contas.get(p.lista!) ?? [];
  contas.set(p.lista!, conta);
  // Voltou para fora: os de dentro recomeçam.
  conta.length = Math.min(conta.length, p.nivel + 1);
  conta[p.nivel] = conta[p.nivel] === undefined ? nivel.inicio : conta[p.nivel]! + 1;
  return nivel.modelo.replace("%", escreve(conta[p.nivel]!, nivel.formato));
}
