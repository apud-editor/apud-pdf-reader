// Assinar como a pessoa faz, com a oficina de mentira: o que se pede a ela, e o que a tela diz. O que entra no PDF se prova
// em src-tauri/caixas/oficina; desenhar, digitar e usar uma foto, em assinar.chrome.test.ts.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ErroDaPagina, type MotorDeTela } from "../../contratos/pdf.ts";
import { guardarParada } from "../../leitura/onde-parou.ts";
import { abrirPdf, esvaziarAbas } from "../../moldura/abas.ts";
import { abrirArrastados } from "../../moldura/abrir.ts";
import { Avisos } from "../../pecas/Aviso.tsx";
import { achar, apertar, clicar, desligado, fazer, mostrar, nomeDoFoco, procurar } from "../../pecas/para-testes.tsx";
import type { AvisoDaMontagem, Montagem } from "../../ponte/montar.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { assinar } from "./assinar.tsx";
import { CM } from "./conta.ts";
import { trocar } from "./guardadas.ts";
import type { Imagem } from "./imagem.ts";
import { comecoDe } from "./Mesa.tsx";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
const oficina = vi.hoisted(() => ({ pedidos: [] as Montagem[], avisos: [] as AvisoDaMontagem[] }));
vi.mock("../../ponte/montar.ts", async (original) => ({
  ...(await original<object>()),
  abrirMontador: () => ({
    montar: async (montagem: Montagem) => (oficina.pedidos.push(montagem), { pdf: bytes(String(montagem.paginas.length)), avisos: oficina.avisos }),
    fechar: () => {},
  }),
}));

const CONTRATO = "C:\\Casa\\Contrato.pdf";
const [ASSINATURA, RUBRICA]: Imagem[] = [1, 2].map((n) => ({ cor: [n, 0, 0], largura: 300, altura: 100, alfa: new Uint8Array(30_000).fill(n) }));
/** A folha de mentira tem 600 × 800 pontos, e aparece com 640 pixels. */
const ESCALA = 640 / 600;
let apoio: ApoioDeMentira;

beforeEach(() => {
  apoio = apoioDeMentira({ [CONTRATO]: "3" });
  Object.assign(oficina, { pedidos: [], avisos: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  trocar("assinatura", ASSINATURA!, false);
  trocar("rubrica", RUBRICA!, false);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas(), localStorage.clear()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const ate = (confere: () => void) => act(() => vi.waitFor(confere));
const texto = () => document.querySelector("main")!.textContent!;
const botao = (nome: string) => achar("button", nome) as HTMLButtonElement;
const caixa = () => document.querySelector<HTMLInputElement>("main input[type=checkbox], aside input[type=checkbox]") ?? document.querySelector<HTMLInputElement>("input[type=checkbox]")!;
const postas = () => [...document.querySelectorAll<HTMLElement>("[data-posta]")];
const miniaturas = () => [...document.querySelectorAll("nav [data-pagina]")].map((m) => m.getAttribute("aria-label"));
/** O lugar dela, em pixels. */
const lugar = (i = 0) => (({ left, top, width }) => [left, top, width].map((v) => Math.round(parseFloat(v))))(postas()[i]!.style);
const abrirPagina = async (n: number) => (clicar(document.querySelector<HTMLElement>(`nav [data-pagina="${n}"]`)!), await espera());
const por = async (qual: "assinatura" | "rubrica") => (clicar(botao(`Pôr a ${qual} na página`)), await espera());

async function entrar(motor: MotorDeTela = motorDeMentira, caminho = CONTRATO) {
  const f = ferramenta(FICHAS.assinar, assinar, { ...apoio, motor });
  mostrar(
    <>
      <f.Componente arquivo={caminho} />
      <Avisos />
    </>,
  );
  await espera(40);
}
async function assinarEEsperar() {
  clicar(botao("Assinar o PDF"));
  await ate(() => expect(procurar("button", "Mostrar na pasta")).toBeTruthy());
  return oficina.pedidos.at(-1)!;
}

it("a primeira vez: dois lugares vazios, e nada mais para clicar", async () => {
  trocar("assinatura", null as never, false);
  trocar("rubrica", null as never, false);
  await entrar();
  expect([botao("Assinatura…"), botao("Rubrica…")].map(desligado)).toEqual([false, false]);
  expect([caixa().disabled, botao("Assinar o PDF").disabled]).toEqual([true, true]);
  expect(["Apagar", "Nova assinatura…", "Nova rubrica…"].map((n) => procurar("button", n))).toEqual([undefined, undefined, undefined]);
  expect(document.querySelector<HTMLInputElement>("[type=radio]:checked")!.labels![0]!.textContent).toBe("Na página");
  clicar(botao("Rubrica…"));
  expect(document.querySelector("[role=dialog]")!.textContent).toContain("Nova rubrica");
  expect(botao("Pôr na página").disabled).toBe(true);
});

it("cada clique põe mais uma na página aberta, já escolhida, sem cobrir a de antes", async () => {
  await entrar();
  expect(miniaturas()).toEqual(["Página 1", "Página 2", "Página 3, aberta"]);
  await por("assinatura");
  expect(nomeDoFoco()).toMatch(/^Sua assinatura/);
  expect([postas().length, lugar()[2]]).toEqual([1, Math.round(6 * CM * ESCALA)]);
  await por("rubrica");
  expect([postas().length, lugar(1)[2]]).toEqual([2, Math.round(2 * CM * ESCALA)]);
  expect(lugar(1)[1]).toBeGreaterThan(lugar(0)[1]!);
  expect(miniaturas()[2]).toBe("Página 3, aberta, com assinatura e com rubrica");
  // A barrinha é só da escolhida; clicar fora solta.
  expect(document.querySelectorAll("[data-barrinha]")).toHaveLength(1);
  fazer(() => void document.querySelector("main")!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  expect([document.querySelectorAll("[data-barrinha]").length, postas().length]).toEqual([0, 2]);
});

it("pelo teclado: as setas levam, Shift muda o tamanho, Ctrl anda de 1 em 1, Delete tira, Esc solta, Ctrl+Z desfaz", async () => {
  await entrar();
  await por("assinatura");
  const [x, y, largura] = lugar() as [number, number, number];
  const foi = (...teclas: string[]) => (teclas.forEach(apertar), lugar());
  expect(foi("ArrowRight", "ArrowDown", "ArrowDown")).toEqual([x + 10, y + 20, largura]);
  expect(foi("Ctrl+ArrowRight", "Ctrl+ArrowUp")).toEqual([x + 11, y + 19, largura]);
  expect(foi("Shift+ArrowRight")).toEqual([x + 11, y + 19, largura + 10]);
  expect(foi("Shift+ArrowLeft", "Shift+ArrowUp")[2]).toBeLessThan(largura);
  // Nunca sai da folha.
  expect(foi(...Array<string>(20).fill("ArrowLeft"))[0]).toBe(0);
  apertar("Escape");
  expect([document.querySelectorAll("[data-barrinha]").length, nomeDoFoco()]).toEqual([0, expect.stringMatching(/^Sua assinatura/)]);
  apertar("Delete");
  expect([postas().length, nomeDoFoco(), botao("Assinar o PDF").disabled]).toEqual([0, "Página 3, aberta", true]);
  apertar("Ctrl+z");
  expect(postas()).toHaveLength(1);
  apertar("Ctrl+z");
  expect(lugar()).toEqual([x, y, largura]);
  apertar("Ctrl+z");
  expect(postas()).toHaveLength(0);
  apertar("Ctrl+y");
  expect(lugar()).toEqual([x, y, largura]);
  apertar("Ctrl+Shift+Z");
  expect(lugar()[0]).toBe(0);
  apertar("Ctrl+y");
  expect(postas()).toHaveLength(0);
});

it("a barrinha: menor, maior e tirar", async () => {
  await entrar();
  await por("assinatura");
  const largura = lugar()[2]!;
  clicar(botao("Aumentar"));
  expect(lugar()[2]).toBeGreaterThan(largura);
  clicar(botao("Diminuir"));
  expect(lugar()[2]).toBe(largura);
  for (let i = 0; i < 20; i++) clicar(botao("Diminuir"));
  expect([lugar()[2], desligado(botao("Diminuir"))]).toEqual([Math.round(CM * ESCALA), true]);
  clicar(botao("Tirar"));
  expect(postas()).toHaveLength(0);
});

it("rubricar as outras páginas: em todas sem assinatura; levar uma leva todas, e tirar tira só a dela", async () => {
  await entrar();
  await por("assinatura");
  expect(caixa().checked).toBe(false);
  clicar(caixa());
  expect(miniaturas()).toEqual(["Página 1, com rubrica", "Página 2, com rubrica", "Página 3, aberta, com assinatura"]);
  await abrirPagina(1);
  // Embaixo, à direita, a 1 cm das beiradas.
  expect(lugar()).toEqual([600 - 3 * CM, 800 - CM - (2 * CM) / 3, 2 * CM].map((v) => Math.round(v * ESCALA)));
  fazer(() => postas()[0]!.querySelector("button")!.focus());
  apertar("ArrowLeft");
  const levada = lugar();
  await abrirPagina(2);
  expect(lugar()).toEqual(levada);
  fazer(() => postas()[0]!.querySelector("button")!.focus());
  apertar("Delete");
  expect(miniaturas()).toEqual(["Página 1, com rubrica", "Página 2, aberta", "Página 3, com assinatura"]);

  const { imagens, desenhos, paginas } = await assinarEEsperar();
  expect(paginas.map((p) => p.numero)).toEqual([1, 2, 3]);
  // Uma imagem para cada uma das duas, por mais páginas em que apareça.
  expect(imagens!.map(({ cor, largura, altura, alfa }) => [cor[0], largura, altura, atob(alfa).length])).toEqual([[2, 300, 100, 30_000], [1, 300, 100, 30_000]]);
  expect(desenhos!.map((d) => [d.pagina, d.imagem])).toEqual([[1, 0], [3, 1]]);
});

it("num PDF de uma página não há outras para rubricar", async () => {
  apoio.disco.set(CONTRATO, "1");
  await entrar();
  expect(caixa().disabled).toBe(true);
  await por("rubrica");
  expect(botao("Assinar o PDF").disabled).toBe(false);
});

it("o pronto: diz que é uma imagem, avisa da assinatura digital que o PDF tinha, e o original não muda", async () => {
  oficina.avisos = [{ aviso: "sem-assinatura", fonte: 0 }];
  await entrar();
  await por("assinatura");
  expect(texto()).toContain("Contrato (assinado).pdf");
  await assinarEEsperar();
  expect([...document.querySelectorAll("[aria-label='Vale conferir'] :is(li, p)")].map((x) => x.textContent)).toEqual([
    "Esta assinatura é uma imagem, não uma assinatura digital. Se pedirem a digital, assine pelo gov.br.",
    "Assinar pelo gov.br…",
    expect.stringContaining("O PDF novo não tem a assinatura digital"),
  ]);
  expect([[...apoio.salvador.arquivos.keys()], apoio.disco.get(CONTRATO)]).toEqual([["Contrato (assinado).pdf"], "3"]);
});

it("o pronto mostra a página assinada, e não a primeira", async () => {
  const desenhadas: number[] = [];
  const motor: MotorDeTela = {
    abrir: async (...args) => {
      const aberto = await motorDeMentira.abrir(...args);
      return { ...aberto, desenhar: (n: number, ...resto) => (desenhadas.push(n), aberto.desenhar(n, ...resto)) };
    },
  };
  await entrar(motor);
  await abrirPagina(2);
  await por("assinatura");
  clicar(caixa());
  desenhadas.length = 0;
  await assinarEEsperar();
  expect(desenhadas).toEqual([2]);
});

it("uma foto solta com a janela aberta é a da assinatura, e não outro arquivo para a ferramenta", async () => {
  await entrar();
  clicar(botao("Nova assinatura…"));
  act(() => void abrirArrastados([{ caminho: "C:\\Fotos\\assinatura.jpg", nome: "assinatura.jpg" }]));
  await espera();
  expect(document.querySelector<HTMLInputElement>("[role=dialog] input[type=radio]:checked")!.closest("label")!.textContent).toBe("Usar uma foto");
  clicar(botao("Cancelar"));
  expect(texto()).toContain("Contrato (assinado).pdf");
});

it("de novo, não passa por cima da cópia de antes", async () => {
  apoio.salvador.arquivos.set("Contrato (assinado).pdf", new Blob());
  await entrar();
  await por("assinatura");
  await assinarEEsperar();
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Contrato (assinado).pdf", "Contrato (assinado) (2).pdf"]);
});

it("numa página estragada não dá para assinar, e a cópia não sai sem a assinatura que a pessoa pediu", async () => {
  const estragada = (n: number) => n === 3;
  const motor: MotorDeTela = {
    abrir: async (...args) => {
      const aberto = await motorDeMentira.abrir(...args);
      return { ...aberto, pagina: async (n: number) => (estragada(n) ? Promise.reject(new ErroDaPagina(n)) : aberto.pagina(n)) };
    },
  };
  await entrar(motor);
  await por("assinatura");
  expect([postas().length, botao("Assinar o PDF").disabled]).toEqual([0, true]);
  clicar(caixa());
  const { desenhos } = await assinarEEsperar();
  expect(desenhos!.map((d) => d.pagina)).toEqual([1, 2]);
});

it("apagar tira a guardada, e não a que já está na página", async () => {
  await entrar();
  await por("assinatura");
  clicar(botao("Apagar"));
  expect([postas().length, !!procurar("button", "Assinatura…"), procurar("button", "Nova rubrica…") !== undefined]).toEqual([1, true, true]);
  clicar(botao("Desfazer"));
  expect(botao("Pôr a assinatura na página")).toBeTruthy();
});

it("começa na página que a pessoa lia, se o PDF está aberto; senão, na última", () => {
  const parada = { caminho: CONTRATO, nome: "Contrato.pdf", paginas: 9, pagina: 4, lugar: { pagina: 4, x: 0, y: 0 }, zoom: 1, ajuste: "largura" as const, quando: "2027-01-04T10:00:00Z" };
  guardarParada(parada);
  expect(comecoDe(CONTRATO, 9)).toBe(9);
  abrirPdf(CONTRATO, "Contrato.pdf");
  expect([comecoDe(CONTRATO.toUpperCase(), 9), comecoDe(CONTRATO, 3)]).toEqual([4, 3]);
});
