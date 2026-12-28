// "Salvar uma cópia…" num PDF aberto de verdade na aba, com o motor, a oficina e o disco de mentira.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import { App } from "../App.tsx";
import { grifo } from "../anotacoes/pagina/para-testes.ts";
import type { MotorDeTela, PdfAberto } from "../contratos/pdf.ts";
import { campo, formularioDe } from "../formulario/para-testes.ts";
import { comandosDe } from "../leitura/comandos.ts";
import { guardarParada, paradaDe, paradas } from "../leitura/onde-parou.ts";
import { abas, abrirPdf, esvaziarAbas } from "../moldura/abas.ts";
import { achar, apertar, clicar, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import { salvarCopia, type CopiaSalva, type ParaCopiar } from "../ponte/copia.ts";
import { ponte } from "../ponte/index.ts";
import { ErroDaOficina, oficina, type Motivo } from "../ponte/oficina.ts";
import { ErroAoSalvar, salvador } from "../ponte/salvar.ts";
import { pedidoDeCopia } from "./pedido.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../leitura/motor/index.ts", () => ({ motorDeTela: motor }));
vi.mock("../ponte/copia.ts", async (original) => ({ ...(await original<object>()), salvarCopia: vi.fn() }));
const copiar = vi.mocked(salvarCopia);

/** Um por teste: a loja de um PDF com algo por gravar continua viva, e voltaria no seguinte. */
let PDF = "";
let quantos = 0;
const COPIA: CopiaSalva = { caminho: "C:\\Casa\\Horta (cópia).pdf", nome: "Horta (cópia).pdf", ficaram: [] };
const pdfDeMentira = () =>
  ({
    paginas: 3,
    temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async () => [{ texto: "A horta", quadro: { x1: 50, y1: 700, x2: 100, y2: 712 }, fimDaLinha: true }],
    sumario: async () => [],
    links: async () => [],
    bytes: async () => new Uint8Array([1, 2]),
    fechar: async () => {},
  }) as unknown as PdfAberto;

let falha: Motivo | null = null;
let assinado = false;
const assenta = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const avisoNaTela = () => document.querySelector("[role=status] span, [role=alert] span")?.textContent;
const campoDoNome = () => document.querySelector<HTMLInputElement>("[role=dialog] input[type=text]")!;
const leitura = () => pedidoDeCopia.ler()!;
/** O que se pediu à oficina na última cópia. */
const pedido = (): ParaCopiar => copiar.mock.calls.at(-1)![2];

async function abrir() {
  mostrar(<App />);
  act(() => abrirPdf(PDF, "Horta.pdf"));
  await assenta(60);
}
async function abrirAJanela() {
  apertar("Ctrl+Shift+S");
  await assenta();
}

// Quem salva sempre: o leitor grava sozinho. O que muda para quem escolheu "Perguntar" está em perguntar*.test.
beforeEach(() => mudarEscolhas({ salvar: "sempre" }));
beforeEach(() => {
  esvaziarAbas();
  paradas.mudar(() => []);
  [falha, assinado, PDF] = [null, false, `C:\\Casa\\${++quantos}\\Horta.pdf`];
  motor.abrir.mockImplementation(async () => pdfDeMentira());
  copiar.mockReset().mockResolvedValue(COPIA);
  const { ler, gravar } = oficina;
  vi.spyOn(oficina, "ler").mockImplementation(async (...a) => ({ ...(await ler(...a)), recusa: falha === "protegido" ? falha : null, assinado }));
  vi.spyOn(oficina, "gravar").mockImplementation((...a) => (falha ? Promise.reject(new ErroDaOficina(falha)) : gravar(...a)));
  vi.spyOn(ponte, "lerArquivo").mockImplementation(async () => new ArrayBuffer(8));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("Ctrl+Shift+S abre com o nome escolhido para trocar, a pasta do PDF e as anotações marcadas; Enter salva", async () => {
  await abrir();
  await abrirAJanela();
  expect([campoDoNome().value, campoDoNome().selectionStart, campoDoNome().selectionEnd]).toEqual(["Horta (cópia)", 0, 13]);
  expect(document.activeElement).toBe(campoDoNome());
  expect(document.querySelector("[aria-label^='Pasta:']")?.getAttribute("aria-label")).toBe(`Pasta: C: › Casa › ${quantos}`);
  expect(document.querySelector<HTMLInputElement>("[role=dialog] input[type=checkbox]")!.checked).toBe(true);
  act(() => campoDoNome().form!.requestSubmit());
  await assenta();
  expect(pedido()).toMatchObject({ pasta: `C:\\Casa\\${quantos}`, nome: "Horta (cópia).pdf", anotacoes: "todas", faltam: [] });
  expect(avisoNaTela()).toBe("Salvo: Horta (cópia).pdf");
  // A pessoa continua no original.
  expect(abas().pdfs.map((p) => p.caminho)).toEqual([PDF]);
  clicar(achar("button", "Abrir"));
  expect(abas().pdfs.map((p) => p.caminho)).toEqual([PDF, COPIA.caminho]);
});

it("sem levar as anotações; Esc fecha sem salvar nada", async () => {
  await abrir();
  await abrirAJanela();
  apertar("Escape");
  expect([procurar("dialog", "Salvar uma cópia"), copiar.mock.calls.length]).toEqual([undefined, 0]);
  await abrirAJanela();
  clicar(document.querySelector<HTMLElement>("[role=dialog] input[type=checkbox]")!);
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(pedido().anotacoes).toBe("nenhuma");
});

it("sem nome não salva; o .pdf que a pessoa escreveu não se repete", async () => {
  await abrir();
  await abrirAJanela();
  const escrever = (texto: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campoDoNome(), texto);
      campoDoNome().dispatchEvent(new Event("input", { bubbles: true }));
    });
  escrever("  ");
  expect((achar("button", "Salvar cópia") as HTMLButtonElement).disabled).toBe(true);
  escrever("Plantas.PDF");
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(pedido().nome).toBe("Plantas.PDF");
});

it("outra pasta: o nome sugerido acompanha o que está livre nela", async () => {
  await abrir();
  await abrirAJanela();
  vi.spyOn(salvador, "escolherPasta").mockResolvedValue("D:\\Fotos");
  vi.spyOn(salvador, "prever").mockResolvedValue(["Horta (cópia) (2).pdf"]);
  clicar(achar("button", "Mudar a pasta…"));
  await assenta();
  expect(campoDoNome().value).toBe("Horta (cópia) (2)");
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(pedido()).toMatchObject({ pasta: "D:\\Fotos", nome: "Horta (cópia) (2).pdf" });
});

it("não salvou: a janela fica, diz por quê e deixa tentar de novo", async () => {
  await abrir();
  await abrirAJanela();
  copiar.mockRejectedValueOnce(new ErroAoSalvar("so-leitura", "x")).mockRejectedValueOnce(new ErroAoSalvar("nome-proibido", "x"));
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(document.querySelector("[role=dialog] [role=alert]")?.textContent).toBe("Esta pasta não deixa gravar. Escolha outra em “Mudar…”.");
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(campoDoNome().getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(campoDoNome());
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(procurar("dialog", "Salvar uma cópia")).toBeUndefined();
});

it("fechar a janela no meio cancela a cópia", async () => {
  await abrir();
  await abrirAJanela();
  copiar.mockImplementation(() => new Promise(() => {}));
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(achar("button", "Salvando…").hasAttribute("disabled")).toBe(true);
  expect(pedido().parar!.aborted).toBe(false);
  clicar(achar("button", "Cancelar"));
  expect(pedido().parar!.aborted).toBe(true);
});

it("o PDF que não aceita mudanças: a pessoa continua na cópia, na mesma aba, no mesmo lugar", async () => {
  falha = "protegido";
  await abrir();
  const aba = abas().pdfs[0]!.id;
  await abrirAJanela();
  const { anotacoes, pdf } = leitura();
  apertar("Escape");
  act(() => anotacoes.criar(grifo("minha", { pagina: 2 })));
  expect(avisoNaTela()).toBe("Este PDF não aceita mudanças. Suas anotações não foram gravadas.");
  act(() => comandosDe({ pdf }).irPara({ pagina: 2 }));
  clicar(achar("button", "Salvar uma cópia…"));
  await assenta();
  expect(avisoNaTela()).toBeUndefined();
  // Desistiu: o aviso volta.
  apertar("Escape");
  expect(avisoNaTela()).toBe("Este PDF não aceita mudanças. Suas anotações não foram gravadas.");
  clicar(achar("button", "Salvar uma cópia…"));
  await assenta();
  clicar(achar("button", "Salvar cópia"));
  await assenta(80);
  expect(pedido().faltam).toMatchObject([{ fazer: "por", anotacao: { id: "minha" } }]);
  expect(abas().pdfs).toEqual([{ id: aba, caminho: COPIA.caminho, nome: COPIA.nome }]);
  expect(paradaDe(COPIA.caminho)?.pagina).toBe(2);
  expect([avisoNaTela(), procurar("button", "Abrir")]).toEqual(["Salvo. Agora você está na cópia.", undefined]);
});

it("o formulário protegido: o que se preencheu vai na cópia, com ou sem as anotações, e a pessoa continua nela", async () => {
  falha = "protegido";
  const ler = vi.mocked(oficina.ler).getMockImplementation()!;
  vi.spyOn(oficina, "ler").mockImplementation(async (...a) => ({ ...(await ler(...a)), formulario: { ...formularioDe(campo("aceito", { tipo: "marcar" })), recusa: "protegido" } }));
  await abrir();
  await abrirAJanela();
  const { anotacoes } = leitura();
  apertar("Escape");
  act(() => anotacoes.preencher!("aceito", ["Sim"]));
  expect(avisoNaTela()).toBe("Este PDF não aceita mudanças. O que você preencheu não foi gravado.");
  clicar(achar("button", "Salvar uma cópia…"));
  await assenta();
  clicar(document.querySelector<HTMLElement>("[role=dialog] input[type=checkbox]")!);
  clicar(achar("button", "Salvar cópia"));
  await assenta(80);
  expect(pedido()).toMatchObject({ anotacoes: "nenhuma", faltam: [{ fazer: "preencher", campo: "aceito", valor: ["Sim"] }] });
  expect(await pedido().daMemoria!()).toMatchObject({ faltam: [{ fazer: "preencher", campo: "aceito", valor: ["Sim"] }] });
  expect([avisoNaTela(), abas().pdfs[0]!.caminho]).toEqual(["Salvo. Agora você está na cópia.", COPIA.caminho]);
});

it("com algo por gravar e sem levar as anotações, a pessoa fica no original e continua avisada", async () => {
  falha = "protegido";
  await abrir();
  await abrirAJanela();
  const { anotacoes } = leitura();
  act(() => anotacoes.criar(grifo("minha")));
  clicar(document.querySelector<HTMLElement>("[role=dialog] input[type=checkbox]")!);
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect([avisoNaTela(), abas().pdfs[0]!.caminho]).toEqual(["Salvo: Horta (cópia).pdf", PDF]);
  clicar(achar("button", "Mostrar na pasta"));
  expect(avisoNaTela()).toBe("Este PDF não aceita mudanças. Suas anotações não foram gravadas.");
});

it("ao fechar a aba, a pergunta oferece a cópia, e nada se perde", async () => {
  falha = "protegido";
  await abrir();
  await abrirAJanela();
  const { anotacoes } = leitura();
  apertar("Escape");
  act(() => anotacoes.criar(grifo("minha")));
  apertar("Ctrl+W");
  await assenta();
  expect(nomeDoFoco()).toBe("Salvar uma cópia…");
  clicar(document.activeElement as HTMLElement);
  await assenta();
  expect([abas().pdfs.length, campoDoNome().value]).toEqual([1, "Horta (cópia)"]);
  expect(anotacoes.lista()).toHaveLength(1);
});

it("a página que não coube na cópia: a pessoa fica sabendo e não sai do original", async () => {
  falha = "protegido";
  copiar.mockResolvedValue({ ...COPIA, ficaram: ["minha"] });
  await abrir();
  await abrirAJanela();
  const { anotacoes } = leitura();
  act(() => anotacoes.criar(grifo("minha")));
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(avisoNaTela()).toBe("Salvo: Horta (cópia).pdf. Uma anotação ficou de fora, porque a página não existe mais.");
  expect(abas().pdfs[0]!.caminho).toBe(PDF);
});

it("a assinatura digital: só se avisa quando a cópia vai perdê-la", async () => {
  assinado = true;
  await abrir();
  await abrirAJanela();
  const nota = () => document.querySelector("[role=dialog]")!.textContent!.includes("A cópia fica sem a assinatura digital. O original continua assinado.");
  expect(nota()).toBe(false);
  clicar(document.querySelector<HTMLElement>("[role=dialog] input[type=checkbox]")!);
  expect(nota()).toBe(true);
});

it("o PDF que sumiu com algo por gravar: a cópia é oferecida em Documentos, e pode sair da memória", async () => {
  falha = "sumiu";
  guardarParada({ caminho: PDF, nome: "Horta.pdf", paginas: 3, pagina: 1, lugar: { pagina: 1 }, zoom: 1, ajuste: "livre", quando: "2026-01-01" });
  await abrir();
  await abrirAJanela();
  const { anotacoes } = leitura();
  apertar("Escape");
  act(() => anotacoes.criar(grifo("minha")));
  await assenta(900);
  expect(avisoNaTela()).toBe("Este PDF não está mais na pasta em que estava. Suas anotações não foram gravadas.");
  await abrirAJanela();
  clicar(achar("button", "Salvar cópia"));
  await assenta();
  expect(pedido().pasta).toBe("/testes/Documentos");
  expect(await pedido().daMemoria!()).toMatchObject({ pdf: new Uint8Array([1, 2]), faltam: [{ fazer: "por", anotacao: { id: "minha" } }] });
});
