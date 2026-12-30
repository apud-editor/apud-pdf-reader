// UM ARQUIVO DO WORD NA LISTA de uma ferramenta: que tipo de Word ele é, e a primeira página dele. O conversor só se
// carrega aqui, quando alguém escolhe um.
import type { Pagina } from "../../contratos/pdf.ts";
import type { Aberto } from "./prateleira.ts";
import type { Problema } from "./tipos.ts";

export class ErroDoWord extends Error {
  constructor(readonly problema: Problema) {
    super(problema);
    this.name = "ErroDoWord";
  }
}

/** Uma folha A4, em pontos: o que se mostra quando a página só se conhece no Word. */
const A4 = { largura: 595, altura: 842 };

/** `temWord`: se o Word está neste computador. Sem ele, um .doc antigo não se converte. */
export async function abrirWord(dados: ArrayBuffer, temWord: () => Promise<boolean>): Promise<Aberto> {
  const bytes = new Uint8Array(dados);
  const { queWordE, wordEmFolhas, desenharFolha, NaoEDoWord } = await import("../../conversor/word/index.ts");
  const que = queWordE(bytes);
  if (que === "nenhum") throw new ErroDoWord("nao-serve");
  if (que === "com-senha") throw new ErroDoWord("pede-senha");
  if (que === "doc" && !(await temWord())) throw new ErroDoWord("sem-word");
  let desenho: Awaited<ReturnType<typeof desenharFolha>> | null = null;
  let temMais = false;
  if (que === "docx") {
    try {
      const folhas = await wordEmFolhas(bytes, { ateAPagina: 1 });
      temMais = folhas.temMais;
      desenho = await desenharFolha(folhas);
    } catch (erro) {
      if (erro instanceof NaoEDoWord) throw new ErroDoWord(erro.porque === "grande-demais" ? "outro" : erro.porque);
      // Sem a capa, ainda se converte.
      console.error("a capa do Word:", erro);
    }
  }
  const { largura, altura } = desenho ?? A4;
  const pagina: Pagina = { numero: 1, largura, altura, giro: 0 };
  return {
    paginas: 1,
    word: { tamanho: bytes.byteLength, temMais },
    pagina: async () => pagina,
    async desenhar(_numero, tela, escala, parar) {
      if (parar?.aborted) return;
      if (desenho) return desenho.desenhar(tela, escala);
      [tela.width, tela.height] = [Math.round(largura * escala), Math.round(altura * escala)];
    },
    texto: async () => [],
    fechar: async () => {},
  };
}
