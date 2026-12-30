// PDF EM EXCEL: o que a ferramenta faz com os arquivos da pessoa. Quem acha as tabelas é src/conversor; quem lê as páginas
// escaneadas, src/reconhecer.
import type { PdfEmExcel, ValeConferir } from "../../contratos/conversor.ts";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { lerImagens } from "../../reconhecer/ler-imagens.ts";
import { ErroDaFerramenta, semFinal, type Conferir, type Molde } from "../index.ts";
import { emFrases } from "../pdf-em-word/conferir.ts";
import { comFrase } from "../pdf-em-word/pdf-em-word.ts";
import { OpcoesDasTabelas, type OpcoesDoExcel } from "./Opcoes.tsx";

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas {
  pdfEmExcel: PdfEmExcel;
  motor: MotorDeTela;
  criarLeitor(): Promise<LeitorDePaginas>;
}

export const moldeDoExcel = ({ pdfEmExcel, motor, criarLeitor }: Pecas): Molde<OpcoesDoExcel> => ({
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

  async trabalho({ arquivos, opcoes, andar, parar }) {
    const prontos: Blob[] = [];
    const conferir: Conferir[] = [];
    let feitas = 0;
    // Um leitor para o trabalho todo, e só se aparecer uma página para ler.
    let leitor: Promise<LeitorDePaginas> | null = null;
    andar(0);
    try {
      for (const arquivo of arquivos) {
        parar.throwIfAborted();
        const nome = arquivos.length > 1 ? semFinal(arquivo.nome) : undefined;
        const pdf = await arquivo.ler();
        const paginas = [...arquivo.paginas];
        const imagens = lerImagens({
          abrir: () => motor.abrir(pdf, arquivo.senha),
          leitor: () => (leitor ??= criarLeitor()),
          idioma: opcoes.idioma,
          imagens: () => arquivo.imagens?.filter((n) => paginas.includes(n)) ?? [],
          parar,
        });
        try {
          const excel = await pdfEmExcel({ pdf, senha: arquivo.senha, paginas, juntas: opcoes.tabelas === "juntas", reconhecido: imagens.ler, aoAndar: (prontas) => andar(feitas + prontas), parar });
          if (!excel.arquivo) throw new ErroDaFerramenta(nome ? `Nenhuma tabela foi encontrada em “${nome}”.` : "Nenhuma tabela foi encontrada nas páginas.", true);
          // As que se perderam estão em branco no PDF remontado: o conversor não tem como saber.
          const perdidas = arquivo.perdidas.filter((n) => paginas.includes(n)).map((pagina): ValeConferir => ({ pagina, motivo: "pagina-nao-abriu" }));
          prontos.push(excel.arquivo);
          conferir.push(...emFrases([...perdidas, ...excel.conferir], { para: "excel", arquivo: nome }));
        } catch (erro) {
          parar.throwIfAborted();
          throw comFrase(erro);
        } finally {
          await imagens.fechar();
        }
        feitas += paginas.length;
      }
      return { arquivos: prontos, conferir };
    } finally {
      await (await (leitor as Promise<LeitorDePaginas> | null)?.catch(() => null))?.fechar();
    }
  },
});
