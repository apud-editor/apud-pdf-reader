import { beforeEach, expect, it, vi } from "vitest";
import type { PdfEmExcel, ValeConferir } from "../../contratos/conversor.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { apoioDeMentira, escolhido, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { Sessao } from "../molde/sessao.ts";
import { emFrases } from "../pdf-em-word/conferir.ts";
import { moldeDoExcel } from "./pdf-em-excel.ts";

const CASA = "C:\\Casa\\";
let apoio: ApoioDeMentira;
let pedidos: Parameters<PdfEmExcel>[0][];
let leitores: number;
let fechados: number;
let imagens: number[];
let avisos: ValeConferir[];
/** Quantas tabelas cada PDF tem, na ordem em que são convertidos. */
let tabelas: number[];

const leitor = (): LeitorDePaginas => ({ trabalhadores: 2, lerPagina: async () => ({ blocos: [], giro: 0, inclinacao: 0 }), ler: async () => [], fechar: async () => void fechados++ });
const converter: PdfEmExcel = async (pedido) => {
  pedidos.push(pedido);
  for (const [i, pagina] of pedido.paginas!.entries()) {
    if (imagens.includes(pagina)) await pedido.reconhecido?.(pagina);
    pedido.aoAndar?.(i + 1, pedido.paginas!.length);
  }
  const quantas = tabelas.shift() ?? 1;
  return { arquivo: quantas ? new Blob(["excel"]) : null, tabelas: quantas, conferir: avisos };
};

beforeEach(() => {
  apoio = apoioDeMentira({ [`${CASA}Extrato.pdf`]: "6", [`${CASA}Contrato.pdf`]: "2" });
  [pedidos, leitores, fechados, imagens, avisos, tabelas] = [[], 0, 0, [], [], []];
  vi.stubGlobal("createImageBitmap", async () => ({ close: () => {} }));
});

async function nova(...nomes: string[]) {
  const sessao = new Sessao(moldeDoExcel({ pdfEmExcel: converter, motor: motorDeMentira, criarLeitor: async () => (leitores++, leitor()) }), apoio);
  sessao.receber(nomes.map((n) => escolhido(CASA + n)));
  await vi.waitFor(() => expect(sessao.podeIr()).toBe(true));
  return sessao;
}

it("um .xlsx para cada PDF, com as páginas e o jeito escolhidos", async () => {
  const s = await nova("Extrato.pdf");
  s.mudarQuais("algumas");
  s.escrever("2-3");
  s.mudarOpcoes({ tabelas: "juntas" });
  await s.comecar();
  expect(pedidos[0]).toMatchObject({ paginas: [2, 3], juntas: true });
  expect(s.estado.feito!.resumo).toBe("Extrato.xlsx");
  const dois = await nova("Extrato.pdf", "Contrato.pdf");
  await dois.comecar();
  expect(pedidos.at(-1)!.juntas).toBe(false);
  expect(dois.estado.feito!.resumo).toBe("2 arquivos do Excel");
});

it("sem tabela nenhuma não se grava nada, e 'Tentar de novo' volta para as escolhas", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  tabelas = [0];
  const s = await nova("Contrato.pdf");
  await s.comecar();
  expect(s.estado.falha).toMatchObject({ frase: "Nenhuma tabela foi encontrada nas páginas.", escolhaResolve: true });
  // Com vários, diz em qual, e o que tinha tabela também não fica gravado pela metade.
  tabelas = [1, 0];
  const dois = await nova("Extrato.pdf", "Contrato.pdf");
  await dois.comecar();
  expect(dois.estado.falha!.frase).toBe("Nenhuma tabela foi encontrada em “Contrato”.");
  expect([...apoio.disco.keys()].filter((c) => c.endsWith(".xlsx"))).toEqual([]);
});

it("a página que é imagem é lida sempre, com um leitor só para todos os arquivos", async () => {
  await (await nova("Extrato.pdf")).comecar();
  expect(leitores).toBe(0);
  imagens = [1];
  await (await nova("Extrato.pdf", "Contrato.pdf")).comecar();
  expect([leitores, fechados]).toEqual([1, 1]);
});

it("vale conferir: na planilha, a página que não abriu ficou de fora, e não em branco", () => {
  const v: ValeConferir[] = [{ motivo: "tabela-incerta", pagina: 1 }, { motivo: "pagina-nao-abriu", pagina: 3 }, { motivo: "pagina-virou-imagem", pagina: 2 }];
  expect(emFrases(v, { para: "excel" })).toEqual([
    { texto: "A página não abriu e ficou de fora", paginas: [3] },
    { texto: "O texto da página não foi lido", paginas: [2] },
    { texto: "As linhas e colunas da tabela", paginas: [1] },
  ]);
});
