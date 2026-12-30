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
import { docx, fila, linhas, nota, p, secao, t, tabela } from "./prova/fazer.ts";
import type { DaPagina, DaProva } from "./prova/prova.ts";

declare const window: Pick<Window, "folhas" | "paginas" | "faltam" | "parar">;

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
    const campo = (c: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${c}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${t("9")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const bytes = docx(linhas(60), {
      secao: secao(400, 400, 50, "<w:titlePg/>", refs),
      ajustes: "<w:evenAndOddHeaders/>",
      ligadas: { hdefault: { tipo: "header", corpo: p("comum") }, hfirst: { tipo: "header", corpo: p("primeira") }, heven: { tipo: "header", corpo: p("par") }, pe: { tipo: "footer", corpo: p(`${t("página ")}${campo("PAGE")}${t(" de ")}${campo("NUMPAGES")}`) } },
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

describe("o que vem de fora", () => {
  const imagem = (id: string, jeito = "link") => `<w:r><w:drawing><wp:inline><wp:extent cx="635000" cy="635000"/><wp:docPr id="1" name="x"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:${jeito}="${id}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

  it("não busca nada na internet, nem para montar nem para imprimir, e diz o que faltou", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="50" height="50"><image href="${espiao}/svg.png" width="9" height="9"/><image xlink:href="${espiao}/svg2.png" width="9" height="9"/><style>@import url(${espiao}/svg.css);</style><script>fetch("${espiao}/svg.js")</script></svg>`;
    const bytes = docx(
      p(imagem("fora")) +
        p(imagem("fora", "embed")) +
        p(imagem("desenho", "embed")) +
        p(`<w:r><w:pict><v:shape style="width:60pt;height:40pt"><v:imagedata r:id="fora"/></v:shape></w:pict></w:r>`) +
        p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>INCLUDEPICTURE "${espiao}/campo.png" \\d</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${t("do campo")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`) +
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
    expect(f.faltas.map((x) => x.qual).sort()).toEqual(["anexo", "figura"]);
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
