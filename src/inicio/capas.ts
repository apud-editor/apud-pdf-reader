// AS CAPAS: a primeira página de verdade, só do que está à vista, poucas de cada vez. O que já foi desenhado vem do
// armário; se o arquivo mudou, a capa velha fica na tela até a nova chegar.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { ErroAoAbrir, ErroDaPagina } from "../contratos/pdf.ts";
import { recusaDe, type FichaDoPdf } from "../ponte/pastas.ts";
import type { Registro } from "./registro.ts";
import type { CapaPronta } from "./visita.ts";

/** O que as capas precisam saber de um PDF. Sem a marca, elas a perguntam ao programa. */
export interface ComCapa {
  chave: string;
  caminho: string;
  marca?: string;
  naNuvem?: boolean;
}

export const marcaDe = (f: Pick<FichaDoPdf, "tamanho" | "mudou">) => `${f.tamanho}-${f.mudou}`;

export interface VistaDaCapa {
  /** Sem imagem: ainda não chegou ou, se `neutra`, não vai chegar. */
  imagem?: string;
  neutra?: boolean;
  /** Se a capa é mais larga do que alta, ou mais baixa que a caixa. */
  proporcao?: number;
  cor?: string;
  paginas?: number;
}

export interface MeiosDasCapas {
  registro: Registro;
  ficha(caminho: string): Promise<FichaDoPdf>;
  fazer(caminho: string, sinal: AbortSignal): Promise<CapaPronta>;
  parada(caminho: string, pagina: number, sinal: AbortSignal): Promise<Blob>;
  /** Só trocados nos testes. */
  endereco?: { criar(b: Blob): string; soltar(e: string): void };
}

/** Quantas se desenham ao mesmo tempo. */
const JUNTAS = 2;
/** As que saíram da tela e continuam prontas, para a volta da rolagem não piscar. */
const PRONTAS = 200;

const NADA: VistaDaCapa = {};

interface Lugar {
  vista: VistaDaCapa;
  ouvintes: Set<() => void>;
  pedidos: number;
  /** A marca da imagem que está na tela. */
  marca?: string;
}

/** O que fazer com um erro: `neutra` guarda que não há capa; `depois` tenta outra vez noutro dia. */
export function oQueFazer(erro: unknown): "neutra" | "depois" | "contar" {
  // "outro" pode ser do programa, e não do PDF: não vale desistir dele para sempre na primeira.
  if (erro instanceof ErroAoAbrir) return erro.motivo === "outro" ? "contar" : "neutra";
  if (erro instanceof ErroDaPagina) return "neutra";
  if (typeof erro === "string") return recusaDe(erro) === "grande-demais" ? "neutra" : "depois";
  if (erro instanceof DOMException && erro.name === "AbortError") return "depois";
  return "contar";
}

export class Capas {
  #lugares = new Map<string, Lugar>();
  #fila: { pdf: ComCapa; marca: string }[] = [];
  #andando = new Set<string>();
  #paradas = new Map<string, string>();
  readonly #endereco;

  constructor(private readonly meios: MeiosDasCapas) {
    this.#endereco = meios.endereco ?? { criar: (b: Blob) => URL.createObjectURL(b), soltar: (e: string) => URL.revokeObjectURL(e) };
  }

  /** Há capa sendo feita: o índice da busca espera. */
  get ocupadas() {
    return this.#andando.size + this.#fila.length > 0;
  }

  ver = (chave: string): VistaDaCapa => this.#lugares.get(chave)?.vista ?? NADA;

  ouvir(chave: string, aviso: () => void) {
    const l = this.#lugar(chave);
    l.ouvintes.add(aviso);
    return () => void l.ouvintes.delete(aviso);
  }

  /** A capa entrou na tela. Devolve como dizer que saiu: se ainda não começou a ser feita, sai da fila. */
  pedir(pdf: ComCapa): () => void {
    const lugar = this.#lugar(pdf.chave);
    // Volta para o fim da ordem de saída.
    this.#lugares.delete(pdf.chave);
    this.#lugares.set(pdf.chave, lugar);
    lugar.pedidos++;
    void this.#cuidar(pdf, lugar);
    return () => {
      if (--lugar.pedidos) return;
      this.#fila = this.#fila.filter((x) => x.pdf.chave !== pdf.chave);
      this.#soltarAsAntigas();
    };
  }

  /** A página em que a pessoa parou, para o destaque. Nulo se não dá para mostrar. */
  async parada(pdf: ComCapa, pagina: number, sinal: AbortSignal): Promise<string | null> {
    const { registro } = this.meios;
    const qual = `${pdf.chave}|${pagina}`;
    const daMarca = (m: string) => `${qual}|${m}`;
    try {
      await registro.pronto;
      const { marca, naNuvem } = await this.#conhecer(pdf);
      const pronta = this.#paradas.get(daMarca(marca));
      if (pronta) return pronta;
      const f = registro.ler(pdf.chave, marca);
      let imagem = f?.parou?.pagina === pagina ? await registro.armario.pegar("parou", pdf.chave) : undefined;
      if (!imagem) {
        if (naNuvem || !registro.daParaAbrir(pdf.chave, marca)) return null;
        const faz = async () => {
          const parou = await this.meios.parada(pdf.caminho, pagina, sinal);
          imagem = parou;
          return { ficha: { parou: { pagina, bytes: parou.size } }, conteudos: { parou } };
        };
        await registro.tentar(pdf.chave, marca, faz, (erro) => (sinal.aborted ? "depois" : oQueFazer(erro)));
        if (!imagem) return null;
      }
      // Só a do destaque de agora fica na memória.
      for (const e of this.#paradas.values()) this.#endereco.soltar(e);
      this.#paradas.clear();
      const endereco = this.#endereco.criar(imagem);
      this.#paradas.set(daMarca(marca), endereco);
      return endereco;
    } catch (erro) {
      if (!sinal.aborted && oQueFazer(erro) === "contar") console.warn("a página em que parou:", erro);
      return null;
    }
  }

  #lugar(chave: string): Lugar {
    let l = this.#lugares.get(chave);
    if (!l) this.#lugares.set(chave, (l = { vista: NADA, ouvintes: new Set(), pedidos: 0 }));
    return l;
  }

  #mudar(l: Lugar, nova: Partial<VistaDaCapa>) {
    if (nova.imagem && l.vista.imagem && nova.imagem !== l.vista.imagem) {
      const velha = l.vista.imagem;
      // Depois de a nova aparecer.
      setTimeout(() => this.#endereco.soltar(velha), 1000);
    }
    l.vista = { ...l.vista, ...nova };
    for (const avisa of [...l.ouvintes]) avisa();
  }

  #neutra(l: Lugar) {
    if (!l.vista.imagem && !l.vista.neutra) this.#mudar(l, { neutra: true });
  }

  async #conhecer(pdf: ComCapa): Promise<{ marca: string; naNuvem: boolean }> {
    if (pdf.marca !== undefined) return { marca: pdf.marca, naNuvem: !!pdf.naNuvem };
    const f = await this.meios.ficha(pdf.caminho);
    return { marca: marcaDe(f), naNuvem: f.naNuvem };
  }

  async #cuidar(pdf: ComCapa, l: Lugar) {
    const { registro } = this.meios;
    await registro.pronto;
    const guardada = registro.ler(pdf.chave);
    if (guardada?.paginas !== undefined && l.vista.paginas === undefined) this.#mudar(l, { paginas: guardada.paginas });
    if (guardada?.capa && (!l.vista.imagem || l.marca !== guardada.marca)) {
      const imagem = await registro.armario.pegar("capa", pdf.chave).catch(() => undefined);
      if (imagem instanceof Blob && l.marca !== guardada.marca) this.#mostrar(l, guardada.marca, imagem, { ...guardada.capa, paginas: guardada.paginas });
    }
    try {
      const { marca, naNuvem } = await this.#conhecer(pdf);
      if (l.vista.imagem && l.marca === marca) return registro.usou(pdf.chave);
      if (naNuvem || !registro.daParaAbrir(pdf.chave, marca)) return this.#neutra(l);
      if (!l.pedidos || this.#andando.has(pdf.chave) || this.#fila.some((x) => x.pdf.chave === pdf.chave)) return;
      this.#fila.push({ pdf, marca });
      this.#anda();
    } catch {
      // Sumiu ou não se deixa ler: fica a capa que houver.
      this.#neutra(l);
    }
  }

  #mostrar(l: Lugar, marca: string, imagem: Blob, c: { largura: number; altura: number; cor: string; paginas?: number }) {
    l.marca = marca;
    this.#mudar(l, { imagem: this.#endereco.criar(imagem), neutra: false, proporcao: c.largura / c.altura, cor: c.cor, paginas: c.paginas });
  }

  #anda() {
    while (this.#andando.size < JUNTAS) {
      const vez = this.#fila.shift();
      if (!vez) return;
      this.#andando.add(vez.pdf.chave);
      void this.#fazer(vez.pdf, vez.marca).finally(() => {
        this.#andando.delete(vez.pdf.chave);
        this.#anda();
      });
    }
  }

  async #fazer({ chave, caminho }: ComCapa, marca: string) {
    const { registro } = this.meios;
    const l = this.#lugar(chave);
    const faz = async () => {
      const { imagem, paginas, largura, altura, cor } = await this.meios.fazer(caminho, new AbortController().signal);
      const capa = { largura, altura, cor, bytes: imagem.size };
      this.#mostrar(l, marca, imagem, { ...capa, paginas });
      return { ficha: { paginas, capa }, conteudos: { capa: imagem } };
    };
    await registro.tentar(chave, marca, faz, oQueFazer).catch((erro) => {
      if (oQueFazer(erro) === "contar") console.warn("a capa:", erro);
      this.#neutra(l);
    });
  }

  #soltarAsAntigas() {
    const soltas = [...this.#lugares].filter(([, l]) => !l.pedidos && !l.ouvintes.size);
    for (const [chave, l] of soltas.slice(0, Math.max(0, soltas.length - PRONTAS))) {
      if (l.vista.imagem) this.#endereco.soltar(l.vista.imagem);
      this.#lugares.delete(chave);
    }
  }
}

/** A capa de um PDF que está na tela. */
export function usarCapa(capas: Capas, pdf: ComCapa): VistaDaCapa {
  const { chave, caminho, marca, naNuvem } = pdf;
  useEffect(() => capas.pedir({ chave, caminho, marca, naNuvem }), [capas, chave, caminho, marca, naNuvem]);
  return useSyncExternalStore(
    useCallback((aviso) => capas.ouvir(chave, aviso), [capas, chave]),
    () => capas.ver(chave),
  );
}
