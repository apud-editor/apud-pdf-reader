// O QUE JUNTAR, DIVIDIR, ORGANIZAR E NUMERAR TÊM EM COMUM: pedir o PDF novo à oficina e contar o que ficou para trás.
import type { AvisoDaMontagem, Fonte } from "../ponte/montar.ts";
import type { ArquivoDoTrabalho, Conferir } from "./molde/tipos.ts";

export const fonteDe = ({ caminho, senha = "", total }: Pick<ArquivoDoTrabalho, "caminho" | "senha" | "total">, mais: Pick<Fonte, "titulo" | "anexos">): Fonte => ({
  caminho,
  senha,
  total,
  ...mais,
});

/** Uma frase para um PDF novo, outra para vários. */
const FRASES = {
  "sem-senha": ["O PDF novo abre sem senha", "Os PDFs novos abrem sem senha"],
  "sem-assinatura": ["O PDF novo não tem a assinatura digital", "Os PDFs novos não têm a assinatura digital"],
  "sem-pdf-a": ["O PDF novo não é PDF/A", "Os PDFs novos não são PDF/A"],
  "sem-anotacoes": ["As anotações que faltava gravar não foram para o PDF novo", "As anotações que faltava gravar não foram para os PDFs novos"],
  "pagina-em-branco": ["A página já estava estragada e ficou em branco", "As páginas já estavam estragadas e ficaram em branco"],
} as const;

/** Cada coisa uma vez, ainda que tenha acontecido com vários PDFs. */
export function aConferir(avisos: readonly AvisoDaMontagem[], novos = 1): Conferir[] {
  const brancas = [...new Set(avisos.flatMap((a) => (a.aviso === "pagina-em-branco" ? [a.pagina] : [])))].sort((a, b) => a - b);
  return [
    ...(["sem-senha", "sem-assinatura", "sem-pdf-a", "sem-anotacoes"] as const).filter((qual) => avisos.some((a) => a.aviso === qual)).map((qual) => ({ texto: FRASES[qual][novos > 1 ? 1 : 0] })),
    ...(brancas.length ? [{ texto: FRASES["pagina-em-branco"][brancas.length > 1 ? 1 : 0], paginas: brancas }] : []),
  ];
}

/** Para as ferramentas que só têm isto a dizer. */
export const seFaltouAnotacao = (comAnotacoes: boolean) => (comAnotacoes ? [] : aConferir([{ aviso: "sem-anotacoes", fonte: 0 }]));

export const paginas = (n: number) => (n === 1 ? "1 página" : `${n} páginas`);
