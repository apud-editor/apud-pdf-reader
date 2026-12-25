// "VALE CONFERIR": uma frase curta para cada motivo que o conversor dá, com as páginas juntas.
import type { ValeConferir } from "../../contratos/conversor.ts";
import type { Conferir } from "../index.ts";

type Motivo = ValeConferir["motivo"];
type Frase = [uma: string, varias: string];

/** O que mais atrapalha vem primeiro. */
const FRASES: [Motivo, Frase][] = [
  ["pagina-nao-abriu", ["A página não abriu e ficou em branco", "As páginas não abriram e ficaram em branco"]],
  ["pagina-virou-imagem", ["A página ficou como imagem", "As páginas ficaram como imagem"]],
  ["tabela-incerta", ["As linhas e colunas da tabela", "As linhas e colunas das tabelas"]],
  ["ordem-incerta", ["A ordem dos textos", "A ordem dos textos"]],
  ["formula-virou-imagem", ["A fórmula não dá para editar", "As fórmulas não dão para editar"]],
  ["texto-reconhecido", ["O texto foi lido da imagem", "O texto foi lido das imagens"]],
  ["desenho-virou-imagem", ["As palavras da figura não dão para editar", "As palavras das figuras não dão para editar"]],
  ["letra-trocada", ["A letra foi trocada por uma parecida", "A letra foi trocada por uma parecida"]],
];
/** Quem escolheu "Deixar como imagem" já sabe que ela ficou assim; o que importa é o que não dá para fazer. */
const DE_PROPOSITO: Frase = ["O texto não dá para editar", "O texto não dá para editar"];

/** Mais que isto ninguém confere: ficam de fora os que menos atrapalham. */
const NO_MAXIMO = 4;

export function emFrases(conferir: readonly ValeConferir[], { deixouComoImagem, arquivo }: { deixouComoImagem: boolean; arquivo?: string }): Conferir[] {
  return FRASES.flatMap(([motivo, frase]) => {
    const paginas = [...new Set(conferir.filter((c) => c.motivo === motivo).map((c) => c.pagina))].sort((a, b) => a - b);
    if (!paginas.length) return [];
    const [uma, varias] = motivo === "pagina-virou-imagem" && deixouComoImagem ? DE_PROPOSITO : frase;
    return [{ texto: paginas.length === 1 ? uma : varias, paginas, ...(arquivo !== undefined && { arquivo }) }];
  }).slice(0, NO_MAXIMO);
}
