// A LOJA DE UMA ABA: a de verdade (ponte/loja-no-pdf.ts), mesmo antes de ela chegar e mesmo quando ela não abre. Quem
// está na tela ouve sempre esta. O PDF não espera pelas anotações: se a leitura delas demora, ele abre, e elas entram
// depois; se falha, ele abre assim mesmo. O que a pessoa anotar nesse meio-tempo passa para a de verdade quando ela vem.
import type { Anotacao, EstadoDaGravacao, LojaDeAnotacoes } from "../../contratos/anotacoes.ts";
import { perguntaAntesDeSalvar } from "../../configuracoes/escolhas.ts";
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
  /** A pessoa quis fechar sem salvar: o que ela escreveu antes de as anotações chegarem não vai a lugar nenhum. */
  #largou = false;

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
    if (this.#semLer) return "nao-aceita";
    return !this.lista().length ? "gravado" : perguntaAntesDeSalvar() ? "por-salvar" : "gravando";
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
  /** Há algo que o PDF aceita e ainda não tem. */
  temOQueSalvar = () => this.#real?.temOQueSalvar() ?? this.lista().length > 0;
  /** Só falta a pessoa mandar: é sobre isto que se pergunta ao fechar. */
  porSalvar = () => this.#real?.porSalvar() ?? (this.estado() === "por-salvar" && !this.#largou);
  /** A pessoa escolheu não salvar o que falta. */
  descartou = () => !!this.#real?.descartou();
  /** Voltou algo de um rascunho, depois de uma queda. */
  recuperou = () => !!this.#real?.recuperou();
  descartarRecuperadas = () => this.#real?.descartarRecuperadas();
  /** O que voltou e não cabe mais neste PDF. */
  sobra = () => this.#real?.sobra() ?? null;
  descartarSobra = () => this.#real?.descartarSobra();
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
    // O que voltou de uma queda e não coube no PDF vai na cópia, no que ela tiver de lugar.
    const sobra = this.sobra()?.mudancas ?? [];
    if (this.#real) return { faltam: [...sobra, ...this.#real.falta()], faltamNaMemoria: [...sobra, ...this.#real.faltaAoAbrir()] };
    const escritas = this.lista().map((anotacao) => ({ fazer: "por", anotacao }) as const);
    return { faltam: escritas, faltamNaMemoria: escritas };
  }

  /** A pessoa mandou salvar. Devolve se ficou tudo gravado. */
  salvar = async () => (await this.tentarDeNovo()) || (!!this.#real && this.motivo() === null && this.#real.gravarJa());

  /** Espera as anotações chegarem e a gravação que já se mandou fazer. Não manda nenhuma. Devolve se não falta nada. */
  assentar = async () => {
    await this.#lendo;
    await this.#real?.emOrdem();
    return !this.falta();
  };

  /** Tenta ler, se não tinha lido, e gravar o que falta. Devolve se ficou tudo gravado. */
  async tentarDeNovo(): Promise<boolean> {
    if (this.#semLer) this.#lendo = this.#ler();
    await this.#lendo;
    return !!this.#real && this.#real.gravarJa();
  }

  /** Só para quem salva sempre: grava agora o que falta, e devolve se ficou tudo gravado. */
  gravarJa = async () => !this.falta() || this.tentarDeNovo();

  gravarNaVersaoNova = async () => !!this.#real && this.#real.gravarNaVersaoNova();

  /** Grava o que falta, porque a aba vai fechar. Se não conseguiu, devolve `false`, e nada se perdeu ainda. */
  async fechar(): Promise<boolean> {
    if (!this.falta()) return true;
    await this.#lendo;
    return this.#real ? this.#real.fechar() : !this.falta();
  }

  /** "Não salvar": o que falta não volta na próxima vez. */
  descartar = async () => this.#real?.descartar();
  /** O programa ia fechar, e não fechou: o que falta continua por salvar. */
  retomar = async () => this.#real?.retomar();
  /** Outra loja ia tomar o lugar desta, e não serviu. */
  reassumir = () => this.#real?.reassumir();

  /** A pessoa quis fechar sem gravar o que falta. */
  largar() {
    this.#parou = true;
    this.#largou = true;
    semLojaAinda.delete(this.#aoFecharAJanela);
    this.#real?.largar();
  }

  /** A aba saiu da tela. O que falta se grava ou, se a pessoa quer que se pergunte, fica no rascunho. */
  encerrar() {
    if (this.#parou) return;
    this.#parou = true;
    semLojaAinda.delete(this.#aoFecharAJanela);
    void this.#real?.encerrar();
  }

  // ── O miolo ──

  /** Em "perguntar", basta que as anotações cheguem: aí o que ela escreveu tem onde ficar, e se pergunta sobre ele. */
  #aoFecharAJanela = async () => {
    if (!perguntaAntesDeSalvar()) return this.gravarJa();
    if (this.falta()) await this.#lendo;
    return !this.falta() || !!this.#real;
  };
  #dentro = (): LojaNaMemoria => this.#real ?? this.#provisoria;
  #avisa = () => {
    for (const f of [...this.#ouvintes]) f();
  };

  async #ler() {
    try {
      const loja = await this.abrir(this.caminho, this.senha);
      const escritas = this.#provisoria.lista();
      const passar = () => escritas.length && loja.juntar(() => escritas.forEach((a) => loja.criar(a)));
      // A aba fechou antes de as anotações chegarem.
      if (this.#parou) {
        if (!this.#largou) passar();
        return void loja.encerrar();
      }
      this.#real = loja;
      semLojaAinda.delete(this.#aoFecharAJanela);
      this.#semLer = null;
      passar();
      loja.ouvir(this.#avisa);
    } catch (e) {
      this.#semLer = e instanceof ErroDaOficina ? e.motivo : "outro";
    }
    this.#avisa();
  }
}
