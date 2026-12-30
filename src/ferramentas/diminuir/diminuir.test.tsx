// Diminuir como a pessoa faz, com uma oficina de mentira que se comporta como a de verdade.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Pagina } from "../../contratos/pdf.ts";
import { esvaziarAbas } from "../../moldura/abas.ts";
import { achar, clicar, desligado, fazer, mostrar, procurar } from "../../pecas/para-testes.tsx";
import type { Diminuido, Diminuidor } from "../../ponte/diminuir.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { diminuir } from "./diminuir.tsx";
import { Medidas } from "./medida.ts";
import { pedacoDaPagina, RAZAO } from "./pedaco.ts";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));

const MB = 1_000_000;
const HORTA = "C:\\Casa\\Horta.pdf";
let apoio: ApoioDeMentira;
let medidas: Medidas;
/** Para cada limite, o que a oficina responde. Sem isto, cabe folgado. */
let respostas: Record<number, Partial<Diminuido> & { vazio?: boolean }>;
let pedidos: number[];
/** De cada teste a sua: o processo do teste anterior se larga um instante depois de ele acabar. */
let conta: { largados: number };
let medir: () => Promise<void>;
/** Do PDF com algo por salvar: a do que se mediu e a do que se leu. */
let marcas: { agora?: string; copia?: string };

beforeEach(() => {
  apoio = apoioDeMentira({ [HORTA]: "6" });
  [respostas, pedidos, medir, marcas] = [{}, [], async () => {}, {}];
  const daqui = (conta = { largados: 0 });
  const abrir = (): Diminuidor => ({
    medir: () => medir(),
    async diminuir(limite) {
      pedidos.push(limite);
      const { vazio, ...resto } = respostas[limite] ?? {};
      const antes = apoio.disco.get(HORTA)!.length;
      const resumo = { antes, depois: vazio ? antes : 0, cabe: true, fotos: 3, porPolegada: 150, onde: null, ...resto };
      return { resumo, pdf: vazio ? new Uint8Array() : bytes("6") };
    },
    largar: () => void daqui.largados++,
  });
  medidas = new Medidas(abrir, motorDeMentira, { ler: async (c) => bytes(apoio.disco.get(c)!).buffer as ArrayBuffer, temTudo: () => true, marcaDaCopia: () => marcas.copia, marcaDeAgora: () => marcas.agora });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const texto = () => document.querySelector("main")!.textContent!;
const tamanho = (nome: string) => [...document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].find((b) => b.textContent!.startsWith(nome))!;
const botao = () => achar("button", "Diminuir o tamanho") as HTMLButtonElement;

async function entrar() {
  const f = ferramenta(FICHAS.diminuir, diminuir(medidas), apoio);
  const tela = mostrar(<f.Componente arquivo={HORTA} />);
  await espera();
  return tela;
}

it("mede primeiro o tamanho escolhido, depois os outros, e devolve a memória", async () => {
  await entrar();
  expect(tamanho("5 MB").getAttribute("aria-pressed")).toBe("true");
  expect(pedidos).toEqual([5 * MB, 2 * MB, 10 * MB]);
  expect(conta.largados).toBeGreaterThan(0);
  expect(texto()).toContain("Boa na tela. Na impressão, as fotos ficam um pouco moles.");
  expect(texto()).toContain("Horta (menor).pdf");
});

it("enquanto mede, nenhum número aparece; e trocar de tamanho muda o que se mede antes", async () => {
  let soltar!: () => void;
  medir = () => new Promise((r) => (soltar = r));
  await entrar();
  expect(texto()).toContain("Medindo…");
  expect(document.querySelector("input[type=range]")).toBeNull();
  clicar(tamanho("10 MB"));
  soltar();
  await espera();
  expect(pedidos[0]).toBe(10 * MB);
  expect(document.querySelector("input[type=range]")).toBeTruthy();
});

it("o fio do antes e depois anda com a régua", async () => {
  await entrar();
  const regua = document.querySelector<HTMLInputElement>("[aria-label='Comparar antes e depois']")!;
  expect(regua.value).toBe("50");
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(regua, "20");
    regua.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(regua.parentElement!.style.getPropertyValue("--onde")).toBe("20%");
});

it("salva o que foi medido, sem fazer de novo", async () => {
  await entrar();
  clicar(botao());
  await espera();
  expect(pedidos).toHaveLength(3);
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Horta (menor).pdf"]);
  expect(texto()).toContain("De 1 byte para 0 bytes");
});

it("o arquivo que mudou no disco depois da medida é medido de novo", async () => {
  await entrar();
  apoio.disco.set(HORTA, "06");
  clicar(botao());
  await espera(60);
  expect(pedidos.length).toBeGreaterThan(3);
  expect(texto()).toContain("De 2 bytes para 0 bytes");
});

it("com algo por salvar num PDF com senha, a cópia muda de tamanho a cada vez: só se mede de novo se a pessoa mudou algo", async () => {
  marcas = { agora: "um grifo", copia: "um grifo" };
  await entrar();
  apoio.disco.set(HORTA, "06");
  clicar(botao());
  await espera(60);
  expect(pedidos).toHaveLength(3);
  expect(texto()).toContain("De 1 byte para 0 bytes");
});
it("o que a pessoa mudou depois da medida faz medir de novo", async () => {
  marcas = { agora: "um grifo", copia: "um grifo" };
  await entrar();
  marcas = { agora: "dois grifos", copia: "dois grifos" };
  clicar(botao());
  await espera(60);
  expect(pedidos.length).toBeGreaterThan(3);
});

it("não cabe: diz até onde chega, e ainda deixa; já cabe: diz, e não faz um pior", async () => {
  respostas = { [2 * MB]: { cabe: false, porPolegada: 72 }, [10 * MB]: { vazio: true, porPolegada: null } };
  await entrar();
  clicar(tamanho("2 MB"));
  expect(texto()).toContain("Não cabe em 2 MB. Este é o menor tamanho a que ele chega. As fotos perdem detalhe. O texto continua nítido.");
  expect(desligado(botao())).toBe(false);
  clicar(tamanho("10 MB"));
  expect(texto()).toContain("O PDF já cabe.");
  expect(desligado(botao())).toBe(true);
});

it("o que já se sabe não se faz de novo: coube sem perder nada, cabe igual num maior", async () => {
  respostas = { [5 * MB]: { porPolegada: null, fotos: 0 } };
  await entrar();
  expect(pedidos).toEqual([5 * MB, 2 * MB]);
  clicar(tamanho("10 MB"));
  expect(texto()).toContain("Fica igual ao original.");
});

it("um PDF que não se pode diminuir diz por quê, e o botão desliga", async () => {
  medir = () => Promise.reject(new ErroDaOficina("assinado"));
  await entrar();
  expect(texto()).toContain("O PDF tem uma assinatura digital, que se perderia.");
  expect(desligado(botao())).toBe(true);
});

it("cancelar volta às escolhas sem perder a medida; sair da tela para tudo", async () => {
  medir = () => new Promise(() => {});
  const { mudar } = await entrar();
  clicar(botao());
  await espera();
  clicar(achar("button", "Cancelar"));
  expect(procurar("button", "Diminuir o tamanho")).toBeTruthy();
  expect(conta.largados).toBe(0);
  mudar(null);
  await espera();
  expect(conta.largados).toBe(1);
  expect(medidas.loja.ler()).toBeNull();
});

const pagina = (mais: Partial<Pagina> = {}): Pagina => ({ numero: 1, largura: 600, altura: 800, giro: 0, ...mais });
const medidasDe = (q: { x1: number; y1: number; x2: number; y2: number }) => ({ largura: q.x2 - q.x1, altura: q.y2 - q.y1 });

it("o pedaço que se mostra: dentro da página, na forma do quadro, em cima da foto", () => {
  // Sem foto, o alto da página inteira.
  expect(pedacoDaPagina(pagina(), null)).toMatchObject({ y1: 275, x2: 600, y2: 800 });
  // Uma foto grande aparece de perto, pelo meio.
  const grande = pedacoDaPagina(pagina(), { x1: 0, y1: 0, x2: 600, y2: 800 });
  expect(medidasDe(grande).largura).toBeCloseTo(380);
  expect((grande.x1 + grande.x2) / 2).toBeCloseTo(300);
  // Uma pequena, no canto: não se amplia demais, nem se sai da página.
  const pequena = pedacoDaPagina(pagina(), { x1: 580, y1: 0, x2: 600, y2: 20 });
  expect(pequena).toMatchObject({ x1: 420, x2: 600 });
  expect(pequena.y1).toBeCloseTo(0);
  // Deitada, a forma é a da tela; recortada, conta do canto dela.
  const deitada = medidasDe(pedacoDaPagina(pagina({ giro: 90 }), { x1: 0, y1: 0, x2: 600, y2: 800 }));
  expect(deitada.altura / deitada.largura).toBeCloseTo(RAZAO);
  expect(pedacoDaPagina(pagina({ origem: { x: 50, y: 10 } }), null)).toMatchObject({ x1: 50, y2: 810 });
});
