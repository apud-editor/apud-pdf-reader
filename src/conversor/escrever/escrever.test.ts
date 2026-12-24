// @vitest-environment node
// O que vai dentro do arquivo do Word, com páginas pequenas montadas à mão.
import { describe, expect, it } from "vitest";
import { traduzir } from "../ler/letras.ts";
import type { Fundo, PaginaLida, Pedaco, Traco } from "../ler/tipos.ts";
import { abrirWord, corrido, deitado, emPe, entendidas, escrita, pagina } from "../para-testes.ts";
import { escrever, grifoDoWord } from "./index.ts";
import { letraNoWord } from "./letras.ts";

const L1 = "Uma horta em casa começa pela luz e não pela planta que se quer ter nela, porque";
const L2 = "sem sol nenhuma muda cresce direito, e a pessoa desiste antes de colher a primeira";
const cheia = (de: number, ate: number): Pedaco[] => Array.from({ length: Math.floor((ate - de) / 45) }, (_, i) => corrido([L1, L2, "folha de alface."], de + i * 45)).flat();
const fundo = (x1: number, y1: number, x2: number, y2: number, cor: string): Fundo => ({ x1, y1, x2, y2, cor, op: 0, marca: null });
const grade = (xs: number[], ys: number[]): Traco[] => [...ys.map((y) => deitado(xs[0]!, xs.at(-1)!, y)), ...xs.map((x) => emPe(x, ys[0]!, ys.at(-1)!))];

async function word(paginas: PaginaLida[], ...mais: [Parameters<typeof entendidas>[1]?, Parameters<typeof entendidas>[2]?]) {
  const r = await escrever(entendidas(paginas, ...mais));
  const partes = abrirWord(new Uint8Array(await r.arquivo.arrayBuffer()));
  return { ler: (nome: string) => partes.get(`word/${nome}.xml`)?.toString("utf8") ?? "", nomes: [...partes.keys()], conferir: r.conferir };
}

describe("tabelas", () => {
  it("células juntas, linha vazia, fundo e bordas", async () => {
    const ys = [100, 120, 140, 160, 180];
    const { ler } = await word([
      pagina(1, {
        textos: [escrita("Gastos do mês", 210, 114, { negrito: true }), escrita("Item", 78, 134), escrita("Valor", 206, 134), escrita("Obs", 336, 134), escrita("Terra", 78, 174), escrita("30", 206, 174), escrita("ok", 336, 174)],
        tracos: [...ys.map((y) => deitado(72, 460, y)), emPe(72, 100, 180), emPe(460, 100, 180), emPe(200, 120, 180), emPe(330, 120, 180)],
        fundos: [fundo(72, 100, 460, 120, "d9d9d9")],
      }),
    ]);
    const linhas = ler("document").split("<w:tr>").slice(1);
    expect(linhas).toHaveLength(4);
    expect(linhas[0]).toContain('<w:gridSpan w:val="3"/>');
    expect(linhas[0]).toMatch(/<w:shd [^>]*w:fill="d9d9d9"/);
    expect(linhas[1]).not.toContain("<w:shd");
    expect(linhas[2]!.match(/<w:tc>/g)).toHaveLength(3);
    expect(linhas[2]).not.toContain("<w:t ");
    expect(linhas[1]).toMatch(/<w:tcBorders><w:top w:val="single"/);
  });

  it("a altura da linha é a do PDF, já com o vão da célula e a borda que o Word soma", async () => {
    const { ler } = await word([pagina(1, { textos: [escrita("Mês", 78, 116), escrita("Valor", 206, 116), escrita("Maio", 78, 146), escrita("30", 206, 146)], tracos: grade([72, 200, 330], [100, 130, 160]) })]);
    const doc = ler("document");
    const vao = (lado: string) => Number(new RegExp(`<w:tblCellMar>.*?<w:${lado} [^>]*w:w="(\\d+)"`, "s").exec(doc)![1]);
    const borda = Math.max(...[...doc.matchAll(/<w:(?:top|bottom) w:val="single"[^>]*w:sz="(\d+)"/g)].map((m) => (Number(m[1]) / 8) * 20));
    const alturas = [...doc.matchAll(/<w:trHeight [^>]*w:val="(\d+)"/g)].map((m) => Number(m[1]));
    expect([vao("top") + vao("bottom") > 0, borda > 0, alturas.length]).toEqual([true, true, 2]);
    for (const a of alturas) expect(Math.abs(a + vao("top") + vao("bottom") + borda - 600)).toBeLessThanOrEqual(2);
  });

  it("duas tabelas seguidas não viram uma só", async () => {
    const uma = (y: number): Partial<PaginaLida> => ({ textos: [escrita("Mês", 78, y + 14), escrita("Valor", 206, y + 14), escrita("Maio", 78, y + 34), escrita("30", 206, y + 34)], tracos: grade([72, 200, 330], [y, y + 20, y + 40]) });
    const [a, b] = [uma(100), uma(160)];
    const { ler } = await word([pagina(1, { textos: [...a.textos!, ...b.textos!], tracos: [...a.tracos!, ...b.tracos!] })]);
    expect(ler("document")).toMatch(/<\/w:tbl><w:p>.*?<\/w:p><w:tbl>/s);
  });
});

describe("listas", () => {
  it("o sinal vai numa letra que todo Windows tem, e não vira caixinha", async () => {
    const symbol = { nome: "SymbolMT", negrito: false, italico: false, serifa: false, mono: false };
    const sinal = traduzir("\uf0b7", symbol);
    const { ler } = await word([pagina(1, { textos: [100, 114].flatMap((y) => [escrita(sinal, 72, y, { letra: symbol }), escrita("Terra", 90, y)]) })]);
    const nivel = ler("numbering").match(/<w:lvl (?:(?!<\/w:lvl>).)*w:val="•".*?<\/w:lvl>/gs)!.at(-1)!;
    expect(nivel).toContain('w:ascii="Arial"');
    expect(ler("document").match(/<w:numPr>/g)).toHaveLength(2);
  });
});

describe("cabeçalho, rodapé e notas", () => {
  it("a numeração é um campo do Word e começa onde o PDF começa", async () => {
    const { ler, nomes } = await word(Array.from({ length: 4 }, (_, i) => pagina(i + 1, { textos: [escrita("Guia da horta", 72, 40), ...cheia(100, 740), escrita(String(i + 7), 290, 810)] })));
    const margens = nomes.filter((n) => /word\/(header|footer)\d+\.xml/.test(n)).map((n) => ler(n.slice(5, -4))).join("");
    expect(margens).toContain("Guia da horta");
    expect(margens).toMatch(/<w:instrText[^>]*>PAGE<\/w:instrText>/);
    expect(ler("document")).toMatch(/<w:pgNumType [^>]*w:start="7"/);
    expect(ler("document")).not.toContain("Guia da horta");
  });

  it("a nota de rodapé é nota do Word", async () => {
    const { ler } = await word([
      pagina(1, {
        textos: [...cheia(80, 600), escrita("A terra pede descanso", 72, 700), escrita("1", 177, 696, { tamanho: 6 }), escrita("no inverno.", 184, 700), escrita("1", 72, 777, { tamanho: 5 }), escrita("Quem mora no sul sabe bem.", 77, 780, { tamanho: 8 })],
        tracos: [deitado(72, 200, 765)],
      }),
    ]);
    expect(ler("document").match(/<w:footnoteReference /g)).toHaveLength(1);
    expect(ler("footnotes")).toContain("Quem mora no sul sabe bem.");
    expect(ler("document")).not.toContain("Quem mora no sul");
  });
});

describe("a cara do texto", () => {
  it("a cor e o fundo do texto ficam", async () => {
    const { ler } = await word([pagina(1, { textos: [...cheia(100, 400), escrita("Cuidado com a geada", 72, 450, { cor: "c00000", fundo: "ffe0e0" })] })]);
    const run = ler("document").match(/<w:r>(?:(?!<\/w:r>).)*Cuidado com a geada.*?<\/w:r>/s)![0];
    expect(run).toContain('<w:color w:val="c00000"/>');
    expect(run).toMatch(/<w:shd [^>]*w:fill="ffe0e0"/);
  });

  it("o texto num quadro pintado tem respiro em volta", async () => {
    const { ler } = await word([pagina(1, { textos: [...cheia(100, 300), ...corrido([L1, "e nada mais."], 330, { x: 90, ate: 500 })], fundos: [fundo(72, 310, 520, 355, "eeeeee")] })]);
    const p = ler("document").match(/<w:p>(?:(?!<\/w:p>).)*e nada mais\..*?<\/w:p>/s)![0];
    expect(p).toMatch(/<w:shd [^>]*w:fill="eeeeee"/);
    expect(p).toMatch(/<w:left w:val="single" w:color="eeeeee"[^>]*w:space="1\d"/);
  });

  it("o espaço entre os parágrafos é o do PDF: o Word usa o maior dos dois, e não a soma", async () => {
    const { ler } = await word([pagina(1, { textos: [...cheia(100, 600), escrita("Capítulo", 72, 640, { tamanho: 16, negrito: true }), ...corrido([L1, L2, "e fim."], 670)] })]);
    const antes = Number(ler("styles").match(/w:styleId="Heading1">.*?w:before="(\d+)"/s)![1]);
    // Da linha de cima (576) até a do título há 64 pontos: tirando o que as letras ocupam, uns 45 de espaço.
    expect(antes / 20).toBeGreaterThan(42);
    expect(antes / 20).toBeLessThan(48);
  });

  it("um link estranho não derruba o arquivo", async () => {
    const { ler, nomes } = await word([pagina(1, { textos: [escrita("veja & compare", 72, 100, { link: { fora: 'https://example.com/?a=1&b="2"' } }), escrita("dentro", 72, 130, { link: { dentro: { pagina: 9, y: null } } })] })]);
    expect(nomes).toContain("word/document.xml");
    expect(ler("document")).toContain("veja &amp; compare");
    expect(ler("document")).not.toContain("w:anchor=");
  });
});

describe("as letras", () => {
  const letra = (nome: string, mais = {}) => letraNoWord({ nome, negrito: false, italico: false, serifa: false, mono: false, ...mais });
  it("as do Windows ficam; as iguais trocam sem aviso; as outras trocam e avisam", () => {
    expect(letra("Arial-BoldMT")).toMatchObject({ nome: "Arial", trocada: false });
    expect(letra("TimesNewRomanPS-BoldItalicMT")).toMatchObject({ nome: "Times New Roman", trocada: false });
    expect(letra("LiberationSans")).toMatchObject({ nome: "Arial", trocada: false });
    expect(letra("Merriweather-Regular", { serifa: true })).toMatchObject({ nome: "Cambria", trocada: true });
    expect(letra("Inter-Regular")).toMatchObject({ nome: "Calibri", trocada: true });
  });

  it("a troca aparece no conferir uma vez, com a página", async () => {
    const outra = { letra: { nome: "Inter-Regular", negrito: false, italico: false, serifa: false, mono: false } };
    const { conferir } = await word([pagina(1, { textos: cheia(100, 700) }), pagina(2, { textos: [escrita("Outra letra aqui", 72, 100, outra), escrita("e aqui", 72, 160, outra)] })]);
    expect(conferir).toEqual([{ pagina: 2, motivo: "letra-trocada" }]);
  });
});

it("cada cor de grifo vai para a mais parecida do Word", () => {
  expect(["ffe066", "b5e48c", "a0c4ff", "ffadc6", "dddddd"].map(grifoDoWord)).toEqual(["yellow", "green", "cyan", "magenta", "lightGray"]);
});
