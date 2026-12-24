// O arquivo que não está mais onde estava, e o que está estragado, na aba dele.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { grifo } from "../anotacoes/pagina/para-testes.ts";
import { ErroAoAbrir, ErroDaPagina, type MotorDeTela, type PdfAberto } from "../contratos/pdf.ts";
import { favoritos, tirados } from "../inicio/escolhas.ts";
import { guardarParada, paradaDe, paradas } from "../leitura/onde-parou.ts";
import { abas, abrirPdf, esvaziarAbas } from "../moldura/abas.ts";
import { achar, apertar, clicar, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import { lerDaMemoria, salvarCopia } from "../ponte/copia.ts";
import { ponte } from "../ponte/index.ts";
import { podeFecharAJanela } from "../ponte/loja-no-pdf.ts";
import { procurarPdf } from "../ponte/mudou-de-pasta.ts";
import { ErroDaOficina, oficina } from "../ponte/oficina.ts";
import { pedidoDeCopia } from "./pedido.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../leitura/motor/index.ts", () => ({ motorDeTela: motor }));
vi.mock("../ponte/copia.ts", async (original) => ({ ...(await original<object>()), salvarCopia: vi.fn(), lerDaMemoria: vi.fn() }));
vi.mock("../ponte/mudou-de-pasta.ts", () => ({ procurarPdf: vi.fn() }));
const procura = vi.mocked(procurarPdf);

const REMONTADO = 9;
let PDF = "";
let quantos = 0;
/** Os arquivos que existem no disco. */
let disco = new Set<string>();
/** As páginas que o motor acha, e as que não abrem. */
let paginas = 6;
let ruins: number[] = [];
let tudoRuim = false;
let paginasNaOficina = 0;

const pdfDeMentira = (quantas: number, naoAbrem: number[] = []) =>
  ({
    paginas: quantas,
    temSenha: false,
    pagina: async (numero: number) => (tudoRuim ? Promise.reject(new ErroDaPagina(numero)) : { numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async (numero: number) => (naoAbrem.includes(numero) ? Promise.reject(new ErroDaPagina(numero)) : undefined),
    texto: async () => [{ texto: "A horta", quadro: { x1: 50, y1: 700, x2: 100, y2: 712 }, fimDaLinha: true }],
    sumario: async () => [],
    links: async () => [],
    bytes: async () => new Uint8Array([REMONTADO]),
    fechar: async () => {},
  }) as unknown as PdfAberto;

const assenta = (ms = 40) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const naTela = () => document.querySelector("[role=tabpanel]:not([inert])")!;
const titulo = () => naTela().querySelector("h2")?.textContent;
const botoes = () => [...naTela().querySelectorAll("main button")].map((b) => b.textContent);
const aviso = () => document.querySelector("[role=status] span, [role=alert] span")?.textContent;
const ficha = (caminho: string) => ({ caminho, nome: caminho.split("\\").at(-1)!, tamanho: 5, mudou: Date.now(), naNuvem: true });

async function abrir() {
  mostrar(<App />);
  act(() => abrirPdf(PDF, "Horta.pdf"));
  await assenta(80);
}
const guardar = () => guardarParada({ caminho: PDF, nome: "Horta.pdf", paginas: 6, pagina: 2, lugar: { pagina: 2 }, zoom: 1, ajuste: "livre", quando: "2026-12-01T10:00:00Z", marca: "5-abc" });

beforeEach(() => {
  esvaziarAbas();
  paradas.mudar(() => []);
  favoritos.mudar(() => []);
  tirados.mudar(() => ({}));
  PDF = `C:\\Casa\\${++quantos}\\Horta.pdf`;
  disco = new Set([PDF]);
  [paginas, ruins, tudoRuim, paginasNaOficina] = [6, [], false, 6];
  motor.abrir.mockReset().mockImplementation(async (dados) => (new Uint8Array(dados)[0] === REMONTADO ? pdfDeMentira(6) : pdfDeMentira(paginas, ruins)));
  procura.mockReset().mockResolvedValue({ certeza: false, pdfs: [] });
  vi.mocked(salvarCopia).mockReset();
  vi.mocked(lerDaMemoria).mockReset().mockImplementation(async () => ({ marca: "", paginas: 6, anotacoes: [grifo("dela")], recusa: null, noPdfJs: {} }));
  const ler = oficina.ler;
  vi.spyOn(oficina, "ler").mockImplementation(async (...a) => ({ ...(await ler(...a)), paginas: paginasNaOficina }));
  vi.spyOn(oficina, "remontar").mockImplementation(async () => ({ pdf: new Uint8Array([REMONTADO]), perdidas: [4] }));
  vi.spyOn(ponte, "lerArquivo").mockImplementation(async (c) => (disco.has(c) ? new ArrayBuffer(8) : Promise.reject("sumiu")));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("mudou de pasta, e há certeza: abre direto, na mesma aba e no mesmo lugar", async () => {
  const novo = `C:\\Plantas\\${quantos}\\Horta.pdf`;
  disco = new Set([novo]);
  guardar();
  procura.mockResolvedValue({ certeza: true, pdfs: [ficha(novo)] });
  await abrir();
  expect(procura).toHaveBeenCalledWith(PDF, "5-abc");
  expect(naTela().querySelector("[aria-label='Páginas de Horta.pdf']")).toBeTruthy();
  expect(abas().pdfs.map((p) => p.caminho)).toEqual([novo]);
  expect([paradaDe(PDF), paradaDe(novo)?.marca]).toEqual([undefined, "5-abc"]);
});

it("dois parecidos: pergunta, e o escolhido fica no lugar do que sumiu", async () => {
  const [a, b] = [`C:\\A\\${quantos}\\Horta.pdf`, `C:\\B\\${quantos}\\Horta.pdf`];
  disco = new Set([a, b]);
  guardar();
  procura.mockResolvedValue({ certeza: false, pdfs: [ficha(a), ficha(b)] });
  await abrir();
  expect(titulo()).toBe("Qual destes é o Horta?");
  expect(botoes()).toHaveLength(3);
  expect(document.activeElement).toBe(naTela().querySelector("main button"));
  clicar(naTela().querySelectorAll<HTMLElement>("main button")[1]!);
  await assenta(80);
  expect([abas().pdfs.map((p) => p.caminho), paradaDe(b)?.marca]).toEqual([[b], "5-abc"]);
});

it("um só parecido também se pergunta; não é ele: a tela do que sumiu", async () => {
  disco = new Set();
  procura.mockResolvedValue({ certeza: false, pdfs: [ficha("C:\\A\\Horta.pdf")] });
  await abrir();
  expect(titulo()).toBe("Este é o Horta?");
  clicar(achar("button", "Não é este"));
  expect([titulo(), botoes()]).toEqual(["Não encontrei Horta.pdf", ["Procurar no computador…", "Tentar de novo", "Tirar do Início"]]);
  expect(naTela().textContent).toContain(`Ele estava em C: › Casa › ${quantos}. Se foi para um pen drive, conecte e tente de novo.`);
  expect(nomeDoFoco()).toBe("Procurar no computador…");
});

it("sumiu: o pen drive volta, e “Tentar de novo” abre", async () => {
  disco = new Set();
  await abrir();
  disco = new Set([PDF]);
  clicar(achar("button", "Tentar de novo"));
  await assenta(80);
  expect(naTela().querySelector("[aria-label='Páginas de Horta.pdf']")).toBeTruthy();
});

it("sumiu: o arquivo apontado à mão que é outro abre, sem herdar a parada", async () => {
  const outro = `D:\\${quantos}\\Contas.pdf`;
  disco = new Set([outro]);
  guardar();
  await abrir();
  vi.spyOn(ponte, "escolherPdf").mockResolvedValue({ caminho: outro, nome: "Contas.pdf" });
  clicar(achar("button", "Procurar no computador…"));
  await assenta(80);
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["Contas.pdf"]);
  expect([paradaDe(PDF)?.pagina, paradaDe(outro)?.marca, paradaDe(outro)?.pagina]).toEqual([2, undefined, 1]);
});

it("sumiu: “Tirar do Início” fecha a aba, e dá para desfazer", async () => {
  disco = new Set();
  guardar();
  await abrir();
  clicar(achar("button", "Tirar do Início"));
  expect([abas().pdfs, Object.keys(tirados.ler()).length, aviso()]).toEqual([[], 1, "Horta saiu do Início"]);
  clicar(achar("button", "Desfazer"));
  expect(tirados.ler()).toEqual({});
});

it("o PDF.js acha menos páginas do que o PDF tem: abre o remontado, e diz qual não abriu", async () => {
  paginas = 4;
  await abrir();
  expect(naTela().querySelector("input[aria-label='Página, de 6']")).toBeTruthy();
  expect(aviso()).toBe("A página 4 não abriu");
  clicar(achar("button", "Ir até ela"));
  expect(naTela().querySelector<HTMLInputElement>("input[aria-label='Página, de 6']")!.value).toBe("4");
});

it("o PDF.js não abre: abre o que dá; anotar nele leva a uma cópia, que sai da memória", async () => {
  motor.abrir.mockImplementationOnce(async () => Promise.reject(new ErroAoAbrir("estragado")));
  await abrir();
  expect(aviso()).toBe("A página 4 não abriu");
  apertar("Ctrl+Shift+S");
  await assenta();
  const leitura = pedidoDeCopia.ler()!;
  apertar("Escape");
  expect(leitura.anotacoes.lista().map((a) => a.id)).toEqual(["dela"]);
  act(() => leitura.anotacoes.criar(grifo("minha")));
  expect(aviso()).toBe("Este PDF não aceita mudanças. Suas anotações não foram gravadas.");
  // A janela do programa não fecha calada.
  expect(await act(podeFecharAJanela)).toBe(false);
  vi.mocked(salvarCopia).mockResolvedValue({ caminho: "C:\\c.pdf", nome: "c.pdf", ficaram: [] });
  disco.add("C:\\c.pdf");
  clicar(achar("button", "Salvar uma cópia…"));
  await assenta();
  clicar(achar("button", "Salvar cópia"));
  await assenta(80);
  const pedido = vi.mocked(salvarCopia).mock.calls[0]![2];
  expect(pedido).toMatchObject({ soDaMemoria: true });
  expect(await pedido.daMemoria!()).toMatchObject({ pdf: new Uint8Array([REMONTADO]), faltam: [{ fazer: "por", anotacao: { id: "minha" } }] });
  expect(abas().pdfs.map((p) => p.caminho)).toEqual(["C:\\c.pdf"]);
});

it("nenhuma página abre: só então a tela do erro", async () => {
  const semNada = () => vi.mocked(oficina.remontar).mockRejectedValue(new ErroDaOficina("estragado"));
  semNada();
  motor.abrir.mockImplementation(async () => Promise.reject(new ErroAoAbrir("estragado")));
  await abrir();
  expect([titulo(), botoes()]).toEqual(["Horta está estragado", ["Abrir outro PDF…", "Mostrar na pasta", "Tirar do Início"]]);
});

it("abre, mas nenhuma página se lê, nem no remontado: a tela do erro", async () => {
  tudoRuim = true;
  vi.mocked(oficina.remontar).mockResolvedValue({ pdf: new Uint8Array([REMONTADO]), perdidas: [1, 2, 3, 4, 5, 6] });
  await abrir();
  expect(titulo()).toBe("Horta está estragado");
});

it("remontar não adiantou: ficam as páginas que já tinham aberto", async () => {
  paginas = 4;
  vi.mocked(oficina.remontar).mockRejectedValue(new ErroDaOficina("demorou"));
  await abrir();
  expect(naTela().querySelector("input[aria-label='Página, de 4']")).toBeTruthy();
});

it("a senha se pede mesmo quando quem a pede é a oficina", async () => {
  motor.abrir.mockImplementation(async () => Promise.reject(new ErroAoAbrir("estragado")));
  vi.mocked(oficina.remontar).mockRejectedValue(new ErroDaOficina("pede-senha"));
  await abrir();
  expect(naTela().querySelector("input[type=password]")).toBeTruthy();
});

it("a página que não abre num PDF que abriu: avisa quando ela não está na tela", async () => {
  ruins = [2];
  await abrir();
  expect(aviso()).toBe("A página 2 não abriu");
  clicar(document.querySelector<HTMLElement>("[role=status] [aria-label=Fechar]")!);
  await assenta();
  expect(aviso()).toBeUndefined();
  expect(procurar("button", "Ir até ela")).toBeUndefined();
});
