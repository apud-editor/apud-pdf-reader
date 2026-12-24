// O TEXTO LIDO QUE FICA GUARDADO neste computador, para voltar quando a pessoa abre o mesmo PDF de novo. É uma cópia: se
// estragar ou sumir, lê-se outra vez. Fica num banco do próprio navegador do programa (IndexedDB), como as capas do Início.
//
// QUANDO É O MESMO PDF: o que se leu vale para os bytes que o arquivo tinha. Um grifo entra no fim do arquivo, sem tocar no
// que já havia (documentos/estado/1c.md): por isso basta que ele COMECE pelos mesmos bytes.
import type { LinhaLida } from "../../contratos/reconhecer.ts";

/** O que se sabe de um PDF guardado, sem o texto. */
export interface FichaDoTexto {
  /** Os bytes que o arquivo tinha quando se leu: quantos, e o resumo deles (SHA-256). */
  id: string;
  tamanho: number;
  /** O resumo só do comecinho, para não ter de resumir um arquivo que com certeza é outro. */
  comeco: string;
  paginas: number;
  /** As páginas todas já foram lidas. */
  completo: boolean;
  /** Quanto o texto ocupa. */
  bytes: number;
  /** A última vez que se usou, em milésimos de segundo. */
  usada: number;
  versao: number;
}

export type Paginas = Map<number, readonly LinhaLida[]>;

/** Onde se guarda. O dos testes fica na memória. */
export interface Caixa {
  fichas(): Promise<FichaDoTexto[]>;
  paginas(id: string): Promise<Paginas>;
  /** As duas coisas de uma vez: a ficha nunca conta uma página que não chegou a ser gravada. */
  guardar(ficha: FichaDoTexto, numero?: number, linhas?: readonly LinhaLida[]): Promise<void>;
  apagar(id: string): Promise<void>;
}

/** Cabem perto de cinco mil páginas. Passou disso, saem os PDFs que há mais tempo não se abrem. */
const LIMITE = 60 * 2 ** 20;
/** Mudou o jeito de ler ou de guardar: o que há se lê de novo. */
const VERSAO = 1;
const COMECINHO = 4096;

export interface UmPdf {
  /** O que já se leu dele. */
  lidas: Paginas;
  completo: boolean;
  por(numero: number, linhas: readonly LinhaLida[]): Promise<void>;
  acabou(): Promise<void>;
}

export class TextosGuardados {
  /** Uma gravação de cada vez: a conta do limite não pode se atropelar. */
  #vez: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly caixa: Caixa,
    private readonly limite = LIMITE,
    private readonly agora = () => Date.now(),
  ) {}

  /** Sem nada guardado, nem é preciso olhar os bytes do PDF. */
  temAlgum = async () => (await this.caixa.fichas()).length > 0;

  /** O que há deste PDF, e onde guardar o que se ler. */
  async de(pdf: Uint8Array, paginas: number): Promise<UmPdf> {
    const comeco = await resumo(pdf.subarray(0, COMECINHO));
    const parecidas = (await this.caixa.fichas()).filter((f) => f.versao === VERSAO && f.comeco === comeco && f.paginas === paginas && f.tamanho <= pdf.length);
    // O maior primeiro: é o que se leu por último.
    for (const f of parecidas.sort((a, b) => b.tamanho - a.tamanho)) {
      if (f.id !== idDe(f.tamanho, await resumo(pdf.subarray(0, f.tamanho)))) continue;
      const ficha = { ...f, usada: this.agora() };
      const lidas = await this.caixa.paginas(f.id);
      await this.caixa.guardar(ficha);
      return this.#um(ficha, lidas);
    }
    const id = idDe(pdf.length, await resumo(pdf));
    return this.#um({ id, tamanho: pdf.length, comeco, paginas, completo: false, bytes: 0, usada: this.agora(), versao: VERSAO }, new Map());
  }

  #um(ficha: FichaDoTexto, lidas: Paginas): UmPdf {
    const naVez = (faz: () => Promise<void>) => {
      const feito = this.#vez.then(faz);
      this.#vez = feito.catch(() => {});
      return feito;
    };
    return {
      lidas,
      completo: ficha.completo,
      por: (numero, linhas) =>
        naVez(async () => {
          ficha.bytes += JSON.stringify(linhas).length;
          await this.caixa.guardar({ ...ficha }, numero, linhas);
          await this.#caber(ficha.id);
        }),
      acabou: () =>
        naVez(async () => {
          ficha.completo = true;
          await this.caixa.guardar({ ...ficha });
        }),
    };
  }

  async #caber(menos: string) {
    const fichas = (await this.caixa.fichas()).sort((a, b) => a.usada - b.usada);
    let bytes = fichas.reduce((soma, f) => soma + f.bytes, 0);
    for (const f of fichas) {
      if (bytes <= this.limite) return;
      if (f.id === menos) continue;
      await this.caixa.apagar(f.id);
      bytes -= f.bytes;
    }
  }
}

const idDe = (tamanho: number, resumido: string) => `${tamanho}:${resumido}`;

async function resumo(bytes: Uint8Array): Promise<string> {
  const pronto = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...pronto].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function caixaNaMemoria(): Caixa {
  const fichas = new Map<string, FichaDoTexto>();
  const paginas = new Map<string, Paginas>();
  return {
    fichas: async () => [...fichas.values()],
    paginas: async (id) => new Map(paginas.get(id)),
    async guardar(ficha, numero, linhas) {
      fichas.set(ficha.id, ficha);
      if (numero !== undefined && linhas) paginas.set(ficha.id, new Map([...(paginas.get(ficha.id) ?? []), [numero, linhas]]));
    },
    async apagar(id) {
      fichas.delete(id);
      paginas.delete(id);
    },
  };
}
