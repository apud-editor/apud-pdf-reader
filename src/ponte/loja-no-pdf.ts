// A LOJA DE VERDADE: as anotações de um PDF aberto e o que a pessoa pôs nos campos dele, gravados dentro dele. É uma fila
// só para os dois: cada gravação confere a marca da anterior, e duas filas se atropelariam.
//
// Uso (parte 3a): `const loja = await abrirLoja(caminho, senha)` ao abrir a aba, e `await loja.fechar()` ao fechá-la.
// A loja compara o que a pessoa vê com o que está no arquivo e grava a diferença: mudanças rápidas viram uma gravação
// só, e desfazer antes de gravar não grava nada.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import type { Anotacao, EstadoDaGravacao } from "../contratos/anotacoes.ts";
import { mesmoValor, SEM_FORMULARIO, type Campo, type Formulario } from "../contratos/formulario.ts";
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

/** Do que é feito o que falta gravar, para o aviso dizer com as palavras certas. */
export interface OQueFalta {
  anotou: boolean;
  preencheu: boolean;
  /** Quem fez o PDF deixa preencher os campos dele, e nada mais. */
  soSePreenche?: boolean;
}

export class LojaNoPdf extends LojaNaMemoria {
  /** Por que este PDF não aceita anotações, se não aceita. Já se sabe ao abrir. */
  readonly recusa: Motivo | null;
  /** O mesmo, para os campos do formulário: há quem deixe preencher e não deixe anotar. */
  readonly recusaDosCampos: Motivo | null;
  /** O formulário como estava ao abrir. */
  readonly formulario: Formulario;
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
  #camposNoArquivo: Map<string, readonly string[]>;
  #vista: readonly [readonly Anotacao[], readonly Campo[]];
  #motivo: Motivo | null = null;
  #perdeuPaginas = false;
  #perdeuCampos = false;

  #relogio: ReturnType<typeof setTimeout> | undefined;
  /** Desde quando há algo por gravar. */
  #desde: number | null = null;
  #ultimaDurou = 0;
  #falhas = 0;
  #gravando = false;
  #fila: Promise<unknown> = Promise.resolve();

  constructor(oficina: Oficina, caminho: string, senha: string, lido: PdfLido) {
    super(lido.anotacoes, lido.formulario?.campos);
    this.#oficina = oficina;
    this.#caminho = caminho;
    this.#senha = senha;
    this.#marca = lido.marca;
    this.recusa = lido.recusa;
    this.formulario = lido.formulario ?? SEM_FORMULARIO;
    this.recusaDosCampos = lido.formulario?.recusa ?? null;
    this.noPdfJs = lido.noPdfJs;
    this.lidas = lido.anotacoes;
    this.paginas = lido.paginas;
    this.assinado = !!lido.assinado;
    this.#vista = [this.lista(), this.campos()];
    this.#noArquivo = new Map(lido.anotacoes.map((a) => [a.id, a]));
    this.#camposNoArquivo = valores(this.campos());
    this.ouvir(() => this.#mudou());
  }

  /** Por que as últimas mudanças não estão no arquivo; nulo quando estão, ou quando ainda não se tentou. */
  motivo = () => (this.estado() === "nao-aceita" ? (this.#recusaDoQueFalta() ?? this.#motivo) : this.#motivo);

  /** O que identifica o arquivo do disco, como ele ficou na última gravação. */
  marca = () => this.#marca;

  /** Outro programa tirou páginas do PDF: as anotações cairiam na página errada, ou em nenhuma. */
  perdeuPaginas = () => this.#perdeuPaginas;
  /** Outro programa tirou do PDF um campo que a pessoa preencheu. */
  perdeuCampos = () => this.#perdeuCampos;

  /** O que falta ao arquivo do disco para ele ser o que a pessoa vê. */
  falta = () => this.#falta();
  /** O mesmo, para o PDF como ele era ao abrir, que é o que o leitor tem na memória. */
  faltaAoAbrir = (): Mudanca[] => [...diferenca(this.lidas, this.lista()), ...diferencaDosCampos(valores(this.formulario.campos), this.campos())];

  oQueFalta(): OQueFalta {
    const falta = this.#falta();
    // O que o PDF recusa fica; o que ele aceita ainda vai ser gravado, e não é disso que o aviso fala.
    const recusadas = falta.filter((m) => this.#recusaDe(m));
    const estas = recusadas.length && !this.#motivo ? recusadas : falta;
    return {
      anotou: estas.some((m) => m.fazer !== "preencher"),
      preencheu: estas.some((m) => m.fazer === "preencher"),
      soSePreenche: !!this.recusa && !this.recusaDosCampos && this.formulario.campos.length > 0,
    };
  }

  override mudar(a: Anotacao) {
    const antes = this.lista().find((x) => x.id === a.id);
    if (antes?.deFora && !soMudouDeConversa(antes, a)) throw new Error("Uma anotação de outro programa se apaga, mas não se muda");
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
   * novo. Se a versão nova tem menos páginas, não grava nada (`perdeuPaginas`): não há como saber quais saíram. Também não
   * grava nada se ela não tem mais um dos campos preenchidos (`perdeuCampos`).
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
      const campos = new Map((lido.formulario?.campos ?? []).map((c) => [c.id, c]));
      this.#perdeuCampos = faltam.some((m) => m.fazer === "preencher" && (campos.get(m.campo)?.soLeitura ?? true));
      if (this.#perdeuPaginas || this.#perdeuCampos) return false;
      const lista = new Map(lido.anotacoes.map((a) => [a.id, a]));
      this.#noArquivo = new Map(lista);
      this.#camposNoArquivo = valores([...campos.values()]);
      this.#marca = lido.marca;
      for (const m of faltam) {
        if (m.fazer === "por") lista.set(m.anotacao.id, m.anotacao);
        else if (m.fazer === "apagar") lista.delete(m.id);
        else campos.set(m.campo, { ...campos.get(m.campo)!, valor: m.valor });
      }
      this.recomecar(comQuemResponder([...lista.values()]), [...campos.values()]);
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

  #falta = (): Mudanca[] => [...diferenca([...this.#noArquivo.values()], this.lista()), ...diferencaDosCampos(this.#camposNoArquivo, this.campos())];
  #recusaDe = (m: Mudanca) => (m.fazer === "preencher" ? this.recusaDosCampos : this.recusa);
  #recusaDoQueFalta = (): Motivo | null => this.#falta().map(this.#recusaDe).find(Boolean) ?? null;
  /** O que falta e o PDF aceita. */
  #aGravar = (): Mudanca[] => this.#falta().filter((m) => !this.#recusaDe(m));

  #mudou() {
    const [lista, campos] = this.#vista;
    if (lista === this.lista() && campos === this.campos()) return;
    this.#vista = [this.lista(), this.campos()];
    // O que ela fez agora não estava no aviso de antes: fechar a janela avisa outra vez.
    jaTentou = false;
    this.#acertarEstado();
    if (this.#aGravar().length === 0) return void clearTimeout(this.#relogio);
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
    } else if (this.#recusaDoQueFalta() || (this.#motivo && NAO_ACEITA.includes(this.#motivo))) estado = "nao-aceita";
    // Depois de uma falha, só volta a "gravado": trocar de estado a cada nova tentativa piscaria o aviso.
    else estado = this.#motivo ? "erro" : "gravando";
    if (estado !== this.estado()) this.mudaEstado(estado);
  }

  async #gravar(): Promise<boolean> {
    const mudancas = this.#aGravar();
    if (mudancas.length > 0) {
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
      if (this.#aGravar().length > 0 && !this.#motivo) this.#marcar(PAUSA);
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
      else if (m.fazer === "apagar") this.#noArquivo.delete(m.id);
      else this.#camposNoArquivo.set(m.campo, m.valor);
    }
  }
}

/** A resposta que passou para o grifo novo: o que o outro programa escreveu nela continua igual. */
function soMudouDeConversa(antes: Anotacao, depois: Anotacao): boolean {
  if (antes.tipo !== "nota" || depois.tipo !== "nota") return false;
  const { respondeA: _, ...a } = antes;
  const { respondeA: __, ...b } = depois;
  const campos = Object.keys(a) as (keyof typeof a)[];
  return campos.length === Object.keys(b).length && campos.every((c) => a[c] === b[c]);
}

/** Alguém respondeu, no outro programa, ao comentário que a pessoa apagou aqui: a resposta fica, como nota solta. */
function comQuemResponder(lista: readonly Anotacao[]): readonly Anotacao[] {
  const codigos = new Set(lista.map((a) => a.id));
  return lista.map((a) => {
    if (a.tipo !== "nota" || a.respondeA === undefined || codigos.has(a.respondeA)) return a;
    const { respondeA: _, ...solta } = a;
    return solta;
  });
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

const valores = (campos: readonly Campo[]) => new Map(campos.map((c) => [c.id, c.valor]));

/** O PDF nunca guarda uma senha: a dela fica na tela, e não falta a arquivo nenhum. */
const diferencaDosCampos = (antes: ReadonlyMap<string, readonly string[]>, campos: readonly Campo[]): Mudanca[] =>
  campos.filter((c) => !c.senha && !mesmoValor(antes.get(c.id) ?? [], c.valor)).map((c) => ({ fazer: "preencher", campo: c.id, valor: c.valor }));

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

/** Grava o que falta em todos os PDFs, e devolve se não ficou nada de fora. */
export function gravarTudo(): Promise<boolean> {
  const demorou = new Promise<boolean>((sim) => setTimeout(() => sim(false), ESPERA_AO_FECHAR));
  const gravou = Promise.all([...[...abertas.values()].map((l) => l.gravarJa()), ...[...semLojaAinda].map((tenta) => tenta())]).then((r) => r.every(Boolean));
  return Promise.race([gravou, demorou]);
}

/** Se algum PDF não gravar, a janela não fecha; se a pessoa insistir, fecha. */
export async function podeFecharAJanela(): Promise<boolean> {
  const pode = (await gravarTudo()) || jaTentou;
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
