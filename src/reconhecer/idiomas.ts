// OS IDIOMAS QUE O LEITOR SABE, com o nome que a pessoa vê, e em qual deles um PDF está escrito.
//
// O que o PDF diz ter ("en-US") muitas vezes é só o ajuste do programa que o fez. Por isso quem manda é o texto, quando ele
// não deixa dúvida: contam-se as palavrinhas mais comuns de cada idioma, só as que os outros três não usam.
import type { PdfAberto } from "../contratos/pdf.ts";
import { IDIOMAS, type Idioma } from "../contratos/reconhecer.ts";
import { arrumar } from "../leitura/texto/linhas.ts";

const NOMES: Record<Idioma, string> = { por: "Português", spa: "Espanhol", eng: "Inglês", fra: "Francês" };

/** Para a lista "Idioma do texto". */
export const LISTA_DE_IDIOMAS = IDIOMAS.map((valor) => ({ valor, nome: NOMES[valor] }));

/** O galego se escreve quase como o português: por estas contas não se separam, e vale o que o PDF diz. */
const DO_PDF: Record<string, Idioma> = { pt: "por", gl: "por", es: "spa", en: "eng", fr: "fra" };
const POR_EXTENSO: Record<Idioma, string> = { por: "pt-BR", spa: "es-ES", eng: "en-US", fra: "fr-FR" };

const conhecido = (doPdf: string | null | undefined): Idioma | undefined => DO_PDF[doPdf?.trim().toLowerCase().split(/[-_]/)[0] ?? ""];

/** Do que o PDF diz ter ("pt-BR", "en_US"). Sem dizer, ou num que não se sabe, português. */
export const idiomaDo = (doPdf: string | null | undefined): Idioma => conhecido(doPdf) ?? "por";

/** As que dois deles usam ("a", "de", "que", "no", "la", "mais", "ou") ficam de fora: não dizem nada. */
const SO_DELE: Record<Idioma, string> = {
  por: "e o os do da dos das em um uma ao aos à às na nas pelo pela não com são foi seu sua já também só até muito isso ele ela você sem depois quando mas",
  spa: "el los y del las una con su sus al lo más pero también muy hay donde hasta sin es fue ya cuando desde ni",
  eng: "the of and to in is it that was for are with his be this have from by not but which were would she they you an at",
  fra: "le et les des du une est pour qui dans par pas au sur ce il sont avec aux cette plus ont été leur elle nous",
};
const DONO = new Map(IDIOMAS.flatMap((idioma) => SO_DELE[idioma].split(" ").map((palavra) => [palavra, idioma] as const)));

/** Com menos marcas que isto, o texto é pouco para se ter certeza: umas quatro linhas. */
const MARCAS = 10;
/** Quanto do texto elas são. Num texto corrido, de 0,2 a 0,3; num de outro idioma, menos de 0,08. */
const PARTE = 0.08;
/** Se o PDF diz um idioma que o leitor não sabe (catalão, italiano), um parecido engana: pede-se mais. */
const PARTE_DE_OUTRO = 0.15;

/**
 * O idioma de um PDF, escrito como o PDF escreve ("pt-BR"). `texto` é o que se tem dele. Se é claramente de um dos quatro,
 * vale; na dúvida, ou com pouco texto, vale o que o PDF diz; sem nada, português.
 */
export function acharIdioma(texto: string, doPdf?: string | null): string {
  const dito = doPdf?.trim() || null;
  const marcas: Record<Idioma, number> = { por: 0, spa: 0, eng: 0, fra: 0 };
  let palavras = 0;
  for (const [palavra] of texto.toLowerCase().matchAll(/\p{L}+/gu)) {
    palavras++;
    const dono = DONO.get(palavra);
    if (dono) marcas[dono]++;
  }
  const [primeiro, segundo] = [...IDIOMAS].sort((a, b) => marcas[b] - marcas[a]) as [Idioma, Idioma];
  const parte = dito && !conhecido(dito) ? PARTE_DE_OUTRO : PARTE;
  const claro = marcas[primeiro] >= MARCAS && marcas[primeiro] >= palavras * parte && marcas[primeiro] >= marcas[segundo] * 2;
  // Dizendo o mesmo que o texto, o PDF ainda diz o país: "pt-PT".
  if (claro && primeiro !== conhecido(dito)) return POR_EXTENSO[primeiro];
  return dito ?? POR_EXTENSO.por;
}

/** Quantas páginas se olham, espalhadas pelo PDF: a capa, ou um resumo em outro idioma, não decidem sozinhos. */
const AMOSTRA = 8;
/** Se nelas não havia tudo isto de letras (as escaneadas não têm nenhuma), olham-se as outras, até haver. */
const BASTANTE = 2000;

/** O idioma de um PDF aberto, pelo texto das páginas. Não rejeita, a não ser quando mandam parar. */
export async function idiomaDoPdf(pdf: Pick<PdfAberto, "paginas" | "texto"> & Partial<Pick<PdfAberto, "informacoes">>, parar?: AbortSignal): Promise<string> {
  const dito = (await pdf.informacoes?.().catch(() => null))?.idioma;
  const quantas = Math.min(AMOSTRA, pdf.paginas);
  const amostra = Array.from({ length: quantas }, (_, i) => 1 + Math.floor((i * pdf.paginas) / quantas));
  const outras = Array.from({ length: pdf.paginas }, (_, i) => i + 1).filter((n) => !amostra.includes(n));
  let texto = "";
  for (const [i, numero] of [...amostra, ...outras].entries()) {
    if (i >= quantas && texto.length >= BASTANTE) break;
    parar?.throwIfAborted();
    // Uma página que não se lê não pára as outras: o idioma é um palpite, e nunca pode atrapalhar quem o pediu.
    const daPagina = await pdf.texto(numero).then((trechos) => arrumar(trechos).linhas.map((l) => l.texto)).catch(() => []);
    texto += `${daPagina.join("\n")}\n`;
  }
  parar?.throwIfAborted();
  return acharIdioma(texto, dito);
}
