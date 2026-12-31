// LER AS PÁGINAS QUE SÃO IMAGEM de um PDF: desenhar a 300 pontos por polegada, reconhecer e devolver as palavras. É o miolo
// comum de "PDF em Word", de "Reconhecer o texto" e da leitura.
//
// Quem usa pede uma página de cada vez; enquanto espera por ela, as próximas já vão sendo lidas, tantas quantos forem os
// trabalhadores do leitor, e nunca mais que isso desenhadas ao mesmo tempo.
import type { Pagina, PdfAberto, Quadro } from "../contratos/pdf.ts";
import type { Idioma, LeitorDePaginas, LinhaLida, PaginaLida } from "../contratos/reconhecer.ts";
import { tamanhoNaTela } from "../leitura/medidas.ts";
import { soOQueSeLeu } from "./certeza.ts";
import type { Tamanho } from "./imagem.ts";
import { emLinhas } from "./linhas.ts";

/** 300 pontos por polegada: é o que o leitor pede. */
const ESCALA = 300 / 72;
/** O lado maior de uma folha A3 a 300. Um pôster inteiro nessa medida não caberia na memória. */
const MAIOR_LADO = 5000;

export interface ImagemLida extends PaginaLida {
  /** Quantos pontos da imagem há em cada ponto da folha. */
  escala: number;
  imagem: Tamanho;
  pagina: Pagina;
}

interface Ajuda {
  abrir(): Promise<Pick<PdfAberto, "pagina" | "desenhar" | "fechar">>;
  leitor(): Promise<LeitorDePaginas>;
  /** Pedido só quando aparece uma página para ler. */
  idioma: Idioma | (() => Promise<Idioma>);
  /** As que se sabe que são imagem, na ordem em que serão pedidas. A lista pode chegar no meio do trabalho. */
  imagens(): readonly number[];
  parar: AbortSignal;
}

export interface LeitorDeImagens {
  /** Nulo quando a página não se deixou ler. Rejeita quando mandam parar. */
  ler(pagina: number): Promise<ImagemLida | null>;
  fechar(): Promise<void>;
}

/** O que se leu de uma página, sem o que não é de confiança, no lugar em que está nela. */
export const linhasDaPagina = (lida: ImagemLida, escritos?: readonly Quadro[]): LinhaLida[] =>
  emLinhas({ ...lida, blocos: soOQueSeLeu(lida.blocos, lida) }, lida.imagem, lida.pagina, escritos);

export function lerImagens({ abrir, leitor, idioma, imagens, parar }: Ajuda): LeitorDeImagens {
  let aberto: ReturnType<Ajuda["abrir"]> | null = null;
  const lendo = new Map<number, Promise<ImagemLida | null>>();
  /** Uma página desenhada de cada vez: desenhar ocupa a tela, ler não. */
  let vez: Promise<unknown> = Promise.resolve();

  async function desenhar(numero: number): Promise<{ imagem: ImageBitmap; escala: number; pagina: Pagina }> {
    parar.throwIfAborted();
    const pdf = await (aberto ??= abrir());
    const pagina = await pdf.pagina(numero);
    const { largura, altura } = tamanhoNaTela(pagina, 1);
    const escala = Math.min(ESCALA, MAIOR_LADO / Math.max(largura, altura));
    const tela = document.createElement("canvas");
    try {
      await pdf.desenhar(numero, tela, escala, parar);
      parar.throwIfAborted();
      return { imagem: await createImageBitmap(tela), escala, pagina };
    } finally {
      tela.width = tela.height = 0;
    }
  }

  async function ler(numero: number): Promise<ImagemLida | null> {
    try {
      const minha = vez.then(() => desenhar(numero));
      vez = minha.catch(() => {});
      const { imagem, escala, pagina } = await minha;
      try {
        const tamanho = { largura: imagem.width, altura: imagem.height };
        return { ...(await (await leitor()).lerPagina(imagem, typeof idioma === "string" ? idioma : await idioma(), parar)), escala, imagem: tamanho, pagina };
      } finally {
        imagem.close();
      }
    } catch (erro) {
      parar.throwIfAborted();
      // Sem o texto, a página vai como imagem, e a pessoa é avisada.
      console.error(`ler a página ${numero}:`, erro);
      return null;
    }
  }

  return {
    async ler(pagina) {
      const lista = imagens();
      const aqui = lista.indexOf(pagina);
      const juntas = await leitor().then((l) => l.trabalhadores, () => 1);
      for (const n of aqui < 0 ? [pagina] : lista.slice(aqui, aqui + juntas)) {
        if (lendo.has(n)) continue;
        const lida = ler(n);
        // Quem cancela no meio deixa as adiantadas sem ninguém esperando por elas.
        lida.catch(() => {});
        lendo.set(n, lida);
      }
      try {
        return await lendo.get(pagina)!;
      } finally {
        lendo.delete(pagina);
      }
    },
    async fechar() {
      await vez;
      await (await aberto?.catch(() => null))?.fechar();
    },
  };
}
