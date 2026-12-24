// A LOJA DE VERDADE: as anotações de um PDF aberto, gravadas dentro dele.
//
// Uso (parte 3a): `const loja = await abrirLoja(caminho, senha)` ao abrir a aba, e `await loja.fechar()` ao fechá-la.
// A loja compara o que a pessoa vê com o que está no arquivo e grava a diferença: mudanças rápidas viram uma gravação
// só, e desfazer antes de gravar não grava nada.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import type { Anotacao, EstadoDaGravacao } from "../contratos/anotacoes.ts";
import { ponte } from "./index.ts";
import { ErroDaOficina, oficina as aDoPrograma, type Motivo, type Mudanca, type Oficina, type PdfLido } from "./oficina.ts";

/** Grava quando a pessoa para por este tempo. Num arquivo lento de gravar, espera mais. */
const PAUSA = 700;
/** Quem não para de escrever também tem o que escreveu gravado, no máximo a cada tanto. */
const MAIOR_ESPERA = 5000;

/** Insistir não adianta: é o PDF, ou a pasta dele, que não aceita. */
const NAO_ACEITA: readonly Motivo[] = ["pede-senha", "senha-errada", "estragado", "estrutura", "assinado", "protegido", "grande-demais", "so-leitura"];
/** Aceita, mas tentar de novo, sozinho, daria no mesmo. */
const NAO_PASSA_SOZINHO: readonly Motivo[] = [...NAO_ACEITA, "mudou-no-disco", "pedido-errado"];

export class LojaNoPdf extends LojaNaMemoria {
  /** Por que este PDF não aceita anotações, se não aceita. Já se sabe ao abrir. */
  readonly recusa: Motivo | null;
  /** Do id de cada anotação que já estava no arquivo ao abrir para o nome que o PDF.js dá a ela. */
  readonly noPdfJs: Readonly<Record<string, string>>;
  /** As anotações como estavam no arquivo ao abrir: são as que a imagem das páginas traz. */
  readonly lidas: readonly Anotacao[];
  /** Quantas páginas o PDF tem, na conta da oficina. */
  readonly paginas: number;
  readonly assinado: boolean;

  readonly #oficina: Oficina;
  readonly #caminho: string;
  readonly #senha: string;
  #marca: string;
  /** O que está no arquivo. */
  #noArquivo: Map<string, Anotacao>;
  #vista: readonly Anotacao[];
  #motivo: Motivo | null = null;
  #perdeuPaginas = false;

  #relogio: ReturnType<typeof setTimeout> | undefined;
  /** Desde quando há algo por gravar. */
  #desde: number | null = null;
  #ultimaDurou = 0;
  #falhas = 0;
  #gravando = false;
  #fila: Promise<unknown> = Promise.resolve();

  constructor(oficina: Oficina, caminho: string, senha: string, lido: PdfLido) {
    super(lido.anotacoes);
    this.#oficina = oficina;
    this.#caminho = caminho;
    this.#senha = senha;
    this.#marca = lido.marca;
    this.recusa = lido.recusa;
    this.noPdfJs = lido.noPdfJs;
    this.lidas = lido.anotacoes;
    this.paginas = lido.paginas;
    this.assinado = !!lido.assinado;
    this.#vista = lido.anotacoes;
    this.#noArquivo = new Map(lido.anotacoes.map((a) => [a.id, a]));
    this.ouvir(() => this.#mudou());
  }

  /** Por que as últimas mudanças não estão no arquivo; nulo quando estão, ou quando ainda não se tentou. */
  motivo = () => (this.estado() === "nao-aceita" ? (this.recusa ?? this.#motivo) : this.#motivo);

  /** O que identifica o arquivo do disco, como ele ficou na última gravação. */
  marca = () => this.#marca;

  /** Outro programa tirou páginas do PDF: as anotações cairiam na página errada, ou em nenhuma. */
  perdeuPaginas = () => this.#perdeuPaginas;

  /** O que falta ao arquivo do disco para ele ser o que a pessoa vê. */
  falta = () => this.#falta();
  /** O mesmo, para o PDF como ele era ao abrir, que é o que o leitor tem na memória. */
  faltaAoAbrir = () => diferenca(this.lidas, this.lista());

  override mudar(a: Anotacao) {
    if (this.lista().some((x) => x.id === a.id && x.deFora)) throw new Error("Uma anotação de outro programa se apaga, mas não se muda");
    super.mudar(a);
  }

  /** Grava o que falta, sem esperar a pausa. Devolve se ficou tudo gravado. É também o "Tentar de novo". */
  gravarJa(): Promise<boolean> {
    clearTimeout(this.#relogio);
    // Uma gravação de cada vez, na ordem.
    const vez = this.#fila.then(() => this.#gravar());
    this.#fila = vez;
    return vez;
  }

  /**
   * Para quando outro programa mudou o arquivo: lê de novo e põe, em cima do que está lá agora, só o que falta gravar.
   * O que o outro programa fez fica. Devolve se gravou; aí as páginas na tela são as antigas, e quem chama abre o PDF de
   * novo. Se a versão nova tem menos páginas, não grava nada (`perdeuPaginas`): não há como saber quais saíram.
   */
  gravarNaVersaoNova(): Promise<boolean> {
    const vez = this.#fila.then(async () => {
      let lido: PdfLido;
      try {
        lido = await this.#oficina.ler(this.#caminho, this.#senha);
      } catch {
        return false;
      }
      const faltam = this.#falta();
      this.#perdeuPaginas = lido.paginas < this.paginas && faltam.some((m) => m.fazer === "por");
      if (this.#perdeuPaginas) return false;
      const lista = new Map(lido.anotacoes.map((a) => [a.id, a]));
      this.#noArquivo = new Map(lista);
      this.#marca = lido.marca;
      for (const m of faltam) {
        if (m.fazer === "por") lista.set(m.anotacao.id, m.anotacao);
        else lista.delete(m.id);
      }
      this.recomecar([...lista.values()]);
      return this.#gravar();
    });
    this.#fila = vez;
    return vez;
  }

  /** Grava o que falta e para. Se não conseguiu, devolve `false` e a loja continua valendo, com o que não foi gravado. */
  async fechar(): Promise<boolean> {
    // Pode ter mudado algo enquanto gravava.
    const tudo = (await this.gravarJa()) || (this.#motivo === null && (await this.gravarJa()));
    if (tudo) this.largar();
    return tudo;
  }

  /** Fecha sem gravar o que falta: a pessoa sabe e quis assim. */
  largar() {
    clearTimeout(this.#relogio);
    if (abertas.get(chave(this.#caminho)) === this) abertas.delete(chave(this.#caminho));
  }

  #falta = (): Mudanca[] => diferenca([...this.#noArquivo.values()], this.lista());

  #mudou() {
    if (this.#vista === this.lista()) return;
    this.#vista = this.lista();
    // O que ela fez agora não estava no aviso de antes: fechar a janela avisa outra vez.
    jaTentou = false;
    this.#acertarEstado();
    if (this.recusa || this.estado() === "gravado") return void clearTimeout(this.#relogio);
    this.#desde ??= Date.now();
    const pausa = Math.min(Math.max(PAUSA, 2 * this.#ultimaDurou), MAIOR_ESPERA);
    this.#marcar(Math.max(0, Math.min(pausa, this.#desde + MAIOR_ESPERA - Date.now())));
  }

  #marcar(daqui: number) {
    clearTimeout(this.#relogio);
    this.#relogio = setTimeout(() => void this.gravarJa(), daqui);
  }

  #acertarEstado() {
    let estado: EstadoDaGravacao = "gravado";
    if (this.#falta().length === 0 && !this.#gravando) {
      this.#motivo = null;
      this.#desde = null;
    } else if (this.recusa || (this.#motivo && NAO_ACEITA.includes(this.#motivo))) estado = "nao-aceita";
    // Depois de uma falha, só volta a "gravado": trocar de estado a cada nova tentativa piscaria o aviso.
    else estado = this.#motivo ? "erro" : "gravando";
    if (estado !== this.estado()) this.mudaEstado(estado);
  }

  async #gravar(): Promise<boolean> {
    const mudancas = this.#falta();
    if (mudancas.length > 0 && !this.recusa) {
      const inicio = Date.now();
      this.#desde = null;
      this.#gravando = true;
      try {
        await this.#mandar(mudancas);
        this.#motivo = null;
        this.#falhas = 0;
        this.#ultimaDurou = Date.now() - inicio;
      } catch (e) {
        this.#motivo = e instanceof ErroDaOficina ? e.motivo : "outro";
        // 2 s, 4 s, 8 s… até um minuto. Uma mudança nova da pessoa também tenta outra vez.
        if (!NAO_PASSA_SOZINHO.includes(this.#motivo)) this.#marcar(Math.min(2000 * 2 ** this.#falhas++, 60_000));
      }
      this.#gravando = false;
      // A pessoa mudou (ou desfez) algo enquanto se gravava.
      if (this.#falta().length > 0 && !this.#motivo) this.#marcar(PAUSA);
    }
    this.#acertarEstado();
    return this.#falta().length === 0;
  }

  async #mandar(mudancas: Mudanca[]): Promise<void> {
    try {
      this.#marca = await this.#oficina.gravar(this.#caminho, this.#senha, this.#marca, mudancas);
    } catch (e) {
      // Uma anotação com defeito não pode impedir as outras: vão uma a uma, e só ela fica de fora.
      if (!(e instanceof ErroDaOficina && e.motivo === "pedido-errado" && mudancas.length > 1)) throw e;
      let falha: unknown;
      for (const m of mudancas) await this.#mandar([m]).catch((e) => (falha = e));
      if (falha) throw falha;
      return;
    }
    for (const m of mudancas) {
      if (m.fazer === "por") this.#noArquivo.set(m.anotacao.id, m.anotacao);
      else this.#noArquivo.delete(m.id);
    }
  }
}

/** As mudanças que levam de uma lista à outra. */
function diferenca(de: readonly Anotacao[], para: readonly Anotacao[]): Mudanca[] {
  const antes = new Map(de.map((a) => [a.id, a]));
  const depois = new Set(para.map((a) => a.id));
  return [
    ...de.filter((a) => !depois.has(a.id)).map(({ id }) => ({ fazer: "apagar", id }) as const),
    ...para.filter((a) => antes.get(a.id) !== a).map((anotacao) => ({ fazer: "por", anotacao }) as const),
  ];
}

/** No Windows, maiúscula e minúscula são o mesmo arquivo, e as duas barras também. */
const chave = (caminho: string) => caminho.replaceAll("/", "\\").toLocaleLowerCase();
const abertas = new Map<string, LojaNoPdf>();

/** Lê as anotações do PDF e devolve a loja dele. Rejeita com ErroDaOficina. `ler`: quando o PDF não é o do disco. */
export async function abrirLoja(caminho: string, senha = "", oficina = aDoPrograma, ler = () => oficina.ler(caminho, senha)): Promise<LojaNoPdf> {
  // Fechou e abriu de novo: espera o que faltava gravar. Se não deu, a mesma loja volta, com o que não foi gravado.
  vigiarAJanela();
  const anterior = abertas.get(chave(caminho));
  if (anterior && !(await anterior.fechar())) return anterior;
  const loja = new LojaNoPdf(oficina, caminho, senha, await ler());
  abertas.set(chave(caminho), loja);
  return loja;
}

/**
 * Para quem vai ler o PDF do disco (as ferramentas): grava antes o que falta nele. Devolve `false` se algo ficou de fora.
 * Um PDF que não está aberto não tem o que gravar.
 */
export const gravarOQueFalta = (caminho: string): Promise<boolean> => abertas.get(chave(caminho))?.gravarJa() ?? Promise.resolve(true);

/** O disco pode estar preso (uma rede que caiu, por exemplo), e a janela não espera para sempre. */
const ESPERA_AO_FECHAR = 10_000;
let jaTentou = false;

/** Avisa quando a janela não fechou porque algo não foi gravado. */
export const aJanelaFicou = new Set<() => void>();
/** Quem tem algo escrito e ainda não tem loja: tenta gravar, e devolve se conseguiu. */
export const semLojaAinda = new Set<() => Promise<boolean>>();

/** Grava o que falta em todos os PDFs. Se algum não gravar, a janela não fecha; se a pessoa insistir, fecha. */
export async function podeFecharAJanela(): Promise<boolean> {
  const demorou = new Promise<boolean>((sim) => setTimeout(() => sim(false), ESPERA_AO_FECHAR));
  const gravou = Promise.all([...[...abertas.values()].map((l) => l.gravarJa()), ...[...semLojaAinda].map((tenta) => tenta())]).then((r) => r.every(Boolean));
  const pode = (await Promise.race([gravou, demorou])) || jaTentou;
  jaTentou = !pode;
  if (!pode) for (const avisa of [...aJanelaFicou]) avisa();
  return pode;
}

let vigiando = false;
function vigiarAJanela() {
  if (vigiando || !ponte.noPrograma) return;
  vigiando = true;
  void getCurrentWindow().onCloseRequested(async (e) => {
    if (!(await podeFecharAJanela())) e.preventDefault();
  });
}
