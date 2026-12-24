// O programa de mentira para os testes das ferramentas: PDFs que são só um texto, e um salvador que guarda na memória.
import { ErroAoAbrir, type MotorDeTela, type PdfAberto } from "../contratos/pdf.ts";
import { salvadorDeMentira } from "../ponte/salvar.ts";
import type { Apoio } from "./molde/sessao.ts";

const texto = new TextDecoder();
export const bytes = (oque: string) => new TextEncoder().encode(oque);

/** O conteúdo de um PDF de mentira é o número de páginas; "senha:abc:3" pede a senha "abc", e "x" está estragado. */
export const motorDeMentira: MotorDeTela & { abertos: number } = {
  abertos: 0,
  async abrir(dados, senha) {
    const partes = texto.decode(dados).split(":");
    if (partes[0] === "senha" && senha !== partes[1]) throw new ErroAoAbrir(senha ? "senha-errada" : "pede-senha");
    const paginas = Number(partes.at(-1));
    if (!paginas) throw new ErroAoAbrir("estragado");
    motorDeMentira.abertos++;
    return {
      paginas,
      pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
      desenhar: async (_n: number, tela: HTMLCanvasElement, escala: number) => void ((tela.width = 600 * escala), (tela.height = 800 * escala)),
      texto: async () => [{ texto: "Horta", quadro: { x1: 0, y1: 0, x2: 1, y2: 1 }, fimDaLinha: true }],
      fechar: async () => void motorDeMentira.abertos--,
    } as unknown as PdfAberto;
  },
};

export interface ApoioDeMentira extends Apoio {
  salvador: ReturnType<typeof salvadorDeMentira>;
  /** Do caminho para o conteúdo. */
  disco: Map<string, string>;
  abertosAqui: string[];
  naPasta: string[];
}

export function apoioDeMentira(disco: Record<string, string>, usados: string[] = []): ApoioDeMentira {
  let contador = 0;
  const apoio: ApoioDeMentira = {
    motor: motorDeMentira,
    disco: new Map(Object.entries(disco)),
    abertosAqui: [],
    naPasta: [],
    async ler(_tipo, caminho) {
      const conteudo = apoio.disco.get(caminho);
      if (conteudo === undefined) throw "sumiu";
      return bytes(conteudo).buffer;
    },
    salvador: salvadorDeMentira(usados, () => `memoria:${++contador}`),
    abrirPdf: (_caminho, nome) => void apoio.abertosAqui.push(nome),
    mostrarNaPasta: async (caminho) => void apoio.naPasta.push(caminho),
    menorEspera: 0,
  };
  return apoio;
}

export const escolhido = (caminho: string) => ({ caminho, nome: caminho.split("\\").at(-1)! });
