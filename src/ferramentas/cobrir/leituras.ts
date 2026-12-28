// O PDF ABERTO PARA COBRIR: a oficina o lê uma vez, página por página, enquanto a pessoa já olha para ele, e depois faz a
// cópia a partir do que leu. Só há um de cada vez, e ele se larga quando ninguém mais o quer.
import { criarLoja } from "../../pecas/loja.ts";
import type { AbrirCobridor, Coberto, Cobridor, Trecho } from "../../ponte/cobrir.ts";
import type { ArquivoDaLista } from "../index.ts";
import { achar, type Tipo } from "./achados.ts";
import { lerFolha, type Folha } from "./folha.ts";
import { doTexto, type Seguidas } from "./tarjas.ts";

type Arquivo = Pick<ArquivoDaLista, "caminho" | "senha">;

export type Achados = Readonly<Record<Tipo, readonly Seguidas[]>>;

export interface Leitura {
  arquivo: Arquivo;
  /** As das páginas já lidas, em ordem. */
  folhas: readonly Folha[];
  /** Só depois de ler todas. */
  achados: Achados | null;
  erro: unknown;
}

interface Aberto {
  cobridor: Cobridor;
  /** Para saber se o PDF mudou desde que se leu. */
  marca: string;
}

const mesmo = (a: Arquivo, b: Arquivo) => a.caminho === b.caminho && a.senha === b.senha;

async function resumoDe(pdf: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", pdf)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** De src/ponte/como-na-tela.ts. */
export interface NaTela {
  /** Se o PDF que se leu deste caminho tem tudo o que a pessoa anotou: um comentário feito há pouco também pode ter o dado. */
  temTudo(caminho: string, pdf: ArrayBuffer): boolean;
  marcaDaCopia(pdf: ArrayBuffer): string | undefined;
}

export class Leituras {
  readonly loja = criarLoja<Leitura | null>(null);
  #ler: ((arquivo: Arquivo) => Promise<ArrayBuffer>) | null = null;
  #aberto: Promise<Aberto> | null = null;
  #quantosQuerem = 0;

  constructor(
    private readonly abrir: AbrirCobridor,
    private readonly naTela: NaTela,
  ) {}

  /** Começa a ler, se já não está lendo este. Devolve como dizer que não precisa mais. */
  querer(arquivo: Arquivo, ler: (arquivo: Arquivo) => Promise<ArrayBuffer>): () => void {
    this.#ler = ler;
    const agora = this.loja.ler();
    if (!agora || !mesmo(agora.arquivo, arquivo) || agora.erro) this.#comecar(arquivo);
    this.#quantosQuerem++;
    let quer = true;
    return () => {
      if (!quer) return;
      quer = false;
      this.#quantosQuerem--;
      // Quem sai e quem entra se cruzam: só depois se sabe se sobrou alguém.
      setTimeout(() => {
        if (this.#quantosQuerem) return;
        this.#fechar();
        this.loja.mudar(() => null);
      });
    };
  }

  /** Espera a leitura de todas as páginas. Rejeita com o que a impediu. */
  esperar(parar: AbortSignal): Promise<Leitura> {
    return new Promise((pronto, falhou) => {
      const olhar = () => {
        const agora = this.loja.ler();
        if (parar.aborted) falhou(parar.reason as Error);
        else if (!agora || agora.erro) falhou((agora?.erro ?? new Error("a leitura parou")) as Error);
        else if (agora.achados) pronto(agora);
        else return;
        deixar();
        parar.removeEventListener("abort", olhar);
      };
      const deixar = this.loja.ouvir(olhar);
      parar.addEventListener("abort", olhar);
      olhar();
    });
  }

  /**
   * Faz a cópia. Os trechos se pedem no fim, porque o arquivo pode ter mudado no disco: aí tudo se lê outra vez, e
   * `trechos` confere se o que a pessoa escolheu ainda vale.
   */
  async cobrir(
    trechos: (folhas: readonly Folha[]) => readonly Trecho[],
    parar: AbortSignal,
    aoAndar: (foi: number) => void,
  ): Promise<{ resumo: Coberto; pdf: Uint8Array; comAnotacoes: boolean }> {
    let { arquivo, folhas } = await this.esperar(parar);
    const { pdf: original, comAnotacoes } = await this.#lerDoDisco(arquivo);
    let aberto = await this.#aberto?.catch(() => null);
    const marca = await this.#marcaDe(original);
    if (aberto && aberto.marca !== marca) {
      this.#comecar(arquivo);
      ({ folhas } = await this.esperar(parar));
      aberto = await this.#aberto;
    }
    const pedidos = trechos(folhas);
    parar.throwIfAborted();
    // Cancelar ou dar errado fecha a oficina: o que ela leu continua valendo, e só ela sobe de novo.
    if (!aberto) {
      aberto = { cobridor: this.abrir(original, arquivo.senha ?? ""), marca };
      this.#aberto = Promise.resolve(aberto);
    }
    const { cobridor } = aberto;
    const cancelar = () => this.#fechar();
    parar.addEventListener("abort", cancelar, { once: true });
    try {
      return { ...(await cobridor.cobrir(pedidos, aoAndar)), comAnotacoes };
    } catch (erro) {
      // Uma oficina que caiu volta sem o PDF: quem tentar de novo abre outra.
      this.#fechar();
      throw erro;
    } finally {
      parar.removeEventListener("abort", cancelar);
    }
  }

  async #lerDoDisco(arquivo: Arquivo) {
    const pdf = await this.#ler!(arquivo);
    return { pdf, comAnotacoes: this.naTela.temTudo(arquivo.caminho, pdf) };
  }

  #marcaDe = async (pdf: ArrayBuffer) => this.naTela.marcaDaCopia(pdf) ?? (await resumoDe(pdf));

  #fechar() {
    void this.#aberto?.then(({ cobridor }) => cobridor.largar()).catch(() => {});
    this.#aberto = null;
  }

  #comecar(arquivo: Arquivo) {
    this.#fechar();
    this.loja.mudar(() => ({ arquivo, folhas: [], achados: null, erro: null }));
    const aberto = (this.#aberto = this.#lerDoDisco(arquivo).then(async ({ pdf }) => {
      const marca = await this.#marcaDe(pdf);
      return { marca, cobridor: this.abrir(pdf, arquivo.senha ?? "") };
    }));
    const vale = () => this.#aberto === aberto;
    const mudar = (parte: Partial<Leitura>) => vale() && this.loja.mudar((l) => l && { ...l, ...parte });
    void aberto
      .then(async ({ cobridor }) => {
        if (!vale()) return;
        await cobridor.ler((letras) => mudar({ folhas: [...(this.loja.ler()?.folhas ?? []), ...letras.map(lerFolha)] }));
        const { folhas } = this.loja.ler() ?? { folhas: [] };
        mudar({ achados: porTipo(folhas) });
      })
      .catch((erro: unknown) => mudar({ erro }));
  }
}

function porTipo(folhas: readonly Folha[]): Achados {
  const achados: Record<Tipo, Seguidas[]> = { nome: [], cpf: [], endereco: [], telefone: [], email: [] };
  for (const { tipo, pagina, ...pedaco } of achar(folhas)) achados[tipo].push(doTexto(folhas[pagina]!, pagina, pedaco));
  return achados;
}
