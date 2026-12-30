// @vitest-environment node
// Cada PDF de testes/pdfs/planilhas tem ao lado, no .json, o que a planilha tem de ter, casa por casa.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { PedidoDeExcel } from "../../contratos/conversor.ts";
import { acabadorDaqui } from "../acabar.ts";
import { criarPdfEmExcel } from "../converter.ts";
import { motorDeTeste } from "../motor-de-teste.ts";
import { acabarPlanilha } from "./acabar.ts";
import { abrirExcel } from "./para-testes.ts";
import { costumeDe, valoresDaColuna, type Costume, type Valor } from "./valores.ts";
import { escreverExcel, letraDa, nomeDaAba } from "./xlsx.ts";

const PASTA = join(import.meta.dirname, "../../../testes/pdfs");
const pdfEmExcel = criarPdfEmExcel(motorDeTeste, () => acabadorDaqui(acabarPlanilha));

async function converter(nome: string, pedido: Partial<PedidoDeExcel> = {}) {
  const r = await pdfEmExcel({ pdf: new Uint8Array(readFileSync(join(PASTA, nome))).buffer as ArrayBuffer, ...pedido });
  return { ...r, abas: r.arquivo ? abrirExcel(new Uint8Array(await r.arquivo.arrayBuffer())) : [] };
}
const certo = (nome: string) => JSON.parse(readFileSync(join(PASTA, `planilhas/${nome}.json`), "utf8")) as unknown[][][];

it.each(["extrato", "precos", "balanco", "relatorio", "escala", "sem-tabela"])("%s: cada número, data e texto na casa certa", async (nome) => {
  const { abas, tabelas } = await converter(`planilhas/${nome}.pdf`);
  expect(abas.map((a) => a.casas)).toEqual(certo(nome));
  expect(tabelas).toBe(certo(nome).length);
});

it("sem tabela nenhuma não há arquivo, e uma página em colunas não vira tabela", async () => {
  expect((await converter("planilhas/sem-tabela.pdf")).arquivo).toBeNull();
  for (const nome of ["dia-a-dia/curriculo.pdf", "dia-a-dia/contrato.pdf", "dia-a-dia/oficio.pdf", "centrado.pdf", "formulas.pdf", "fracoes.pdf"]) expect((await converter(nome)).tabelas, nome).toBe(0);
});

it("diz em que páginas as colunas foram deduzidas do lugar do texto", async () => {
  expect((await converter("planilhas/extrato.pdf")).conferir).toEqual([1, 2, 3].map((pagina) => ({ pagina, motivo: "tabela-incerta" })));
  expect((await converter("planilhas/precos.pdf")).conferir).toEqual([]);
});

it("só as páginas pedidas; o cabeçalho fica parado; o nome da aba vem da legenda", async () => {
  const extrato = await converter("planilhas/extrato.pdf", { paginas: [2] });
  expect(extrato.abas[0]!.casas[0]![0]).toBe("Data");
  expect(extrato.abas[0]!.casas.length).toBeLessThan(60);
  expect(extrato.abas[0]!.xml).toContain('<pane ySplit="1"');
  // Entre a 1 e a 3 falta uma página: são dois pedaços, e não um só com um buraco escondido.
  expect((await converter("planilhas/extrato.pdf", { paginas: [1, 3] })).abas.map((a) => a.nome)).toEqual(["Tabela 1", "Tabela 2"]);
  expect((await converter("planilhas/escala.pdf")).abas[0]!.xml).toContain('<pane ySplit="2"');
  expect((await converter("horta.pdf")).abas.map((a) => a.nome)).toEqual(["O vaso e o sol de cada planta"]);
});

it("todas juntas: uma aba só, com o nome de cada tabela em cima e uma linha vazia entre elas", async () => {
  const { abas, tabelas } = await converter("planilhas/relatorio.pdf", { juntas: true });
  const [um, dois] = certo("relatorio");
  const larga = (l: unknown[]) => [...l, ...Array.from({ length: 5 - l.length }, () => null)];
  expect(tabelas).toBe(2);
  expect(abas.map((a) => a.nome)).toEqual(["Tabelas"]);
  expect(abas[0]!.casas).toEqual([["Tabela 1"], ...um!, [], ["Tabela 2"], ...dois!].map(larga));
});

const BR: Costume = { decimal: ",", ordem: "dia" };
const so = (t: string, costume = BR) => {
  const v = valoresDaColuna([t], costume)[0]!;
  return v.tipo === "numero" ? [Number(v.numero.toFixed(6)), v.formato] : v.tipo === "texto" ? v.texto : null;
};

it("número que é número vira número, com a cara que tinha", () => {
  expect(so("1.234,50")).toEqual([1234.5, "#,##0.00"]);
  expect(so("R$ 10,00")).toEqual([10, '"R$" 0.00']);
  expect(so("(2.400,00)")).toEqual([-2400, "#,##0.00;(#,##0.00)"]);
  expect(so("−15,3")).toEqual([-15.3, "0.0"]);
  expect(so("150,00-")).toEqual([-150, "0.00"]);
  expect(so("12,5%")).toEqual([0.125, "0.0%"]);
  expect(so("300,00 D")).toEqual([-300, '0.00" C";0.00" D"']);
  expect(so("42")).toEqual([42, "General"]);
  expect(so("1,234.50", { decimal: ".", ordem: "mes" })).toEqual([1234.5, "#,##0.00"]);
  expect(so("08:30")).toEqual([0.354167, "hh:mm"]);
  expect(so("05/10/2026")).toEqual([46300, "dd/mm/yyyy"]);
});

it("na dúvida é texto: código, CPF, CEP, telefone, data que não existe, número grande demais", () => {
  for (const t of ["00123", "000.000.000-00", "88330-000", "(47) 90000-0000", "31/02/2026", "12345678901234567890", "3 kg", "10/12", "1.2.3", "=1+1", "25:10", "R$"]) expect(so(t), t).toBe(t);
  expect(so("  ")).toBeNull();
  // Um "060816" entre códigos é código, e os vizinhos sem zero na frente também.
  expect(valoresDaColuna(["Documento", "414002", "060816"], BR).map((v: Valor) => v.tipo)).toEqual(["texto", "texto", "texto"]);
});

it("os números da folha dizem se os centavos vêm depois da vírgula ou do ponto; cada coluna pode dizer o contrário", () => {
  expect(costumeDe(["1.234,56", "12/31/2026"], { decimal: ".", ordem: "dia" })).toEqual({ decimal: ",", ordem: "mes" });
  expect(costumeDe(["1.234"], BR)).toEqual(BR);
  expect(valoresDaColuna(["36.5", "40.0"], BR)).toEqual([36.5, 40].map((numero) => ({ tipo: "numero", numero, formato: "0.0" })));
});

it("o nome da aba é um que o Excel aceita", () => {
  const usados = new Set<string>();
  expect(nomeDaAba("Receitas / Despesas: 2026?", "Tabela 1", usados)).toBe("Receitas Despesas 2026");
  expect(nomeDaAba("receitas despesas 2026", "Tabela 2", usados)).toBe("receitas despesas 2026 (2)");
  expect(nomeDaAba("[]*", "Tabela 3", usados)).toBe("Tabela 3");
  const comprido = nomeDaAba("O que cada morador do prédio pagou no ano passado", "Tabela 4", usados);
  expect(comprido).toBe("O que cada morador do prédio");
  expect(nomeDaAba("History", "Tabela 5", usados)).not.toMatch(/^history$/i);
  expect([0, 25, 26, 701, 702].map(letraDa)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
});

it("um texto que parece fórmula continua texto, e o que o XML não aceita não entra", async () => {
  const casa = (texto: string) => ({ valor: { tipo: "texto" as const, texto }, colunas: 1, linhas: 1, negrito: false, lado: null, bordas: { cima: false, baixo: false, esquerda: false, direita: false } });
  const arquivo = escreverExcel([{ nome: null, pagina: 1, larguras: [50, 50], cabecalhos: 0, linhas: [[casa('=HYPERLINK("x")'), casa("a\u0001 <b> & c\nd")]] }]);
  const [aba] = abrirExcel(new Uint8Array(await arquivo.arrayBuffer()));
  expect(aba!.casas).toEqual([['=HYPERLINK("x")', "a <b> & c\nd"]]);
  expect(aba!.xml).not.toContain("<f>");
});
