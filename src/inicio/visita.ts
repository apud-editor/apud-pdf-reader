// UMA VISITA A UM PDF sem a pessoa pedir: abre, tira a capa ou o texto, e fecha. Só um arquivo que está no computador,
// e com prazo: um PDF que não acaba nunca de abrir é largado, e o trabalhador que o lia fecha junto.
import type { Pagina, PdfAberto } from "../contratos/pdf.ts";
import { tamanhoNaTela } from "../leitura/medidas.ts";
import { motorDeTela } from "../leitura/motor/index.ts";
import { pastas } from "../ponte/pastas.ts";
import { corDoDestaque } from "./cor-da-capa.ts";
import { textoDosTrechos } from "./procurar.ts";

export class PassouDoPrazo extends Error {}

const PRAZO = 20_000;

/** Rejeita se `sinal` parar ou se o prazo passar. */
function noPrazo<T>(promessa: Promise<T>, sinal: AbortSignal, prazo = PRAZO): Promise<T> {
  return new Promise((certo, errado) => {
    const para = () => errado(sinal.reason);
    if (sinal.aborted) return para();
    const relogio = setTimeout(() => errado(new PassouDoPrazo()), prazo);
    sinal.addEventListener("abort", para, { once: true });
    promessa.then(certo, errado).finally(() => {
      clearTimeout(relogio);
      sinal.removeEventListener("abort", para);
    });
  });
}

/** `cada` põe o prazo num passo do trabalho; a visita toda pode demorar mais. */
export async function visitar<T>(
  caminho: string,
  sinal: AbortSignal,
  faz: (pdf: PdfAberto, cada: <R>(passo: Promise<R>) => Promise<R>) => Promise<T>,
): Promise<T> {
  const dados = await pastas.lerSemBaixar(caminho);
  sinal.throwIfAborted();
  const largar = new AbortController();
  const abrindo = motorDeTela.abrir(dados, undefined, largar.signal);
  let pdf: PdfAberto;
  try {
    pdf = await noPrazo(abrindo, sinal);
  } catch (erro) {
    largar.abort();
    // Se acabou de abrir bem na hora de desistir, fecha.
    abrindo.then((p) => p.fechar()).catch(() => {});
    throw erro;
  }
  try {
    return await faz(pdf, (passo) => noPrazo(passo, sinal));
  } finally {
    void pdf.fechar().catch(() => {});
  }
}

export interface Imagem {
  imagem: Blob;
  largura: number;
  altura: number;
}
export interface CapaPronta extends Imagem {
  cor: string;
  paginas: number;
}

/** O dobro do tamanho na tela, para ficar nítida nas telas de muitos pontos. */
const LARGURA_DA_CAPA = 300;
/** A caixa da capa é 3 por 4: numa página mais comprida, só o alto dela aparece. */
const ALTURA_DA_CAPA = 400;

async function desenhar(pdf: PdfAberto, numero: number, largura: number, altura: number) {
  const pagina = await pdf.pagina(numero);
  const escala = escalaPara(pagina, largura);
  const inteira = document.createElement("canvas");
  const { altura: total } = tamanhoNaTela(pagina, escala);
  // Uma tira muito comprida (um recibo) desenharia milhares de linhas que ninguém vê.
  const cabe = Math.min(1, 6000 / total);
  await pdf.desenhar(numero, inteira, escala * cabe);
  const tela = document.createElement("canvas");
  tela.width = inteira.width;
  tela.height = Math.min(inteira.height, Math.round((inteira.width * altura) / largura));
  const caneta = tela.getContext("2d", { willReadFrequently: false })!;
  caneta.drawImage(inteira, 0, 0);
  inteira.width = inteira.height = 0;
  return { tela, caneta };
}

export function escalaPara(pagina: Pagina, largura: number): number {
  return largura / Math.max(1, tamanhoNaTela(pagina, 1).largura);
}

const emImagem = (tela: HTMLCanvasElement) =>
  new Promise<Blob>((certo, errado) => tela.toBlob((b) => (b ? certo(b) : errado(new Error("a imagem não saiu"))), "image/webp", 0.82));

export async function desenharCapa(pdf: PdfAberto): Promise<CapaPronta> {
  const { tela } = await desenhar(pdf, 1, LARGURA_DA_CAPA, ALTURA_DA_CAPA);
  const pequena = document.createElement("canvas");
  pequena.width = 60;
  pequena.height = 80;
  const caneta = pequena.getContext("2d", { willReadFrequently: true })!;
  caneta.drawImage(tela, 0, 0, 60, 80);
  const cor = corDoDestaque(caneta.getImageData(0, 0, 60, 80).data);
  return { imagem: await emImagem(tela), largura: tela.width, altura: tela.height, cor, paginas: pdf.paginas };
}

export const LARGURA_DA_PARADA = 397;
const ALTURA_DA_PARADA = 280;

/** A página em que a pessoa parou, do tamanho do destaque. */
export async function desenharParada(pdf: PdfAberto, numero: number): Promise<Blob> {
  const { tela } = await desenhar(pdf, Math.min(pdf.paginas, Math.max(1, numero)), LARGURA_DA_PARADA * 2, ALTURA_DA_PARADA * 2);
  return emImagem(tela);
}

/** O que se guarda de um PDF muito comprido: cerca de mil páginas. */
export const MAIOR_TEXTO = 2_000_000;

export async function lerTexto(pdf: PdfAberto, cada: <R>(passo: Promise<R>) => Promise<R>): Promise<string[]> {
  const paginas: string[] = [];
  let tamanho = 0;
  for (let n = 1; n <= pdf.paginas && tamanho < MAIOR_TEXTO; n++) {
    let texto = "";
    try {
      texto = textoDosTrechos(await cada(pdf.texto(n)));
    } catch (erro) {
      if (!(erro instanceof Error && erro.name === "ErroDaPagina")) throw erro;
      // Uma página estragada não tira as outras da busca.
    }
    paginas.push(texto);
    tamanho += texto.length;
  }
  return paginas;
}

