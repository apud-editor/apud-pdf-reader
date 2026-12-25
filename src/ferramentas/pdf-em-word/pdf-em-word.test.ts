import { beforeEach, expect, it, vi } from "vitest";
import type { PdfEmWord, ValeConferir } from "../../contratos/conversor.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { apoioDeMentira, escolhido, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { Sessao } from "../molde/sessao.ts";
import { emFrases } from "./conferir.ts";
import { quaisSaoImagem } from "./Opcoes.tsx";
import { moldeDoWord } from "./pdf-em-word.ts";

const CASA = "C:\\Casa\\";
let apoio: ApoioDeMentira;
let pedidos: Parameters<PdfEmWord>[0][];
let leitores: number;
let fechados: number;
let lidas: number[];
/** O que o conversor de mentira diz: as páginas que são imagem e o que avisar. */
let imagens: number[];
let avisos: ValeConferir[];

const leitor = (): LeitorDePaginas => ({
  trabalhadores: 2,
  lerPagina: async () => ({ blocos: [], giro: 90, inclinacao: 0 }),
  ler: async () => [],
  fechar: async () => void fechados++,
});
const converter: PdfEmWord = async (pedido) => {
  pedidos.push(pedido);
  for (const [i, pagina] of pedido.paginas!.entries()) {
    pedido.parar?.throwIfAborted();
    if (imagens.includes(pagina) && (await pedido.reconhecido?.(pagina))?.giro === 90) lidas.push(pagina);
    pedido.aoAndar?.(i + 1, pedido.paginas!.length);
  }
  return { arquivo: new Blob(["word"]), conferir: avisos };
};

beforeEach(() => {
  apoio = apoioDeMentira({ [`${CASA}Horta.pdf`]: "6", [`${CASA}Contrato.pdf`]: "2", [`${CASA}Banco.pdf`]: "senha:abc:3" });
  [pedidos, leitores, fechados, lidas, imagens, avisos] = [[], 0, 0, [], [], []];
  vi.stubGlobal("createImageBitmap", async () => ({ close: () => {} }));
});

async function nova(...nomes: string[]) {
  const sessao = new Sessao(moldeDoWord({ pdfEmWord: (p) => converter(p), motor: motorDeMentira, criarLeitor: async () => (leitores++, leitor()) }), apoio);
  sessao.receber(nomes.map((n) => escolhido(CASA + n)));
  await vi.waitFor(() => expect(sessao.estado.arquivos.every((a) => a.estado !== "lendo")).toBe(true));
  return sessao;
}

it("converte cada arquivo só com as páginas escolhidas e a senha dada, e conta as páginas de todos", async () => {
  const s = await nova("Horta.pdf");
  s.mudarQuais("algumas");
  s.escrever("2-3, 5");
  await s.comecar();
  expect(pedidos[0]!.paginas).toEqual([2, 3, 5]);
  expect(s.estado.feito!.resumo).toBe("Horta.docx");

  const varios = await nova("Horta.pdf", "Banco.pdf");
  varios.darSenha(varios.estado.arquivos[1]!.id, "abc");
  await vi.waitFor(() => expect(varios.podeIr()).toBe(true));
  await varios.comecar();
  expect(pedidos[2]).toMatchObject({ senha: "abc", paginas: [1, 2, 3] });
  expect(varios.estado.andamento).toMatchObject({ prontas: 9, total: 9 });
  expect(varios.estado.feito!.resumo).toBe("2 arquivos do Word");
});

it("o escaneado: um leitor só para todos os arquivos, fechado no fim, e nenhum se não houver o que ler", async () => {
  await (await nova("Horta.pdf")).comecar();
  expect(leitores).toBe(0);
  imagens = [1, 2];
  const dois = await nova("Horta.pdf", "Contrato.pdf");
  const abertos = motorDeMentira.abertos;
  await dois.comecar();
  // O que se abriu para desenhar as páginas também se fechou.
  expect(motorDeMentira.abertos).toBe(abertos);
  expect(lidas).toEqual([1, 2, 1, 2]);
  expect([leitores, fechados]).toEqual([1, 1]);
  // "Deixar como imagem" nem pergunta.
  const s = await nova("Horta.pdf");
  s.mudarOpcoes({ imagens: "imagem" });
  await s.comecar();
  expect(pedidos.at(-1)!.reconhecido).toBeUndefined();
  expect(leitores).toBe(1);
});

it("se o leitor não abre, a página vai como imagem em vez de sumir", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  imagens = [1];
  let veio: unknown = "nada";
  const s = new Sessao(
    moldeDoWord({ pdfEmWord: async (p) => ((veio = await p.reconhecido!(1)), { arquivo: new Blob(["w"]), conferir: [] }), motor: motorDeMentira, criarLeitor: () => Promise.reject(new Error("faltou a peça")) }),
    apoio,
  );
  s.receber([escolhido(`${CASA}Contrato.pdf`)]);
  await vi.waitFor(() => expect(s.podeIr()).toBe(true));
  await s.comecar();
  expect(s.estado.fase).toBe("pronto");
  expect(veio).toBeNull();
});

it("o disco cheio não faz converter outra vez: 'Tentar de novo' só grava", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { ErroAoSalvar } = await import("../../ponte/salvar.ts");
  const s = await nova("Horta.pdf");
  vi.spyOn(apoio.salvador, "salvar").mockRejectedValueOnce(new ErroAoSalvar("sem-espaco", "Horta.docx"));
  await s.comecar();
  expect(s.estado.falha!.frase).toBe("O disco está cheio. Libere espaço e tente de novo.");
  await s.comecar();
  expect(s.estado.fase).toBe("pronto");
  expect(pedidos).toHaveLength(1);
});

it("o PDF que muda no meio diz o motivo", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const s = await nova("Horta.pdf");
  apoio.disco.delete(`${CASA}Horta.pdf`);
  await s.comecar();
  expect(s.estado.falha!.frase).toBe("O PDF não está mais na pasta.");
});

it("vale conferir: junta as páginas do mesmo motivo, do que mais atrapalha para o que menos, no máximo quatro", () => {
  const v = (motivo: ValeConferir["motivo"], ...paginas: number[]) => paginas.map((pagina) => ({ motivo, pagina }));
  expect(emFrases([...v("letra-trocada", 1), ...v("tabela-incerta", 4, 2, 4), ...v("pagina-nao-abriu", 3)], { deixouComoImagem: false })).toEqual([
    { texto: "A página não abriu e ficou em branco", paginas: [3] },
    { texto: "As linhas e colunas das tabelas", paginas: [2, 4] },
    { texto: "A letra foi trocada por uma parecida", paginas: [1] },
  ]);
  expect(emFrases(v("pagina-virou-imagem", 1, 2), { deixouComoImagem: true, arquivo: "Horta" })).toEqual([{ texto: "O texto não dá para editar", paginas: [1, 2], arquivo: "Horta" }]);
  expect(emFrases([...v("letra-trocada", 1), ...v("desenho-virou-imagem", 1), ...v("texto-reconhecido", 1), ...v("ordem-incerta", 1), ...v("tabela-incerta", 1)], { deixouComoImagem: false }).at(-1)!.texto).toBe("As palavras da figura não dão para editar");
  // A fórmula vem depois da ordem, no singular e no plural.
  expect(emFrases([...v("letra-trocada", 1), ...v("formula-virou-imagem", 1), ...v("ordem-incerta", 1)], { deixouComoImagem: false })[1]).toEqual({ texto: "A fórmula não dá para editar", paginas: [1] });
  expect(emFrases(v("formula-virou-imagem", 1, 2), { deixouComoImagem: false })).toEqual([{ texto: "As fórmulas não dão para editar", paginas: [1, 2] }]);
});

it("diz quais páginas são imagem, contando só as escolhidas", () => {
  const a = (paginas: number, imagens?: number[], escaneado = false) => ({ id: "", caminho: "", nome: "", estado: "pronto" as const, paginas, escaneado, imagens });
  const diz = (paginas: number[] | null, ...arquivos: ReturnType<typeof a>[]) => quaisSaoImagem({ arquivos, paginas });
  expect(diz(null, a(3, []))).toBeNull();
  expect(diz(null, a(3))).toBeNull();
  // Ainda procurando: a amostra já disse que nenhuma tem texto.
  expect(diz(null, a(3, undefined, true))).toBe("As páginas são imagens");
  expect(diz(null, a(1, [1]))).toBe("A página é uma imagem");
  expect(diz(null, a(9, [2]))).toBe("A página 2 é uma imagem");
  expect(diz(null, a(9, [2, 5, 7]))).toBe("As páginas 2, 5 e 7 são imagens");
  expect(diz(null, a(9, [2, 5, 7, 8]))).toBe("4 páginas são imagens");
  expect(diz([1, 3], a(9, [2]))).toBeNull();
  expect(diz([2], a(9, [2]))).toBe("A página é uma imagem");
  expect(diz(null, a(2, [1, 2]), a(3, []))).toBe("2 páginas são imagens");
  expect(diz(null, a(2, [2]), a(3, []))).toBe("1 página é uma imagem");
});
