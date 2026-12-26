// @vitest-environment node
// O arquivo inteiro: um PDF de prova entra e o .docx é aberto por dentro.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { PedidoDeWord, ValeConferir, WordPronto } from "../contratos/conversor.ts";
import { acabadorDaqui } from "./acabar.ts";
import { criarPdfEmWord } from "./converter.ts";
import { motorDeTeste } from "./motor-de-teste.ts";
import { abrirWord } from "./para-testes.ts";

const lerPdf = (nome: string): ArrayBuffer => {
  const b = readFileSync(join(process.cwd(), "testes/pdfs", nome));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
};
const converter = criarPdfEmWord(motorDeTeste, acabadorDaqui);

class Word {
  constructor(
    readonly partes: Map<string, Buffer>,
    readonly conferir: ValeConferir[],
  ) {}
  xml = (nome = "document") => this.partes.get(`word/${nome}.xml`)?.toString("utf8") ?? "";
  paragrafos = () => (this.xml().match(/<w:p>.*?<\/w:p>|<w:p\/>/gs) ?? []).map((p) => ({ xml: p, texto: textoDo(p), estilo: p.match(/<w:pStyle w:val="([^"]*)"/)?.[1] ?? null }));
  titulos = () => this.paragrafos().filter((p) => p.estilo?.startsWith("Heading")).map((p) => [Number(p.estilo!.slice(7)), p.texto]);
  tabelas = () => (this.xml().match(/<w:tbl>.*?<\/w:tbl>/gs) ?? []).map((t) => t.split("<w:tr>").slice(1).map((l) => l.split("<w:tc>").slice(1).map(textoDo)));
  /** Tudo o que se lê: o texto, os cabeçalhos, as notas e a descrição das figuras. */
  palavras = () => palavrasDe([...this.partes].filter(([n]) => /^word\/(document|header\d+|footer\d+|footnotes)\.xml$/.test(n)).map(([, b]) => `${[...b.toString("utf8").matchAll(/ descr="([^"]*)"/g)].map((m) => m[1]).join(" ")} ${textoDo(b.toString("utf8"))}`).join(" "));
}
const textoDo = (xml: string) =>
  xml.replace(/<w:tab\/>|<w:br[^>]*>|<\/w:p>/g, " ").replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
const palavrasDe = (t: string): string[] => t.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const abrirPronto = async (r: WordPronto) => new Word(abrirWord(new Uint8Array(await r.arquivo.arrayBuffer())), r.conferir);
const emWord = async (nome: string, mais: Partial<PedidoDeWord> = {}) => abrirPronto(await converter({ pdf: lerPdf(nome), ...mais }));

/** As palavras do PDF, pelo próprio PDF.js, com as que o fim da linha cortou já emendadas. */
async function palavrasDoPdf(nome: string): Promise<string[]> {
  const doc = await motorDeTeste.pdfjs.getDocument({ data: new Uint8Array(lerPdf(nome)), verbosity: 0, ...motorDeTeste.opcoes() }).promise;
  let texto = "";
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    texto += items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("") + "\n";
  }
  await doc.loadingTask.destroy();
  return palavrasDe(texto.replace(/[\u2010\u00ad]\s*\n/g, ""));
}

/** O que há no PDF e não há no Word. Os números das listas ficam de fora: no Word, quem os escreve é a lista. */
async function sumiram(nome: string, w: Word): Promise<string[]> {
  const sobram = w.palavras();
  return (await palavrasDoPdf(nome)).filter((p) => {
    const i = sobram.indexOf(p);
    if (i >= 0) sobram.splice(i, 1);
    return i < 0;
  });
}

describe("horta.pdf", () => {
  let w: Word;
  beforeAll(async () => void (w = await emWord("horta.pdf")));

  it("tem os títulos com os estilos do Word", () => {
    expect(w.titulos()).toEqual([
      [1, "Horta em vasos"], [1, "Antes de plantar"], [2, "O vento também conta"], [2, "O que cabe no seu espaço"], [1, "O vaso"], [1, "O que plantar"],
      [1, "A rega"], [2, "A melhor hora"], [2, "Nas férias"], [1, "Quando algo dá errado"],
    ]);
  });

  it("tem a tabela inteira, com o cabeçalho que se repete", () => {
    expect(w.tabelas()).toEqual([[["Planta", "Fundura do vaso", "Sol por dia"], ["Alface", "20 cm", "4 horas"], ["Rúcula", "15 cm", "4 horas"], ["Hortelã", "20 cm", "3 horas"], ["Manjericão", "20 cm", "6 horas"], ["Pimenta", "25 cm", "6 horas"], ["Tomate-cereja", "35 cm", "6 horas"]]]);
    expect(w.xml().match(/<w:tblHeader\/>/g)).toHaveLength(1);
  });

  it("não perde palavra: só os números da lista, que o Word escreve", async () => {
    expect(await sumiram("horta.pdf", w)).toEqual(["1", "2", "3"]);
    const lista = w.paragrafos().filter((p) => p.estilo === "ListParagraph");
    expect(lista.map((p) => p.texto)).toEqual(["Olhe embaixo das folhas.", "Lave com água.", "Se voltarem, use sabão neutro."]);
    expect(lista.every((p) => p.xml.includes("<w:numPr>"))).toBe(true);
  });

  it("está em português e não abre em Modo de Compatibilidade", () => {
    expect(w.xml("styles")).toMatch(/<w:docDefaults>.*<w:lang w:val="pt-BR"/s);
    expect(w.xml("settings")).toMatch(/<w:compatSetting w:val="15" w:name="compatibilityMode"/);
    expect(w.partes.get("docProps/core.xml")!.toString()).not.toContain("Un-named");
  });

  it("tem a folha do original e a cor do texto", () => {
    expect(w.xml()).toMatch(/<w:pgSz w:w="(11899|1190\d)" w:h="1683\d" w:orient="portrait"\/>/);
    expect(w.xml("styles")).toContain('<w:color w:val="262626"/>');
  });

  it("o desenho do vaso vira imagem, com a descrição e um aviso", () => {
    expect(w.xml()).toMatch(/descr="Corte de um vaso\.[^"]*Substrato[^"]*"/);
    expect([...w.partes.keys()].filter((n) => n.startsWith("word/media/"))).toHaveLength(2); // Com o fundo verde da capa.
    expect(w.conferir).toEqual([{ pagina: 3, motivo: "desenho-virou-imagem" }]);
  });

  it("os links de dentro e de fora continuam levando", () => {
    const alvos = [...w.xml().matchAll(/<w:hyperlink [^>]*w:anchor="([^"]*)"/g)].map((m) => m[1]);
    expect(alvos).toHaveLength(2);
    for (const a of alvos) expect(w.xml()).toContain(`w:name="${a}"`);
    expect(w.partes.get("word/_rels/document.xml.rels")!.toString()).toContain('Target="https://example.com/horta"');
  });
});

describe("os outros PDFs de prova", () => {
  it("colunas.pdf: duas colunas, na ordem, com as palavras emendadas e a tabela", async () => {
    const w = await emWord("colunas.pdf");
    expect(w.titulos()).toEqual([[1, "Boletim do prédio"]]);
    const itens = w.paragrafos().filter((p) => /^\d+\. A reunião/.test(p.texto));
    expect(itens.map((p) => Number.parseInt(p.texto))).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(itens[0]!.texto).toContain("os moradores pediram que a manutenção seja feita pela manhã,");
    expect(w.xml()).toMatch(/<w:cols [^>]*w:num="2"/);
    expect(w.tabelas()).toEqual([[["Mês", "Água", "Luz", "Jardim"], ["Outubro", "R$ 812,40", "R$ 1.204,00", "R$ 350,00"], ["Novembro", "R$ 798,10", "R$ 1.180,55", "R$ 350,00"]]]);
    expect(await sumiram("colunas.pdf", w)).toEqual([]);
    expect(w.conferir).toEqual([]);
  });

  it("anotado-em-outro.pdf: o grifo e os comentários são os do Word", async () => {
    const w = await emWord("anotado-em-outro.pdf");
    const grifado = (w.xml().match(/<w:r>(?:(?!<\/w:r>).)*<w:highlight w:val="yellow"\/>.*?<\/w:r>/gs) ?? []).map(textoDo).join("");
    expect(grifado).toContain("que horas ele sai");
    const comentarios = (w.xml("comments").match(/<w:comment .*?<\/w:comment>/gs) ?? []).map((c) => [c.match(/w:author="([^"]*)"/)![1], textoDo(c)]);
    expect(comentarios).toEqual([["Outra pessoa", "Feito em outro programa: ação, é, ç"], [expect.any(String), "Uma nota solta"]]);
    for (const c of w.xml("comments").matchAll(/<w:comment [^>]*w:id="(\d+)"/g)) for (const t of ["commentRangeStart", "commentRangeEnd", "commentReference"]) expect(w.xml().split(`<w:${t} w:id="${c[1]}"`)).toHaveLength(2);
    expect(await sumiram("anotado-em-outro.pdf", w)).toEqual(["1", "2", "3"]);
  });

  it("conteudo-estragado.pdf: a página que não abre avisa e não derruba as outras", async () => {
    const w = await emWord("conteudo-estragado.pdf");
    expect(w.titulos().map(([, t]) => t)).toEqual(expect.arrayContaining(["O vaso", "A rega", "Quando algo dá errado"]));
    expect(w.conferir).toContainEqual({ pagina: 4, motivo: "pagina-nao-abriu" });
    expect(await sumiram("conteudo-estragado.pdf", w)).toEqual(["1", "2", "3"]);
  });

  it("pagina-estragada.pdf: a página que dá erro também", async () => {
    const w = await emWord("pagina-estragada.pdf");
    expect(w.conferir).toContainEqual({ pagina: 4, motivo: "pagina-nao-abriu" });
    expect(w.titulos().map(([, t]) => t)).toContain("O vaso");
  });

  it("giradas.pdf: o texto deitado volta a ficar em pé", async () => {
    const w = await emWord("giradas.pdf");
    expect(w.titulos()).toHaveLength(10);
    expect(w.tabelas()[0]).toHaveLength(7);
    expect(w.xml()).not.toContain("landscape");
  });

  it("escaneado.pdf: sem o texto reconhecido, cada página vai como imagem, e diz", async () => {
    const w = await emWord("escaneado.pdf");
    expect([...w.partes.keys()].filter((n) => n.startsWith("word/media/"))).toHaveLength(2);
    expect(w.conferir).toEqual([{ pagina: 1, motivo: "pagina-virou-imagem" }, { pagina: 2, motivo: "pagina-virou-imagem" }]);
  });

  it("escaneado.pdf: com ele, vira texto, e diz de onde veio", async () => {
    const palavras = (t: string, y: number, alto: number) => ({ palavras: t.split(" ").map((texto, i) => ({ texto, x1: 200 + i * 200, x2: 200 + i * 200 + 180, y1: y - (/[A-Zbdfhklt]/.test(texto) ? alto : alto * 0.72), y2: y, certeza: 90 })) });
    const w = await emWord("escaneado.pdf", { paginas: [1], reconhecido: async () => ({ escala: 4, blocos: [{ linhas: [palavras("Antes disso", 300, 66)] }, { linhas: [palavras("Uma horta em casa", 500, 34), palavras("nasce da luz direta", 560, 34), palavras("e nada mais", 620, 34)] }] }) });
    expect(w.paragrafos().map((p) => p.texto).filter(Boolean)).toEqual(["Antes disso", "Uma horta em casa nasce da luz direta e nada mais"]);
    expect(w.titulos()).toEqual([[1, "Antes disso"]]);
    expect(w.conferir).toEqual([{ pagina: 1, motivo: "texto-reconhecido" }]);
  });

  it("escaneado.pdf: a palavra duvidosa também vai para o Word, e a página fica em 'Vale conferir'", async () => {
    // Como num livro velho: a certeza é a que o reconhecimento deu.
    const lida = { palavras: (<const>[["Quando", 67], ["chegàmos", 10], ["era", 41], ["minha:", 15], ["Cromwell,", 38], ["porém", 50]]).map(([texto, certeza], i) => ({ texto, certeza, x1: 200 + i * 200, x2: 380 + i * 200, y1: 466, y2: 500 })) };
    const w = await emWord("escaneado.pdf", { paginas: [1], reconhecido: async () => ({ escala: 4, blocos: [{ linhas: [lida] }] }) });
    expect(w.paragrafos().map((p) => p.texto).filter(Boolean)).toEqual(["Quando chegàmos era minha: Cromwell, porém"]);
    expect(w.conferir).toEqual([{ pagina: 1, motivo: "texto-reconhecido" }]);
  });

  it("dia-a-dia/misturado.pdf: numa folha de texto só, 'Página 1 de 2' continua sendo rodapé, e a página em branco não é aviso", async () => {
    const w = await emWord("dia-a-dia/misturado.pdf");
    expect(w.paragrafos().map((p) => p.texto).join(" ")).not.toContain("Página 1");
    expect([...w.partes].some(([n, b]) => n.startsWith("word/footer") && textoDo(b.toString("utf8")).includes("Página"))).toBe(true);
    expect(w.conferir).toEqual([{ pagina: 2, motivo: "pagina-virou-imagem" }]);
    // Sobra mais de uma linha embaixo: antes o fim da folha caía numa página a mais.
    expect(Number(/<w:pgMar[^>]* w:bottom="(\d+)"/.exec(w.xml())![1])).toBeLessThan(1500);
  });

  it("a folha escaneada de lado sai em pé, com a página do Word virada", async () => {
    // A imagem tem 2380 × 3368; as linhas sobem por ela, e a primeira está à esquerda.
    const deLado = (t: string, x: number) => ({ palavras: t.split(" ").map((texto, i) => ({ texto, x1: x, x2: x + 34, y1: 3000 - i * 200 - 180, y2: 3000 - i * 200, certeza: 90 })) });
    const w = await emWord("escaneado.pdf", { paginas: [1], reconhecido: async () => ({ escala: 4, giro: 90, blocos: [{ linhas: [deLado("Uma horta em casa", 500), deLado("nasce da luz direta", 560)] }] }) });
    expect(w.paragrafos().map((p) => p.texto).filter(Boolean)).toEqual(["Uma horta em casa nasce da luz direta"]);
    expect(w.xml()).toContain('w:orient="landscape"');
  });

  it("formulario.pdf: as caixas de marcar continuam lá", async () => {
    const w = await emWord("formulario.pdf");
    expect(w.paragrafos().map((p) => p.texto).join(" ")).toMatch(/☐ ?Li e aceito as regras/);
  });
});

describe("nenhuma palavra some", () => {
  // Os outros não abrem sem senha ou sem conserto, ou são só imagem.
  const PDFS = ["horta", "colunas", "cores", "giradas", "formulario", "anotado-em-outro", "nao-aceita-mudancas", "sem-indice", "conteudo-estragado", "dia-a-dia/oficio", "dia-a-dia/contrato", "dia-a-dia/apostila", "dia-a-dia/curriculo", "dia-a-dia/folheto", "dia-a-dia/nota-fiscal", "dia-a-dia/misturado"];
  it.each(PDFS)("%s.pdf", async (nome) => {
    const w = await emWord(`${nome}.pdf`);
    expect((await sumiram(`${nome}.pdf`, w)).filter((p) => !/^(\d{1,2}|[a-z])$/.test(p))).toEqual([]);
    // Uma frase, um preço ou uma data não viram fórmula.
    expect(w.conferir.map((c) => c.motivo)).not.toContain("formula-virou-imagem");
  });
});

describe("formulas.pdf", () => {
  let w: Word;
  beforeAll(async () => void (w = await emWord("formulas.pdf")));
  const descricoes = () => [...w.xml().matchAll(/<wp:docPr [^>]*descr="([^"]*)"/g)].map((m) => m[1]!);
  const comeca = (t: string) => w.paragrafos().find((p) => p.texto.startsWith(t))!;

  it("a fórmula em linha própria é uma imagem, com as palavras dela na descrição, e o número continua texto", () => {
    for (const n of ["(1.1)", "(1.2)", "(1.3)", "(2.1)"]) {
      const dela = w.paragrafos().filter((p) => p.texto === n);
      expect(dela).toHaveLength(1);
      expect(dela[0]!.xml.match(/<w:drawing>/g)).toHaveLength(1);
    }
    // As três linhas da (1.2) são uma imagem só, e a (1.3) não perde o denominador.
    expect(descricoes().filter((d) => d.replace(/\s/g, "").includes("Dc(s)=|") && d.split("=").length === 4)).toHaveLength(1);
    expect(descricoes().find((d) => d.startsWith("K("))!.replace(/\s/g, "")).toMatch(/C.?s\(s\).*C.?0\(s\).*Ψk.*1\+e−\(sT\)α/);
  });

  it("a frase não se parte: a fórmula simples fica texto, e a que o texto não mostra é uma imagem na linha", () => {
    const p = comeca("Cada canteiro recebe");
    expect(p.texto).toMatch(/e o lado do canteiro, *= 2,76 m, não muda durante o ano inteiro\. .* a soma das regas \(H ?∑ ?RT ?\), e o que sobra .* perto de 10−3 m, um número .* semanas \[1\]\.$/);
    expect(p.xml.match(/<w:drawing>/g)).toHaveLength(1);
    // O expoente continua no alto, e o índice embaixo.
    expect(p.xml).toMatch(/<w:vertAlign w:val="superscript"\/>(?:(?!<w:r>).)*<w:t[^>]*>−</s);
    expect(p.xml).not.toContain("Courier");
    expect(p.xml).toMatch(/<w:vertAlign w:val="subscript"\/>(?:(?!<w:r>).)*<w:t[^>]*>T/s);
    const conta = comeca("O crescimento depende");
    expect(conta.texto).toMatch(/a planta cresce na forma *, e no sol forte ela segue *\. As duas contas estão/);
    expect(conta.xml.match(/<w:drawing>/g)).toHaveLength(2);
  });

  it("o título em negrito com uma fórmula sem negrito é um só", () => {
    expect(comeca("A conta da horta").texto).toMatch(/canteiro de lado *= 2,76 m com pouca água$/);
  });

  it("um pedaço de fórmula não é nota de rodapé nem chamada", () => {
    expect(w.xml()).not.toContain("<w:footnoteReference");
    expect(textoDo(w.xml("footnotes"))).toBe("");
  });

  it("avisa em cada página que a fórmula não se edita", () => {
    expect(w.conferir.filter((c) => c.motivo === "formula-virou-imagem").map((c) => c.pagina)).toEqual([1, 2]);
  });

  it("nenhuma letra some: a da fórmula está na descrição da imagem", async () => {
    const letras = (ps: string[]) => [...ps.join("").normalize("NFKC")];
    const sobram = letras(w.palavras());
    expect(letras(await palavrasDoPdf("formulas.pdf")).filter((c) => {
      const i = sobram.indexOf(c);
      if (i >= 0) sobram.splice(i, 1);
      return i < 0;
    }).filter((c) => !/[12]/.test(c))).toEqual([]); // O número da página e os da bibliografia, que o Word escreve.
  });
});

describe("fracoes.pdf", () => {
  let w: Word;
  beforeAll(async () => void (w = await emWord("fracoes.pdf")));
  const contas = () => w.paragrafos().filter((p) => /^\(1\.\d\)$/.test(p.texto));
  const descricao = (xml: string) => xml.match(/ descr="([^"]*)"/)?.[1]?.replace(/\s/g, "") ?? "";
  const comeca = (t: string) => w.paragrafos().find((p) => p.texto.startsWith(t))!;

  it("nenhum número se solta da fração: o 1 e o 2 estão na imagem da conta", () => {
    expect(w.paragrafos().filter((p) => /^[12]$/.test(p.texto))).toEqual([]);
    const [a, b, c, d, , f] = contas().map((p) => descricao(p.xml));
    expect(a).toMatch(/=1√2\[/);
    expect(b!.match(/1√2/g)).toHaveLength(2);
    // Os expoentes estão em cima do traço, e o 2 embaixo.
    expect(c).toMatch(/eiq·r\+e−iq·r2\]\.$/);
    expect(d!.match(/q2/g)).toHaveLength(2);
    // "½" no meio da conta, sem "=" ao lado.
    expect(f).toMatch(/S\(p1,x2\)12\(eiqx1/);
  });

  it("cada número de fórmula sai uma vez só, ao lado de uma imagem", () => {
    expect(contas().map((p) => [p.texto, p.xml.match(/<w:drawing>/g)?.length])).toEqual([1, 2, 3, 4, 5, 6].map((n) => [`(1.${n})`, 1]));
  });

  it("a frase do alto da página seguinte não encosta na fórmula (1.3), que fica no pé da outra", () => {
    const ps = w.paragrafos();
    const antesDe = (p: (typeof ps)[number]) => Number(p.xml.match(/<w:spacing [^>]*w:before="(\d+)"/)?.[1] ?? 0) / 20;
    const depoisDa = (n: string) => ps[ps.findIndex((p) => p.texto === n) + 1]!;
    expect(depoisDa("(1.3)").texto).toMatch(/^Cada canteiro/);
    expect(antesDe(depoisDa("(1.3)"))).toBeGreaterThan(4);
    expect(Math.abs(antesDe(depoisDa("(1.3)")) - antesDe(depoisDa("(1.2)")))).toBeLessThan(1);
  });

  it("a fórmula larga e o número dela cabem numa linha", () => {
    const { xml } = contas().at(-1)!;
    const pagina = [...w.xml().matchAll(/<w:pgSz w:w="(\d+)".*?<w:pgMar [^>]*w:right="(\d+)"[^>]*w:left="(\d+)"/gs)].at(-1)!.slice(1).map(Number);
    const util = (pagina[0]! - pagina[1]! - pagina[2]!) / 20;
    const largura = Number(xml.match(/<wp:extent cx="(\d+)"/)![1]) / 12700;
    const [meio] = [...xml.matchAll(/<w:tab w:val="(?:center|left)" w:pos="(\d+)"/g)].map((m) => Number(m[1]) / 20);
    const comeco = xml.includes('w:val="center"') ? meio! - largura / 2 : (meio ?? 0);
    expect(comeco).toBeGreaterThanOrEqual(0);
    // "(1.6)" em Cambria 12 tem uns 27 pontos.
    expect(comeco + largura + 27).toBeLessThan(util);
  });

  it("no sumário, os pontinhos vêm depois do nome", () => {
    const { xml } = w.paragrafos().find((p) => /^1\.1 O que se mede 2$/.test(p.texto))!;
    expect([...xml.matchAll(/<w:tab w:val="(\w+)" w:pos="(\d+)"( w:leader="dot")?\/>/g)].map((m) => [m[1], Math.round(Number(m[2]) / 20), !!m[3]])).toEqual([["left", 47, false], ["right", 454, true]]);
  });

  it("a capa: os logotipos no lugar deles na folha, e o título centrado, com a quebra dele", () => {
    const logotipos = [...w.xml().matchAll(/<wp:positionH relativeFrom="page"><wp:posOffset>(\d+)<.*?<wp:positionV relativeFrom="page"><wp:posOffset>(\d+)<.*?<wp:extent cx="(\d+)"/gs)].map((m) => m.slice(1).map((n) => Math.round(Number(n) / 12700)));
    expect(logotipos).toEqual([[30, 25, 115], [492, 39, 73]]);
    const titulo = comeca("Quanto cresce");
    // O meio está no estilo do título.
    expect(w.xml("styles").split("<w:style ").find((e) => e.includes(`w:styleId="${titulo.estilo}"`))).toContain('<w:jc w:val="center"/>');
    expect(titulo.xml).not.toContain("<w:jc ");
    expect(titulo.xml.replace(/<w:br\/>/g, "|").replace(/<[^>]*>/g, "")).toMatch(/^Quanto cresce um canteiro\|de lado/);
  });

  it("a capa e a folha de aprovação não se misturam nem mudam a margem das outras", () => {
    const margens = [...w.xml().matchAll(/<w:pgMar w:top="(\d+)"[^>]*w:left="(\d+)"/g)].map((m) => m.slice(1).map((n) => Math.round(Number(n) / 20)));
    expect(margens).toEqual([[84, 85], [86, 85]]);
    const nomes = w.paragrafos().filter((p) => p.texto === "Marina da Horta Inventada");
    expect(nomes.map((p) => p.xml.includes("<w:pageBreakBefore/>"))).toEqual([false, true]);
    expect([...w.partes.keys()].filter((n) => n.startsWith("word/header")).map((n) => textoDo(w.partes.get(n)!.toString())).join("")).toBe("");
  });

  it("na folha de aprovação, cada nome tem a linha de assinar em cima", () => {
    const ps = w.paragrafos();
    for (const nome of ["Rui Campos Leal", "Joana Dias Melo"]) {
      const linha = ps[ps.findIndex((p) => p.texto === nome) - 1]!;
      expect(linha.texto).toBe("");
      expect([...linha.xml.matchAll(/<w:tab w:val="left" w:pos="(\d+)"( w:leader="underscore")?/g)].map((m) => [Math.round(Number(m[1]) / 20), !!m[2]])).toEqual([[113, false], [340, true]]);
      expect(linha.xml).toContain("<w:keepNext/>");
    }
    expect(w.titulos().map(([, t]) => t)).not.toContain("Rui Campos Leal");
  });
});

describe("centrado.pdf", () => {
  let w: Word;
  beforeAll(async () => void (w = await emWord("centrado.pdf")));
  const escrito = (xml: string) => xml.replace(/<w:tab\/>/g, "→").replace(/<w:br\/>/g, "|").replace(/<w:drawing>.*?<\/w:drawing>/gs, "√").replace(/<[^>]*>/g, "");
  /** O alinhamento do parágrafo ou, se ele não diz, o do estilo. */
  const alinhamento = (p: ReturnType<Word["paragrafos"]>[number]) => (p.xml.match(/<w:jc w:val="(\w+)"/) ?? w.xml("styles").split("<w:style ").find((e) => e.includes(`w:styleId="${p.estilo}"`))?.match(/<w:jc w:val="(\w+)"/))?.[1];

  it("na folha de rosto, cada pessoa tem a sua linha, no meio", () => {
    const ps = w.paragrafos().filter((p) => /Orientador:|Professor/.test(p.texto));
    expect(ps.map((p) => [escrito(p.xml), alinhamento(p)])).toEqual([["Orientador: Rui Campos Leal|Coorientadora: Joana Dias Melo", "center"], ["Professor: Davi Rocha Lima", "center"], ["Professora: Lia Souza Reis", "center"]]);
    for (const p of ps) expect(p.xml).not.toContain("<w:ind ");
  });

  it("o título com a raiz no começo da segunda linha fica no meio, com a quebra dele", () => {
    const ps = w.paragrafos().filter((p) => /^Crescimento das hortaliças|regados só pela manhã$/.test(p.texto));
    const [a, b] = ["Crescimento das hortaliças em canteiro largo", "√ = 2,76 m de lado e regados só pela manhã"];
    // Na folha de rosto, com a entrelinha grande, são dois parágrafos, do mesmo nível.
    expect(ps.map((p) => [escrito(p.xml).replace(/\s/g, " "), alinhamento(p)])).toEqual([a, b, `${a}|${b}`].map((t) => [t, "center"]));
    expect(new Set(ps.map((p) => p.estilo)).size).toBe(1);
    for (const p of ps) expect(p.xml).not.toContain("<w:ind ");
  });

  it("no sumário, o nome de duas linhas é um item só, e a palavra partida se emenda", () => {
    const itens = w.paragrafos().map((p) => escrito(p.xml)).filter((t) => /^1\.\d→/.test(t));
    expect(itens).toEqual(["1.1→O que se mede no canteiro e como se anota o crescimento das plantas de folha→2", "1.2→A ÁGUA QUE CADA CANTEIRO RECEBE NA SEMANA E O CRESCIMENTO DE TODAS AS PLANTAS→2"]);
  });
});

describe("o pedido", () => {
  it("só as páginas escolhidas, e conta cada uma", async () => {
    const andou: number[][] = [];
    const w = await emWord("horta.pdf", { paginas: [5, 2, 2, 99], aoAndar: (a, b) => andou.push([a, b]) });
    expect(w.titulos().filter(([n]) => n === 1).map(([, t]) => t)).toEqual(["Antes de plantar", "A rega"]);
    expect(andou).toEqual([[1, 2], [2, 2]]);
    // O link para uma página que ficou de fora vira texto comum.
    expect(w.xml()).not.toContain("w:anchor=");
  });

  it("a senha abre, e sem ela o erro chega a quem chamou", async () => {
    expect((await emWord("senha.pdf", { senha: "vaso" })).titulos()).toHaveLength(10);
    await expect(converter({ pdf: lerPdf("senha.pdf") })).rejects.toMatchObject({ name: "PasswordException" });
  });

  it("para quando mandam parar", async () => {
    const parar = new AbortController();
    await expect(converter({ pdf: lerPdf("horta.pdf"), parar: parar.signal, aoAndar: (n) => n === 2 && parar.abort() })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("não gasta o PDF de quem chamou", async () => {
    const pdf = lerPdf("colunas.pdf");
    const antes = pdf.byteLength;
    await converter({ pdf });
    expect(pdf.byteLength).toBe(antes);
  });
});

describe("os PDFs do dia a dia", () => {
  const letrasDe = (w: Word) => w.paragrafos().map((p) => p.texto);

  it("oficio.pdf: o telefone no começo da linha continua telefone, e quem está à esquerda não vai para o meio", async () => {
    const w = await emWord("dia-a-dia/oficio.pdf");
    expect(letrasDe(w).find((t) => t.includes("Qualquer dúvida"))).toMatch(/^4\. Qualquer dúvida .* no telefone \(00\) 5555-0102, das 8h às 17h\.$/);
    expect(w.paragrafos().find((p) => p.texto === "MARINA TEIXEIRA")!.xml).not.toContain('<w:jc w:val="center"/>');
    expect(await sumiram("dia-a-dia/oficio.pdf", w)).toEqual(["b", "c", "a"]); // Os itens da lista.
  });

  it.each(["contrato", "oficio", "apostila"])("%s.pdf se diz em inglês, mas está em português: o Word sai em português", async (nome) => {
    expect(Buffer.from(lerPdf(`dia-a-dia/${nome}.pdf`)).toString("latin1")).toMatch(/\/Lang ?\(en-US\)/);
    const w = await emWord(`dia-a-dia/${nome}.pdf`);
    expect(w.xml("styles")).toMatch(/<w:docDefaults>.*<w:lang w:val="pt-BR"/s);
  });

  it("contrato.pdf: as duas assinaturas ficam uma ao lado da outra, cada nome debaixo da sua linha", async () => {
    const w = await emWord("dia-a-dia/contrato.pdf");
    expect(letrasDe(w)).toEqual(expect.arrayContaining(["Rui Campos Leal Joana Dias Melo", "LOCADOR LOCATÁRIO", "1ª testemunha 2ª testemunha"]));
    expect((await sumiram("dia-a-dia/contrato.pdf", w)).sort()).toEqual(["1", "2", "2", "2", "a", "b", "c"]); // Os itens da lista e a "Página 1 de 2".
  });

  it("apostila.pdf: a tabela inteira, e a resposta separada da pergunta", async () => {
    const w = await emWord("dia-a-dia/apostila.pdf");
    expect(w.tabelas()[0]!.at(-1)).toEqual(["Siltosa", "Forma uma bolinha que se desmancha", "Composto", "Cobertura de palha"]);
    expect(letrasDe(w).some((t) => /^Resposta:/.test(t))).toBe(true);
    expect(w.conferir).toEqual([]);
    // Os números e as letras das listas, e o da página, quem escreve é o Word.
    expect((await sumiram("dia-a-dia/apostila.pdf", w)).sort()).toEqual(["1", "2", "2", "3", "a", "a", "b", "b", "c", "c", "d", "d"]);
  });

  it("curriculo.pdf: a lateral colorida e o texto ficam lado a lado, e tudo se edita", async () => {
    const w = await emWord("dia-a-dia/curriculo.pdf");
    expect(letrasDe(w)).toEqual(expect.arrayContaining(["(00) 5555-0199", "bia.nunes@exemplo.example", "Organização de estoque", "Primeiros socorros, 2024", "Excel intermediário, 2023", "Escala, treinamento e avaliação de oito pessoas."]));
    // Uma tabela sem bordas, com a cor da lateral na primeira célula.
    expect(w.xml().match(/<w:tc>/g)).toHaveLength(2);
    expect(w.xml()).toMatch(/<w:tc><w:tcPr>(?:(?!<\/w:tcPr>).)*w:fill="23395b"/);
    // Nenhuma palavra dentro de figura: só o retrato e as barrinhas são desenho.
    expect([...w.xml().matchAll(/ descr="([^"]*)"/g)].map((m) => m[1]).join("")).toBe("");
    expect(w.conferir).toEqual([]);
    expect(await sumiram("dia-a-dia/curriculo.pdf", w)).toEqual([]);
  });

  it("folheto.pdf: os três lados de cada folha, e o mapa com as palavras inteiras", async () => {
    const w = await emWord("dia-a-dia/folheto.pdf");
    expect(letrasDe(w)).toEqual(expect.arrayContaining(["Feira de mudas", "Sábado, 9 de maio das 8h às 14h", "A feira muda para o ginásio da escola, no mesmo horário."]));
    expect([...w.xml().matchAll(/ descr="([^"]*)"/g)].map((m) => m[1]).filter(Boolean)).toEqual(["Praça Rodoviária"]);
    expect(await sumiram("dia-a-dia/folheto.pdf", w)).toEqual([]);
  });

  it("nota-fiscal.pdf: um produto por linha, os números inteiros e o código de barras", async () => {
    const w = await emWord("dia-a-dia/nota-fiscal.pdf");
    const linhas = w.tabelas().flat();
    expect(linhas).toContainEqual(["0230", "Grama em placa, tapete com rolo de 0,40 x 1,25 m, entregue no local", "06029090", "5102", "M2", "45,00", "8,50", "382,50", "0,00"]);
    expect(w.xml().match(/<w:drawing>/g)).toHaveLength(1);
    expect(await sumiram("dia-a-dia/nota-fiscal.pdf", w)).toEqual([]);
  });

  it("misturado.pdf: só a página escaneada avisa; a que está em branco de propósito, não", async () => {
    const w = await emWord("dia-a-dia/misturado.pdf");
    expect(w.conferir).toEqual([{ pagina: 2, motivo: "pagina-virou-imagem" }]);
  });
});
