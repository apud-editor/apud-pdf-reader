// A janelinha "Aa", a volta à página e a tela cheia, no programa inteiro, com o motor de mentira.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import type { MotorDeTela, PdfAberto, Trecho } from "../../contratos/pdf.ts";
import { abrirPdf, ativarAba, esvaziarAbas, INICIO } from "../../moldura/abas.ts";
import { emTelaCheia, telaCheia } from "../../moldura/tela-cheia.ts";
import { achar, apertar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { ponte } from "../../ponte/index.ts";
import { janelaDoPrograma } from "../../ponte/janela.ts";
import { aparencia, mudarAparencia, PADRAO } from "../../tema/tema.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../motor/index.ts", () => ({ motorDeTela: motor }));
// O texto de verdade se confere em so-texto/; aqui basta saber que ele entrou no lugar da página.
vi.mock("../so-texto/no-programa.tsx", () => ({ default: () => <p data-testid="texto">Só o texto</p> }));

const trecho: Trecho = { texto: "Uma horta em casa", quadro: { x1: 50, y1: 700, x2: 250, y2: 712 }, fimDaLinha: true };
const pdf = (comTexto: boolean) =>
  ({
    paginas: 4,
    temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    sumario: async () => [],
    texto: async () => (comTexto ? [trecho] : []),
    fechar: async () => {},
  }) as unknown as PdfAberto;

const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));
async function abrir(nome = "um.pdf", comTexto = true) {
  motor.abrir.mockResolvedValue(pdf(comTexto));
  mostrar(<App />);
  act(() => abrirPdf(`C:\\${nome}`, nome));
  await assenta();
}
/** As opções de um assunto da janelinha: `[nome, escolhida, dá para escolher]`. */
const opcoes = (assunto: string) =>
  [...document.querySelectorAll<HTMLInputElement>(`[role=dialog] [role=radiogroup][aria-label="${assunto}"] input`)].map((i) => [i.nextElementSibling!.textContent, i.checked, !i.disabled]);
const escolher = async (nome: string) => {
  clicar([...document.querySelectorAll<HTMLElement>("[role=dialog] label")].find((l) => l.textContent === nome)!);
  await assenta();
};

beforeEach(() => {
  esvaziarAbas();
  mudarAparencia(PADRAO);
  vi.spyOn(ponte, "lerArquivo").mockResolvedValue(new ArrayBuffer(8));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
});
afterEach(() => {
  act(() => telaCheia(false));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("a janelinha tem os cinco assuntos aprovados, com o que está valendo", async () => {
  await abrir();
  clicar(achar("button", "Aparência"));
  expect(["Ver", "Cor da página", "Margens", "Mostrar", "Programa"].map(opcoes)).toEqual([
    [["A página", true, true], ["Só o texto", false, true]],
    [["Branca", true, true], ["Papel", false, true], ["Escura", false, true]],
    [["Inteiras", true, true], ["Cortadas", false, true]],
    [["Uma página", true, true], ["Duas", false, true]],
    [["Claro", true, true], ["Escuro", false, true]],
  ]);
});

it("cada escolha vale na hora e fica guardada; o Escuro traz a página escura", async () => {
  await abrir();
  clicar(achar("button", "Aparência"));
  await escolher("Papel");
  await escolher("Cortadas");
  await escolher("Duas");
  expect(aparencia()).toMatchObject({ pagina: "papel", margens: "cortadas", juntas: 2, tema: "claro" });
  await escolher("Escuro");
  expect(document.documentElement.dataset).toMatchObject({ tema: "escuro", pagina: "escura" });
  expect(JSON.parse(localStorage.getItem("leitor:aparencia")!)).toMatchObject({ tema: "escuro", pagina: "escura", margens: "cortadas", juntas: 2 });
});

it("no Só o texto, margens e páginas somem da janelinha, e a barra ganha a volta", async () => {
  await abrir();
  expect(procurar("button", "Voltar à página")).toBeUndefined();
  clicar(achar("button", "Aparência"));
  await escolher("Só o texto");
  expect(document.querySelector("[data-testid=texto]")).not.toBeNull();
  expect([opcoes("Margens"), opcoes("Mostrar")]).toEqual([[], []]);
  clicar(achar("button", "Voltar à página"));
  await assenta();
  expect(document.querySelector("[data-testid=texto]")).toBeNull();
  expect(procurar("button", "Voltar à página")).toBeUndefined();
});

it("procurar, que só existe na página, volta a ela", async () => {
  await abrir();
  clicar(achar("button", "Aparência"));
  await escolher("Só o texto");
  apertar("Escape");
  apertar("Ctrl+f");
  await assenta();
  expect(document.querySelector("[data-testid=texto]")).toBeNull();
  expect(document.querySelector("[role=dialog] input[aria-label='Procurar no PDF']")).not.toBeNull();
});

it("num PDF escaneado, o Só o texto aparece desligado", async () => {
  await abrir("escaneado.pdf", false);
  clicar(achar("button", "Aparência"));
  expect(opcoes("Ver")).toEqual([["A página", true, true], ["Só o texto", false, false]]);
});

it("F11 entra na tela cheia e o Esc sai: a janela, a tira das abas e os painéis acompanham", async () => {
  const janela = vi.spyOn(janelaDoPrograma, "telaCheia");
  await abrir();
  clicar(document.querySelector<HTMLElement>("button[aria-label^=Anotações]")!);
  expect(document.querySelector("[role=complementary]")).not.toBeNull();
  apertar("F11");
  expect(janela.mock.calls).toEqual([[true]]);
  expect(document.querySelector("[role=tablist]")).toBeNull();
  expect(document.querySelector("[role=complementary]")).toBeNull();
  expect(procurar("button", "Sair da tela cheia")).toBeDefined();
  apertar("Escape");
  await assenta();
  expect(janela.mock.calls).toEqual([[true], [false]]);
  expect(document.querySelector("[role=tablist]")).not.toBeNull();
  expect(document.querySelector("[role=complementary]")).not.toBeNull();
});

it("em tela cheia, o Esc que outro usou não sai dela", async () => {
  await abrir();
  apertar("F11");
  const usa = (e: KeyboardEvent) => e.preventDefault();
  window.addEventListener("keydown", usa);
  apertar("Escape");
  await assenta();
  window.removeEventListener("keydown", usa);
  expect(emTelaCheia()).toBe(true);
});

it("ir ao Início sai da tela cheia", async () => {
  await abrir();
  apertar("F11");
  act(() => ativarAba(INICIO));
  expect(emTelaCheia()).toBe(false);
});
