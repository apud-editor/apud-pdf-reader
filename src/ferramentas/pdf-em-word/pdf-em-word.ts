// PDF EM WORD: o que a ferramenta faz com os arquivos da pessoa. Quem converte é src/conversor; quem lê as páginas
// escaneadas, src/reconhecer.
import type { PdfEmWord, ValeConferir } from "../../contratos/conversor.ts";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { lerImagens } from "../../reconhecer/ler-imagens.ts";
import { ErroDaFerramenta, semFinal, type Conferir, type Molde } from "../index.ts";
import { emFrases } from "./conferir.ts";
import { OpcoesDoEscaneado, type OpcoesDoWord } from "./Opcoes.tsx";

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas {
  pdfEmWord: PdfEmWord;
  motor: MotorDeTela;
  criarLeitor(): Promise<LeitorDePaginas>;
}

export const moldeDoWord = ({ pdfEmWord, motor, criarLeitor }: Pecas): Molde<OpcoesDoWord> => ({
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
          const word = await pdfEmWord({
            pdf,
            senha: arquivo.senha,
            paginas,
            reconhecido: opcoes.imagens === "reconhecer" ? imagens.ler : undefined,
            aoAndar: (prontas) => andar(feitas + prontas),
            parar,
          });
          // As que se perderam estão em branco no PDF remontado: o conversor não tem como saber.
          const perdidas = arquivo.perdidas.filter((n) => paginas.includes(n)).map((pagina): ValeConferir => ({ pagina, motivo: "pagina-nao-abriu" }));
          prontos.push(word.arquivo);
          conferir.push(...emFrases([...perdidas, ...word.conferir], { deixouComoImagem: opcoes.imagens === "imagem", arquivo: arquivos.length > 1 ? semFinal(arquivo.nome) : undefined }));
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
      // Se nem abriu, as páginas já foram como imagem.
      await (await (leitor as Promise<LeitorDePaginas> | null)?.catch(() => null))?.fechar();
    }
  },
});

/** O arquivo abriu quando entrou na lista. Se agora não abre, alguém o mudou enquanto isso. */
export function comFrase(erro: unknown): unknown {
  const nome = erro instanceof Error ? erro.name : "";
  if (nome === "PasswordException") return new ErroDaFerramenta("O PDF tem senha.");
  if (nome === "InvalidPDFException") return new ErroDaFerramenta("O PDF está estragado.");
  return erro;
}
