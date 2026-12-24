// Um PDF de mentira com texto de verdade, para os testes desta pasta: três páginas, três linhas em cada uma.
import type { Grifo } from "../../contratos/anotacoes.ts";
import type { Pagina, PdfAberto, Trecho } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";

const LINHAS = [
  ["A horta começa pela luz.", "Observe a janela por um dia.", "Anote a hora do sol."],
  ["O vento seca a terra.", "Encoste os vasos na parede.", "Regue de manhã cedo."],
  ["Um regador pequeno basta.", "A hortelã vai longe.", "Colha sempre as pontas."],
];

const trecho = (texto: string, i: number): Trecho => ({ texto, quadro: { x1: 72, y1: 700 - 20 * i, x2: 72 + 6 * texto.length, y2: 712 - 20 * i }, fimDaLinha: true });

export const pdfDeMentira = () =>
  ({
    paginas: 3,
    temSenha: false,
    pagina: async (numero: number): Promise<Pagina> => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async (numero: number) => LINHAS[numero - 1]!.map(trecho),
    fechar: async () => {},
  }) as unknown as PdfAberto;

export const leituraDeMentira = (anotacoes = new LojaNaMemoria()) =>
  ({ caminho: "C:\\horta.pdf", nome: "horta.pdf", pdf: pdfDeMentira(), anotacoes, escaneado: false }) as Leitura & { anotacoes: LojaNaMemoria };

export const grifo = (id: string, mais: Partial<Grifo> = {}): Grifo => ({
  tipo: "grifo", id, autor: "", criadaEm: "2026-12-24T10:00:00Z", mudadaEm: "2026-12-24T10:00:00Z", deFora: false,
  pagina: 1, quadros: [{ x1: 72, y1: 700, x2: 200, y2: 712 }], trecho: "A horta", comentario: "", cor: "amarelo", ...mais,
});
