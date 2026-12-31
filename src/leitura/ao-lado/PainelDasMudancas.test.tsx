// O que mudou, no programa inteiro, com o motor e o programa de mentira: o painel, as marcas nas folhas e o teclado.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import type { DeFora, Lado, Mudanca, Resultado, TipoDaMudanca } from "../../comparar/tipos.ts";
import type { MotorDeTela, PdfAberto } from "../../contratos/pdf.ts";
import { ErroAoAbrir } from "../../contratos/pdf.ts";
import { abas, esvaziarAbas, trocarPdfDaAba } from "../../moldura/abas.ts";
import { achar, apertar, clicar, desligado, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { ponte } from "../../ponte/index.ts";
import { mesaDe } from "../mesa.ts";
import { paradas } from "../onde-parou.ts";
import { comparacoes, mostrarMudancas } from "./comparando.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../motor/index.ts", () => ({ motorDeTela: motor }));

const pdfDeMentira = (mais: object = {}) =>
  ({
    paginas: 5,
    temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async () => [],
    sumario: async () => [],
    links: async () => [],
    fechar: async () => {},
    ...mais,
  }) as unknown as PdfAberto;

const assenta = (ms = 160) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const painel = () => document.querySelector<HTMLElement>("section[aria-label=Mudanças]");
const itens = () => [...painel()!.querySelectorAll<HTMLElement>("ol button")];
const escrito = (peca: HTMLElement) => [...peca.children].map((x) => x.textContent).join(" | ");
const atual = () => itens().findIndex((b) => b.getAttribute("aria-current") === "true");
const lados = () => [...document.querySelectorAll<HTMLElement>("[data-lado]")];
const marcas = (qual: 0 | 1) => [...lados()[qual]!.querySelectorAll<HTMLElement>("[data-jeito]")].map((m) => `${m.dataset.jeito}${"atual" in m.dataset ? " (atual)" : ""}`);
const mesas = async () => (await Promise.all(motor.abrir.mock.results.map((r) => r.value as Promise<PdfAberto>))).map((pdf) => mesaDe(pdf));
const vistas = async () => (await mesas()).map((m) => m.vista().pagina);

const lado = (texto: string, pagina = 1, y = 700): Lado => ({
  texto,
  marcas: texto || y ? [{ pagina, quadro: { x1: 60, y1: y, x2: 200, y2: y + 12 } }] : [],
  lugar: { pagina, y: y + 12 },
});
const semNada = (pagina = 1): Lado => ({ texto: "", marcas: [], lugar: { pagina, y: 700 } });
const mudanca = (tipo: TipoDaMudanca, antigo: Lado, novo: Lado): Mudanca => ({ tipo, antigo, novo });
const resultado = (mais: Partial<Resultado> = {}): Resultado => ({ mudancas: [], conferir: [], fora: [], nadaEmComum: false, naoComparados: [], pares: [], ...mais });

const TRES = [mudanca("trocou", lado("dez"), lado("quinze")), mudanca("entrou", semNada(2), lado("Cláusula 21. Da bicicleta", 3)), mudanca("saiu", lado("salvo", 4), semNada(5))];

async function comparados(r: Resultado, senhas: { antigo?: string; novo?: string } = {}) {
  mostrar(<App />);
  act(() => mostrarMudancas({ antigo: { caminho: "C:\\antes.pdf", nome: "antes.pdf", total: 5, senha: senhas.antigo }, novo: { caminho: "C:\\depois.pdf", nome: "depois.pdf", total: 5, senha: senhas.novo } }, r));
  await assenta();
}

beforeEach(() => {
  esvaziarAbas();
  paradas.mudar(() => []);
  motor.abrir.mockReset();
  motor.abrir.mockImplementation(async () => pdfDeMentira());
  vi.spyOn(ponte, "lerArquivo").mockImplementation(async () => new ArrayBuffer(4));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("os dois lado a lado, com o antigo e o novo ditos, a lista na ordem do texto, e a primeira já à vista", async () => {
  await comparados(resultado({ mudancas: TRES }));
  expect(lados().map((l) => l.querySelector("strong")!.parentElement!.textContent)).toEqual([expect.stringMatching(/^O antigoantes/), expect.stringMatching(/^O novodepois/)]);
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["antes.pdf", "depois.pdf"]);
  expect(painel()!.querySelector("h2")!.textContent).toBe("Mudanças");
  expect(itens().map(escrito)).toEqual(["p. 1 | dez virou quinze", "p. 2 do antigo e p. 3 do novo | Entrou: Cláusula 21. Da bicicleta", "p. 4 do antigo e p. 5 do novo | Saiu: salvo"]);
  expect(painel()!.textContent).toContain("1 de 3");
  expect(atual()).toBe(0);
  expect(painel()!.textContent).not.toContain("igual");
});

it("a leitura que abre depois, por baixo, não recebe foco nem clique; ao sair do lado a lado, volta a receber", async () => {
  await comparados(resultado({ mudancas: TRES }));
  const debaixo = document.querySelector<HTMLElement>("button[aria-label='Páginas e sumário']")!;
  expect(debaixo.closest("[role=tabpanel]:not([inert]) [inert]")).toBeTruthy();
  clicar(achar("button", "Ver um só"));
  await assenta(40);
  expect(procurar("button", "Páginas e sumário")).toBeTruthy();
});

it("na página, o que saiu é riscado no antigo, e o que entrou, sublinhado no novo; o leitor de tela lê a lista", async () => {
  await comparados(resultado({ mudancas: TRES }));
  expect(marcas(0)).toEqual(["saiu (atual)"]);
  expect(marcas(1)).toEqual(["entrou (atual)", "entrou"]);
  expect(lados()[0]!.querySelector("[data-jeito]")!.closest("[aria-hidden=true]")).toBeTruthy();
});

it("Próxima, Anterior e o F8 levam os dois lados ao lugar, cada um na sua página, e a voz diz qual é", async () => {
  await comparados(resultado({ mudancas: TRES }));
  const [anterior, proxima] = [achar("button", "Anterior"), achar("button", "Próxima")];
  expect([desligado(anterior), desligado(proxima)]).toEqual([true, false]);
  clicar(proxima);
  await assenta();
  expect([atual(), await vistas()]).toEqual([1, [2, 3]]);
  expect([...document.querySelectorAll("[role=status]")].map((s) => s.textContent)).toContain("2 de 3. Entrou: Cláusula 21. Da bicicleta");
  apertar("F8");
  await assenta();
  expect([atual(), await vistas(), desligado(proxima)]).toEqual([2, [4, 5], true]);
  apertar("F8");
  await assenta();
  expect(atual()).toBe(2);
  apertar("Shift+F8");
  await assenta();
  expect([atual(), await vistas()]).toEqual([1, [2, 3]]);
  clicar(itens()[0]!);
  await assenta();
  expect([atual(), await vistas()]).toEqual([0, [1, 1]]);
});

it("sem diferença nenhuma, diz que o texto é igual, e não há por onde andar", async () => {
  await comparados(resultado());
  expect(painel()!.textContent).toBe(`MudançasO texto dos dois é igual.${LIMITE}`);
});

const LIMITE = "Uma mudança só na cor, no tamanho ou no tipo da letra, ou num desenho muito pequeno, pode não aparecer.";
const FORA: readonly DeFora[] = [{ qual: "novo", pagina: 4, motivo: "nao-abriu" }];
const NADA = "Nenhuma mudança no que foi comparado.";
it.each<[string, Partial<Resultado>, string]>([
  ["uma página não se leu", { fora: FORA }, `MudançasFicou fora da comparaçãoO novo, p. 4: não abriu${NADA}${LIMITE}`],
  ["as figuras não se compararam", { naoComparados: ["figuras"] }, `MudançasFicou fora da comparaçãoAs figuras: não foram comparadas${NADA}${LIMITE}`],
  ["alguém anotou num dos dois", { naoComparados: ["anotacoes"] }, `MudançasFicou fora da comparaçãoAs anotações: não são as mesmas nos dois${NADA}${LIMITE}`],
  ["os links e os anexos são outros", { naoComparados: ["links", "anexos"] }, `MudançasFicou fora da comparaçãoOs links: não são os mesmos nos doisOs arquivos anexados: não são os mesmos nos dois${NADA}${LIMITE}`],
  ["a letra de um é outra", { fora: [{ qual: "novo", pagina: 1, motivo: "so-palavras" }] }, `MudançasFicou fora da comparaçãoO novo, p. 1: tem outra letra ou outro arranjo, e só as palavras foram comparadasAs palavras dos dois são as mesmas.${LIMITE}`],
  ["os dois não têm nada em comum", { nadaEmComum: true, naoComparados: ["figuras"] }, "MudançasOs dois não têm quase nada em comum."],
])("quando %s, a tela diz, e não diz que é igual", async (_, r, frase) => {
  await comparados(resultado(r));
  expect(painel()!.textContent).toBe(frase);
});

it("a dúvida do reconhecimento vai para Vale conferir, com o motivo e outra marca, e nunca some atrás de um igual", async () => {
  await comparados(resultado({ conferir: [{ ...mudanca("trocou", lado("rn"), lado("m")), duvida: "leitura" }] }));
  expect(painel()!.textContent).toBe(`MudançasAnterior1 de 1PróximaNenhuma mudança confirmada.Vale conferirp. 1rn virou mPode ser só uma letra lida errado.${LIMITE}`);
  expect([marcas(0), marcas(1)]).toEqual([["incerta (atual)"], ["incerta (atual)"]]);
});

it("quando as palavras são as mesmas, a marca é um contorno, e a frase diz o que mudou", async () => {
  await comparados(resultado({ mudancas: [{ ...mudanca("riscado", lado("A multa"), lado("A multa")), em: "novo" }, mudanca("mudou-de-coluna", lado("450,00", 1, 600), lado("450,00", 1, 600)), mudanca("sinal", lado("Mensal", 1, 500), lado("Mensal", 1, 500))] }));
  expect(itens().map(escrito)).toEqual(["p. 1 | Está riscado no novo: A multa", "p. 1 | Mudou de coluna: 450,00", "p. 1 | Mudou uma marca ao lado de: Mensal"]);
  for (const qual of [0, 1] as const) expect(marcas(qual)).toEqual(["contorno (atual)", "mudou-de-lugar", "contorno"]);
});

it("as que valem conferir vêm depois das certas, e o F8 passa de umas para as outras", async () => {
  await comparados(resultado({ mudancas: [TRES[0]!], conferir: [mudanca("trocou", lado("rn", 2), lado("m", 2))] }));
  apertar("F8");
  await assenta();
  expect([atual(), painel()!.textContent!.includes("2 de 2"), await vistas()]).toEqual([1, true, [2, 2]]);
});

it("aberto de novo, o PDF pode ser outro: as marcas do que se comparou saem, e os dois continuam lado a lado", async () => {
  await comparados(resultado({ mudancas: TRES }));
  act(() => trocarPdfDaAba(abas().pdfs[1]!.id, "C:\\outra-pasta\\depois.pdf", "depois.pdf"));
  await assenta();
  expect([painel(), lados().length, document.querySelector("[data-jeito]")]).toEqual([null, 2, null]);
});

it("um PDF estragado abre com menos páginas e, em seguida, com todas: as marcas ficam, e a pessoa continua na mudança em que estava", async () => {
  motor.abrir.mockImplementation(async () => pdfDeMentira({ paginas: motor.abrir.mock.calls.length === 2 ? 2 : 5 }));
  await comparados(resultado({ mudancas: TRES }));
  apertar("F8");
  await assenta();
  // O mesmo que a leitura faz quando a oficina acha as páginas que faltavam.
  const { caminho, nome } = abas().pdfs[1]!;
  act(() => trocarPdfDaAba(abas().pdfs[1]!.id, caminho.toUpperCase(), nome));
  await assenta(300);
  expect(motor.abrir).toHaveBeenCalledTimes(3);
  expect([atual(), marcas(1).length > 0]).toEqual([1, true]);
  expect((await vistas()).at(-1)).toBe(3);
});

it("a senha que se escreveu para comparar abre a aba, sem pedir de novo", async () => {
  motor.abrir.mockImplementation(async (_dados, senha) => {
    if (senha !== "vaso") throw new ErroAoAbrir(senha ? "senha-errada" : "pede-senha");
    return pdfDeMentira({ temSenha: true });
  });
  await comparados(resultado(), { antigo: "vaso", novo: "vaso" });
  expect(document.querySelector("input[aria-label=Senha]")).toBeNull();
  expect(document.querySelectorAll("[role=region][aria-label^=Páginas]")).toHaveLength(2);
});

it("uma senha lembrada que já não serve se pede, sem acusar a pessoa de ter errado", async () => {
  motor.abrir.mockRejectedValue(new ErroAoAbrir("senha-errada"));
  await comparados(resultado(), { antigo: "velha" });
  expect(document.querySelector("input[aria-label=Senha]")).toBeTruthy();
  expect(document.querySelector("[data-lado] [role=alert]")).toBeNull();
});

it("o lado a lado de sempre não ganha nada disto", async () => {
  await comparados(resultado());
  act(() => comparacoes.mudar((cs) => cs.map((c) => ({ ...c, mudancas: undefined }))));
  await assenta(40);
  expect(painel()).toBeNull();
  expect(lados()[0]!.textContent).not.toContain("O antigo");
});
