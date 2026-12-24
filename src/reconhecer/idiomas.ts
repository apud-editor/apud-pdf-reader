// OS IDIOMAS QUE O LEITOR SABE, com o nome que a pessoa vê.
import { IDIOMAS, type Idioma } from "../contratos/reconhecer.ts";

const NOMES: Record<Idioma, string> = { por: "Português", spa: "Espanhol", eng: "Inglês", fra: "Francês" };

/** Para a lista "Idioma do texto". */
export const LISTA_DE_IDIOMAS = IDIOMAS.map((valor) => ({ valor, nome: NOMES[valor] }));

const DO_PDF: Record<string, Idioma> = { pt: "por", es: "spa", en: "eng", fr: "fra" };

/** Do que o PDF diz ter ("pt-BR", "en_US"). Sem dizer, ou num que não se sabe, português. */
export const idiomaDo = (doPdf: string | null | undefined): Idioma => DO_PDF[doPdf?.trim().toLowerCase().split(/[-_]/)[0] ?? ""] ?? "por";
