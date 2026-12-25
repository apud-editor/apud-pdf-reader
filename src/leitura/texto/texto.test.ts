// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { MotorDeTela, Trecho } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { copiarPagina, emendar } from "./copiar.ts";
import { arrumar, emVolta, faixas, letraNoPonto, type Regua, type TextoDaPagina } from "./linhas.ts";

const regua: Regua = (t) => t.length;
let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));
const texto = async (nome: string, pagina: number) => arrumar(await (await motor.abrir(pdfDeProva(nome))).texto(pagina));
const linha = (t: TextoDaPagina, comeca: string, qual = 0) => t.linhas.filter((l) => l.texto.startsWith(comeca))[qual]!;
const pedaco = (t: TextoDaPagina, de: number, ate: number) => t.linhas.map((l) => l.texto).join("").slice(de, ate);

describe("a ordem do texto em colunas.pdf", () => {
  let t: TextoDaPagina;
  beforeAll(async () => void (t = await texto("colunas.pdf", 1)));

  it("desce a primeira coluna inteira antes de passar à segunda", () => {
    const numeros = t.linhas.map((l) => /^(\d+)\. A reunião/.exec(l.texto)?.[1]).filter(Boolean).map(Number);
    expect(numeros).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  });

  it("arrastar pela coluna, pelo vão ou pela margem não leva a seleção para a outra", () => {
    const [de, ate] = [linha(t, "1. A reunião"), linha(t, "nhã, para", 2)];
    const y = (ate.baixo + ate.alto) / 2;
    for (const x of [ate.de - 40, ate.de + 80, ate.ate, ate.ate + 8]) {
      const letra = letraNoPonto(t, { x, y }, regua)!;
      expect(letra).toBeGreaterThanOrEqual(ate.desvio);
      expect(letra).toBeLessThanOrEqual(ate.desvio + ate.tamanho);
      expect(pedaco(t, de.desvio, letra)).not.toContain("8. A reunião");
    }
  });

  it("ao lado de uma linha curta, fica nela", () => {
    const curta = linha(t, "tarde.");
    expect(letraNoPonto(t, { x: curta.ate + 120, y: (curta.baixo + curta.alto) / 2 }, regua)).toBe(curta.desvio + curta.tamanho);
  });

  it("copia sem as quebras de linha, com as palavras emendadas e um parágrafo por linha", () => {
    const [de, ate] = [linha(t, "1. A reunião"), linha(t, "3. A reunião")];
    const frase = "A reunião do mês tratou do jardim, da garagem e do elevador. O síndico apresentou as contas, e os moradores pediram que a manutenção seja feita pela manhã, para não atrapalhar quem trabalha em casa à tarde.";
    expect(copiarPagina(t, de.desvio, ate.desvio)).toBe(`1. ${frase}\n2. ${frase}`);
  });
});

describe("copiar", () => {
  it("separa o título, o parágrafo e a legenda em horta.pdf", async () => {
    const t = await texto("horta.pdf", 2);
    expect(copiarPagina(t).split("\n")).toEqual([
      "Antes de plantar",
      "Uma horta em casa começa pela luz, e não pela planta. Antes de comprar mudas, observe a janela ou a varanda por um dia inteiro e anote a que horas o sol entra e a que horas ele sai.",
      "Hortaliças de folha, como a alface e a rúcula, vão bem com umas quatro horas de sol direto. As que dão fruto, como o tomate e a pimenta, pedem seis ou mais.",
      "O vento também conta",
      "Em andares altos, o vento seca a terra mais depressa e quebra os galhos novos. Encoste os vasos na parede e agrupe as plantas: juntas, elas perdem menos água.",
      "O que cabe no seu espaço",
      "A Tabela 1 mostra o vaso que cada planta pede. Escolha primeiro o lugar, depois o vaso e só então a muda.",
    ]);
  });

  it.each([
    ["pela ma-", "nhã, cedo", "pela manhã, cedo"],
    ["pela ma\u2010", "nhã", "pela manhã"],
    ["um guarda-", "-chuva", "um guarda-chuva"],
    ["de 2025-", "2026", "de 2025-2026"],
    ["Rio-", "Santos", "Rio-Santos"],
    ["a rua -", "a de cima", "a rua - a de cima"],
    ["uma linha ", " outra", "uma linha outra"],
  ])("emenda %j com %j", (a, b, junto) => expect(emendar(a, b)).toBe(junto));
});

describe("formulas.pdf", () => {
  let t: TextoDaPagina;
  beforeAll(async () => void (t = await texto("formulas.pdf", 1)));

  it("a frase que passa pela raiz e pelo somatório copia inteira", () => {
    const copia = copiarPagina(t).split("\n");
    expect(copia.find((l) => l.startsWith("Cada canteiro"))).toMatch(/e o lado do canteiro, √aM M = 2,76 m, não muda durante o ano inteiro\. .* a soma das regas \(H ∑ RT ?\), e o que sobra escorre/);
    expect(copia.filter((l) => /^[√∑]/.test(l))).toEqual([]);
    expect(copiarPagina(t)).not.toMatch(/[\ufe00-\ufe0d]/);
  });

  it("o grifo que passa por eles não sobe na linha de cima", () => {
    const [raiz, soma] = ["√", "não muda"].map((s) => t.linhas.find((l) => l.texto.includes(`${s}`) && l.texto.includes("canteiro,") )!);
    expect(raiz).toBe(soma);
    const deCima = linha(t, "Cada canteiro");
    expect(raiz!.alto).toBeLessThan(deCima.baixo);
    expect(raiz!.alto - raiz!.baixo).toBeLessThan((deCima.alto - deCima.baixo) * 1.25);
  });
});

describe("as faixas da seleção", () => {
  it("são uma por linha, e uma encosta na outra sem buraco nem sobra", async () => {
    const t = await texto("horta.pdf", 2);
    const [um, dois] = [linha(t, "Uma horta"), linha(t, "observe a janela")];
    const [a, b] = faixas(t, um.desvio + 4, dois.desvio + 7, regua);
    expect(a!.x).toBeGreaterThan(um.de);
    expect(b!.comprimento).toBeLessThan(dois.ate - dois.de);
    expect(a!.y).toBeCloseTo(b!.y + b!.altura);
  });

  it("seguem o texto inclinado, e o retângulo da anotação o cobre inteiro", () => {
    const deLado: Trecho = { texto: "de lado", quadro: { x1: 90, y1: 100, x2: 100, y2: 170 }, fimDaLinha: true, inclinado: { x: 100, y: 100, angulo: 90, comprimento: 70, altura: 10 } };
    const t = arrumar([deLado]);
    const [f] = faixas(t, 0, 7, regua);
    const q = emVolta(f!);
    expect([q.x1, q.y1, q.x2, q.y2].map(Math.round)).toEqual([90, 100, 100, 170]);
    expect(letraNoPonto(t, { x: 95, y: 131 }, regua)).toBe(3);
  });
});

it("o texto escaneado é vazio, e não um erro", async () => {
  const t = await texto("escaneado.pdf", 1);
  expect([t.tamanho, letraNoPonto(t, { x: 10, y: 10 }, regua)]).toEqual([0, null]);
});
