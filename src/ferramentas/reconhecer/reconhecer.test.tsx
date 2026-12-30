import { beforeEach, expect, it, vi } from "vitest";
import type { MotorDeTela, PdfAberto, Trecho } from "../../contratos/pdf.ts";
import type { Idioma, LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import type { PaginaComTexto, TextoNoPdf } from "../../ponte/reconhecido.ts";
import { apoioDeMentira, escolhido, type ApoioDeMentira } from "../para-testes.ts";
import { Sessao } from "../molde/sessao.ts";
import { reconhecer } from "./reconhecer.tsx";

const CASA = "C:\\Casa\\";
const FOLHA = { x1: 0, y1: 0, x2: 600, y2: 800 };

/** Cada letra do conteúdo é uma página: "t" tem texto, "i" é imagem, "b" está em branco, "m" é letra de mão. */
const motor: MotorDeTela & { abertos: number } = {
  abertos: 0,
  async abrir(dados) {
    const paginas = new TextDecoder().decode(dados).split(" ")[0]!;
    motor.abertos++;
    const texto = async (n: number): Promise<Trecho[]> => (paginas[n - 1] === "t" ? [{ texto: escrito, quadro: FOLHA, fimDaLinha: true }] : []);
    return {
      paginas: paginas.length,
      pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
      desenhar: async (n: number, tela: HTMLCanvasElement) => void ((tela.width = n), (tela.height = 100)),
      fotos: (n: number) => (paginas[n - 1] === "t" ? [] : [FOLHA]),
      texto,
      informacoes: async () => ({ idioma: "en-GB" }),
      fechar: async () => void motor.abertos--,
    } as unknown as PdfAberto;
  },
};

/** O que está escrito em cada página que tem texto. */
let escrito = "";
let apoio: ApoioDeMentira;
let paginas = "";
let idiomas: Idioma[];
let postas: { paginas: readonly PaginaComTexto[]; senha: string }[];
let fechados: number;
let anotacoesForam: boolean;
const palavra = (texto: string, certeza: number) => ({ texto, x1: 10, y1: 10, x2: 60, y2: 20, certeza });

const criarLeitor = async (): Promise<LeitorDePaginas> => ({
  trabalhadores: 2,
  // A largura da imagem de mentira é o número da página.
  lerPagina: async (imagem, idioma) => {
    idiomas.push(idioma);
    const qual = paginas[(imagem as ImageBitmap).width - 1];
    return { giro: 0, inclinacao: 0, blocos: qual === "b" ? [] : [{ linhas: [{ palavras: [palavra("tomate", qual === "m" ? 40 : 95)] }] }] };
  },
  ler: async () => [],
  fechar: async () => void fechados++,
});
const textoNoPdf: TextoNoPdf = {
  preparar: async () => {},
  por: async (pdf, senha, lidas) => (postas.push({ paginas: lidas, senha }), pdf.slice()),
};

async function nova(conteudo: string, pecas: Partial<Parameters<typeof reconhecer>[0]> = {}) {
  paginas = conteudo;
  apoio = { ...apoioDeMentira({ [`${CASA}carta_1978.pdf`]: conteudo }), motor };
  const sessao = new Sessao(reconhecer({ textoNoPdf, motor, criarLeitor, temTudo: () => anotacoesForam, ...pecas }), apoio);
  sessao.receber([escolhido(`${CASA}carta_1978.pdf`)]);
  await vi.waitFor(() => expect(sessao.estado.arquivos[0]!.imagens).toBeDefined());
  return sessao;
}

beforeEach(() => {
  escrito = "O que já estava escrito nesta página";
  [idiomas, postas, fechados, anotacoesForam, motor.abertos] = [[], [], 0, true, 0];
  vi.stubGlobal("createImageBitmap", async (tela: HTMLCanvasElement) => ({ width: tela.width, height: tela.height, close: () => {} }));
});

it("lê só as páginas que são imagem, no idioma do PDF, e a cópia tem o nome certo", async () => {
  const s = await nova("titb");
  expect(s.estado.arquivos[0]!.imagens).toEqual([2, 4]);
  await s.comecar();
  expect(s.estado.feito!.resumo).toBe("carta_1978 (com texto).pdf");
  expect(postas[0]!.paginas.map((p) => [p.pagina, p.linhas[0]!.palavras[0]![0]])).toEqual([[2, "tomate"]]);
  expect(new Set(idiomas)).toEqual(new Set(["eng"]));
  // A página em branco não é um problema que a pessoa precise conferir.
  expect(s.estado.feito!.conferir).toEqual([]);
  expect(s.estado.andamento.prontas).toBe(4);
  expect(fechados).toBe(1);
});

it("o idioma que a pessoa escolhe vale mais que o do PDF, e outro PDF começa de novo", async () => {
  const s = await nova("ii");
  s.mudarOpcoes({ idioma: "spa" });
  await s.comecar();
  expect(new Set(idiomas)).toEqual(new Set(["spa"]));
  expect(s.estado.opcoes.idioma).toBeNull();
});

it("num PDF misturado, o idioma é o das páginas que já têm texto, e não o que o PDF diz; a escolha da pessoa vale mais que os dois", async () => {
  escrito = "La mairie informe les habitants que les travaux de la rue du Moulin commenceront lundi et dureront trois semaines. Pendant cette période, il ne sera pas possible de se garer devant les commerces, et le bus s'arrêtera sur la place.";
  const s = await nova("iti");
  await s.comecar();
  expect(new Set(idiomas)).toEqual(new Set(["fra"]));

  idiomas = [];
  const outra = await nova("iti");
  outra.mudarOpcoes({ idioma: "por" });
  await outra.comecar();
  expect(new Set(idiomas)).toEqual(new Set(["por"]));
});

it("o PDF que já tem texto em todas as páginas não tem o que fazer", async () => {
  const s = await nova("ttt");
  expect(s.podeIr()).toBe(false);
});

it("letra de mão: nenhuma palavra inventada, e a pessoa fica sabendo qual página", async () => {
  const s = await nova("im");
  await s.comecar();
  expect(postas[0]!.paginas.map((p) => p.pagina)).toEqual([1]);
  expect(s.estado.feito!.conferir).toEqual([{ texto: "A página ficou sem texto", paginas: [2] }]);
});

it("sem nenhuma palavra, nada se salva", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const s = await nova("mb");
  await s.comecar();
  expect(s.estado.falha!.frase).toBe("Nenhuma palavra foi encontrada nas páginas.");
  expect(postas).toEqual([]);
  expect(fechados).toBe(1);
});

it("o assinado se recusa antes de ler as páginas, e o que não foi para a cópia se diz", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const assinado = await nova("ii", { textoNoPdf: { ...textoNoPdf, preparar: () => Promise.reject(new ErroDaOficina("assinado")) } });
  await assinado.comecar();
  expect(assinado.estado.falha!.frase).toBe("O PDF tem uma assinatura digital, que se perderia.");
  expect(idiomas).toEqual([]);

  anotacoesForam = false;
  const s = await nova("i");
  await s.comecar();
  expect(s.estado.feito!.conferir).toEqual([{ texto: "As anotações que faltava gravar não foram para o PDF novo" }]);
});

it("cancelar no meio para a leitura e não deixa nada aberto", async () => {
  let ler!: () => void;
  const lento = async (): Promise<LeitorDePaginas> => ({
    ...(await criarLeitor()),
    lerPagina: (_i, _idioma, parar) => new Promise((_, nao) => (ler(), parar!.addEventListener("abort", () => nao(parar!.reason as Error)))),
  });
  const s = await nova("iii", { criarLeitor: lento });
  const antes = motor.abertos;
  const lendo = new Promise<void>((r) => (ler = r));
  const fim = s.comecar();
  await lendo;
  s.cancelar();
  await fim;
  expect(s.estado.fase).toBe("escolher");
  await vi.waitFor(() => expect([motor.abertos, fechados]).toEqual([antes, 1]));
  expect(postas).toEqual([]);
});
