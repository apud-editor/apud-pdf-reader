// A LOJA DE UMA ABA: a de verdade (ponte/loja-no-pdf.ts), mesmo antes de ela chegar e mesmo quando ela não abre. Quem
// está na tela ouve sempre esta. O PDF não espera pelas anotações: se a leitura delas demora, ele abre, e elas entram
// depois; se falha, ele abre assim mesmo. O que a pessoa anotar nesse meio-tempo passa para a de verdade quando ela vem.
import type { Anotacao, EstadoDaGravacao, LojaDeAnotacoes } from "../../contratos/anotacoes.ts";
import { SEM_FORMULARIO } from "../../contratos/formulario.ts";
import { abrirLoja, semLojaAinda, type LojaNoPdf, type OQueFalta } from "../../ponte/loja-no-pdf.ts";
import { ErroDaOficina, type Motivo, type Mudanca } from "../../ponte/oficina.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";

/** Quanto o PDF, já pronto, espera pelas anotações para não aparecer sem elas e piscar. */
const ESPERA = 1500;
const NENHUMA: readonly Anotacao[] = [];

export class LojaDaAba implements LojaDeAnotacoes {
  #provisoria = new LojaNaMemoria();
  #real: LojaNoPdf | null = null;
  /** Por que as anotações não abriram. */
  #semLer: Motivo | null = null;
  #lendo: Promise<void>;
  #ouvintes = new Set<() => void>();
  #parou = false;

  constructor(
    readonly caminho: string,
    readonly senha?: string,
    private readonly abrir = abrirLoja,
  ) {
    this.#provisoria.ouvir(this.#avisa);
    semLojaAinda.add(this.#aoFecharAJanela);
    this.#lendo = this.#ler();
  }

  // ── O contrato ──

  lista = () => this.#dentro().lista();
  estado = (): EstadoDaGravacao => {
    if (this.#real) return this.#real.estado();
    return this.#semLer ? "nao-aceita" : this.lista().length ? "gravando" : "gravado";
  };
  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };
  criar = (a: Anotacao) => this.#dentro().criar(a);
  mudar = (a: Anotacao) => this.#dentro().mudar(a);
  apagar = (id: string) => this.#dentro().apagar(id);
  podeDesfazer = () => this.#dentro().podeDesfazer();
  desfazer = () => this.#dentro().desfazer();
  refazer = () => this.#dentro().refazer();
  juntar = (faz: () => void, chave?: string) => this.#dentro().juntar(faz, chave);
  // Os campos só se conhecem quando a loja de verdade chega. Até lá, a página mostra os da imagem.
  campos = () => this.#dentro().campos();
  preencher = (id: string, valor: readonly string[], chave?: string) => this.#dentro().preencher(id, valor, chave);

  // ── O que só a leitura usa ──

  /** Espera as anotações, mas não muito. */
  async pronta(espera = ESPERA): Promise<void> {
    let relogio: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.#lendo, new Promise<void>((r) => (relogio = setTimeout(r, espera)))]);
    clearTimeout(relogio);
  }

  /** Por que não deu para ler as anotações do arquivo, se não deu. */
  semLer = () => this.#semLer;
  /** Por que as últimas mudanças não estão no arquivo. */
  motivo = (): Motivo | null => this.#semLer ?? this.#real?.motivo() ?? null;
  /** Há algo que a pessoa fez e que não está no arquivo. */
  falta = () => (this.#real ? this.#real.estado() !== "gravado" : this.lista().length > 0);
  /** Do que é feito o que falta. */
  oQueFalta = (): OQueFalta => this.#real?.oQueFalta() ?? { anotou: true, preencheu: false };
  /** O formulário como estava no arquivo ao abrir. */
  formulario = () => this.#real?.formulario ?? SEM_FORMULARIO;
  /** As que estavam no arquivo ao abrir, e o nome que o PDF.js dá a cada uma. */
  lidas = () => this.#real?.lidas ?? NENHUMA;
  noPdfJs = (id: string): string | undefined => this.#real?.noPdfJs[id];
  /** O que identifica o arquivo do disco. Nulo enquanto as anotações não chegaram. */
  marca = () => this.#real?.marca() ?? null;
  /** Quantas páginas a oficina conta no PDF. O PDF.js pode não achar todas num arquivo estragado. */
  paginas = () => this.#real?.paginas ?? 0;
  assinado = () => !!this.#real?.assinado;
  /** O PDF não aceita que se grave nele. */
  recusa = () => this.#real?.recusa ?? null;
  /** Outro programa tirou páginas do PDF, e nada foi gravado na versão nova. */
  perdeuPaginas = () => !!this.#real?.perdeuPaginas();
  /** Outro programa tirou do PDF um campo que a pessoa preencheu, e nada foi gravado na versão nova. */
  perdeuCampos = () => !!this.#real?.perdeuCampos();

  /** O que falta ao arquivo do disco e, para quando ele não serve, ao PDF que está na memória. */
  paraCopiar(): { faltam: Mudanca[]; faltamNaMemoria: Mudanca[] } {
    if (this.#real) return { faltam: this.#real.falta(), faltamNaMemoria: this.#real.faltaAoAbrir() };
    const escritas = this.lista().map((anotacao) => ({ fazer: "por", anotacao }) as const);
    return { faltam: escritas, faltamNaMemoria: escritas };
  }

  /** Tenta ler, se não tinha lido, e gravar o que falta. Devolve se ficou tudo gravado. */
  async tentarDeNovo(): Promise<boolean> {
    if (this.#semLer) this.#lendo = this.#ler();
    await this.#lendo;
    return !!this.#real && this.#real.gravarJa();
  }

  /** Para quem vai ler o PDF do disco (imprimir): grava antes o que falta, e devolve se ficou tudo gravado. */
  gravarJa = async () => !this.falta() || this.tentarDeNovo();

  gravarNaVersaoNova = async () => !!this.#real && this.#real.gravarNaVersaoNova();

  /** Grava o que falta, porque a aba vai fechar. Se não conseguiu, devolve `false`, e nada se perdeu ainda. */
  async fechar(): Promise<boolean> {
    if (!this.falta()) return true;
    await this.#lendo;
    return this.#real ? this.#real.fechar() : !this.falta();
  }

  /** A pessoa quis fechar sem gravar o que falta. */
  largar() {
    this.#parou = true;
    semLojaAinda.delete(this.#aoFecharAJanela);
    this.#real?.largar();
  }

  /** A aba saiu da tela. */
  encerrar() {
    if (this.#parou) return;
    this.#parou = true;
    semLojaAinda.delete(this.#aoFecharAJanela);
    void this.#real?.fechar();
  }

  // ── O miolo ──

  #aoFecharAJanela = () => this.gravarJa();
  #dentro = (): LojaNaMemoria => this.#real ?? this.#provisoria;
  #avisa = () => {
    for (const f of [...this.#ouvintes]) f();
  };

  async #ler() {
    try {
      const loja = await this.abrir(this.caminho, this.senha);
      // A aba fechou antes de as anotações chegarem.
      if (this.#parou) return void loja.fechar();
      const escritas = this.#provisoria.lista();
      this.#real = loja;
      semLojaAinda.delete(this.#aoFecharAJanela);
      this.#semLer = null;
      if (escritas.length) loja.juntar(() => escritas.forEach((a) => loja.criar(a)));
      loja.ouvir(this.#avisa);
    } catch (e) {
      this.#semLer = e instanceof ErroDaOficina ? e.motivo : "outro";
    }
    this.#avisa();
  }
}
