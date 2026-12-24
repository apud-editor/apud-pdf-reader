// O TEXTO DAS PÁGINAS ESCANEADAS. O conversor pede uma página de cada vez; enquanto ele espera por ela, as próximas já
// vão sendo lidas, tantas quantos forem os trabalhadores do leitor, e nunca mais que isso desenhadas ao mesmo tempo.
import type { PedidoDeWord } from "../../contratos/conversor.ts";
import type { PdfAberto } from "../../contratos/pdf.ts";
import type { Idioma, LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";

/** 300 pontos por polegada: é o que o leitor pede. */
const ESCALA = 300 / 72;
/** O lado maior de uma folha A3 a 300. Um pôster inteiro nessa medida não caberia na memória. */
const MAIOR_LADO = 5000;

type Reconhecido = NonNullable<PedidoDeWord["reconhecido"]>;

interface Ajuda {
  abrir(): Promise<Pick<PdfAberto, "pagina" | "desenhar" | "fechar">>;
  leitor(): Promise<LeitorDePaginas>;
  idioma: Idioma;
  /** As que se sabe que são imagem, na ordem em que serão pedidas. A lista pode chegar no meio do trabalho. */
  imagens(): readonly number[];
  parar: AbortSignal;
}

export function lerImagens({ abrir, leitor, idioma, imagens, parar }: Ajuda): { reconhecido: Reconhecido; fechar(): Promise<void> } {
  let aberto: ReturnType<Ajuda["abrir"]> | null = null;
  const lendo = new Map<number, ReturnType<Reconhecido>>();
  /** Uma página desenhada de cada vez: desenhar ocupa a tela, ler não. */
  let vez: Promise<unknown> = Promise.resolve();

  async function desenhar(pagina: number): Promise<{ imagem: ImageBitmap; escala: number }> {
    parar.throwIfAborted();
    const pdf = await (aberto ??= abrir());
    const { largura, altura } = tamanhoNaTela(await pdf.pagina(pagina), 1);
    const escala = Math.min(ESCALA, MAIOR_LADO / Math.max(largura, altura));
    const tela = document.createElement("canvas");
    try {
      await pdf.desenhar(pagina, tela, escala, parar);
      parar.throwIfAborted();
      return { imagem: await createImageBitmap(tela), escala };
    } finally {
      tela.width = tela.height = 0;
    }
  }

  async function ler(pagina: number): ReturnType<Reconhecido> {
    try {
      const minha = vez.then(() => desenhar(pagina));
      vez = minha.catch(() => {});
      const { imagem, escala } = await minha;
      try {
        const { blocos, giro } = await (await leitor()).lerPagina(imagem, idioma, parar);
        return { blocos, giro, escala };
      } finally {
        imagem.close();
      }
    } catch (erro) {
      parar.throwIfAborted();
      // Sem o texto, a página vai como imagem, e a pessoa é avisada.
      console.error(`ler a página ${pagina}:`, erro);
      return null;
    }
  }

  return {
    async reconhecido(pagina) {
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
