// PDF EM EXCEL: o que a ferramenta faz com os arquivos da pessoa. Quem acha as tabelas é src/conversor; quem lê as páginas
// escaneadas, src/reconhecer.
import type { PdfEmExcel } from "../../contratos/conversor.ts";
import { ErroDaFerramenta, semFinal, type Molde } from "../index.ts";
import { converterCadaUm, type Leitores } from "../pdf-em-word/cada-um.ts";
import { emFrases } from "../pdf-em-word/conferir.ts";
import { OpcoesDasTabelas, type OpcoesDoExcel } from "./Opcoes.tsx";

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas extends Leitores {
  pdfEmExcel: PdfEmExcel;
}

export const moldeDoExcel = ({ pdfEmExcel, ...leitores }: Pecas): Molde<OpcoesDoExcel> => ({
  aceita: { tipo: "pdf", varios: true },
  paginas: "depois",
  inteiro: true,
  acharImagens: true,
  opcoes: { tabelas: "separadas", idioma: "por" },
  Opcoes: OpcoesDasTabelas,
  frases: { botao: "Converter em Excel", espera: "Convertendo em Excel…", falha: "Não deu para converter", abrir: "Abrir no Excel" },
  selo: "excel",
  abrirAoTerminar: "Abrir no Excel ao terminar",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)}.xlsx`), resumo: `${arquivos.length} arquivos do Excel` }),

  trabalho: ({ opcoes, ...trabalho }) =>
    converterCadaUm(trabalho, leitores, opcoes.idioma, async ({ pedido, perdidas, nome }) => {
      const excel = await pdfEmExcel({ ...pedido, juntas: opcoes.tabelas === "juntas" });
      if (!excel.arquivo) throw new ErroDaFerramenta(nome ? `Nenhuma tabela foi encontrada em “${nome}”.` : "Nenhuma tabela foi encontrada nas páginas.", true);
      return { arquivo: excel.arquivo, conferir: emFrases([...perdidas, ...excel.conferir], { para: "excel", arquivo: nome }) };
    }),
});
