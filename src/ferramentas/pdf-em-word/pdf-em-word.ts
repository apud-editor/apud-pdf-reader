// PDF EM WORD: o que a ferramenta faz com os arquivos da pessoa. Quem converte é src/conversor; quem lê as páginas
// escaneadas, src/reconhecer.
import type { PdfEmWord } from "../../contratos/conversor.ts";
import { semFinal, type Molde } from "../index.ts";
import { converterCadaUm, type Leitores } from "./cada-um.ts";
import { emFrases } from "./conferir.ts";
import { OpcoesDoEscaneado, type OpcoesDoWord } from "./Opcoes.tsx";

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas extends Leitores {
  pdfEmWord: PdfEmWord;
}

export const moldeDoWord = ({ pdfEmWord, ...leitores }: Pecas): Molde<OpcoesDoWord> => ({
  aceita: { tipo: "pdf", varios: true },
  paginas: true,
  inteiro: true,
  acharImagens: true,
  opcoes: { imagens: "reconhecer", idioma: "por" },
  Opcoes: OpcoesDoEscaneado,
  frases: { botao: "Converter em Word", espera: "Convertendo em Word…", falha: "Não deu para converter", abrir: "Abrir no Word" },
  selo: "word",
  abrirAoTerminar: "Abrir no Word ao terminar",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)}.docx`), resumo: `${arquivos.length} arquivos do Word` }),

  trabalho: ({ opcoes, ...trabalho }) =>
    converterCadaUm(trabalho, leitores, opcoes.idioma, async ({ pedido, perdidas, nome }) => {
      const word = await pdfEmWord({ ...pedido, reconhecido: opcoes.imagens === "reconhecer" ? pedido.reconhecido : undefined });
      return { arquivo: word.arquivo, conferir: emFrases([...perdidas, ...word.conferir], { deixouComoImagem: opcoes.imagens === "imagem", arquivo: nome }) };
    }),
});
