// Dois PDFs lado a lado, no programa inteiro, com o motor e o programa de mentira.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import type { MotorDeTela, PdfAberto } from "../../contratos/pdf.ts";
import { abas, abrirPdf, ativarAba, esvaziarAbas, fecharAba } from "../../moldura/abas.ts";
import { achar, apertar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { ponte } from "../../ponte/index.ts";
import { ErroDaOficina, oficina } from "../../ponte/oficina.ts";
import { Desenhista, MEDIDAS } from "../desenhista.ts";
import { paradas } from "../onde-parou.ts";
import { buscaDe } from "../procurar/busca.ts";
import { saltar } from "../saltar.ts";
import { verUmSo, comparacoes } from "./comparando.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../motor/index.ts", () => ({ motorDeTela: motor }));

const pdfDeMentira = () =>
  ({
    paginas: 3,
    temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async () => [],
    sumario: async () => [],
    links: async () => [],
    fechar: async () => {},
  }) as unknown as PdfAberto;

const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 40)));
const naFrente = () => document.querySelector<HTMLElement>("[role=tabpanel]:not([inert])")!;
const lados = () => [...naFrente().querySelectorAll<HTMLElement>("[data-lado]")];
const nomes = () => lados().map((l) => l.getAttribute("aria-label"));
const folhas = () => [...document.querySelectorAll("[role=region][aria-label^=Páginas]")].map((f) => f.getAttribute("aria-label"));
const abaAtiva = () => abas().pdfs.find((p) => p.id === abas().ativa)?.nome;
const doLado = (n: number, nome: string) => [...lados()[n]!.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === nome)!;

/** Num computador lento, abrir demora mais do que `assenta` espera. */
async function abertos() {
  const mostra = (e: HTMLElement) => e.querySelector("[role=region][aria-label^=Páginas]") || e.textContent!.includes("Tirar do Início");
  do await assenta();
  while (!(lados().length ? lados() : [naFrente()]).every(mostra));
}
async function abrir(nome: string) {
  act(() => abrirPdf(`C:\\${nome}.pdf`, `${nome}.pdf`));
  await abertos();
}
const escolhe = (nome: string) => vi.mocked(ponte.escolherPdf).mockResolvedValue({ caminho: `C:\\${nome}.pdf`, nome: `${nome}.pdf` });
async function pedir() {
  clicar(achar("button", "Mais"));
  clicar(achar("menuitem", "Abrir outro PDF ao lado…"));
  await abertos();
}
/** Um PDF aberto e outro escolhido no computador. */
async function comparar() {
  mostrar(<App />);
  await abrir("um");
  escolhe("dois");
  await pedir();
}

beforeEach(() => {
  esvaziarAbas();
  paradas.mudar(() => []);
  motor.abrir.mockReset();
  motor.abrir.mockImplementation(async () => pdfDeMentira());
  vi.spyOn(ponte, "lerArquivo").mockImplementation(async () => new ArrayBuffer(4));
  vi.spyOn(ponte, "escolherPdf");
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

it("com um só PDF aberto, vai à janela do computador, e o escolhido fica ao lado, com uma aba atrás", async () => {
  await comparar();
  expect(naFrente().querySelector("[data-veu] h1")?.textContent).toBe("Dois PDFs lado a lado");
  expect(nomes()).toEqual(["um", "dois"]);
  expect(folhas()).toEqual(["Páginas de um.pdf", "Páginas de dois.pdf"]);
  expect([abas().pdfs.length, abaAtiva()]).toEqual([2, "um.pdf"]);
  // A barra da leitura sai de cena.
  expect(procurar("button", "Aumentar")).toBeUndefined();
  expect(procurar("button", "Mais")).toBeUndefined();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Páginas de um.pdf");

  clicar(achar("button", "Ver um só"));
  await assenta();
  expect(lados()).toEqual([]);
  expect(folhas()).toEqual(["Páginas de um.pdf"]);
  expect(procurar("button", "Aumentar")).toBeTruthy();
  expect(abas().pdfs).toHaveLength(2);
});

it("com outros abertos, uma janela os lista, e o escolhido não se abre de novo", async () => {
  mostrar(<App />);
  await abrir("dois");
  await abrir("um");
  await pedir();
  expect(ponte.escolherPdf).not.toHaveBeenCalled();
  const janela = naFrente().querySelector("[role=dialog]")!;
  expect(janela.querySelector("h2")?.textContent).toBe("Abrir outro PDF ao lado");
  const item = janela.querySelector<HTMLButtonElement>("li button")!;
  expect([item.querySelector("b")?.textContent, document.activeElement]).toEqual(["dois", item]);
  clicar(item);
  await assenta();
  expect(naFrente().querySelector("[role=dialog]")).toBeNull();
  expect(nomes()).toEqual(["um", "dois"]);
  expect(motor.abrir).toHaveBeenCalledTimes(2);
});

it("fechar o lado direito deixa o primeiro", async () => {
  await comparar();
  clicar(doLado(1, "Fechar dois"));
  await assenta();
  expect([lados().length, abaAtiva(), folhas()]).toEqual([0, "um.pdf", ["Páginas de um.pdf"]]);
});

it("fechar o lado esquerdo deixa o segundo, na aba dele", async () => {
  await comparar();
  clicar(doLado(0, "Fechar um"));
  await assenta();
  expect([lados().length, abaAtiva()]).toEqual([0, "dois.pdf"]);
  expect(naFrente().querySelector("[role=region][aria-label^=Páginas]")?.getAttribute("aria-label")).toBe("Páginas de dois.pdf");
});

it.each([
  ["do segundo", 1, "um.pdf"],
  ["do primeiro", 0, "dois.pdf"],
])("fechar a aba %s acaba com a comparação, e o outro aparece como sempre", async (_, qual, sobra) => {
  await comparar();
  act(() => fecharAba(abas().pdfs[qual as number]!.id));
  await assenta();
  expect([lados().length, comparacoes.ler().length, abaAtiva()]).toEqual([0, 0, sobra]);
  expect(folhas()).toEqual([`Páginas de ${sobra}`]);
  expect(procurar("button", "Aumentar")).toBeTruthy();
});

it("na aba do segundo ele aparece sozinho; de volta à do primeiro, ao lado", async () => {
  await comparar();
  act(() => ativarAba(abas().pdfs[1]!.id));
  await assenta();
  expect([lados().length, naFrente().querySelectorAll("[role=region][aria-label^=Páginas]").length]).toEqual([0, 1]);
  act(() => ativarAba(abas().pdfs[0]!.id));
  await assenta();
  expect(nomes()).toEqual(["um", "dois"]);
  expect(motor.abrir).toHaveBeenCalledTimes(2);
});

it("cada lado fica com metade do limite das imagens", async () => {
  const mirar = vi.spyOn(Desenhista.prototype, "mirar");
  const limites = () => new Set(mirar.mock.contexts.map((d) => (d as unknown as { medidas: typeof MEDIDAS }).medidas.limite));
  await comparar();
  mirar.mockClear();
  lados().forEach((l) => act(() => void l.querySelector("[data-foco]")!.dispatchEvent(new Event("scroll"))));
  clicar(doLado(0, "Próxima página"));
  await assenta();
  expect(limites()).toEqual(new Set([MEDIDAS.limite / 2]));
  mirar.mockClear();
  act(() => void verUmSo(abas().ativa));
  await assenta();
  expect(limites()).toEqual(new Set([MEDIDAS.limite]));
});

/** Uma anotação solta, pelo painel. */
async function anotar(texto: string) {
  HTMLElement.prototype.scrollTo = () => {};
  clicar(naFrente().querySelector<HTMLElement>("button[aria-label^=Anotações]") ?? achar("button", "Anotações"));
  clicar([...naFrente().querySelectorAll("button")].find((b) => b.textContent === "Anotar")!);
  const campo = document.activeElement as HTMLTextAreaElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(campo, texto);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  clicar(achar("button", "Salvar"));
  await assenta();
}

it("o mesmo arquivo aberto noutra aba, com algo por gravar: é a lista daquela, e uma loja só", async () => {
  vi.spyOn(oficina, "gravar").mockRejectedValue(new ErroDaOficina("caiu"));
  const ler = vi.spyOn(oficina, "ler");
  mostrar(<App />);
  await abrir("b");
  await anotar("Comprar terra");
  await abrir("a");
  escolhe("b");
  await pedir();
  clicar(document.querySelector<HTMLElement>("[role=dialog] footer button:last-child, [data-pe] button:last-child")!);
  await assenta();
  expect([abas().pdfs.length, motor.abrir.mock.calls.length, ler.mock.calls.filter((c) => c[0] === "C:\\b.pdf").length]).toEqual([2, 2, 1]);
  const nota = () => lados()[1]!.querySelector("[aria-label^=Nota]");
  expect(nota()?.getAttribute("aria-label")).toBe("Nota. Comprar terra");
  // Só se lê: não é um botão, e nada abre.
  expect(nota()?.getAttribute("role")).toBe("note");

  // Fechar a aba dele pergunta, lá, e a comparação não quebra.
  act(() => fecharAba(abas().pdfs[0]!.id));
  await assenta();
  expect([abaAtiva(), naFrente().querySelector("[role=dialog]")?.textContent?.includes("Salvar as alterações em “b”?")]).toEqual(["b.pdf", true]);
  apertar("Escape");
  act(() => ativarAba(abas().pdfs[1]!.id));
  await assenta();
  expect(nomes()).toEqual(["a", "b"]);
  expect(nota()).toBeTruthy();
});

it("pelo teclado: o divisor, o Rolar juntos, e o Ctrl+F no lado em que a pessoa está", async () => {
  await comparar();
  const divisor = naFrente().querySelector<HTMLElement>("[role=separator]")!;
  act(() => divisor.focus());
  apertar("ArrowRight");
  expect(divisor.getAttribute("aria-valuenow")).toBe("52");
  apertar("Home");
  apertar("ArrowLeft");
  expect(divisor.getAttribute("aria-valuenow")).toBe("25");

  const caixa = naFrente().querySelector<HTMLInputElement>("input[type=checkbox]")!;
  expect(caixa.checked).toBe(true);
  clicar(caixa);
  expect(caixa.checked).toBe(false);

  for (const n of [1, 0]) {
    act(() => lados()[n]!.querySelector<HTMLElement>("[data-foco]")!.focus());
    apertar("Ctrl+F");
    await assenta();
    const busca = [...naFrente().querySelectorAll("[role=dialog][aria-label='Procurar no PDF']")];
    expect(busca).toHaveLength(1);
    expect(busca[0]!.parentElement!.querySelector("[data-lado]")).toBe(lados()[n]);
    apertar("Escape");
  }
});

it("depois de um salto, a volta aparece uma vez, no lado dela", async () => {
  await comparar();
  const pdf = await (motor.abrir.mock.results[1]!.value as Promise<PdfAberto>);
  act(() => saltar({ pdf }, { pagina: 3 }));
  await assenta();
  const voltas = () => [...document.querySelectorAll("button")].filter((b) => b.textContent === "Voltar para a p. 1");
  expect(voltas().map((b) => lados().findIndex((l) => l.parentElement!.contains(b)))).toEqual([1]);
  act(() => void verUmSo(abas().ativa));
  act(() => ativarAba(abas().pdfs[1]!.id));
  await assenta();
  expect(voltas()).toHaveLength(1);
});

it("ao sair da comparação, a busca da barra continua levando ao achado", async () => {
  await comparar();
  const pdf = await (motor.abrir.mock.results[0]!.value as Promise<PdfAberto>);
  clicar(achar("button", "Ver um só"));
  await assenta();
  expect(buscaDe(pdf).aoEscolher).toBeTruthy();
});

it("o que não abre aparece dentro do lado dele", async () => {
  vi.mocked(ponte.lerArquivo).mockImplementation(async (caminho) => {
    if (caminho === "C:\\dois.pdf") throw "sumiu";
    return new ArrayBuffer(4);
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await comparar();
  await assenta();
  expect(nomes()).toEqual(["um", "dois"]);
  expect(lados()[1]!.querySelector("[role=region]")).toBeNull();
  expect(lados()[1]!.textContent).toContain("Tirar do Início");
  clicar([...lados()[1]!.querySelectorAll("button")].find((b) => b.textContent === "Tirar do Início")!);
  await assenta();
  expect([lados().length, abas().pdfs.length]).toEqual([0, 1]);
});
