// @vitest-environment node
import { createCanvas } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { ErroDaPagina, type MotorDeTela, type PdfAberto } from "../../contratos/pdf.ts";
import { pdfGrande } from "../pdf-grande.ts";
import { motorDosTestes, pdfDeProva } from "./para-testes.ts";
import { pastasDoPdfjs, vaiJunto } from "./pastas.ts";

let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));
const abre = (nome: string, senha?: string) => motor.abrir(pdfDeProva(nome), senha);
const tela = () => createCanvas(1, 1) as unknown as HTMLCanvasElement;
/** As páginas que não abriram, pelo número. */
async function perdidas(pdf: PdfAberto) {
  const lista: number[] = [];
  for (let n = 1; n <= pdf.paginas; n++) await pdf.desenhar(n, tela(), 0.3).catch((e: unknown) => (e instanceof ErroDaPagina ? lista.push(e.numero) : Promise.reject(e)));
  return lista;
}

describe("abrir", () => {
  it.each([
    ["horta.pdf", 6],
    ["colunas.pdf", 1],
    ["escaneado.pdf", 2],
    ["nao-aceita-mudancas.pdf", 6],
    ["anotado-em-outro.pdf", 6],
    ["formulario.pdf", 1],
    ["giradas.pdf", 6],
    ["cores.pdf", 5],
    ["sem-indice.pdf", 6],
  ])("%s abre com %i páginas, e todas se desenham", async (nome, paginas) => {
    const pdf = await abre(nome);
    expect([pdf.paginas, pdf.temSenha]).toEqual([paginas, false]);
    expect(await perdidas(pdf)).toEqual([]);
  });

  it.each(["cortado.pdf", "estragado.pdf"])("%s não abre: está estragado", async (nome) => {
    await expect(abre(nome)).rejects.toMatchObject({ name: "ErroAoAbrir", motivo: "estragado" });
  });

  it("um arquivo vazio, ou que não é PDF, também", async () => {
    await expect(motor.abrir(new ArrayBuffer(0))).rejects.toMatchObject({ motivo: "estragado" });
    await expect(motor.abrir(new TextEncoder().encode("não sou um PDF").buffer as ArrayBuffer)).rejects.toMatchObject({ motivo: "estragado" });
  });

  it("a senha: pede, recusa a errada e abre com a certa, com os mesmos bytes", async () => {
    const dados = pdfDeProva("senha.pdf");
    await expect(motor.abrir(dados)).rejects.toMatchObject({ motivo: "pede-senha" });
    await expect(motor.abrir(dados, "balde")).rejects.toMatchObject({ motivo: "senha-errada" });
    const pdf = await motor.abrir(dados, "vaso");
    expect([pdf.paginas, pdf.temSenha]).toEqual([6, true]);
  });

  it("quem abriu pode desistir no meio, sem esperar o PDF", async () => {
    const parar = new AbortController();
    const abrindo = motor.abrir(pdfDeProva("horta.pdf"), undefined, parar.signal);
    parar.abort();
    await expect(abrindo).rejects.toMatchObject({ name: "ErroAoAbrir", motivo: "outro" });
  });

  it("uma senha dada a um PDF sem senha não faz dele um PDF com senha", async () => {
    expect((await abre("horta.pdf", "vaso")).temSenha).toBe(false);
  });
});

describe("a página que não abre", () => {
  it("conteudo-estragado.pdf: só a 4, que o PDF.js entrega vazia sem erro", async () => {
    expect(await perdidas(await abre("conteudo-estragado.pdf"))).toEqual([4]);
  });

  it("uma página em branco de verdade não é uma página estragada", async () => {
    const [cabeca, corpo] = ["%PDF-1.7\n", "1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type/Pages/Count 1/Kids[3 0 R]>>\nendobj\n3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>\nendobj\n"];
    const pdf = await motor.abrir(new TextEncoder().encode(`${cabeca}${corpo}trailer<</Size 4/Root 1 0 R>>\n%%EOF`).buffer as ArrayBuffer);
    expect(await perdidas(pdf)).toEqual([]);
  });

  // COMO ESTÁ HOJE, e não como deve ficar: o arquivo tem 6 páginas e só a 4 está perdida. A 3d resolve com a oficina
  // ("remontar"); quando isso mudar aqui, este teste avisa.
  it("pagina-estragada.pdf: o PDF.js conta 4 páginas e perde a 5 e a 6, que estão boas", async () => {
    const pdf = await abre("pagina-estragada.pdf");
    expect(pdf.paginas).toBe(4);
    await expect(pdf.pagina(4)).rejects.toBeInstanceOf(ErroDaPagina);
    expect(await perdidas(pdf)).toEqual([4]);
  });
});

describe("o que ele conta das páginas", () => {
  it("o tamanho vem sem giro, e o giro à parte", async () => {
    const pdf = await abre("giradas.pdf");
    const paginas = await Promise.all([1, 2, 3, 4].map((n) => pdf.pagina(n)));
    expect(paginas.map((p) => p.giro)).toEqual([0, 90, 180, 270]);
    for (const p of paginas) expect(p.altura).toBeGreaterThan(p.largura);
  });

  it("desenha no tamanho pedido, girada, e só um pedaço quando se pede", async () => {
    const pdf = await abre("giradas.pdf");
    const [inteira, parte] = [tela(), tela()];
    await pdf.desenhar(2, inteira, 1);
    expect([inteira.width, inteira.height]).toEqual([842, 595]);
    await pdf.desenhar(2, parte, 2, undefined, { x1: 0, y1: 0, x2: 100, y2: 50 });
    expect([parte.width, parte.height]).toEqual([100, 200]);
  });

  it("o pedaço é igual ao mesmo lugar da página inteira", async () => {
    const pdf = await abre("horta.pdf");
    const [inteira, parte] = [tela(), tela()];
    await pdf.desenhar(3, inteira, 1);
    const { altura } = await pdf.pagina(3);
    await pdf.desenhar(3, parte, 1, undefined, { x1: 100, y1: altura - 500, x2: 400, y2: altura - 300 });
    const pega = (t: HTMLCanvasElement, x: number, y: number) => [...t.getContext("2d")!.getImageData(x, y, 1, 1).data];
    for (const [x, y] of [[60, 60], [120, 150], [200, 100]] as const) expect(pega(parte, x, y)).toEqual(pega(inteira, x + 100, y + 300));
  });

  it("parar no meio não é erro", async () => {
    const pdf = await abre("horta.pdf");
    const parar = new AbortController();
    const desenho = pdf.desenhar(2, tela(), 1, parar.signal);
    parar.abort();
    await expect(desenho).resolves.toBeUndefined();
    expect(await perdidas(pdf)).toEqual([]);
  });

  it("os links de dentro e de fora, o sumário e as informações", async () => {
    const pdf = await abre("horta.pdf");
    expect(await pdf.links(2)).toMatchObject([{ tipo: "dentro", lugar: { pagina: 4 } }]);
    expect((await pdf.links(5)).map((l) => (l.tipo === "fora" ? l.endereco : l.lugar.pagina))).toEqual([3, "https://example.com/horta"]);
    const sumario = await pdf.sumario();
    expect(JSON.stringify(sumario)).toContain('"titulo":"O vaso","lugar":{"pagina":3');
    expect(await pdf.informacoes()).toMatchObject({ titulo: "Horta em vasos", criado: expect.stringMatching(/^20\d\d-/) });
  });

  it("diz onde estão as fotos, depois de desenhar a página, e se a primeira fica sozinha", async () => {
    const pdf = await abre("cores.pdf");
    expect(pdf.fotos!(1)).toBeNull();
    await pdf.desenhar(1, tela(), 1);
    const [foto, ...outras] = pdf.fotos!(1)!;
    expect(outras).toEqual([]);
    expect(foto!.x2 - foto!.x1).toBeCloseTo(415, -1);
    // A de página inteira começa e acaba com ela.
    await pdf.desenhar(4, tela(), 1);
    expect(pdf.fotos!(4)).toMatchObject([{ x1: expect.closeTo(0, 0), y1: expect.closeTo(0, 0), x2: expect.closeTo(595, 0), y2: expect.closeTo(842, 0) }]);
    await pdf.desenhar(2, tela(), 1);
    expect(pdf.fotos!(2)).toEqual([]);
    expect([await pdf.primeiraSozinha!(), await (await abre("horta.pdf")).primeiraSozinha!()]).toEqual([true, false]);
  });

  it("o idioma é o que o PDF diz, e nenhum quando não diz", async () => {
    expect((await (await abre("horta.pdf")).informacoes()).idioma).toBe("pt-BR");
    expect((await (await motor.abrir(pdfGrande({ paginas: 1 }))).informacoes()).idioma).toBeNull();
    const dados = new TextDecoder("latin1").decode(pdfGrande({ paginas: 1 })).replace("/Pages 2 0 R>>", "/Pages 2 0 R/Lang(en-US)>>");
    // O índice do arquivo passa a apontar errado, e o PDF.js o remonta.
    const pdf = await motor.abrir(Uint8Array.from(dados, (c) => c.charCodeAt(0)).buffer as ArrayBuffer);
    expect((await pdf.informacoes()).idioma).toBe("en-US");
  });

  it("o PDF comprido dos testes abre inteiro", async () => {
    const pdf = await motor.abrir(pdfGrande({ paginas: 60 }));
    expect(pdf.paginas).toBe(60);
    expect((await pdf.texto(60))[0]!.texto).toBe("Página 60");
    expect(await pdf.pagina(25)).toMatchObject({ largura: 842, altura: 595 });
  });
});

it("o que roda JavaScript de dentro do PDF não vai no programa", () => {
  expect(["quickjs-eval.wasm", "quickjs-eval.js", "openjpeg.wasm"].map(vaiJunto)).toEqual([false, false, true]);
});

it("as peças sem as quais a imagem ou a letra some, sem erro nenhum, vão no programa", () => {
  const vao: string[] = [];
  (pastasDoPdfjs().generateBundle as (this: unknown) => void).call({ emitFile: (f: { fileName: string }) => vao.push(f.fileName) });
  for (const nome of ["wasm/openjpeg.wasm", "wasm/jbig2.wasm", "wasm/qcms_bg.wasm", "cmaps/UniJIS-UTF16-H.bcmap", "standard_fonts/FoxitSerif.pfb"]) expect(vao).toContain(`pdfjs/${nome}`);
  expect(vao.some((n) => n.startsWith("pdfjs/iccs/"))).toBe(true);
});

it("a Liberation Sans que vai no programa é a 2, com licença OFL, e não a do PDF.js, que é GPL", () => {
  const vao = new Map<string, Buffer>();
  (pastasDoPdfjs().generateBundle as (this: unknown) => void).call({ emitFile: (f: { fileName: string; source: Buffer }) => vao.set(f.fileName, f.source) });
  const dela = [...vao].filter(([nome]) => /liberation/i.test(nome));
  expect(dela.map(([nome]) => nome.split("/").at(-1)).sort()).toEqual([
    "LICENSE_LIBERATION",
    "LiberationSans-Bold.ttf",
    "LiberationSans-BoldItalic.ttf",
    "LiberationSans-Italic.ttf",
    "LiberationSans-Regular.ttf",
  ]);
  for (const [nome, conteudo] of dela) {
    // Os textos de dentro da letra têm dois bytes por sinal.
    const texto = conteudo.toString("latin1").replaceAll("\0", "");
    expect(texto, nome).toContain("SIL Open Font License");
    expect(texto, nome).not.toContain("General Public License");
    if (nome.endsWith(".ttf")) expect(texto, nome).toContain("Version 2.1.5");
  }
});
