// A PÁGINA É UMA IMAGEM? A escaneada não tem texto que se leia, e as fotos a cobrem quase toda.
import type { PdfAberto, Quadro } from "../contratos/pdf.ts";
import { tamanhoNaTela } from "../leitura/medidas.ts";

export type ParaOlhar = Pick<PdfAberto, "pagina" | "texto" | "desenhar" | "fotos">;

/** Um carimbo ou um número por cima não fazem da página escaneada uma página de texto. */
const POUCAS_LETRAS = 30;
/** Quanto da folha as fotos cobrem. */
const QUASE_TODA = 0.7;
const LARGURA = 60;

/** Quantas letras a página tem, sem os espaços. */
export const letrasDa = async (pdf: Pick<PdfAberto, "texto">, numero: number): Promise<number> =>
  (await pdf.texto(numero)).reduce((soma, t) => soma + t.texto.replace(/\s/g, "").length, 0);

/** `confia`: basta não ter texto. Rejeita se a página não abre. */
export async function eImagem(pdf: ParaOlhar, numero: number, parar: AbortSignal, confia = false): Promise<boolean> {
  const letras = await letrasDa(pdf, numero);
  parar.throwIfAborted();
  return letras < POUCAS_LETRAS && (confia || (await cobertaDeFotos(pdf, numero, parar)));
}

/** Vale a pena ler: não tem nem uma letra ou, com um carimbo só, é uma imagem. A que não abre fica como está. */
export async function daParaLer(pdf: ParaOlhar, numero: number, parar: AbortSignal): Promise<boolean> {
  try {
    return (await letrasDa(pdf, numero)) === 0 || (await eImagem(pdf, numero, parar));
  } catch {
    parar.throwIfAborted();
    return false;
  }
}

async function cobertaDeFotos(pdf: ParaOlhar, numero: number, parar: AbortSignal): Promise<boolean> {
  const pagina = await pdf.pagina(numero);
  const tela = document.createElement("canvas");
  await pdf.desenhar(numero, tela, LARGURA / tamanhoNaTela(pagina, 1).largura, parar);
  tela.width = tela.height = 0;
  parar.throwIfAborted();
  // Quem escaneia às vezes corta a página em faixas: valem todas juntas.
  const area = (q: Quadro) => (q.x2 - q.x1) * (q.y2 - q.y1);
  const fotos = (pdf.fotos?.(numero) ?? []).reduce((soma, q) => soma + area(q), 0);
  return fotos > pagina.largura * pagina.altura * QUASE_TODA;
}
