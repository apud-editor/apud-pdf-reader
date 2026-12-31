// UMA VEZ NA FERRAMENTA, do primeiro arquivo ao arquivo pronto. Não sabe nada de tela: por isso trocar de aba, ou sair da
// ferramenta, não para o trabalho, e os testes a usam sem desenhar nada.
//
// As fases: escolher (e ajustar), esperar, pronto e erro. De qualquer uma se volta para escolher sem perder as opções.
import { criarLoja, type Loja } from "../../pecas/loja.ts";
import { eDoTipo, NAO_ENTRAM, type TipoDeArquivo } from "../../ponte/escolher.ts";
import type { ArquivoEscolhido } from "../../ponte/index.ts";
import { comFinal, finalDe, pastaDe, semFinal, type ParaSalvar, type Salvador, type Salvo } from "../../ponte/salvar.ts";
import type { MotorDeTela, Pagina, Quadro } from "../../contratos/pdf.ts";
import { eEscaneado } from "../../leitura/abrir.ts";
import { quadroNaTela, tamanhoNaTela } from "../../leitura/medidas.ts";
import { idiomaDoPdf } from "../../reconhecer/idiomas.ts";
import type { NomeDoSelo } from "../desenhos.tsx";
import { acharImagens } from "./imagens.ts";
import { Inteiros, type ParaInteirar } from "./inteiro.ts";
import { escolhaResolve, fraseDe, mudarResolve, problemaDe } from "./motivos.ts";
import { escreverPaginas, lerPaginas, todasAsPaginas } from "./paginas.ts";
import { abrirCom, Prateleira, type Aberto } from "./prateleira.ts";
import { Entrega } from "./entrega.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import type { ArquivoDaLista, Conferir, Feito, Molde, Preparo, Qual, Trabalho } from "./tipos.ts";

export type Fase = "escolher" | "esperar" | "pronto" | "erro";

export interface Estado<O> {
  fase: Fase;
  arquivos: readonly ArquivoDaLista[];
  opcoes: O;
  quais: "todas" | "algumas";
  /** Como a pessoa escreveu: "1-3, 7". */
  escritas: string;
  abrirNoFim: boolean;
  /** Os nomes que os arquivos vão ter, já com o número se um igual existe. `null` até se saber. */
  destino: Destino | null;
  /** `contando`: a ferramenta já disse em que página está. */
  andamento: { prontas: number; total: number; contando: boolean };
  feito: ArquivoPronto | null;
  falha: { frase: string; mudarResolve: boolean; escolhaResolve?: true | "outro-arquivo" } | null;
  /** O arquivo pronto não se abriu sozinho no fim, e a pessoa ainda não ficou sabendo. */
  naoAbriu: { erro: unknown } | null;
}

export interface ArquivoPronto {
  /** Vazia quando não foi preciso fazer arquivo nenhum. */
  salvos: readonly Salvo[];
  conferir: readonly Conferir[];
  /** O nome ou, quando são vários, "2 arquivos do Word". Com `titulo` ou `semArquivo`, a frase. */
  resumo: string;
  legenda: string;
  /** Com `titulo`: o nome do arquivo, embaixo da frase. */
  nome?: string;
  /** No lugar do selo do molde. */
  selo?: NomeDoSelo;
  varias?: boolean;
  /** A primeira página de cada um. Vazia quando nenhuma se desenhou. */
  capas: readonly HTMLCanvasElement[];
  /** As capas abrem como um leque. */
  leque: boolean;
  /** Não há arquivo: é isto que mostra o que se achou. */
  mostrarAqui?: () => void;
}

export interface Destino {
  nomes: readonly string[];
  resumo?: string;
  titulo?: string;
  pasta: string;
  /** "Documentos › Casa" */
  escrita: string;
}

/** O que a sessão usa do programa. Os testes dão as versões de mentira. */
export interface Apoio {
  motor: MotorDeTela;
  ler(tipo: TipoDeArquivo, caminho: string): Promise<ArrayBuffer>;
  salvador: Salvador;
  /** Só para as ferramentas que pedem o PDF `inteiro`. */
  oficina?: ParaInteirar;
  abrirPdf(caminho: string, nome: string): void;
  mostrarNaPasta(caminho: string): Promise<void>;
  /** A senha de um PDF que está aberto numa aba: a pessoa já a escreveu lá. */
  senhaDe?(caminho: string): string | undefined;
  /** Em milésimos: uma espera mais curta que isto é só um susto. */
  menorEspera: number;
}

const NADA = { prontas: 0, total: 0, contando: false };
/** Com mais arquivos prontos do que isto, aparece só a capa do primeiro. */
const CAPAS_LADO_A_LADO = 3;
/** As folhas de um leque dos arquivos novos, como no protótipo de PDF em imagens. */
const NO_LEQUE_DOS_PRONTOS = 3;
/** Um arquivo pronto maior que isto não se abre só para mostrar a capa. */
const GRANDE_DEMAIS = 150 * 2 ** 20;
const LENDO_JUNTOS = 2;
/** A largura em que as capas ficam guardadas, em pontos da tela. */
export const LARGURA_DA_CAPA = 240;

let contador = 0;

export class Sessao<O extends object> {
  readonly loja: Loja<Estado<O>>;
  #prateleira: Prateleira;
  #inteiros: Inteiros | null;
  /** Um arquivo de cada vez, para não abrir todos ao mesmo tempo. */
  #procurando: Promise<void> = Promise.resolve();
  #pararDeProcurar = new Map<string, AbortController>();
  #capas = new Map<string, HTMLCanvasElement>();
  #fila: string[] = [];
  #lendo = 0;
  #parar: AbortController | null = null;
  #nome: string | null = null;
  #pasta: string | null = null;
  #vezDoDestino = 0;
  #perguntando = false;
  /** Com o arquivo da lista não há o que fazer: o próximo entra no lugar dele. */
  #semJeito = false;
  /** Os arquivos de um trabalho que parou no meio, saindo do disco. */
  #desfazendo: Promise<void> | null = null;
  #pararDeOuvir: (() => void) | undefined;
  /** O que já ficou pronto e só não foi gravado: tentar de novo não refaz o trabalho. */
  #paraSalvar: (Feito & { capas: readonly HTMLCanvasElement[] }) | null = null;

  constructor(
    readonly molde: Molde<O>,
    private readonly apoio: Apoio,
  ) {
    const { tipo } = molde.aceita;
    const doDisco = (caminho: string) => apoio.ler(tipo, caminho);
    const inteiros = molde.inteiro && apoio.oficina ? new Inteiros(apoio.motor, doDisco, apoio.oficina) : null;
    this.#inteiros = inteiros;
    this.#prateleira = new Prateleira(inteiros ? (caminho, senha) => inteiros.abrir(caminho, senha) : abrirCom(tipo, apoio.motor, doDisco));
    this.loja = criarLoja<Estado<O>>({
      fase: "escolher",
      arquivos: [],
      opcoes: molde.opcoes,
      quais: "todas",
      escritas: "",
      abrirNoFim: true,
      destino: null,
      andamento: NADA,
      feito: null,
      falha: null,
      naoAbriu: null,
    });
    this.#pararDeOuvir = molde.quandoMudar?.(() => this.#mudar({}));
  }

  get estado() {
    return this.loja.ler();
  }
  #mudar(parte: Partial<Estado<O>>) {
    this.loja.mudar((e) => ({ ...e, ...parte }));
  }

  // ─── a lista ────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Põe os arquivos na lista. Devolve `false` se nenhum serve ou se não é hora. `lugar`: o que a pessoa apontou. */
  receber(escolhidos: readonly ArquivoEscolhido[], lugar?: Qual): boolean {
    const { tipo, varios, ordem, lugares } = this.molde.aceita;
    const servem = escolhidos.filter((a) => eDoTipo(tipo, a.nome));
    if (!servem.length) return false;
    if (this.estado.fase === "esperar") {
      const espera = this.molde.espera?.(this.preparo());
      espera?.receber(servem);
      return !!espera;
    }
    // Depois de pronto, ou de um arquivo que não tem jeito, um novo começa outra vez.
    let lista = this.estado.fase === "pronto" || this.#semJeito ? [] : [...this.estado.arquivos];
    if (lugares) {
      // Dois de uma vez ocupam os dois. Um só vai para o lugar que a pessoa apontou, para o vazio ou, sem nenhum vazio, para o segundo.
      const vazio = ([0, 1] as const).find((l) => !lista.some((a) => a.lugar === l)) ?? 1;
      const vao: readonly Qual[] = servem.length > 1 ? [0, 1] : [lugar ?? vazio];
      lista = [...lista.filter((a) => !vao.includes(a.lugar!)), ...vao.map((l, i) => ({ ...this.#novo(servem[i]!), lugar: l }))].sort((a, b) => a.lugar! - b.lugar!);
      this.#trocarLista(lista, { fase: "escolher", feito: null, falha: null });
      return true;
    }
    for (const { caminho, nome } of servem) {
      const jaEsta = lista.find((a) => a.caminho === caminho);
      // O que tinha dado problema é lido de novo; o que já está bem não entra duas vezes.
      if (jaEsta && !ordem) lista = lista.map((a) => (a === jaEsta && a.estado !== "pronto" ? { ...a, estado: "lendo" as const } : a));
      else lista.push(this.#novo({ caminho, nome }));
    }
    if (!varios) lista = lista.slice(-1);
    this.#trocarLista(lista, { fase: "escolher", feito: null, falha: null });
    return true;
  }

  #novo = ({ caminho, nome }: ArquivoEscolhido): ArquivoDaLista => ({ id: `arquivo-${++contador}`, caminho, nome, estado: "lendo", paginas: 0, escaneado: false, senha: this.apoio.senhaDe?.(caminho) });

  /** Com dois lugares: o do primeiro vai para o segundo, e o do segundo para o primeiro. */
  trocarDeLugar() {
    this.#trocarLista(this.estado.arquivos.map((a) => ({ ...a, lugar: a.lugar === 0 ? (1 as const) : (0 as const) })).reverse());
  }

  tirar(id: string) {
    this.#trocarLista(this.estado.arquivos.filter((a) => a.id !== id));
  }

  /** `para`: a posição nova, a partir de 0. */
  mover(id: string, para: number) {
    const lista = [...this.estado.arquivos];
    const de = lista.findIndex((a) => a.id === id);
    const lugar = Math.max(0, Math.min(lista.length - 1, para));
    if (de < 0 || de === lugar) return;
    lista.splice(lugar, 0, ...lista.splice(de, 1));
    this.#trocarLista(lista);
  }

  /** Se a senha está certa, o arquivo passa a valer. Devolve se ela está. */
  darSenha(id: string, senha: string): Promise<boolean> {
    this.#trocarLista(this.estado.arquivos.map((a) => (a.id === id ? { ...a, senha, estado: "lendo" as const } : a)));
    return new Promise((resposta) => {
      const parar = this.loja.ouvir(() => {
        const a = this.estado.arquivos.find((x) => x.id === id);
        if (a?.estado === "lendo") return;
        parar();
        resposta(a?.estado === "pronto" && a.senha === senha);
      });
    });
  }

  #trocarLista(arquivos: readonly ArquivoDaLista[], junto: Partial<Estado<O>> = {}) {
    if (this.estado.fase === "esperar") return;
    // O nome e as páginas escolhidas eram do primeiro arquivo; a pasta que a pessoa escolheu continua valendo.
    const outro = arquivos[0]?.caminho !== this.estado.arquivos[0]?.caminho;
    if (outro) this.#nome = null;
    this.#paraSalvar = null;
    this.#semJeito = false;
    const opcoes = outro ? { ...this.estado.opcoes, ...this.molde.esquecer } : this.estado.opcoes;
    this.#mudar({ ...junto, arquivos, opcoes, ...((outro || arquivos.length !== 1) && { quais: "todas", escritas: "" }) });
    for (const id of this.#capas.keys()) if (!arquivos.some((a) => a.id === id)) this.#capas.delete(id);
    for (const [id, parar] of this.#pararDeProcurar) if (!arquivos.some((a) => a.id === id)) parar.abort();
    this.#fila = arquivos.filter((a) => a.estado === "lendo" && !this.#lendoAgora.has(a.id)).map((a) => a.id);
    this.#lerOsProximos();
    void this.#prever();
  }

  #lendoAgora = new Set<string>();

  #lerOsProximos() {
    while (this.#lendo < LENDO_JUNTOS && this.#fila.length) {
      const arquivo = this.estado.arquivos.find((a) => a.id === this.#fila[0]);
      this.#fila.shift();
      if (!arquivo) continue;
      this.#lendo++;
      this.#lendoAgora.add(arquivo.id);
      void this.#conhecer(arquivo).then((parte) => {
        this.#lendo--;
        this.#lendoAgora.delete(arquivo.id);
        // A pessoa pode ter tirado o arquivo, ou dado uma senha, enquanto ele era lido.
        const agora = this.estado.arquivos.find((a) => a.id === arquivo.id);
        if (agora && agora.senha !== arquivo.senha) this.#fila.push(agora.id);
        else if (agora) {
          this.#completar(arquivo.id, parte);
          if (parte.estado === "pronto" && this.molde.acharImagens) this.#procurarImagens({ ...agora, ...parte });
        }
        this.#lerOsProximos();
        void this.#prever();
      });
    }
  }

  #completar(id: string, parte: Partial<ArquivoDaLista>) {
    this.#mudar({ arquivos: this.estado.arquivos.map((a) => (a.id === id ? { ...a, ...parte } : a)) });
  }

  #procurarImagens({ id, caminho, senha }: ArquivoDaLista) {
    const parar = new AbortController();
    this.#pararDeProcurar.set(id, parar);
    this.#procurando = this.#procurando.then(async () => {
      try {
        parar.signal.throwIfAborted();
        await this.#prateleira.com(caminho, senha, async (aberto) => {
          this.#completar(id, { idioma: await idiomaDoPdf(aberto, parar.signal) });
          this.#completar(id, { imagens: await acharImagens(aberto, parar.signal) });
        });
      } catch (erro) {
        // Sem saber quais são, a ferramenta trabalha do mesmo jeito.
        if (!parar.signal.aborted) console.error("achar as imagens:", erro);
      } finally {
        this.#pararDeProcurar.delete(id);
      }
    });
  }

  async #conhecer({ id, caminho, nome, senha }: ArquivoDaLista): Promise<Partial<ArquivoDaLista>> {
    // Pelo nome já se sabe: nem se lê. Uma com outro final é reconhecida ao abrir.
    if (this.molde.aceita.tipo === "imagem" && NAO_ENTRAM.some((f) => nome.toLowerCase().endsWith(`.${f}`))) return { estado: "heic" };
    try {
      return await this.#prateleira.com(caminho, senha, async (aberto) => {
        const escaneado = this.molde.aceita.tipo === "pdf" && (await eEscaneado(aberto));
        const capa = await this.desenhar({ caminho, senha }, 1, LARGURA_DA_CAPA).catch(() => null);
        if (capa) this.#capas.set(id, capa);
        const idioma = this.molde.acharImagens ? (await aberto.informacoes?.().catch(() => null))?.idioma : undefined;
        return { estado: "pronto", paginas: aberto.paginas, escaneado, idioma, foto: aberto.foto, word: aberto.word, ...(senha !== undefined && { temSenha: true }) };
      });
    } catch (erro) {
      const estado = problemaDe(erro);
      if (estado === "outro") console.error("abrir na ferramenta:", erro);
      // A de um Word não se pede aqui.
      if (this.molde.aceita.estragado && ["estragado", "nao-serve", "outro"].includes(estado)) return { estado: "pronto", paginas: 0, escaneado: false, ...(senha !== undefined && { temSenha: true }) };
      const temSenha = this.molde.aceita.tipo === "pdf" && (estado === "pede-senha" || estado === "senha-errada");
      return { estado, senha: undefined, ...(temSenha && { temSenha }) };
    }
  }

  // ─── o que se vê ────────────────────────────────────────────────────────────────────────────────────────────────

  capa(id: string): HTMLCanvasElement | null {
    return this.#capas.get(id) ?? null;
  }

  /** O tamanho da página, já girada, em pontos do PDF. */
  async medir(arquivo: Pick<ArquivoDaLista, "caminho" | "senha">, numero: number): Promise<{ largura: number; altura: number }> {
    return tamanhoNaTela(await this.medidas(arquivo, numero), 1);
  }

  /** O tamanho e o giro da página, como o PDF os guarda. */
  medidas({ caminho, senha }: Pick<ArquivoDaLista, "caminho" | "senha">, numero: number): Promise<Pagina> {
    return this.#prateleira.com(caminho, senha, (aberto) => aberto.pagina(numero));
  }

  /** Os bytes do arquivo, como o trabalho os recebe: com `inteiro`, os do PDF remontado, se foi preciso. */
  ler({ caminho, senha }: Pick<ArquivoDaLista, "caminho" | "senha">): Promise<ArrayBuffer> {
    return this.#inteiros ? this.#inteiros.ler(caminho, senha) : this.apoio.ler(this.molde.aceita.tipo, caminho);
  }

  /** Desenha uma página, ou só uma `parte` dela, com `largura` pontos de tela. `null` se `parar` foi chamado. */
  desenhar({ caminho, senha }: Pick<ArquivoDaLista, "caminho" | "senha">, numero: number, largura: number, parar?: AbortSignal, parte?: Quadro): Promise<HTMLCanvasElement | null> {
    return this.#prateleira.com(caminho, senha, async (aberto) => {
      if (parar?.aborted) return null;
      const tela = await desenharPagina(aberto, numero, largura, parar, parte);
      return parar?.aborted ? null : tela;
    });
  }

  // ─── as escolhas ────────────────────────────────────────────────────────────────────────────────────────────────

  mudarOpcoes(parte: Partial<O>) {
    if (this.estado.fase !== "escolher") return;
    this.#mudar({ opcoes: { ...this.estado.opcoes, ...parte } });
    void this.#prever();
  }

  mudarQuais(quais: Estado<O>["quais"]) {
    this.#mudar({ quais });
    void this.#prever();
  }
  escrever(escritas: string) {
    this.#mudar({ escritas });
    void this.#prever();
  }
  /** Um clique na página põe ou tira. O que estava escrito errado dá lugar ao que está marcado. */
  alternarPagina(numero: number) {
    const marcadas = new Set(this.paginasLidas().paginas);
    if (!marcadas.delete(numero)) marcadas.add(numero);
    this.escrever(escreverPaginas(marcadas));
  }
  paginasLidas() {
    return lerPaginas(this.estado.escritas, this.estado.arquivos[0]?.paginas ?? 0);
  }
  mudarAbrirNoFim(abrirNoFim: boolean) {
    this.#mudar({ abrirNoFim });
  }

  /** "Mudar…": o nome e a pasta de um arquivo, ou só a pasta de vários. */
  async mudarDestino() {
    const { destino } = this.estado;
    if (!destino) return;
    const { salvador } = this.apoio;
    if (destino.nomes.length > 1) {
      const pasta = await salvador.escolherPasta(destino.pasta);
      if (pasta) this.#pasta = pasta;
    } else {
      const escolhido = await salvador.escolherNome(destino.pasta, destino.nomes[0]!);
      if (escolhido) {
        this.#pasta = escolhido.pasta;
        this.#nome = semFinal(escolhido.nome);
      }
    }
    await this.#prever();
  }

  preparo(): Preparo<O> {
    const { arquivos, opcoes, quais } = this.estado;
    const bons = arquivos.filter((a) => a.estado === "pronto" || (this.molde.senhaNoPainel && trancado(a)));
    const { paginas, erro } = this.paginasLidas();
    return { arquivos: bons, opcoes, paginas: quais === "todas" ? null : erro ? [] : paginas };
  }

  podeIr(): boolean {
    const p = this.preparo();
    return p.arquivos.length > 0 && !this.estado.arquivos.some((a) => a.estado === "lendo") && p.paginas?.length !== 0 && (this.molde.podeIr?.(p) ?? true);
  }

  #nomes() {
    const saida = this.molde.saida(this.preparo());
    const [primeiro] = saida.nomes;
    const nomes = this.#nome && saida.nomes.length === 1 ? [comFinal(this.#nome, finalDe(primeiro!))] : saida.nomes;
    return { ...saida, nomes, pasta: this.#pasta ?? pastaDe(this.preparo().arquivos[0]!.caminho) };
  }

  async #prever() {
    const vez = ++this.#vezDoDestino;
    if (!this.preparo().arquivos.length) return this.#mudar({ destino: null });
    // Sem nenhuma página escolhida ainda não há nome novo: fica o que estava.
    if (this.preparo().paginas?.length === 0) return;
    const { nomes, pasta, resumo, titulo } = this.#nomes();
    if (!nomes.length) return;
    const { salvador } = this.apoio;
    const [certos, escrita] = await Promise.all([salvador.prever(pasta, nomes).catch(() => nomes), salvador.escreverPasta(pasta)]);
    if (vez === this.#vezDoDestino) this.#mudar({ destino: { nomes: certos, resumo, titulo, pasta, escrita } });
  }

  // ─── o trabalho ─────────────────────────────────────────────────────────────────────────────────────────────────

  async comecar(): Promise<void> {
    if (this.estado.fase === "esperar" || (!this.#paraSalvar && !this.podeIr())) return;
    for (const a of this.molde.senhaNoPainel ? this.estado.arquivos : []) {
      const escrita = this.molde.senhaNoPainel!(this.estado.opcoes);
      const conferida = !a.temSenha || (a.estado === "pronto" && (escrita === undefined || escrita === a.senha));
      if (!conferida && !(await this.darSenha(a.id, escrita ?? ""))) return;
    }
    if (!this.#paraSalvar && this.molde.antes) {
      if (this.#perguntando) return;
      this.#perguntando = true;
      const vai = await this.molde.antes(this.preparo()).finally(() => (this.#perguntando = false));
      if (!vai || this.loja.ler().fase !== "escolher" || !this.podeIr()) return;
    }
    const parar = (this.#parar = new AbortController());
    const { signal } = parar;
    const { arquivos, paginas, opcoes } = this.preparo();
    let { nomes, pasta, resumo } = this.#nomes();
    const { loja } = this;
    const doTrabalho = arquivos.map((a) => ({
      nome: a.nome,
      caminho: a.caminho,
      total: a.paginas,
      senha: a.senha,
      foto: a.foto,
      paginas: paginas ?? todasAsPaginas(a.paginas),
      // A procura pode terminar no meio do trabalho.
      get imagens() {
        return loja.ler().arquivos.find((agora) => agora.id === a.id)?.imagens;
      },
      idioma: a.idioma,
      perdidas: this.#inteiros?.perdidas(a.caminho, a.senha) ?? [],
      ler: () => this.ler(a),
      medidas: (numero: number) => this.medidas(a, numero),
    }));
    const total = doTrabalho.reduce((soma, a) => soma + a.paginas.length, 0);
    this.#mudar({ fase: "esperar", falha: null, feito: null, naoAbriu: null, andamento: { ...NADA, total } });
    const leque = typeof this.molde.leque === "function" ? this.molde.leque(this.preparo()) : this.molde.leque;
    const capasDosProntos = leque === "prontos" ? NO_LEQUE_DOS_PRONTOS : nomes.length > CAPAS_LADO_A_LADO ? 1 : nomes.length;
    const aosPoucos = typeof this.molde.aosPoucos === "function" ? this.molde.aosPoucos(this.preparo()) : this.molde.aosPoucos;
    const entrega = aosPoucos ? new Entrega(this.apoio.salvador, pasta, nomes, signal, capasDosProntos) : null;
    const desfazer = () => (entrega ? (this.#desfazendo = entrega.desfazer()) : undefined);
    signal.addEventListener("abort", desfazer, { once: true });
    const trabalho: Trabalho<O> = {
      entregar: (bytes) => (entrega ? entrega.entregar(bytes) : Promise.reject(new Error("A ferramenta não disse que entrega aos poucos"))),
      arquivos: doTrabalho,
      opcoes,
      parar: signal,
      andar: (agora) => {
        if (signal.aborted) return;
        // Só para a frente.
        const prontas = Math.max(this.estado.andamento.prontas, Math.min(agora, total));
        this.#mudar({ andamento: { prontas, total, contando: true } });
      },
    };
    const menorEspera = new Promise((r) => setTimeout(r, this.apoio.menorEspera));
    try {
      if (this.#desfazendo) await ouParar(this.#desfazendo, signal);
      if (!this.#paraSalvar) {
        const feito = await ouParar(this.molde.trabalho(trabalho), signal);
        if (feito.semArquivo !== undefined) {
          await ouParar(menorEspera, signal);
          const capas = [this.capa(arquivos[0]!.id)].filter((c) => c !== null);
          return this.#mudar({ fase: "pronto", feito: { salvos: [], conferir: feito.conferir ?? [], resumo: feito.semArquivo, legenda: arquivos[0]!.nome, capas, leque: false } });
        }
        const vieram = entrega ? entrega.salvos.length : feito.arquivos.length;
        if (vieram !== nomes.length) throw new Error(`Eram ${nomes.length} arquivos, vieram ${vieram}`);
        const prontos = entrega ? entrega.primeiros : feito.arquivos.slice(0, capasDosProntos);
        this.#paraSalvar = { ...feito, capas: await ouParar(this.#desenharProntos(nomes, prontos, arquivos, leque === true, feito.mostrar), signal) };
      }
      const { mostrarAqui } = this.#paraSalvar;
      if (mostrarAqui) {
        await ouParar(menorEspera, signal);
        this.#paraSalvar = null;
        return this.#mudar({ fase: "pronto", feito: { salvos: [], conferir: [], resumo: "", legenda: "", capas: [], leque: false, mostrarAqui } });
      }
      // Numa espera que é da pessoa, ela pode ter mudado o nome ou a pasta.
      if (this.molde.espera?.(this.preparo())) ({ nomes, pasta, resumo } = this.#nomes());
      const { arquivos: bytes, conferir = [], titulo, selo, varias, legenda, capas, aoAbrir } = this.#paraSalvar;
      const [escrita] = await ouParar(Promise.all([this.apoio.salvador.escreverPasta(pasta), menorEspera]), signal);
      const daFerramenta = legenda?.(escrita);
      // Daqui em diante não se espera mais nada: ou o arquivo existe e a tela diz que está pronto, ou nenhum dos dois.
      let salvos: readonly Salvo[];
      if (entrega) {
        await entrega.concluir();
        signal.throwIfAborted();
        // Sair da ferramenta, depois, também chama `abort`: não pode mais tirar os arquivos da pasta.
        signal.removeEventListener("abort", desfazer);
        salvos = entrega.aceitar();
      } else {
        const lista: ParaSalvar[] = nomes.map((nome, i) => ({ nome, bytes: bytes[i]! }));
        salvos = await this.apoio.salvador.salvar(pasta, lista, signal);
      }
      this.#paraSalvar = null;
      const um = salvos.length === 1;
      const imagens = salvos.every((x) => eDoTipo("imagem", x.nome));
      this.#mudar({
        fase: "pronto",
        opcoes: { ...this.estado.opcoes, ...this.molde.esquecer },
        feito: {
          salvos,
          conferir,
          capas,
          leque: !!leque,
          resumo: titulo ?? (um ? salvos[0]!.nome : (resumo ?? `${salvos.length} arquivos`)),
          nome: titulo && (um ? salvos[0]!.nome : (resumo ?? `${salvos.length} arquivos`)),
          selo,
          varias,
          legenda: daFerramenta ?? `${imagens ? "Salva" : "Salvo"}${um ? "" : "s"} em ${escrita}`,
        },
      });
      aoAbrir?.(salvos[0]!);
      if (aoAbrir || (um && this.molde.abrirAoTerminar && this.estado.abrirNoFim)) void this.abrir().catch((erro: unknown) => this.#mudar({ naoAbriu: { erro } }));
    } catch (erro) {
      // Quem cancelou já voltou para a tela das escolhas.
      if (signal.aborted) return;
      // Do PDF que não abria, só agora se soube que ele tem senha: é no cartão dele que ela se escreve.
      const problema = this.molde.aceita.estragado && erro instanceof ErroDaOficina ? erro.motivo : null;
      if (problema === "pede-senha" || problema === "senha-errada") {
        this.#mudar({ fase: "escolher", andamento: NADA });
        this.#completar(arquivos[0]!.id, { estado: problema, senha: undefined, temSenha: true });
        return void this.#prever();
      }
      // "Isto não é um PDF" é resposta, e não defeito.
      if (escolhaResolve(erro) !== "outro-arquivo") console.error("ferramenta:", erro);
      // O que entrou aos poucos sai antes de a tela dizer que nada foi salvo. "Tentar de novo" refaz.
      if (entrega) {
        this.#paraSalvar = null;
        await desfazer();
      }
      const escrita = await this.apoio.salvador.escreverPasta(pasta).catch(() => pasta);
      if (signal.aborted) return;
      this.#semJeito = escolhaResolve(erro) === "outro-arquivo";
      this.#mudar({ fase: "erro", falha: { frase: fraseDe(erro, escrita), mudarResolve: mudarResolve(erro), escolhaResolve: escolhaResolve(erro) } });
    }
  }

  /** A capa de cada arquivo novo (ou a página que mudou), como ele ficou. O que não se desenha (um Word) fica com a capa do original. */
  async #desenharProntos(nomes: readonly string[], prontos: Feito["arquivos"], originais: readonly ArquivoDaLista[], dosOriginais: boolean, mostrar = 1) {
    const doOriginal = (i: number) => this.capa((originais[i] ?? originais[0]!).id);
    let capas: (HTMLCanvasElement | null)[];
    if (dosOriginais) capas = originais.map((_, i) => doOriginal(i));
    else
      capas = await Promise.all(
        prontos.map(async (bytes, i) => {
          const tipo = /\.pdf$/i.test(nomes[i]!) ? "pdf" : eDoTipo("imagem", nomes[i]!) ? "imagem" : null;
          const blob = bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>]);
          if (!tipo || blob.size > GRANDE_DEMAIS) return doOriginal(i);
          // Sem capa não se perde nada: um PDF que acabou de ganhar senha, por exemplo, não se abre.
          const prateleira = new Prateleira(abrirCom(tipo, this.apoio.motor, () => blob.arrayBuffer()));
          return prateleira
            .com("", undefined, (aberto) => desenharPagina(aberto, mostrar, LARGURA_DA_CAPA))
            .catch(() => doOriginal(i))
            .finally(() => prateleira.fechar());
        }),
      );
    return capas.filter((c) => c !== null);
  }

  /** Abre o primeiro arquivo novo (ou o original, se não saiu nenhum): um PDF numa aba daqui, o resto no programa dele. Rejeita se ele não está mais lá. */
  async abrir() {
    const { feito, arquivos } = this.estado;
    const salvo = feito?.salvos[0] ?? (feito ? arquivos[0] : undefined);
    if (!salvo) return;
    if (/\.pdf$/i.test(salvo.nome)) this.apoio.abrirPdf(salvo.caminho, salvo.nome);
    else await this.apoio.salvador.abrir(salvo.caminho);
  }

  /** Outra vez, com o arquivo que acabou de sair. */
  seguir(opcoes: Partial<O>) {
    const [salvo] = this.estado.feito?.salvos ?? [];
    if (salvo && this.receber([salvo])) this.mudarOpcoes(opcoes);
  }

  /** O que se achou já está à vista: a tela volta às escolhas, com tudo como estava. */
  jaMostrou() {
    if (this.estado.feito?.mostrarAqui) this.#mudar({ fase: "escolher", feito: null, andamento: NADA });
  }

  /** A tela já contou à pessoa que o arquivo não se abriu. */
  jaSabe() {
    if (this.estado.naoAbriu) this.#mudar({ naoAbriu: null });
  }

  async mostrarNaPasta() {
    const [salvo] = this.estado.feito?.salvos ?? [];
    if (salvo) await this.apoio.mostrarNaPasta(salvo.caminho);
  }

  cancelar() {
    if (this.estado.fase !== "esperar") return;
    this.#parar?.abort();
    this.#paraSalvar = null;
    this.#mudar({ fase: "escolher", andamento: NADA });
    void this.#prever();
  }

  /** Volta do erro para as escolhas, com tudo como estava. */
  voltar() {
    if (this.estado.fase !== "erro") return;
    this.#paraSalvar = null;
    this.#mudar({ fase: "escolher", falha: null });
    void this.#prever();
  }

  /** Ninguém volta mais para cá. */
  fechar() {
    this.#parar?.abort();
    this.#pararDeOuvir?.();
    for (const parar of this.#pararDeProcurar.values()) parar.abort();
    this.#fila = [];
    this.#capas.clear();
    this.#prateleira.fechar();
  }
}

/** O papel aparece com outras folhas embaixo. */
export const temVarias = (a: ArquivoDaLista) => a.paginas > 1 || !!a.word?.temMais;

/** Tem senha, e ainda não se deu a certa. */
export const trancado = (a: ArquivoDaLista) => !!a.temSenha && a.estado !== "pronto";

/** Mais nítido que duas vezes não se percebe numa página pequena, e pesa. */
const nitidez = () => Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));

/** Desenha a página numa tela nova, com `largura` pontos de tela. */
export async function desenharPagina(aberto: Aberto, numero: number, largura: number, parar?: AbortSignal, parte?: Quadro) {
  const tela = document.createElement("canvas");
  const pagina = await aberto.pagina(numero);
  const inteira = parte ? quadroNaTela(pagina, 1, parte).width : tamanhoNaTela(pagina, 1).largura;
  await aberto.desenhar(numero, tela, (largura / inteira) * nitidez(), parar, parte);
  return tela;
}

/** Se a ferramenta não ouve o `parar`, a pessoa não fica esperando por ela: o que vier depois se perde. */
function ouParar<T>(trabalho: Promise<T>, parar: AbortSignal): Promise<T> {
  return new Promise((certo, errado) => {
    parar.addEventListener("abort", () => errado(parar.reason as Error), { once: true });
    trabalho.then(certo, errado);
  });
}
