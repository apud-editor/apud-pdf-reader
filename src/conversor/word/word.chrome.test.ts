// @vitest-environment node
// O Word em páginas, num Chrome de verdade, montado como no programa e com a regra de segurança dele. A impressão é a do
// Chrome; a do Windows, que é a mesma, se prova em src-tauri/caixas/oficina/tests/folhas.rs.
import { readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { motorDosTestes } from "../../leitura/motor/para-testes.ts";
import { abrirChrome } from "../../reconhecer/prova/servir.ts";
import { servirProva } from "../prova/servir.ts";
import { ESCALA } from "./index.ts";
import { campo, docx, fila, forma, grupo, linhas, naLinha, naPagina, nota, p, pict, secao, t, tabela, WPG } from "./prova/fazer.ts";
import type { DaCaixa, DaPagina, DaProva } from "./prova/prova.ts";

declare const window: Pick<Window, "folhas" | "paginas" | "caixas" | "faltam" | "parar">;

const PASTA = "testes/words";
let servidor: Awaited<ReturnType<typeof servirProva>>;
let chrome: Browser;
let pagina: Page;
let motor: MotorDeTela;
/** O computador de quem mandou o arquivo: ninguém pode bater nele. */
let espia: Server;
let espiao = "";
const bateram: string[] = [];
const deFora: string[] = [];
const erros: string[] = [];

beforeAll(async () => {
  espia = createServer((q, r) => (bateram.push(q.url ?? ""), r.end("ok")));
  await new Promise<void>((r) => espia.listen(0, "127.0.0.1", r));
  espiao = `http://127.0.0.1:${(espia.address() as { port: number }).port}`;
  [servidor, chrome, motor] = await Promise.all([servirProva("src/conversor/word/prova"), abrirChrome(), motorDosTestes()]);
  pagina = await chrome.newPage();
  pagina.on("request", (r) => {
    if (!r.url().startsWith(servidor.endereco) && !/^(blob|data):/.test(r.url())) deFora.push(r.url());
  });
  pagina.on("pageerror", (e) => erros.push(String(e)));
  // Um endereço que a regra de segurança barra também conta: o conversor não pode nem pedir.
  pagina.on("console", (m) => void (m.type() === "error" && !/404/.test(m.text()) && erros.push(m.text())));
  await pagina.goto(servidor.endereco);
}, 120_000);
afterAll(async () => {
  await chrome?.close();
  await servidor?.fechar();
  await new Promise((r) => espia?.close(r));
});

let vez = 0;
async function servir(bytes: Uint8Array): Promise<string> {
  const endereco = `/feito/${++vez}.docx`;
  await pagina.route(`**${endereco}`, (rota) => rota.fulfill({ body: Buffer.from(bytes) }));
  return endereco;
}
const paginas = async (bytes: Uint8Array, como?: { dicas?: boolean }): Promise<DaPagina[]> => {
  const endereco = await servir(bytes);
  return pagina.evaluate(([e, c]) => window.paginas(e, c), [endereco, como] as const);
};
const caixas = async (bytes: Uint8Array): Promise<DaCaixa[]> => {
  const endereco = await servir(bytes);
  return pagina.evaluate((e) => window.caixas(e), endereco);
};
/** O que a tela diz que faltou: "desenho" uma vez para cada um. */
const faltas = async (bytes: Uint8Array): Promise<string[]> => (await folhas(await servir(bytes))).faltas.flatMap((f) => Array.from({ length: f.quantas }, () => f.qual)).sort();
const folhas = async (endereco: string): Promise<DaProva> => pagina.evaluate((e) => window.folhas(e), endereco);

/** Imprime como o programa, numa página que não tem rede. */
async function imprimir(f: DaProva): Promise<Buffer> {
  const casa = `${servidor.endereco}/folhas/`;
  const papel = await chrome.newPage({ javaScriptEnabled: false });
  await papel.route("**/*", (rota) => {
    const nome = rota.request().url().slice(casa.length);
    const parte = f.recursos.find((r) => r.nome === nome);
    if (!rota.request().url().startsWith(casa) || (nome && !parte)) return deFora.push(rota.request().url()), rota.abort();
    return rota.fulfill(parte ? { contentType: parte.tipo, body: Buffer.from(parte.base64, "base64") } : { contentType: "text/html", body: f.html });
  });
  try {
    await papel.goto(casa, { waitUntil: "load" });
    return await papel.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, scale: ESCALA });
  } finally {
    await papel.close();
  }
}

describe("os arquivos de prova", () => {
  const nomes = readdirSync(join(import.meta.dirname, "../../..", PASTA)).filter((n) => n.endsWith(".docx") && n !== "com-senha.docx");
  /** O que o leitor não desenha, e diz. */
  const FALTAS: Record<string, unknown[]> = {
    "relatorio.docx": [{ qual: "grafico", quantas: 1, paginas: [1] }, { qual: "figura", quantas: 1, paginas: [3] }],
    "busca-fora.docx": [{ qual: "figura", quantas: 2, paginas: [1] }],
  };

  it.each(nomes)("%s: cada página no seu tamanho, e nenhuma palavra some", async (nome) => {
    const endereco = `/words/${nome}`;
    const f = await folhas(endereco);
    const pdf = await motor.abrir(new Uint8Array(await imprimir(f)).buffer);
    expect(pdf.paginas).toBe(f.tamanhos.length);
    const textos: string[] = [];
    for (const [i, { largura, altura }] of f.tamanhos.entries()) {
      const { largura: l, altura: a } = await pdf.pagina(i + 1);
      expect(Math.abs(l - largura) + Math.abs(a - altura)).toBeLessThan(1);
      textos.push((await pdf.texto(i + 1)).map((x) => x.texto + (x.fimDaLinha ? "\n" : "")).join(""));
    }
    await pdf.fechar();
    expect(await pagina.evaluate(([e, x]) => window.faltam(e, x), [endereco, textos] as const)).toEqual([]);
    expect(f.faltas).toEqual(FALTAS[nome] ?? []);
    // O que o navegador lê, na hora de imprimir, é o que se mediu.
    expect(await pagina.evaluate((h) => `<body>${new DOMParser().parseFromString(h, "text/html").body.innerHTML}</body>` === h.slice(h.indexOf("<body>"), -"</html>".length), f.html)).toBe(true);
    expect(erros).toEqual([]);
  });

  it("o texto fica solto em cada página, e não dentro de um bloco só", async () => {
    // Num bloco, "Cobrir dados" e os outros programas não o acham.
    const pdf = await imprimir(await folhas("/words/oficio.docx"));
    expect(pdf.includes("/Subtype /Form")).toBe(false);
  });

  it("os títulos viram o sumário do PDF", async () => {
    const pdf = await motor.abrir(new Uint8Array(await imprimir(await folhas("/words/trabalho.docx"))).buffer);
    const sumario = await pdf.sumario!();
    expect(sumario.length).toBeGreaterThan(3);
    await pdf.fechar();
  });
});

describe("a conta das páginas", () => {
  // Uma folha de 400 pontos com margem de 50: cabem 21 linhas de 12.
  it("cabem as linhas que o Word põe, com a altura que a letra pede", async () => {
    const [um, dois] = await paginas(docx(linhas(25)));
    expect(um!.corpo).toMatch(/linha 21\.$/);
    expect(dois!.corpo).toMatch(/^linha 22\./);
    expect(um!.fim).toBeGreaterThan(50 + 20 * 13.79);
    expect(um!.fim).toBeLessThan(350.5);
  });

  it("um parágrafo vazio ocupa uma linha", async () => {
    const [um, dois] = await paginas(docx(p().repeat(20) + p("cabe") + p("não cabe")));
    expect([um!.corpo, dois!.corpo]).toEqual(["cabe", "não cabe"]);
  });

  it("um parágrafo comprido se parte sem perder nem repetir nada, também da direita para a esquerda", async () => {
    for (const palavra of ["casa ", "שלום ", "e\u0301gua "]) {
      const tudo = Array.from({ length: 400 }, (_, i) => `${palavra}${i} `).join("");
      const ps = await paginas(docx(p(t(tudo, palavra.startsWith("ש") ? "<w:rtl/>" : ""))));
      expect(ps.length).toBeGreaterThan(1);
      expect(ps.map((x) => x.corpo).join("").replace(/\s+/g, " ").trim()).toBe(tudo.replace(/\s+/g, " ").trim());
    }
  });

  it("um título não fica sozinho no pé, e o parágrafo não deixa uma linha só para trás", async () => {
    const comNext = await paginas(docx(linhas(20) + p("Título", "<w:keepNext/>") + p("O texto dele.")));
    expect(comNext[1]!.corpo).toBe("TítuloO texto dele.");
    const quatro = `${"palavra ".repeat(28)}fim`;
    const viuva = await paginas(docx(linhas(20) + p(quatro, "<w:widowControl/>")));
    expect(viuva[0]!.corpo).toMatch(/linha 20\.$/);
  });

  it("as marcas de página do Word valem quando foi ele que gravou", async () => {
    const corpo = linhas(18) + p() + p(`<w:r><w:lastRenderedPageBreak/></w:r>${t("aqui começou outra")}`) + linhas(10, "depois");
    expect((await paginas(docx(corpo, { por: "Microsoft Office Word" })))[1]!.corpo).toMatch(/^aqui começou outra/);
    expect((await paginas(docx(corpo, { por: "LibreOffice" })))[1]!.corpo).toMatch(/^depois 2\./);
  });

  it("quebra de página no começo de um parágrafo não leva o resto dele embora", async () => {
    const ps = await paginas(docx(p("antes") + p(`<w:r><w:br w:type="page"/></w:r>${t("depois da quebra")}`) + p("fim")));
    expect(ps.map((x) => x.corpo)).toEqual(["antes", "depois da quebrafim"]);
  });

  it("cada seção tem o seu tamanho, e o cabeçalho da primeira e das pares é outro", async () => {
    const refs = (["default", "first", "even"] as const).map((q) => `<w:headerReference w:type="${q}" r:id="h${q}"/>`).join("") + '<w:footerReference w:type="default" r:id="pe"/>';
    const bytes = docx(linhas(60), {
      secao: secao(400, 400, 50, "<w:titlePg/>", refs),
      ajustes: "<w:evenAndOddHeaders/>",
      ligadas: { hdefault: { tipo: "header", corpo: p("comum") }, hfirst: { tipo: "header", corpo: p("primeira") }, heven: { tipo: "header", corpo: p("par") }, pe: { tipo: "footer", corpo: p(`${t("página ")}${campo("PAGE", t("9"))}${t(" de ")}${campo("NUMPAGES", t("9"))}`) } },
    });
    const ps = await paginas(bytes);
    expect(ps.map((x) => x.cabeca)).toEqual(["primeira", "par", "comum"]);
    expect(ps.map((x) => x.pe)).toEqual(["", "", "página 3 de 3"]);
    const duas = await folhas(await servir(docx(p("em pé") + p("", secao(300, 500)) + p("deitada"), { secao: secao(500, 300) })));
    expect(duas.tamanhos).toEqual([{ largura: 300, altura: 500 }, { largura: 500, altura: 300 }]);
  });

  it("a nota fica na página de quem a chama", async () => {
    const [um, dois] = await paginas(docx(linhas(17) + p(`${t("com nota")}${nota(1)}`) + linhas(8, "depois"), { notas: ["A nota de baixo."] }));
    expect(um!.notas).toContain("A nota de baixo.");
    expect(um!.corpo).toContain("com nota");
    expect(dois!.notas).toBe("");
    expect(um!.fim).toBeLessThan(337);
  });

  it("a nota chamada no título que se repete fica na primeira página da tabela", async () => {
    const corpo = tabela([100, 200], fila([p(`${t("Mês")}${nota(1)}`), p("Quanto")], "<w:tblHeader/>"), ...Array.from({ length: 50 }, (_, i) => fila([p(`mês ${i + 1}`), p(`R$ ${i + 1},00`)])));
    const ps = await paginas(docx(corpo, { notas: ["A nota do título."] }));
    expect(ps.length).toBeGreaterThan(2);
    expect(ps.map((x) => x.notas.trim())).toEqual(["1 A nota do título.", ...ps.slice(1).map(() => "")]);
    for (const x of ps) expect(x.corpo).toMatch(/^\s*Mês1Quanto/);
    // O desenho preso ao título, sim, se repete com ele.
    const selo = tabela([100, 200], fila([p(`${t("Mês")}${naPagina(forma(p("selo"), 60, 30), 60, 30, 300, 50)}`), p("Quanto")], "<w:tblHeader/>"), ...Array.from({ length: 30 }, (_, i) => fila([p(`mês ${i + 1}`), p()])));
    expect((await caixas(docx(selo))).map((c) => c.texto)).toEqual(["selo", "selo"]);
  });

  it("uma tabela se parte entre as linhas, repete o título e não perde nada", async () => {
    const corpo = tabela([100, 200], fila([p("Mês"), p("Quanto")], "<w:tblHeader/>"), ...Array.from({ length: 40 }, (_, i) => fila([p(`mês ${i + 1}`), p(`R$ ${i + 1},00`)])));
    const ps = await paginas(docx(corpo));
    expect(ps.length).toBeGreaterThan(1);
    for (const x of ps) expect(x.corpo).toMatch(/^\s*MêsQuanto/);
    expect(ps.map((x) => x.corpo).join("").match(/mês \d+/g)).toHaveLength(40);
  });

  it("uma linha de tabela mais alta que a folha se parte, com a casa do lado no meio, e a conta acaba", async () => {
    const alta = fila([linhas(50), p("no meio")], "", '<w:vAlign w:val="center"/>');
    const ps = await paginas(docx(tabela([200, 100], alta)), { dicas: true });
    const tudo = ps.map((x) => x.corpo).join("");
    expect(tudo.match(/linha \d+\./g)).toHaveLength(50);
    expect(tudo).toContain("no meio");
    const dentro = await paginas(docx(tabela([300], fila([tabela([250], ...Array.from({ length: 45 }, (_, i) => fila([p(`de dentro ${i + 1}.`)]))) + p()]))));
    expect(dentro.map((x) => x.corpo).join("").match(/de dentro \d+\./g)).toHaveLength(45);
  });
});

describe("as caixas de texto", () => {
  const dentro = p("dentro um") + p("dentro dois");
  const antiga = (texto: string, estilo: string, l: number, a: number, id = "") => pict(`<v:shape id="${id}" type="#_x0000_t202" style="${estilo};width:${l}pt;height:${a}pt"><v:textbox style="mso-next-textbox:#${id && `${id.slice(0, -1)}${Number(id.at(-1)) + 1}`}" inset="3pt,3pt,3pt,3pt"><w:txbxContent>${texto}</w:txbxContent></v:textbox></v:shape>`);

  it.each([
    ["uma forma", naLinha(forma(dentro, 150, 60), 150, 60)],
    ["um grupo", naLinha(grupo(forma(dentro, 150, 60), 150, 60), 150, 60, WPG)],
    ["do jeito antigo", antiga(dentro, "", 150, 60)],
  ])("na linha do texto, o texto fica dentro dela e a página não cresce: %s", async (_, caixa) => {
    const certo = [{ texto: "dentro umdentro dois", cabe: true }];
    // Embaixo da linha da caixa cabem dezessete, e mais nenhuma.
    const solta = docx(p(`${t("antes ")}${caixa}${t(" depois")}`) + linhas(18));
    expect(await caixas(solta)).toEqual(certo);
    const ps = await paginas(solta);
    expect(ps.map((x) => x.corpo.match(/linha \d+/g)?.length)).toEqual([17, 1]);
    expect(ps[0]!.fim).toBeLessThan(350.5);
    expect(await caixas(docx(tabela([200, 100], fila([p(`${t("na casa ")}${caixa}`), p("ao lado")]))))).toEqual(certo);
    const naNota = docx(p(`${t("corpo")}${nota(1)}`), { notas: [`${t(" na nota ")}${caixa}`] });
    expect(await caixas(naNota)).toEqual(certo);
    expect((await paginas(naNota))[0]!.notas).toContain("na nota dentro umdentro dois");
  });

  it("no SmartArt, que guarda o desenho pronto noutra parte, também", async () => {
    const sp = '<dsp:sp><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></dsp:spPr><dsp:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="1200"/><a:t>no topo</a:t></a:r></a:p><a:p><a:r><a:rPr sz="1200"/><a:t>embaixo</a:t></a:r></a:p></dsp:txBody></dsp:sp>';
    const espacos = 'xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
    const dgm = "http://schemas.openxmlformats.org/drawingml/2006/diagram";
    const bytes = docx(p(`${t("antes ")}${naLinha(`<dgm:relIds xmlns:dgm="${dgm}" r:dm="data1"/>`, 150, 60, dgm)}`) + linhas(18), {
      ligadas: { data1: { tipo: "diagramData", corpo: `<dgm:dataModel xmlns:dgm="${dgm}"/>` }, drawing1: { tipo: "diagramDrawing", corpo: `<dsp:drawing ${espacos}><dsp:spTree>${sp}</dsp:spTree></dsp:drawing>` } },
    });
    expect(await caixas(bytes)).toEqual([{ texto: "no topoembaixo", cabe: true }]);
    expect((await paginas(bytes)).map((x) => x.corpo.match(/linha \d+/g)?.length)).toEqual([17, 1]);
  });

  it("com uma tabela e um link dentro, também", async () => {
    const link = (d: string) => `<w:hyperlink w:anchor="a">${d}</w:hyperlink>`;
    const caixa = naLinha(forma(tabela([60, 60], fila([p("a1"), p("b1")])) + p(link(t("vai"))), 150, 60), 150, 60);
    expect(await caixas(docx(p(link(`${t("fora ")}${caixa}`))))).toEqual([{ texto: "a1b1vai", cabe: true }]);
  });

  it("o texto que não cabe segue na caixa ligada, na ordem, nos dois jeitos de escrever", async () => {
    const muito = linhas(14, "corrida");
    const nova = (txbx: string, x: number, y: number) => naPagina(forma("", 120, 80, { txbx }), 120, 80, x, y);
    const novas = docx(p(`${t("oi")}${nova(`<wps:txbx id="1"><w:txbxContent>${muito}</w:txbxContent></wps:txbx>`, 60, 100)}${nova('<wps:linkedTxbx id="1" seq="1"/>', 220, 100)}${nova('<wps:linkedTxbx id="1" seq="2"/>', 220, 220)}`));
    const solta = (x: number) => `position:absolute;margin-left:${x}pt;margin-top:40pt`;
    const antigas = docx(p(`${t("oi")}${antiga(muito, solta(0), 100, 80, "c1")}${antiga("", solta(110), 100, 80, "c2")}${antiga("", solta(220), 80, 80, "c3")}`));
    for (const bytes of [novas, antigas]) {
      const feitas = await caixas(bytes);
      expect(feitas.map((c) => c.cabe)).toEqual([true, true, true]);
      expect(feitas.map((c) => c.texto.match(/\d+/g)?.length)).toEqual([5, 5, 4]);
      expect(feitas.map((c) => c.texto).join("")).toBe(Array.from({ length: 14 }, (_, i) => `corrida ${i + 1}.`).join(""));
      expect(await faltas(bytes)).toEqual([]);
    }
  });

  it("o que passa muito de uma caixa não cobre o texto da página: some, como no Word, e as palavras se dizem", async () => {
    const endereco = await servir(docx(p(`${t("oi")}${naPagina(forma(linhas(14, "demais"), 120, 80), 120, 80, 60, 100)}`)));
    expect(await pagina.evaluate((e) => window.caixas(e), endereco)).toEqual([{ texto: "demais 1.demais 2.demais 3.demais 4.demais 5.", cabe: true }]);
    const textos = (await pagina.evaluate((e) => window.paginas(e), endereco)).map((x) => `${x.corpo} demais 1. demais 2. demais 3. demais 4. demais 5.`);
    expect(await pagina.evaluate(([e, x]) => window.faltam(e, x), [endereco, textos] as const)).toContain("14");
  });

  it("deitada, a que não coube não se parte, e a tela diz", async () => {
    const txbx = (id: string) => (id ? `<wps:txbx id="1"><w:txbxContent>${linhas(14)}</w:txbxContent></wps:txbx>` : '<wps:linkedTxbx id="1" seq="1"/>');
    const deitada = (id: string, x: number) => naPagina(forma("", 100, 80, { txbx: txbx(id) }).replace("<wps:bodyPr", '<wps:bodyPr vert="vert"'), 100, 80, x, 100);
    expect(await faltas(docx(p(deitada("1", 60) + deitada("", 200))))).toEqual(["desenho"]);
  });
});

describe("o que não se sabe desenhar nunca falta calado", () => {
  const m = (x: string) => `<m:oMath><m:r><m:t>${x}</m:t></m:r></m:oMath>`;
  const contas = async (bytes: Uint8Array) => {
    const { html, faltas: f } = await folhas(await servir(bytes));
    return { feitas: await pagina.evaluate((h) => [...new DOMParser().parseFromString(h, "text/html").querySelectorAll("math")].map((x) => x.textContent), html), faltam: f.map((x) => x.qual), html };
  };

  it("a fórmula de um campo, que o arquivo não guarda pronta, se desenha", async () => {
    const eqs: [string, string, RegExp][] = [
      ["EQ \\f(1;2)", "12", /<mfrac>/], ["eq \\f(1,2)", "12", /<mfrac>/], ["EQ \\r(3;x)", "x3", /<mroot>/], ["EQ \\r(1,5)", "1,5", /<msqrt>/], ["EQ x\\s\\up5(2)", "x2", /voffset="50px"/],
      ["EQ \\b\\bc\\{(a)", "{a}", /<mo stretchy/], ["EQ \\i\\su(1;n;x)", "∑1nx", /<munderover>/], ["EQ \\a\\al\\co2(1;2;3;4)", "1234", /<mtable>/], ["EQ \\x(abc)", "abc", /border-top/], ["EQ \\o\\ac(○;1)", "○1", /inline-grid/],
      ["EQ 2 \\\\ (3;4)", "2 \\ (3;4)", /<mtext>/],
    ];
    for (const [escrito, texto, com] of eqs) {
      const { feitas, faltam, html } = await contas(docx(p(`${t("vale ")}${campo(escrito)}`), { ajustes: '<w:listSeparator w:val=";"/>' }));
      expect({ escrito, feitas: feitas.map((x) => x?.replaceAll("\u00a0", " ")), faltam }).toEqual({ escrito, feitas: [texto], faltam: [] });
      expect(html).toMatch(com);
    }
    // O que o Word guardou vale mais. E o que não se conhece se diz.
    expect((await contas(docx(p(campo("EQ \\f(1;2)", t("pronto")))))).feitas).toEqual([]);
    expect((await contas(docx(p(campo("EQ \\f(1;2)", ""))))).feitas).toEqual(["12"]);
    expect((await contas(docx(p(campo("EQ \\q(1;2)"))))).faltam).toEqual(["formula"]);
  });

  it("os outros campos sem nada guardado: o texto do botão aparece, e o número que falta se diz", async () => {
    const f = docx(p(campo("MACROBUTTON NoMacro [Escreva aqui]")) + p(campo("AUTONUM")) + p(campo("LISTNUM")) + p(campo("TC titulo")));
    expect((await paginas(f))[0]!.corpo).toBe("[Escreva aqui]");
    expect(await faltas(f)).toEqual(["numero", "numero"]);
  });

  it("a fórmula posta com as revisões ligadas, e a que está fora de um parágrafo", async () => {
    const corpo = p(`<m:oMathPara><w:ins w:id="1" w:author="a">${m("a")}</w:ins><w:del w:id="2" w:author="a">${m("z")}</w:del></m:oMathPara>`) + `<m:oMathPara>${m("b")}</m:oMathPara>${m("c")}` + tabela([200], fila([`<m:oMathPara>${m("d")}</m:oMathPara>${p()}`]));
    expect(await contas(docx(corpo))).toMatchObject({ feitas: ["a", "b", "c", "d"], faltam: [] });
  });

  it("uma fórmula mais larga que a folha continua na linha de baixo, a partir de um sinal", async () => {
    const { feitas, faltam } = await contas(docx(p(`<m:oMathPara>${m(`${"x+".repeat(60)}y`)}</m:oMathPara>`)));
    expect(feitas.length).toBeGreaterThan(1);
    expect(feitas.join("")).toBe(`${"x+".repeat(60)}y`);
    expect(feitas.slice(1).every((f) => f!.startsWith("+"))).toBe(true);
    expect(faltam).toEqual([]);
    // A que não tem onde se partir encolhe, e uma que ficaria pequena demais se diz.
    const fracao = (n: number) => docx(p(`<m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>${"x+".repeat(n)}y</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara>`));
    expect((await contas(fracao(18))).faltam).toEqual([]);
    expect((await contas(fracao(18))).html).toMatch(/<math[^>]*zoom: 0\.\d/);
    expect((await contas(fracao(60))).faltam).toEqual(["formula"]);
  });

  it("arco, curva e linha quebrada do jeito antigo se desenham, soltos e num grupo", async () => {
    const riscos = (l: string) => `<v:arc style="left:0;top:0;width:50${l};height:50${l}" startangle="0" endangle="180"/><v:curve from="50${l},0" control1="60${l},0" control2="60${l},50${l}" to="90${l},50${l}"/><v:polyline points="0,0,50${l},50${l},100${l},0"/>`;
    const { html, faltas: f } = await folhas(await servir(docx(p(pict(riscos("pt"))) + p(pict(`<v:group style="width:100pt;height:50pt" coordsize="100,50">${riscos("")}</v:group>`)))));
    expect(f).toEqual([]);
    const ds = [...html.matchAll(/<path d="([^"]+)"/g)].map((x) => x[1]!);
    expect(ds).toHaveLength(6);
    expect(ds.slice(0, 3)).toEqual(ds.slice(3));
    expect(ds[0]).toBe("M25 0A25 25 0 0 1 50 25A25 25 0 0 1 25 50");
    expect(ds.slice(1, 3)).toEqual(["M0 0C10 0 10 50 40 50", "M0 0L50 50 100 0"]);
  });

  it("gráfico solto dentro de uma caixa solta, objeto sem figura e risco feito à caneta", async () => {
    const solto = naPagina('<c:chart r:id="g"/>', 60, 40, 100, 200, "http://schemas.openxmlformats.org/drawingml/2006/chart");
    expect(await faltas(docx(p(naPagina(forma(p(`${t("legenda")}${solto}`), 200, 150), 200, 150, 60, 150))))).toEqual(["grafico"]);
    const objeto = (dentro: string, qual: string) => p(`<w:r><w:object w:dxaOrig="1200" w:dyaOrig="600">${dentro}<o:OLEObject Type="Embed" ProgID="${qual}" r:id="x"/></w:object></w:r>`);
    expect(await faltas(docx(objeto("", "Excel.Sheet.12") + objeto('<v:shape type="#_x0000_t75" style="width:60pt;height:30pt"/>', "Equation.3")))).toEqual(["figura", "formula"]);
    const tinta = '<w14:contentPart r:id="x"/>';
    const doWord = (reserva: string) => p(`<w:r><mc:AlternateContent><mc:Choice Requires="wpi">${naLinha(tinta, 50, 50, "http://schemas.microsoft.com/office/word/2010/wordprocessingInk").slice(5, -6)}</mc:Choice>${reserva}</mc:AlternateContent></w:r>`);
    expect(await faltas(docx(p(`<w:r>${tinta}</w:r>`) + doWord("") + p(naLinha(grupo(forma("", 50, 50) + tinta, 50, 50), 50, 50, WPG))))).toEqual(["desenho", "desenho", "desenho"]);
    // Com uma figura de reserva, é ela que aparece.
    expect(await faltas(docx(doWord('<mc:Fallback><w:pict><v:oval style="width:40pt;height:40pt"/></w:pict></mc:Fallback>')))).toEqual([]);
  });
});

describe("o que vem de fora", () => {
  const imagem = (id: string, jeito = "link") => `<w:r><w:drawing><wp:inline><wp:extent cx="635000" cy="635000"/><wp:docPr id="1" name="x"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:${jeito}="${id}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

  it("não busca nada na internet, nem para montar nem para imprimir, e diz o que faltou", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="50" height="50"><image href="${espiao}/svg.png" width="9" height="9"/><image xlink:href="${espiao}/svg2.png" width="9" height="9"/><style>@import url(${espiao}/svg.css);</style><script>fetch("${espiao}/svg.js")</script></svg>`;
    const bytes = docx(
      p(imagem("fora")) +
        p(imagem("fora", "embed")) +
        p(imagem("desenho", "embed")) +
        p(pict('<v:shape style="width:60pt;height:40pt"><v:imagedata r:id="fora"/></v:shape>')) +
        p(campo(`INCLUDEPICTURE "${espiao}/campo.png" \\d`, t("do campo"))) +
        p(naLinha(forma("", 60, 40, { pintura: '<a:blipFill><a:blip r:link="fora"/></a:blipFill>' }), 60, 40)) +
        p(pict('<v:rect style="width:60pt;height:40pt"><v:fill r:id="fora" type="frame"/></v:rect>')) +
        p(`<w:hyperlink r:id="site">${t("um link")}</w:hyperlink>`) +
        `<w:altChunk r:id="html"/>`,
      {
        ligadas: {
          fora: { tipo: "image", fora: `${espiao}/figura.png` },
          desenho: { tipo: "image", corpo: new TextEncoder().encode(svg) },
          site: { tipo: "hyperlink", fora: "https://exemplo.org/a" },
          html: { tipo: "aFChunk", corpo: new TextEncoder().encode(`<html><body><img src="${espiao}/html.png">texto</body></html>`) },
          modelo: { tipo: "attachedTemplate", fora: `${espiao}/modelo.dotm` },
        },
      },
    );
    const f = await folhas(await servir(bytes));
    expect(f.faltas).toEqual([{ qual: "figura", quantas: 5, paginas: [1] }, { qual: "anexo", quantas: 1, paginas: [2] }]);
    expect(f.html).not.toContain(espiao);
    expect(f.html).toContain('href="https://exemplo.org/a"');
    await imprimir(f);
    await new Promise((r) => setTimeout(r, 300));
    expect({ bateram, deFora, erros }).toEqual({ bateram: [], deFora: [], erros: [] });
    // O servidor de mentira escuta mesmo.
    await fetch(`${espiao}/prova`);
    expect(bateram).toEqual(["/prova"]);
  });

  it("nada do que está escrito no arquivo vira página da internet", async () => {
    const mau = '&lt;img src=x onerror="document.title=1"&gt;&lt;script&gt;document.title=2&lt;/script&gt;';
    const f = await folhas(await servir(docx(p(t(mau)) + p(`<w:hyperlink r:id="js">${t("clique")}</w:hyperlink>`), { ligadas: { js: { tipo: "hyperlink", fora: "javascript:document.title=3" } }, estilos: `<w:style w:type="paragraph" w:styleId="x"><w:name w:val="x"/><w:rPr><w:color w:val="red;}*{background:url(${espiao}/cor)"/></w:rPr></w:style>` })));
    expect(f.html).toContain("&lt;script&gt;");
    expect(f.html).not.toMatch(/<script|<img|javascript:|\/cor/);
  });
});

it("Cancelar para na hora, no meio de um arquivo comprido", async () => {
  const endereco = await servir(docx(Array.from({ length: 6000 }, (_, i) => p(`Parágrafo ${i + 1}. ${"palavra ".repeat(20)}`)).join("")));
  const { erro, levou } = await pagina.evaluate((e) => window.parar(e, 400), endereco);
  expect(erro).toBe("Parou");
  expect(levou).toBeLessThan(500);
}, 30_000);
