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
import { VAZIA } from "./tabelas.ts";
import { costumeDe, valoresDaColuna, type Costume, type Valor } from "./valores.ts";
import { escreverExcel, letraDa, nomeDaAba } from "./xlsx.ts";

const PASTA = join(import.meta.dirname, "../../../testes/pdfs");
const pdfEmExcel = criarPdfEmExcel(motorDeTeste, () => acabadorDaqui(acabarPlanilha));

async function converter(nome: string, pedido: Partial<PedidoDeExcel> = {}) {
  const r = await pdfEmExcel({ pdf: new Uint8Array(readFileSync(join(PASTA, nome))).buffer as ArrayBuffer, ...pedido });
  return { ...r, abas: r.arquivo ? abrirExcel(new Uint8Array(await r.arquivo.arrayBuffer())) : [] };
}
const certo = (nome: string) => JSON.parse(readFileSync(join(PASTA, `planilhas/${nome}.json`), "utf8")) as unknown[][][];

it.each(["extrato", "precos", "balanco", "relatorio", "escala", "sem-tabela", "holerite", "fatura", "lado-a-lado", "turmas", "presenca", "ingles", "titulos", "indice"])("%s: cada número, data e texto na casa certa", async (nome) => {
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

it("o nome de cada aba é o título dela: o de cima, o do lado dela, e não o da vizinha", async () => {
  const nomes = async (n: string) => (await converter(`planilhas/${n}.pdf`)).abas.map((a) => a.nome);
  expect(await nomes("lado-a-lado")).toEqual(["Entradas", "Saídas"]);
  // O mesmo cabeçalho em três páginas, mas cada uma com o seu título: não são uma tabela só.
  expect(await nomes("turmas")).toEqual(["Turma 1", "Turma 2", "Turma da tarde"]);
  expect(await nomes("presenca")).toEqual(["Lista de presença"]);
});

it("o nome da coluna fica do lado dos números dela, e não no meio, quando as divisas são deduzidas", async () => {
  const [aba] = (await converter("planilhas/extrato.pdf")).abas;
  const estilo = (casa: string) => new RegExp(`r="${casa}" s="(\\d+)"`).exec(aba!.xml)?.[1];
  expect(estilo("D1")).toBe(estilo("E1"));
  expect(estilo("C1")).toBe(estilo("A1"));
});

it("o total que atravessa as colunas passa por cima das casas vazias, sem juntá-las: juntas, o Excel não ordena", async () => {
  const [aba] = (await converter("planilhas/fatura.pdf")).abas;
  expect(aba!.casas.at(-1)![0]).toBe("Total dos dois meses juntos");
  expect(aba!.xml).not.toContain("mergeCell");
  // Os nomes das colunas ficam parados também quando nada está em negrito.
  expect((await converter("planilhas/holerite.pdf")).abas[0]!.xml).toContain('<pane ySplit="1"');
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
  expect(so("8h30")).toEqual([0.354167, 'h"h"mm']);
  expect(so("05/10/2026")).toEqual([46300, "dd/mm/yyyy"]);
  expect(so("5/10/26")).toEqual([46300, "d/mm/yy"]);
  expect(so("05.10.2026")).toEqual([46300, "dd\\.mm\\.yyyy"]);
  expect(so("+3,2%")).toEqual([0.032, "+0.0%;-0.0%"]);
  expect(so("300,00 (-)")).toEqual([-300, '0.00" (+)";0.00" (-)"']);
  expect(so("-300,00 D")).toEqual([-300, '0.00" C";-0.00" D"']);
  // O Excel, sozinho, mostraria 7,89E+12.
  expect(so("7891234567890")).toEqual([7891234567890, "0"]);
});

it("na dúvida é texto: código, CPF, CEP, telefone, data que não existe, número grande demais", () => {
  for (const t of ["00123", "000.000.000-00", "88330-000", "(47) 90000-0000", "31/02/2026", "12345678901234567890", "3 kg", "10/12", "1.2.3", "=1+1", "25:10", "R$", "10.1.26", "05/10-2026", "−2,0 C"]) expect(so(t), t).toBe(t);
  expect(so("  ")).toBeNull();
  // Um "060816" entre códigos é código, e os vizinhos sem zero na frente também.
  expect(valoresDaColuna(["Documento", "414002", "060816"], BR).map((v: Valor) => v.tipo)).toEqual(["texto", "texto", "texto"]);
});

it("os números da folha dizem se os centavos vêm depois da vírgula ou do ponto; cada coluna pode dizer o contrário", () => {
  expect(costumeDe(["1.234,56", "12/31/2026"], { decimal: ".", ordem: "dia" })).toEqual({ decimal: ",", ordem: "mes" });
  expect(costumeDe(["1.234"], BR)).toEqual(BR);
  // "0.850" só pode ser menos que um: na coluna dele, "1.125" não é mil cento e vinte e cinco.
  expect(valoresDaColuna(["0.850", "1.125"], BR).map((v) => v.tipo === "numero" && v.numero)).toEqual([0.85, 1.125]);
  expect(valoresDaColuna(["36.5", "40.0"], BR)).toEqual([36.5, 40].map((numero) => ({ tipo: "numero", numero, formato: "0.0" })));
});

it("dois números que o PDF deixou colados não viram um número só", () => {
  const tipos = (...t: string[]) => valoresDaColuna(t, BR).map((v) => (v.tipo === "numero" ? v.numero : v.tipo));
  expect(tipos("12 345", "1 234 567", "980")).toEqual([12345, 1234567, 980]);
  expect(tipos("12 345", "3 75")).toEqual(["texto", "texto"]);
  expect(tipos("2 150,00", "1.250,00")).toEqual(["texto", 1250]);
  // Com ponto nos centavos, o espaço continua a ser de milhar.
  expect(valoresDaColuna(["1 234", "2 500.5"], { decimal: ".", ordem: "mes" }).map((v) => v.tipo === "numero" && v.numero)).toEqual([1234, 2500.5]);
});

it("em inglês, sem nada que diga se o mês vem antes, a data que serve dos dois jeitos fica como texto", () => {
  const en: Costume = { decimal: ".", ordem: null };
  expect(so("05/10/2026", en)).toBe("05/10/2026");
  expect(so("10/10/2026", en)).toEqual([46305, "dd/mm/yyyy"]);
  expect(valoresDaColuna(["05/10/2026", "05/31/2026"], en).map((v) => v.tipo === "numero" && v.formato)).toEqual(["mm/dd/yyyy", "mm/dd/yyyy"]);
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
  const casa = (texto: string) => ({ ...VAZIA, valor: { tipo: "texto" as const, texto } });
  const arquivo = escreverExcel([{ nome: null, pagina: 1, larguras: [50, 50], cabecalhos: 0, linhas: [[casa('=HYPERLINK("x")'), casa("a\u0001 <b> & c\nd")]] }]);
  const [aba] = abrirExcel(new Uint8Array(await arquivo.arrayBuffer()));
  expect(aba!.casas).toEqual([['=HYPERLINK("x")', "a <b> & c\nd"]]);
  expect(aba!.xml).not.toContain("<f>");
});

it("cem mil linhas não derrubam a escrita", async () => {
  const linha = ["Um nome", "Outro"].map((texto) => ({ ...VAZIA, valor: { tipo: "texto" as const, texto } }));
  const arquivo = escreverExcel([{ nome: null, pagina: 1, larguras: [50, 50], cabecalhos: 0, linhas: Array.from({ length: 150_000 }, () => linha) }]);
  expect(arquivo.size).toBeGreaterThan(100_000);
});
