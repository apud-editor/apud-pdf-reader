// A MEDIDA EM SEGUNDO PLANO: enquanto a pessoa escolhe, o PDF é diminuído de verdade para cada tamanho. O número da tela é
// o do arquivo que saiu, e quando ela aperta o botão ele já está pronto. Só há uma de cada vez, e ela se larga quando
// ninguém mais a quer.
import type { MotorDeTela, Quadro } from "../../contratos/pdf.ts";
import { criarLoja } from "../../pecas/loja.ts";
import type { AbrirDiminuidor, Diminuido, Diminuidor } from "../../ponte/diminuir.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { desenharPagina } from "../molde/sessao.ts";
import { pedacoDaPagina } from "./pedaco.ts";

/** Em bytes. Com o milhão, e não com 1024², o que "cabe" cabe também para quem conta das duas maneiras. */
export const TAMANHOS = [2_000_000, 5_000_000, 10_000_000] as const;
export type Tamanho = (typeof TAMANHOS)[number];

/** A largura do quadro do antes e do depois, em pontos da tela. */
export const LARGURA = 760;

export interface Medido {
  resumo: Diminuido;
  /** Vazio quando não vale a pena: o original já é o menor. */
  pdf: Uint8Array;
  pagina: number;
  parte: Quadro;
  /** O mesmo pedaço, no PDF novo. */
  depois: HTMLCanvasElement;
}

export interface ParaMedir {
  caminho: string;
  senha?: string;
  paginas: number;
}

export interface Medida {
  arquivo: ParaMedir;
  /** De 0 a 1. */
  foi: number;
  medidos: ReadonlyMap<Tamanho, Medido>;
  erro: unknown;
}

/** Emagrecer menos que isto não paga uma cópia. */
const VALE = 0.99;

const mesmo = (a: ParaMedir, b: ParaMedir) => a.caminho === b.caminho && a.senha === b.senha;

/** De src/ponte/como-na-tela.ts. */
export interface NaTela {
  ler(caminho: string): Promise<ArrayBuffer>;
  /** Se o PDF que se leu deste caminho tem tudo o que a pessoa anotou. */
  temTudo(caminho: string, pdf: ArrayBuffer): boolean;
  marcaDaCopia(pdf: ArrayBuffer): string | undefined;
  marcaDeAgora(caminho: string): string | undefined;
}

export class Medidas {
  readonly loja = criarLoja<Medida | null>(null);
  #diminuidor: Diminuidor | null = null;
  #quantosQuerem = 0;
  #primeiro: Tamanho = 5_000_000;
  /** O que havia por salvar quando se mediu. */
  #marca: string | undefined;

  constructor(
    private readonly abrir: AbrirDiminuidor,
    private readonly motor: MotorDeTela,
    private readonly naTela: NaTela,
  ) {}

  /** O tamanho que se mede antes dos outros. */
  preferir(tamanho: Tamanho) {
    this.#primeiro = tamanho;
  }

  /** Começa a medir, se já não está medindo este. Devolve como dizer que não precisa mais. */
  querer(arquivo: ParaMedir): () => void {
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
        if (!this.#quantosQuerem) this.#largar();
      });
    };
  }

  /** Mede tudo outra vez: o arquivo mudou no disco. */
  deNovo() {
    const agora = this.loja.ler();
    if (agora) this.#comecar(agora.arquivo);
  }

  /** O PDF como está agora: se mudou desde a medida, e se tem tudo o que a pessoa anotou. */
  async olhar(caminho: string, { resumo }: Medido): Promise<{ mudou: boolean; comAnotacoes: boolean }> {
    const agora = await this.naTela.ler(caminho);
    const marca = this.naTela.marcaDaCopia(agora);
    return { mudou: marca ? marca !== this.#marca : agora.byteLength !== resumo.antes, comAnotacoes: this.naTela.temTudo(caminho, agora) };
  }

  /** `aoAndar`: de 0 a 1. Rejeita com o que impediu de medir. */
  esperar(tamanho: Tamanho, parar: AbortSignal, aoAndar: (foi: number) => void): Promise<Medido> {
    this.preferir(tamanho);
    return new Promise((pronto, falhou) => {
      const olhar = () => {
        const agora = this.loja.ler();
        const medido = agora?.medidos.get(tamanho);
        if (medido) pronto(medido);
        else if (parar.aborted) falhou(parar.reason as Error);
        else if (!agora || agora.erro) falhou((agora?.erro ?? new Error("a medida parou")) as Error);
        else return aoAndar(agora.foi);
        deixar();
        parar.removeEventListener("abort", olhar);
      };
      const deixar = this.loja.ouvir(olhar);
      parar.addEventListener("abort", olhar);
      olhar();
    });
  }

  #largar() {
    this.#diminuidor?.largar();
    this.#diminuidor = null;
    this.loja.mudar(() => null);
  }

  #comecar(arquivo: ParaMedir) {
    this.#largar();
    this.#marca = this.naTela.marcaDeAgora(arquivo.caminho);
    const diminuidor = (this.#diminuidor = this.abrir(arquivo.caminho, arquivo.senha ?? ""));
    this.loja.mudar(() => ({ arquivo, foi: 0, medidos: new Map(), erro: null }));
    const vale = () => this.#diminuidor === diminuidor;
    const mudar = (parte: Partial<Medida>) => vale() && this.loja.mudar((m) => m && { ...m, ...parte });
    void (async () => {
      await diminuidor.medir((foi) => mudar({ foi: Math.min(foi, 0.95) }));
      while (vale()) {
        const medidos = this.loja.ler()!.medidos;
        const falta = [this.#primeiro, ...TAMANHOS].find((t) => !medidos.has(t));
        if (!falta) break;
        const medido = jaSeSabe(medidos, falta) ?? (await this.#medir(diminuidor, arquivo, falta));
        mudar({ foi: 1, medidos: new Map(this.loja.ler()?.medidos).set(falta, medido) });
      }
    })()
      .catch((erro: unknown) => mudar({ erro }))
      // O que se mediu fica; o processo, com a memória dele, não.
      .finally(() => diminuidor.largar());
  }

  async #medir(diminuidor: Diminuidor, arquivo: ParaMedir, tamanho: Tamanho): Promise<Medido> {
    const { resumo, pdf } = await diminuidor.diminuir(tamanho);
    const serve = pdf.length > 0 && resumo.depois <= resumo.antes * VALE;
    const [pagina, foto] = resumo.onde ?? [1, null];
    const novo = serve ? pdf : new Uint8Array(await this.naTela.ler(arquivo.caminho));
    const visto = await conferirPdf(this.motor, novo, serve ? arquivo.paginas : null, {
      senha: arquivo.senha,
      usar: async (aberto) => {
        const parte = pedacoDaPagina(await aberto.pagina(pagina), foto);
        return { parte, depois: await desenharPagina(aberto, pagina, LARGURA, undefined, parte) };
      },
    });
    return { resumo, pdf: serve ? pdf : new Uint8Array(), pagina, ...visto! };
  }
}

/** Se coube sem perder nada, cabe igual num maior; se nem no maior coube, no menor também não. */
function jaSeSabe(medidos: ReadonlyMap<Tamanho, Medido>, tamanho: Tamanho): Medido | undefined {
  for (const [outro, medido] of medidos) {
    const { cabe, porPolegada } = medido.resumo;
    if (outro < tamanho ? cabe && porPolegada === null : !cabe) return medido;
  }
  return undefined;
}
