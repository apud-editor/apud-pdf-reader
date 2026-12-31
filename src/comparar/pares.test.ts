// @vitest-environment node
// Os pares inventados de testes/pdfs/comparar, com a lista do que mudou ao lado (pares.json).
import { describe, expect, it } from "vitest";
import { emOrdem } from "./em-ordem.ts";
import { confere, curta, declaradas, lerPdf, paresDe } from "./para-testes.ts";
import { saoIguais } from "./tipos.ts";
import { compararLidos, type PdfLido } from "./trabalho.ts";

const PASTA = "testes/pdfs/comparar/";
const pares = Object.fromEntries(paresDe(""));
// As figuras e o escaneado precisam de um navegador: comparar.chrome.test.ts.
const daqui = Object.entries(pares).filter(([nome]) => !/^(?:figura|escaneado)/.test(nome));

const lidos = new Map<string, Promise<PdfLido>>();
const ler = async (nome: string) => {
  if (!lidos.has(nome)) lidos.set(nome, lerPdf(`${PASTA}${nome}.pdf`));
  // `documentoDe` tira do texto o alto e o pé das páginas: cada comparação recebe a sua cópia.
  return structuredClone(await lidos.get(nome)!);
};
const comparar = async (antigo: string, novo: string) => compararLidos({ antigo: await ler(antigo), novo: await ler(novo) }, () => Promise.reject(new Error("sem navegador")));

it.each(daqui)("%s: a lista é a que está ao lado", async (_nome, { antigo, novo, mudancas }) => {
  const r = await comparar(antigo, novo);
  expect(r.fora).toEqual([]);
  expect(r.conferir).toEqual([]);
  expect(r.nadaEmComum).toBe(mudancas[0] === "nada-em-comum");
  const esperadas = r.nadaEmComum ? [] : mudancas;
  expect(confere(r.mudancas.map(curta), esperadas)).toEqual(esperadas);
});

it.each(paresDe("disfarces/").filter(([, p]) => !p.navegador))("%s: não é igual, e a lista diz o que mudou", async (_nome, { antigo, novo, mudancas = [], conferir = [], declara = [] }) => {
  const r = await comparar(antigo, novo);
  expect(saoIguais(r)).toBe(false);
  // Sem navegador, as figuras nunca se comparam.
  expect([confere(r.mudancas.map(curta), mudancas), confere(r.conferir.map(curta), conferir), declaradas(r).filter((o) => o !== "figuras")]).toEqual([mudancas, conferir, declara]);
});

it("ao contrário, o que entrou é o que saiu", async () => {
  for (const nome of ["clausula-nova", "nao", "tabela"]) {
    const { antigo, novo } = pares[nome]!;
    const ida = (await comparar(antigo, novo)).mudancas;
    const volta = (await comparar(novo, antigo)).mudancas;
    const virada = { entrou: "saiu", saiu: "entrou" } as Record<string, string>;
    expect(volta.map(curta)).toEqual(ida.map(curta).map(([t, a, n]) => [virada[t] ?? t, n, a]));
  }
});

it("um escaneado que ninguém reconheceu fica de fora, página por página, e não vira mil mudanças", async () => {
  const { antigo, novo } = pares.escaneado!;
  const r = await comparar(antigo, novo);
  expect(r.fora).toEqual([
    { qual: "novo", pagina: 1, motivo: "imagem" },
    { qual: "novo", pagina: 2, motivo: "imagem" },
  ]);
  expect([r.mudancas, r.conferir, r.nadaEmComum]).toEqual([[], [], false]);
});

it("uma página que não abriu não esconde as outras que faltam: as duas de depois dela vão para Vale conferir", async () => {
  const r = await comparar("../horta", "../pagina-estragada");
  expect(r.fora).toEqual([{ qual: "novo", pagina: 4, motivo: "nao-abriu" }]);
  expect(r.mudancas).toEqual([]);
  expect(r.conferir.map((m) => [m.tipo, m.duvida, m.antigo.lugar.pagina, m.antigo.texto.slice(0, 13)])).toEqual([
    ["saiu", "ao-lado", 5, "A rega É mais"],
    ["saiu", "ao-lado", 6, "Quando algo d"],
  ]);
});

it.each([
  ["logo depois dela", [0, 1, 1, 2, 3], 3],
  ["no fim", [0, 1, 2, 3, 0], 5],
  ["antes de todas", [2, 0, 1, 2, 3], 1],
])("a página repetida %s é uma página que entrou, e nada mudou de lugar", async (_onde, ordem, qual) => {
  const [antigo, novo] = [await ler("contrato"), await ler("contrato")];
  const folhas = ordem.map((i, k) => ({ ...structuredClone(novo.folhas[i]!), lida: { ...structuredClone(novo.folhas[i]!.lida), numero: k + 1 } }));
  const sem = () => Promise.reject(new Error("sem navegador"));
  const r = await compararLidos({ antigo, novo: { ...novo, folhas: structuredClone(folhas) } }, sem);
  expect(r.mudancas.map((m) => [m.tipo, m.novo.lugar.pagina, m.antigo.lugar.pagina])).toEqual([["entrou", qual, ordem[qual - 1]! + 1]]);
  expect(r.mudancas[0]!.novo.marcas.length).toBeGreaterThan(10);
  // Os dois rolam juntos contando a folha a mais.
  expect(r.pares.at(-1)![1] - r.pares.at(-1)![0]).toBeCloseTo(ordem.lastIndexOf(3) - 3, 1);
  const volta = await compararLidos({ antigo: { folhas, anexos: [] }, novo: await ler("contrato") }, sem);
  expect(volta.mudancas.map((m) => [m.tipo, m.antigo.lugar.pagina])).toEqual([["saiu", qual]]);
});

it("anotado por alguém: o texto é o mesmo, e diz que as anotações não se compararam", async () => {
  const r = await comparar("../horta", "../anotado-em-outro");
  expect([r.mudancas, r.conferir, r.fora, r.naoComparados]).toEqual([[], [], [], ["figuras", "anotacoes"]]);
  // Um link com o texto sublinhado é da própria página.
  expect((await comparar("../horta", "../giradas")).naoComparados).not.toContain("anotacoes");
});

it("as marcas caem em cima das palavras, nas medidas do PDF", async () => {
  const r = await comparar("contrato", "valor");
  const dez = r.mudancas[1]!;
  expect(dez.antigo.texto).toBe("dez");
  expect(dez.antigo.marcas).toHaveLength(1);
  const { pagina, quadro } = dez.antigo.marcas[0]!;
  const p = (await ler("contrato")).folhas[pagina - 1]!;
  const linha = p.lida.textos.find((t) => t.texto.includes("dia dez"))!;
  const i = linha.texto.indexOf("dez");
  // A folha destes PDFs começa no zero e não está girada: basta virar a altura.
  const altura = p.separada.altura;
  expect(quadro.x1).toBeCloseTo(linha.xs[i]!, 0);
  expect(quadro.x2).toBeCloseTo(linha.xs[i + 3]!, 0);
  expect(quadro.y1).toBeLessThan(altura - linha.base);
  expect(quadro.y2).toBeGreaterThan(altura - linha.base + linha.tamanho * 0.5);
  expect(dez.antigo.lugar).toEqual({ pagina, x: quadro.x1, y: quadro.y2 });
});

describe("nenhuma letra se perde", () => {
  it.each(["comparar/tabela-antiga", "comparar/colunas-novo", "comparar/nota-nova", "comparar/figura-antiga", "comparar/prova-nova", "comparar/comprida-nova", "formulas", "fracoes", "giradas", "horta", "formulario", "ficha", "dia-a-dia/nota-fiscal", "dia-a-dia/folheto", "planilhas/fatura", "planilhas/lado-a-lado", "planilhas/titulos", "livro-antigo"])("%s", async (nome) => {
    for (const [i, f] of (await lerPdf(`testes/pdfs/${nome}.pdf`)).folhas.entries()) {
      if (f.fora) continue;
      const { corrido, notas } = emOrdem(f.lida, f.separada, i, 11);
      // O conversor põe uma bolinha no texto onde o PDF a desenhou: essa sobra não conta.
      const contar = (ts: string[]) => {
        const n = new Map<string, number>();
        for (const c of ts.join("").replace(/[\s•]/g, "")) n.set(c, (n.get(c) ?? 0) + 1);
        return [...n].sort();
      };
      const daPagina = f.lida.textos.filter((t) => !t.invisivel).map((t) => t.texto);
      const lidas = [...corrido, ...notas].flatMap((p) => p.linhas.flatMap((l) => l.pedacos.map((t) => t.texto)));
      expect(contar(lidas)).toEqual(contar(daPagina));
    }
  });
});
