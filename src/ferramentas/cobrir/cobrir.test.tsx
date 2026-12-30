// Cobrir como a pessoa faz, com uma oficina de mentira: o que ela apaga de verdade se prova em src-tauri/caixas/oficina.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MotorDeTela, PdfAberto } from "../../contratos/pdf.ts";
import { esvaziarAbas } from "../../moldura/abas.ts";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../../pecas/para-testes.tsx";
import type { Coberto, Cobridor, Trecho } from "../../ponte/cobrir.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { cobrir } from "./cobrir.tsx";
import { Leituras } from "./leituras.ts";
import { letrasDe } from "./para-testes.ts";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));

const HORTA = "C:\\Casa\\Horta.pdf";
const PAGINAS = ["Joana Prates, CPF 529.982.247-25.\nTelefone (41) 90000-1234.", "Joana Prates assina."];
let apoio: ApoioDeMentira;
/** O que o PDF.js lê na cópia, em cada página. */
let naCopia: string[];
let resumo: Partial<Coberto>;
let pedidos: (readonly Trecho[])[];
let falha: ErroDaOficina | null;

beforeEach(() => {
  apoio = apoioDeMentira({ [HORTA]: "2" });
  [naCopia, resumo, pedidos, falha] = [["", ""], {}, [], null];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const texto = () => document.querySelector("main")!.textContent!;
const caixa = (nome: string) => [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(nome))!.querySelector("input")!;
const palavras = (nome: string) => [...document.querySelectorAll<HTMLElement>("[data-i]")].filter((b) => b.getAttribute("aria-label") === nome);
const botao = () => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => /^Cobrir \d/.test(b.textContent!))!;
const campo = () => document.querySelector<HTMLInputElement>("form input")!;
const escrever = (oque: string) =>
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo(), oque);
    campo().dispatchEvent(new Event("input", { bubbles: true }));
  });

async function entrar(motor: MotorDeTela = motorDeMentira) {
  const abrir = (): Cobridor => ({
    async ler(aoLer) {
      for (const p of PAGINAS) aoLer([letrasDe(p)]);
    },
    async cobrir(trechos, aoAndar) {
      pedidos.push(trechos);
      if (falha) throw falha;
      aoAndar(1);
      return { resumo: { imagens: [], continuam: [], ficou: { comentarios: 0, anexos: 0, campos: 0, assinatura: false }, ...resumo }, pdf: bytes("2") };
    },
    largar: () => {},
  });
  const daCopia: MotorDeTela = {
    abrir: async (...args) => ({ ...(await motor.abrir(...args)), texto: async (n: number) => [{ texto: naCopia[n - 1] }] }) as unknown as PdfAberto,
  };
  const f = ferramenta(FICHAS.cobrir, cobrir(new Leituras(abrir, { temTudo: () => true, marcaDaCopia: () => undefined }), daCopia), { ...apoio, motor });
  mostrar(<f.Componente arquivo={HORTA} />);
  await espera(40);
}

it("nada começa coberto; marcar um achado cobre todos, e desmarcar descobre", async () => {
  await entrar();
  expect(["Nomes", "CPF", "Endereços", "Telefones", "E-mails"].map((n) => caixa(n).closest("label")!.textContent)).toEqual(["Nomes 2", "CPF 1", "Endereços 0", "Telefones 1", "E-mails 0"]);
  expect([caixa("Nomes").checked, caixa("E-mails").disabled, botao().textContent, botao().disabled]).toEqual([false, true, "Cobrir 0 trechos", true]);
  expect(texto()).toContain("Confira as páginas: pode haver outros.");
  clicar(caixa("Nomes"));
  expect(palavras("Joana").map((p) => p.getAttribute("aria-pressed"))).toEqual(["true", "true"]);
  expect([botao().textContent, botao().disabled]).toEqual(["Cobrir 2 trechos", false]);
  // Uma palavra que a pessoa descobriu: o achado já não está todo coberto.
  clicar(palavras("Prates")[1]!);
  expect(caixa("Nomes").checked).toBe(false);
  clicar(caixa("Nomes"));
  clicar(caixa("Nomes"));
  expect(botao().textContent).toBe("Cobrir 0 trechos");
});

it("pelo teclado: só uma palavra entra no Tab, as setas levam às outras e à página seguinte", async () => {
  await entrar();
  const paradas = [...document.querySelectorAll<HTMLElement>("[data-i][tabindex='0']")];
  expect(paradas.map((p) => p.getAttribute("aria-label"))).toEqual(["Joana", "Joana"]);
  fazer(() => paradas[0]!.focus());
  const foi = (tecla: string) => (apertar(tecla), nomeDoFoco());
  expect(["ArrowRight", "ArrowDown", "Home", "End", "ArrowRight", "ArrowLeft", "Ctrl+Home", "PageDown"].map(foi)).toEqual(["Prates", "(41)", "Telefone", "90000-1234", "Joana", "90000-1234", "Joana", "Joana"]);
  expect(document.activeElement!.closest("[role=group]")!.getAttribute("aria-label")).toBe("Página 2");
});

it("cobre toda vez que aparecer, com ou sem acento, e diz quantas", async () => {
  await entrar();
  escrever("JOÁNA prates");
  fazer(() => campo().form!.requestSubmit());
  expect(texto()).toContain("Coberta 2 vezes");
  expect([campo().value, botao().textContent]).toEqual(["", "Cobrir 2 trechos"]);
  escrever("52998224725");
  fazer(() => campo().form!.requestSubmit());
  expect(texto()).toContain("Coberta 1 vez");
  escrever("Marta");
  fazer(() => campo().form!.requestSubmit());
  expect(texto()).toContain("Não aparece neste PDF");
  expect(botao().textContent).toBe("Cobrir 3 trechos");
});

it("Ctrl+Z desfaz de qualquer lugar, menos no meio do que se escreve", async () => {
  await entrar();
  clicar(caixa("Nomes"));
  clicar(caixa("CPF"));
  apertar("Ctrl+z");
  expect(botao().textContent).toBe("Cobrir 2 trechos");
  escrever("Ana");
  fazer(() => campo().focus());
  expect(apertar("Ctrl+z").defaultPrevented).toBe(false);
  expect(botao().textContent).toBe("Cobrir 2 trechos");
  escrever("");
  apertar("Ctrl+z");
  expect(botao().textContent).toBe("Cobrir 0 trechos");
  apertar("Ctrl+y");
  apertar("Ctrl+Shift+Z");
  expect(botao().textContent).toBe("Cobrir 3 trechos");
});

it("uma área, só com o teclado: põe, leva, estica e tira", async () => {
  await entrar();
  clicar(document.querySelector<HTMLElement>("input[value=area]")!);
  // As palavras saem do caminho.
  expect(procurar("button", "Prates")).toBeUndefined();
  clicar(achar("button", "Pôr uma tarja na página 2"));
  expect(nomeDoFoco()).toBe("Tirar esta tarja");
  const antes = document.activeElement!.getAttribute("style");
  apertar("ArrowDown");
  apertar("Shift+ArrowRight");
  expect(document.activeElement!.getAttribute("style")).not.toBe(antes);
  apertar("Ctrl+z");
  expect(document.querySelector("[data-area]")!.getAttribute("style")).toBe(antes);
  expect(botao().textContent).toBe("Cobrir 1 trecho");
  fazer(() => document.querySelector<HTMLElement>("[data-area]")!.focus());
  apertar("Delete");
  expect([nomeDoFoco(), botao().textContent]).toEqual(["Pôr uma tarja na página 2", "Cobrir 0 trechos"]);
});

it("faz a cópia, diz quantos apagou e o que vale conferir", async () => {
  resumo = { imagens: [2], continuam: [{ texto: "Prates", paginas: [2] }], ficou: { comentarios: 1, anexos: 0, campos: 0, assinatura: true } };
  await entrar();
  clicar(caixa("Nomes"));
  clicar(caixa("CPF"));
  clicar(botao());
  await espera(60);
  expect(pedidos).toEqual([[{ pagina: 0, onde: { letras: [0, 12] } }, { pagina: 0, onde: { letras: [18, 32] } }, { pagina: 1, onde: { letras: [0, 12] } }]]);
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Horta (coberto).pdf"]);
  expect(texto()).toContain("3 trechos apagados. O original não mudou.");
  const conferir = [...document.querySelectorAll("[aria-label='Vale conferir'] li")].map((l) => l.textContent);
  expect(conferir).toEqual(["“Prates” continua à vistap. 2", "A página virou imagemp. 2", "Os comentários não foram para a cópia", "O PDF novo não tem a assinatura digital"]);
});

it("se o PDF.js ainda lê o dado na cópia, ela não sai; e dá para escolher de outro jeito", async () => {
  naCopia = ["", "Joana Pra tes assina."];
  await entrar();
  clicar(caixa("Nomes"));
  clicar(botao());
  await espera(60);
  expect(texto()).toContain("Não consegui apagar com certeza o que você cobriu na página 2. Por isso, não fiz a cópia.");
  expect(apoio.salvador.arquivos.size).toBe(0);
  clicar(achar("button", "Tentar de novo"));
  expect([botao().textContent, caixa("Nomes").disabled, pedidos.length]).toEqual(["Cobrir 2 trechos", false, 1]);
});

it("se a oficina não tem certeza, a cópia não sai, e a página é dita", async () => {
  falha = new ErroDaOficina("estrutura", "página 1: sobrou texto");
  await entrar();
  clicar(caixa("CPF"));
  clicar(botao());
  await espera(60);
  expect(texto()).toContain("o que você cobriu na página 1. Por isso, não fiz a cópia.");
  falha = new ErroDaOficina("estrutura", "o catálogo");
  clicar(achar("button", "Tentar de novo"));
  clicar(botao());
  await espera(60);
  expect(texto()).toContain("Não consegui apagar com certeza tudo o que você cobriu. Por isso, não fiz a cópia.");
  expect(apoio.salvador.arquivos.size).toBe(0);
});

it("o PDF que mudou depois da escolha não se cobre no escuro", async () => {
  await entrar();
  clicar(caixa("CPF"));
  apoio.disco.set(HORTA, "02");
  const antes = [...PAGINAS];
  PAGINAS[0] = "Outra coisa.";
  clicar(botao());
  await espera(80);
  PAGINAS.splice(0, 2, ...antes);
  expect(texto()).toContain("O PDF mudou depois que você escolheu o que cobrir. Abra-o de novo e escolha outra vez.");
  expect(pedidos).toEqual([]);
});

it("numa página que é imagem, manda cobrir por área", async () => {
  await entrar({
    abrir: async (...args) => ({ ...(await motorDeMentira.abrir(...args)), texto: async (n: number) => (n === 2 ? [] : [{ texto: "Um texto comprido. ".repeat(40) }]), fotos: () => [{ x1: 0, y1: 0, x2: 600, y2: 800 }] }) as unknown as PdfAberto,
  });
  expect(texto()).toContain("A página 2 é uma imagem. Nela, cubra por área.");
});
