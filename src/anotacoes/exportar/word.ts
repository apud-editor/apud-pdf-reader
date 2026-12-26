// "SÓ AS ANOTAÇÕES, EM WORD": o nome do PDF no alto, uma parte por página com o capítulo como título de verdade, o
// trecho na cor do grifo, o comentário embaixo e as respostas depois dele, com o nome de quem escreveu. Só recebe dados prontos: roda num trabalhador à parte.
import { BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, ShadingType, TabStopType, TextRun, UnderlineType } from "docx";
import { quemEscreveu } from "../conversas.ts";
import { GRIFO, TRACO } from "./cores.ts";
import { escrito, type Item, type Parte } from "./escolhidas.ts";

export interface Imagem {
  /** PNG. */
  dados: Uint8Array;
  /** O tamanho no papel, em pixels de 96 por polegada. */
  largura: number;
  altura: number;
}

export interface ParaOWord {
  titulo: string;
  partes: readonly Parte[];
  /** Das áreas, pelo id. Uma que não se desenhou não está aqui. */
  imagens: ReadonlyMap<string, Imagem>;
}

// A4 com 2,5 cm de margem. O Word mede em vigésimos de ponto.
const FOLHA = { largura: 11906, altura: 16838, margem: 1417 };
const DO_TEXTO = FOLHA.largura - 2 * FOLHA.margem;
/** A figura se afasta da margem o tanto do traço de cor, que assim fica em cima dela. */
const DO_TRACO = 200;
/** Em pixels de 96 por polegada: a figura não passa das margens. */
const CABE = { largura: (DO_TEXTO - DO_TRACO) / 15, altura: (FOLHA.altura - 2 * FOLHA.margem) / 15 - 40 };

/** O Word recusa o arquivo inteiro por um caractere que o XML não aceita, e o texto de um PDF pode trazer um. */
export const limpar = (texto: string) =>
  texto.replace(/\r\n?/g, "\n").replace(/[^\t\n\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "");

/** As linhas do que a pessoa escreveu continuam no mesmo parágrafo. */
const linhas = (texto: string) => limpar(texto).split("\n").map((text, i) => new TextRun({ text, ...(i ? { break: 1 } : {}) }));

const traco = (cor: string) => ({ left: { style: BorderStyle.SINGLE, size: 18, color: cor, space: 8 } });

function paragrafos(item: Item, imagens: ParaOWord["imagens"]): Paragraph[] {
  const a = item.anotacao;
  const { principal, comentario } = escrito(item);
  const respostas = item.respostas.map((r) => new Paragraph({ style: "Resposta", children: [new TextRun({ text: `${limpar(quemEscreveu(r))}: `, bold: true }), ...linhas(r.texto.trim())] }));
  const respondida = respostas.length > 0;
  if (a.tipo === "nota" || a.tipo === "texto") return [new Paragraph({ style: "Anotacao", keepNext: respondida, children: linhas(principal) }), ...respostas];
  const juntos = comentario !== "" || respondida;
  let marcado: Paragraph;
  if (a.tipo === "area") {
    const imagem = imagens.get(a.id);
    const vezes = imagem ? Math.min(1, CABE.largura / imagem.largura, CABE.altura / imagem.altura) : 1;
    marcado = new Paragraph({
      style: "Trecho",
      keepNext: juntos,
      border: a.cor ? traco(TRACO[a.cor]) : undefined,
      indent: a.cor ? { left: DO_TRACO } : undefined,
      spacing: { before: 240, after: 160 },
      children: imagem
        ? [
            new ImageRun({
              type: "png",
              data: imagem.dados,
              transformation: { width: imagem.largura * vezes, height: imagem.altura * vezes },
              altText: { name: "Área marcada", title: "Área marcada", description: `Área marcada na página ${a.pagina}` },
            }),
          ]
        : [new TextRun(principal)],
    });
  } else {
    const cara =
      a.tipo === "sublinhado"
        ? { underline: { type: UnderlineType.SINGLE } }
        : a.cor
          ? { shading: { type: ShadingType.CLEAR, fill: GRIFO[a.cor], color: "auto" } }
          : {};
    marcado = new Paragraph({ style: "Trecho", keepNext: juntos, children: [new TextRun({ text: limpar(principal), ...cara })] });
  }
  return [marcado, ...(comentario ? [new Paragraph({ style: "Comentario", keepNext: respondida, children: linhas(comentario) })] : []), ...respostas];
}

/** Os mesmos títulos do painel, com a página à direita. Sem sumário, a página é o título. */
function titulo({ pagina, capitulo }: Parte): Paragraph {
  const children =
    pagina === null
      ? [new TextRun("Sobre o PDF")]
      : capitulo === null
        ? [new TextRun(`Página ${pagina}`)]
        : [new TextRun(limpar(capitulo)), new TextRun({ text: `\tp. ${pagina}`, style: "NumeroDaPagina" })];
  return new Paragraph({ heading: HeadingLevel.HEADING_1, tabStops: [{ type: TabStopType.RIGHT, position: DO_TEXTO }], children });
}

export function montarWord({ titulo: nome, partes, imagens }: ParaOWord): Promise<ArrayBuffer> {
  const documento = new Document({
    title: limpar(nome),
    creator: "",
    lastModifiedBy: "",
    description: "",
    // Sem isto, o Word abre em "Modo de Compatibilidade".
    compatibility: { version: 15 },
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22, language: { value: "pt-BR" } } },
        title: { run: { font: "Calibri", size: 40, bold: true }, paragraph: { spacing: { after: 240 } } },
        heading1: { run: { font: "Calibri", size: 26, bold: true, color: "262626" }, paragraph: { spacing: { before: 360, after: 120 }, keepNext: true, keepLines: true } },
      },
      paragraphStyles: [
        { id: "Trecho", name: "Trecho", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Georgia" }, paragraph: { spacing: { before: 160, after: 80, line: 276, lineRule: "auto" } } },
        { id: "Comentario", name: "Comentário", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: 20 }, paragraph: { indent: { left: 360 }, shading: { type: ShadingType.CLEAR, fill: "f2f2f2", color: "auto" }, spacing: { after: 120 } } },
        { id: "Resposta", name: "Resposta", basedOn: "Comentario", next: "Normal", quickFormat: true, paragraph: { indent: { left: 720 } } },
        { id: "Anotacao", name: "Anotação", basedOn: "Normal", next: "Normal", quickFormat: true, paragraph: { spacing: { before: 160, after: 80 } } },
      ],
      characterStyles: [{ id: "NumeroDaPagina", name: "Número da página", run: { size: 20, bold: false, color: "545454" } }],
    },
    sections: [
      {
        properties: { page: { size: { width: FOLHA.largura, height: FOLHA.altura }, margin: { top: FOLHA.margem, bottom: FOLHA.margem, left: FOLHA.margem, right: FOLHA.margem } } },
        children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(limpar(nome))] }), ...partes.flatMap((p) => [titulo(p), ...p.itens.flatMap((i) => paragrafos(i, imagens))])],
      },
    ],
  });
  return Packer.toArrayBuffer(documento);
}
