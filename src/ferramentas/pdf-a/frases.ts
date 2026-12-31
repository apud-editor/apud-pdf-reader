// O QUE SE DIZ DA CÓPIA EM PDF/A: o que ela tem de diferente do original, do que mais atrapalha para o que menos.
import type { EmPdfA } from "../../ponte/pdf-a.ts";
import type { Conferir } from "../index.ts";
import { aConferir } from "../montagem.ts";

export const jaE = (quantos: number) => (quantos > 1 ? "Estes PDFs já são PDF/A." : "Este PDF já é PDF/A.");

/** A oficina só entrega a cópia depois de a conferir, regra por regra. */
export const conferido = (quantos: number) => (quantos > 1 ? "Conferidos: seguem o PDF/A-2b." : "Conferido: segue o PDF/A-2b.");

/** Qual deles, quando são vários. */
export const naoVira = (nome: string, folhaEnorme: boolean) =>
  `O PDF “${nome}” ${folhaEnorme ? "tem uma folha com mais de 5 metros, e o PDF/A não aceita" : "não passou na conferência"}. Tire esse PDF da lista e tente de novo.`;

const daPagina = (paginas: readonly number[], uma: string, varias: string): Conferir[] => (paginas.length ? [{ texto: paginas.length > 1 ? varias : uma, paginas }] : []);

const emLista = new Intl.ListFormat("pt-BR", { type: "conjunction" });

function dosAnexos(nomes: readonly string[]): Conferir[] {
  const ditos = nomes.filter(Boolean).map((n) => `“${n}”`);
  if (!nomes.length) return [];
  if (nomes.length === 1) return [{ texto: `O anexo ${ditos[0] ?? ""} não foi para o PDF novo`.replace("  ", " ") }];
  // Muitos nomes ninguém lê.
  return [{ texto: ditos.length === nomes.length && nomes.length <= 3 ? `Os anexos ${emLista.format(ditos)} não foram para o PDF novo` : `${nomes.length} anexos não foram para o PDF novo` }];
}

/** `arquivo`: o nome dele, quando são vários. */
export function valeConferir({ convertido: c, comAnotacoes }: Omit<EmPdfA, "pdf">, arquivo?: string): Conferir[] {
  const linhas: Conferir[] = c.jaEra
    ? // Sozinho, isto se diz no alto. Entre outros, o que vai com o nome novo é o próprio arquivo.
      arquivo === undefined
      ? []
      : [{ texto: "Já era PDF/A, e a cópia é igual" }]
    : [
        ...aConferir(c.emBranco.map((pagina) => ({ aviso: "pagina-em-branco" as const, fonte: 0, pagina }))),
        ...daPagina(c.imagens, "A página virou imagem", "As páginas viraram imagem"),
        ...daPagina(c.semLetra, "Um texto saiu em branco, porque falta a letra dele", "Alguns textos saíram em branco, porque falta a letra deles"),
        ...daPagina(c.parecidas, "A letra foi trocada por uma parecida", "A letra foi trocada por uma parecida"),
        ...aConferir([...(c.assinatura ? [{ aviso: "sem-assinatura" as const, fonte: 0 }] : []), ...(c.senha ? [{ aviso: "sem-senha" as const, fonte: 0 }] : [])]),
        ...(c.contas ? [{ texto: "O formulário não faz mais contas sozinho, e os botões dele não funcionam" }] : []),
        ...daPagina(c.midia, "O som ou o vídeo não toca mais", "Os sons e os vídeos não tocam mais"),
        ...(c.links.length ? [{ texto: c.links.length > 1 ? "Alguns links não funcionam mais" : "Um link não funciona mais", paginas: [...new Set(c.links)].filter(Boolean) }] : []),
        ...dosAnexos(c.anexos),
        ...daPagina(c.escondidas, "Uma anotação escondida não foi para o PDF novo", "As anotações escondidas não foram para o PDF novo"),
        ...daPagina(c.camposEscondidos, "Um campo escondido do formulário saiu da página", "Os campos escondidos do formulário saíram das páginas"),
        // Num formulário, o que se fazia sozinho eram as contas, e isso já se disse.
        ...(c.comandos && !c.contas ? [{ texto: "Os comandos automáticos do PDF não foram para o PDF novo" }] : []),
        ...(c.papel ? [{ texto: "A impressão pode sair diferente do original" }] : []),
      ];
  if (!comAnotacoes) linhas.push(...aConferir([{ aviso: "sem-anotacoes", fonte: 0 }]));
  return arquivo === undefined ? linhas : linhas.map((l) => ({ ...l, arquivo }));
}
