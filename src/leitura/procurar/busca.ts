// A BUSCA DE UM PDF: percorre as páginas a partir de onde a pessoa está, uma de cada vez, para não travar a leitura, e
// vai contando. Não mexe na tela: quem vai até o achado é quem ouve `aoEscolher`.
import type { PdfAberto } from "../../contratos/pdf.ts";
import { arrumar } from "../texto/linhas.ts";
import { achar, arrumarPedido, indexar, type Achado, type Indice } from "./indice.ts";

export interface Estado {
  /** Vazio quando não há o que procurar (menos de duas letras). */
  pedido: string;
  total: number;
  /** A posição do achado atual na ordem do documento, começando em 1. Zero quando não há. */
  atual: number;
  procurando: boolean;
  /** Acabou de procurar e nenhuma página tem texto. */
  semTexto: boolean;
}

export interface Escolhido extends Achado {
  pagina: number;
}

/**
 * O que fazer ao achar. Sem nada, a tela vai até o primeiro achado. `selecionado`: o atual é o primeiro dali em diante
 * naquela página (o trecho que a pessoa tinha selecionado), e a tela fica, porque já está lá. `esperar`: a tela só vai
 * até ele quando a pessoa pedir (Enter).
 */
export interface Como {
  selecionado?: number;
  esperar?: boolean;
}

const PARADA: Estado = { pedido: "", total: 0, atual: 0, procurando: false, semTexto: false };
/** Letras guardadas entre uma busca e outra, por PDF (cerca de 25 MB). Um livro de mil páginas tem menos. */
export const LIMITE_DE_LETRAS = 4_000_000;
/** De quanto em quanto tempo os números sobem na tela. */
const RITMO = 80;
/** Quanto se trabalha com o texto já guardado antes de deixar a tela respirar. */
const FATIA = 8;

export class Busca {
  #estado = PARADA;
  #achados = new Map<number, Achado[]>();
  #atual: { pagina: number; i: number } | null = null;
  #vez = 0;
  #ouvintes = new Set<() => void>();
  #guardadas = new Map<number, Indice>();
  #letras = 0;
  /** Quantas vezes o texto de cada página mudou. */
  #versoes = new Map<number, number>();
  /** Alguma das páginas procuradas tem texto. */
  #temTexto = false;
  /** O atual ainda não foi mostrado: o primeiro Enter vai até ele, e não ao seguinte. */
  #esperando = false;
  /** O achado que a tela ainda precisa pôr à vista de lado. */
  #porRevelar: number | null = null;
  /** Chamado quando há um achado novo a mostrar. */
  aoEscolher: ((achado: Escolhido) => void) | null = null;

  constructor(
    private readonly pdf: PdfAberto,
    private readonly limite = LIMITE_DE_LETRAS,
  ) {
    pdf.aoMudarTexto?.((numero) => void this.#mudou(numero));
  }

  estado = () => this.#estado;
  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };

  /** O achado em que a pessoa está. */
  escolhido(): Escolhido | null {
    const a = this.#atual;
    return a && { pagina: a.pagina, ...this.#achados.get(a.pagina)![a.i]! };
  }

  /** Os achados de uma página, e qual deles é o atual (-1: nenhum). */
  naPagina(numero: number): { achados: readonly Achado[]; atual: number } {
    return { achados: this.#achados.get(numero) ?? [], atual: this.#atual?.pagina === numero ? this.#atual.i : -1 };
  }

  /** Uma vez só por achado escolhido: se é nesta página que há algo a pôr à vista. */
  revelar(numero: number): boolean {
    if (this.#porRevelar !== numero) return false;
    this.#porRevelar = null;
    return true;
  }

  get letrasGuardadas() {
    return this.#letras;
  }

  /** Começa de novo, da página `de`. */
  async procurar(consulta: string, de: number, como: Como = {}): Promise<void> {
    const vez = ++this.#vez;
    const pedido = arrumarPedido(consulta);
    this.#achados = new Map();
    this.#atual = null;
    this.#porRevelar = null;
    this.#esperando = !!como.esperar;
    if ([...pedido].length < 2) return this.#publica(PARADA);
    this.#publica({ ...PARADA, pedido, procurando: true });

    const paginas = this.pdf.paginas;
    const inicio = Math.min(paginas, Math.max(1, de));
    this.#temTexto = false;
    let avisado = performance.now();
    let descanso = avisado;
    for (let k = 0; k < paginas; k++) {
      const numero = ((inicio - 1 + k) % paginas) + 1;
      let indice = this.#guardadas.get(numero);
      if (!indice) {
        indice = await this.#le(numero);
        if (vez !== this.#vez) return;
      }
      this.#temTexto ||= !!indice?.texto;
      const achados = indice ? achar(indice, pedido) : [];
      let primeiro = false;
      if (achados.length) {
        this.#achados.set(numero, achados);
        if (!this.#atual) {
          primeiro = true;
          const { selecionado } = como;
          const depois = selecionado === undefined || numero !== inicio ? 0 : achados.findIndex((a) => a.ate > selecionado);
          this.#atual = { pagina: numero, i: Math.max(0, depois) };
        }
      }
      const agora = performance.now();
      if (primeiro || (achados.length && agora - avisado >= RITMO)) {
        avisado = agora;
        this.#publica(this.#conta(true));
        if (primeiro && como.selecionado === undefined && !como.esperar) this.#escolhe();
        if (vez !== this.#vez) return;
      }
      if (agora - descanso >= FATIA) {
        await new Promise((r) => setTimeout(r));
        if (vez !== this.#vez) return;
        descanso = performance.now();
      }
    }
    this.#publica({ ...this.#conta(false), semTexto: !this.#temTexto });
  }

  /** A página era imagem, e foi lida: o que se procura agora se procura nela também. A tela não sai de onde está. */
  async #mudou(numero: number) {
    this.#versoes.set(numero, (this.#versoes.get(numero) ?? 0) + 1);
    this.#letras -= this.#guardadas.get(numero)?.texto.length ?? 0;
    this.#guardadas.delete(numero);
    const { pedido } = this.#estado;
    if (!pedido) return;
    const vez = this.#vez;
    const indice = await this.#le(numero);
    if (vez !== this.#vez || !indice) return;
    this.#temTexto ||= !!indice.texto;
    const achados = achar(indice, pedido);
    if (achados.length) this.#achados.set(numero, achados);
    else this.#achados.delete(numero);
    if (this.#atual && !this.#achados.get(this.#atual.pagina)?.[this.#atual.i]) this.#atual = null;
    if (!this.#atual && this.#achados.size) {
      this.#atual = { pagina: [...this.#achados.keys()][0]!, i: 0 };
      this.#esperando = true;
    }
    const { procurando } = this.#estado;
    this.#publica({ ...this.#conta(procurando), semTexto: !procurando && !this.#temTexto });
  }

  /** Vai ao próximo (1) ou ao anterior (-1), dando a volta. */
  andar(passo: 1 | -1) {
    const a = this.#atual;
    if (!a) return;
    if (this.#esperando) return this.#escolhe();
    const paginas = [...this.#achados.keys()].sort((x, y) => x - y);
    let p = paginas.indexOf(a.pagina);
    let i = a.i + passo;
    if (i < 0 || i >= this.#achados.get(a.pagina)!.length) {
      p = (p + passo + paginas.length) % paginas.length;
      i = passo > 0 ? 0 : this.#achados.get(paginas[p]!)!.length - 1;
    }
    this.#atual = { pagina: paginas[p]!, i };
    this.#publica(this.#conta(this.#estado.procurando));
    this.#escolhe();
  }

  /** Para tudo e esquece os achados. O texto lido continua guardado: a aba está aberta. */
  limpar() {
    this.#vez++;
    this.#achados = new Map();
    this.#atual = null;
    this.#porRevelar = null;
    this.#publica(PARADA);
  }

  /** A aba fechou. */
  fechar() {
    this.limpar();
    this.#guardadas.clear();
    this.#letras = 0;
    this.aoEscolher = null;
  }

  async #le(numero: number): Promise<Indice | undefined> {
    const versao = this.#versoes.get(numero);
    try {
      const indice = indexar(arrumar(await this.pdf.texto(numero)));
      if (this.#versoes.get(numero) !== versao) return this.#le(numero);
      // Cheio, não se guarda mais: trocar as primeiras pelas últimas não aproveitaria nenhuma na busca seguinte.
      if (this.#letras + indice.texto.length <= this.limite && !this.#guardadas.has(numero)) {
        this.#guardadas.set(numero, indice);
        this.#letras += indice.texto.length;
      }
      return indice;
    } catch {
      return undefined; // Uma página estragada não tem o que procurar.
    }
  }

  #conta(procurando: boolean): Estado {
    let total = 0;
    let atual = 0;
    for (const [pagina, achados] of this.#achados) {
      total += achados.length;
      if (this.#atual && pagina < this.#atual.pagina) atual += achados.length;
    }
    if (this.#atual) atual += this.#atual.i + 1;
    return { pedido: this.#estado.pedido, total, atual, procurando, semTexto: false };
  }

  #escolhe() {
    const a = this.#atual;
    this.#esperando = false;
    this.#porRevelar = a?.pagina ?? null;
    if (a) this.aoEscolher?.({ pagina: a.pagina, ...this.#achados.get(a.pagina)![a.i]! });
  }

  #publica(estado: Estado) {
    // Sempre um objeto novo: os achados de cada página podem ter mudado sem os números mudarem.
    this.#estado = { ...estado };
    for (const f of [...this.#ouvintes]) f();
  }
}

const buscas = new WeakMap<PdfAberto, Busca>();

/** Uma busca para cada PDF aberto. */
export function buscaDe(pdf: PdfAberto): Busca {
  let busca = buscas.get(pdf);
  if (!busca) buscas.set(pdf, (busca = new Busca(pdf)));
  return busca;
}
