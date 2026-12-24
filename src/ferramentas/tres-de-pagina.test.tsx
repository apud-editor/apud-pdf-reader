// Juntar, Dividir e Numerar como a pessoa as usa, com a oficina de mentira: o que se pede a ela, e o que a tela diz.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EncaixeDe } from "../encaixes/index.ts";
import { esvaziarAbas } from "../moldura/abas.ts";
import { Avisos } from "../pecas/Aviso.tsx";
import { achar, apertar, clicar, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import type { AvisoDaMontagem, Montagem } from "../ponte/montar.ts";
import { ErroDaOficina } from "../ponte/oficina.ts";
import { dividir } from "./dividir/dividir.tsx";
import { FICHAS } from "./fichas.ts";
import { ferramenta, type Molde } from "./index.ts";
import { juntar } from "./juntar/juntar.tsx";
import { numerar } from "./numerar/numerar.tsx";
import { apoioDeMentira, bytes, type ApoioDeMentira } from "./para-testes.ts";

vi.mock("../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
const oficina = vi.hoisted(() => ({
  pedidos: [] as Montagem[],
  avisos: [] as AvisoDaMontagem[],
  /** Quantos PDFs entram antes de dar errado. */
  falha: null as { depoisDe: number; motivo: string } | null,
  espera: 0,
  fechadas: 0,
}));
vi.mock("../ponte/montar.ts", async (original) => ({
  ...(await original<object>()),
  abrirMontador: (parar: AbortSignal) => ({
    async montar(montagem: Montagem, aoAndar = (_n: number) => {}) {
      oficina.pedidos.push(montagem);
      for (const i of montagem.fontes.keys()) {
        if (oficina.falha?.depoisDe === i) throw new ErroDaOficina(oficina.falha.motivo as never);
        await new Promise((r) => setTimeout(r, oficina.espera));
        if (parar.aborted) throw new ErroDaOficina("cancelou");
        aoAndar(i + 1);
      }
      return { pdf: bytes(String(montagem.paginas.length)), avisos: oficina.avisos };
    },
    fechar: () => void oficina.fechadas++,
  }),
}));

const CASA = "C:\\Casa\\";
let apoio: ApoioDeMentira;
let contador = 0;

beforeEach(() => {
  Object.assign(oficina, { pedidos: [], avisos: [], falha: null, espera: 0, fechadas: 0 });
  apoio = apoioDeMentira({ [`${CASA}Horta em vasos.pdf`]: "6", [`${CASA}Contrato.pdf`]: "2", [`${CASA}Recibo.pdf`]: "1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const ate = (confere: () => void) => act(() => vi.waitFor(confere));
const texto = () => document.querySelector("main")!.textContent!;
const botao = (nome: string) => achar("button", nome) as HTMLButtonElement;
const nomes = () => [...apoio.salvador.arquivos.keys()];

async function abrir<O extends object>(qual: "juntar" | "dividir" | "numerar", molde: Molde<O>, ...arquivos: string[]) {
  const f: EncaixeDe<"ferramenta"> = ferramenta({ ...FICHAS[qual], id: `${qual}-${++contador}` }, molde, apoio);
  const { abrirArrastados } = await import("../moldura/abrir.ts");
  mostrar(
    <>
      <f.Componente />
      <Avisos />
    </>,
  );
  await espera();
  act(() => void abrirArrastados(arquivos.map((nome) => ({ caminho: CASA + nome, nome }))));
  await espera();
}

// ─── juntar ───────────────────────────────────────────────────────────────────────────────────────────────────────────

it("juntar: na ordem da lista, um item no sumário para cada PDF, e “Vai ter” com a soma", async () => {
  await abrir("juntar", juntar, "Horta em vasos.pdf");
  expect(botao("Juntar num PDF só").disabled).toBe(true);
  const { abrirArrastados } = await import("../moldura/abrir.ts");
  act(() => void abrirArrastados([{ caminho: `${CASA}Contrato.pdf`, nome: "Contrato.pdf" }]));
  await espera();
  expect(texto()).toContain("Vai ter 8 páginas");
  expect(texto()).toContain("Horta em vasos e mais 1.pdf");
  oficina.avisos = [{ aviso: "sem-senha", fonte: 0 }, { aviso: "sem-senha", fonte: 1 }, { aviso: "sem-assinatura", fonte: 1 }];
  clicar(botao("Juntar num PDF só"));
  await ate(() => expect(procurar("button", "Abrir o PDF")).toBeTruthy());
  const [pedido] = oficina.pedidos;
  expect(pedido!.fontes.map((f) => [f.titulo, f.anexos, f.total])).toEqual([["Horta em vasos", true, 6], ["Contrato", true, 2]]);
  expect(pedido!.paginas.map((p) => `${p.fonte}.${p.numero}`)).toEqual(["0.1", "0.2", "0.3", "0.4", "0.5", "0.6", "1.1", "1.2"]);
  expect(texto()).toContain("8 páginas, em ");
  const conferir = document.querySelector("[aria-label='Vale conferir']")!.textContent!;
  expect(conferir.match(/O PDF novo abre sem senha/g)).toHaveLength(1);
  expect(conferir).toContain("O PDF novo não tem a assinatura digital");
  expect(nomes()).toEqual(["Horta em vasos e mais 1.pdf"]);
  expect(oficina.fechadas).toBe(1);
});

it("juntar: diz por causa de qual PDF não deu, e nada se salva", async () => {
  await abrir("juntar", juntar, "Horta em vasos.pdf", "Contrato.pdf", "Recibo.pdf");
  oficina.falha = { depoisDe: 1, motivo: "protegido" };
  clicar(botao("Juntar num PDF só"));
  await ate(() => expect(texto()).toContain("Foi por causa de Contrato. "));
  expect(nomes()).toEqual([]);
  expect(oficina.fechadas).toBe(1);
});

it("juntar: cancelar no meio volta às escolhas e não deixa arquivo", async () => {
  await abrir("juntar", juntar, "Horta em vasos.pdf", "Contrato.pdf", "Recibo.pdf");
  oficina.espera = 60;
  clicar(botao("Juntar num PDF só"));
  await espera(90);
  clicar(botao("Cancelar"));
  await espera(100);
  expect(botao("Juntar num PDF só").disabled).toBe(false);
  expect(nomes()).toEqual([]);
  expect(oficina.fechadas).toBe(1);
});

// ─── dividir ──────────────────────────────────────────────────────────────────────────────────────────────────────────

it("dividir: a tesoura pelo teclado, a lista do que sai, e os anexos só no primeiro", async () => {
  await abrir("dividir", dividir, "Horta em vasos.pdf");
  expect(texto()).toContain("Horta em vasos 1.pdf p. 1 a 3");
  // O Tab entra numa tesoura só, a do corte que existe.
  expect(document.querySelectorAll("[data-corte][tabindex='0']")).toHaveLength(1);
  botao("Cortar depois da página 3").focus();
  apertar("End");
  expect(nomeDoFoco()).toBe("Cortar depois da página 5");
  clicar(document.activeElement as HTMLElement);
  expect(botao("Cortar depois da página 5").getAttribute("aria-pressed")).toBe("true");
  expect(texto()).toContain("Horta em vasos 2.pdf p. 4 a 5");
  expect(texto()).toContain("Horta em vasos 3.pdf p. 6");
  oficina.avisos = [{ aviso: "sem-senha", fonte: 0 }, { aviso: "pagina-em-branco", fonte: 0, pagina: 1 }];
  clicar(botao("Dividir em 3 PDFs"));
  await ate(() => expect(nomes()).toHaveLength(3));
  expect(nomes()).toEqual(["Horta em vasos 1.pdf", "Horta em vasos 2.pdf", "Horta em vasos 3.pdf"]);
  expect(oficina.pedidos.map((p) => p.paginas.map((x) => x.numero))).toEqual([[1, 2, 3], [4, 5], [6]]);
  expect(oficina.pedidos.map((p) => p.fontes[0]!.anexos)).toEqual([true, false, false]);
  expect(oficina.pedidos.every((p) => p.fontes[0]!.titulo === undefined)).toBe(true);
  await ate(() => expect(document.querySelector("[aria-label='Vale conferir']")).toBeTruthy());
  const conferir = document.querySelector("[aria-label='Vale conferir']")!.textContent!;
  expect(conferir).toContain("Os PDFs novos abrem sem senha");
  // A página estragada é dita pelo número que ela tem no original.
  expect(conferir).toContain("As páginas já estavam estragadas e ficaram em branco");
  expect(conferir).toContain("p. 1, 4 e 6");
});

it("dividir: sem corte nenhum não há o que fazer; de tantas em tantas, sim", async () => {
  await abrir("dividir", dividir, "Horta em vasos.pdf");
  clicar(botao("Cortar depois da página 3"));
  expect(botao("Dividir").disabled).toBe(true);
  clicar([...document.querySelectorAll<HTMLElement>("label")].find((l) => l.textContent === "De tantas em tantas")!);
  expect(botao("Dividir em 3 PDFs").disabled).toBe(false);
  const campo = document.querySelector<HTMLInputElement>("[role=spinbutton]")!;
  campo.focus();
  apertar("ArrowDown");
  expect(botao("Dividir em 6 PDFs").disabled).toBe(false);
});

// ─── numerar ──────────────────────────────────────────────────────────────────────────────────────────────────────────

it("numerar: o que a prévia mostra é o que se pede", async () => {
  await abrir("numerar", numerar, "Horta em vasos.pdf");
  await ate(() => expect([...document.querySelectorAll("[aria-label='Páginas do PDF'] > * ")].map((x) => x.textContent)).toEqual(["", "2", "3", "4", "5", "6"]));
  clicar([...document.querySelectorAll<HTMLElement>("label")].find((l) => l.textContent === "2 de 6")!);
  clicar(document.querySelector<HTMLElement>("input[aria-label='Em cima, no meio']")!);
  const comecar = achar("group", "Começar na página");
  clicar([...comecar.querySelectorAll("button")].at(-1)!);
  await espera();
  expect([...document.querySelectorAll("[aria-label='Páginas do PDF'] > * ")].map((x) => x.textContent)).toEqual(["", "", "2 de 5", "3 de 5", "4 de 5", "5 de 5"]);
  clicar(botao("Numerar páginas"));
  await ate(() => expect(nomes()).toEqual(["Horta em vasos (numerado).pdf"]));
  const [{ numeros, paginas }] = oficina.pedidos as [Montagem];
  expect(paginas).toHaveLength(6);
  expect(numeros!.map((n) => [n.pagina, n.texto])).toEqual([[3, "2 de 5"], [4, "3 de 5"], [5, "4 de 5"], [6, "5 de 5"]]);
  // Em cima, na folha de 800 pontos de altura.
  expect(numeros![0]!.y).toBeGreaterThan(740);
});
