// O TEXTO LIDO DAS PÁGINAS QUE SÃO IMAGEM, junto do PDF aberto. O arquivo da pessoa não muda: quem pede o texto de uma
// página (a seleção, a busca, a voz) recebe, com o que o PDF tem, o que se leu da imagem.
import type { PdfAberto, Trecho } from "../../contratos/pdf.ts";
import type { LinhaLida } from "../../contratos/reconhecer.ts";
import { paraTrechos } from "../../reconhecer/trechos.ts";

export class TextoLido {
  #lidas = new Map<number, readonly LinhaLida[]>();
  #ouvintes = new Set<(numero: number) => void>();
  #aoFechar = new AbortController();

  /** Quando a aba fecha. */
  readonly fechou = this.#aoFechar.signal;
  /** Só o que o próprio PDF tem. */
  readonly doPdf: PdfAberto["texto"];
  #temImagens = false;

  constructor(pdf: PdfAberto) {
    this.doPdf = pdf.texto.bind(pdf);
    const fechar = pdf.fechar.bind(pdf);
    pdf.texto = async (numero): Promise<Trecho[]> => {
      const dele = await this.doPdf(numero);
      const lidas = this.#lidas.get(numero);
      return lidas?.length ? [...dele, ...paraTrechos(lidas)] : dele;
    };
    pdf.aoMudarTexto = (aviso) => {
      this.#ouvintes.add(aviso);
      return () => void this.#ouvintes.delete(aviso);
    };
    pdf.fechar = () => {
      this.#aoFechar.abort();
      return fechar();
    };
  }

  /** Nulo na página que não se leu; vazio na que não tinha nada escrito. */
  linhas = (numero: number) => this.#lidas.get(numero) ?? null;
  /** Já há alguma palavra. */
  get temTexto() {
    return [...this.#lidas.values()].some((linhas) => linhas.length > 0);
  }

  /** Há páginas que são imagens, ainda que outras tenham texto. Só se sabe um pouco depois de abrir. */
  get temImagens() {
    return this.#temImagens;
  }
  acheiImagens() {
    this.#temImagens = true;
    for (const f of [...ouvintesDasImagens]) f();
  }

  por(numero: number, linhas: readonly LinhaLida[]) {
    if (this.fechou.aborted) return;
    this.#lidas.set(numero, linhas);
    if (linhas.length) for (const f of [...this.#ouvintes]) f(numero);
  }
}

const ouvintesDasImagens = new Set<() => void>();

/** Quando se descobre que um PDF aberto tem páginas que são imagens. */
export function aoAcharImagens(aviso: () => void): () => void {
  ouvintesDasImagens.add(aviso);
  return () => void ouvintesDasImagens.delete(aviso);
}

const textos = new WeakMap<PdfAberto, TextoLido>();

/** Um PDF que se acabou de abrir, pronto para receber o que se ler dele. */
export function comTextoLido(pdf: PdfAberto): PdfAberto {
  textos.set(pdf, new TextoLido(pdf));
  return pdf;
}

/** Nulo num PDF que não passou por `abrirLeitura` (os dos testes). */
export const textoLidoDe = (pdf: PdfAberto): TextoLido | null => textos.get(pdf) ?? null;
