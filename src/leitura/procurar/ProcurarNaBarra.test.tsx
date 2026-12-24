// A janelinha de procurar, como a pessoa a usa: teclado, números, o que o leitor de tela ouve e o caminho de volta.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LojaNaMemoria } from "../../anotacoes/loja-na-memoria.ts";
import type { PdfAberto, Trecho } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { abas, abrirPdf, esvaziarAbas, fecharAba } from "../../moldura/abas.ts";
import { QuadroDaLeitura } from "../../moldura/QuadroDaLeitura.tsx";
import { achar, apertar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { comandosDe } from "../comandos.ts";
import { reconhecimentoDe } from "../escaneado/reconhecimento.ts";
import { comTextoLido, textoLidoDe } from "../escaneado/texto-lido.ts";
import { Folhas } from "../Folhas.tsx";
import { voltaDe } from "../saltar.ts";
import { selecaoDe } from "../texto/selecao.ts";
import { buscaDe } from "./busca.ts";

const PAGINAS = ["A horta pede água.", "Sem nada aqui.", "Água da chuva e água da rega.", "Fim."];

function leituraDe(paginas: string[]) {
  const linha = (texto: string): Trecho => ({ texto, quadro: { x1: 50, y1: 600, x2: 400, y2: 612 }, fimDaLinha: true });
  const pdf = {
    paginas: paginas.length,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async (n: number) => (paginas[n - 1] ? [linha(paginas[n - 1]!)] : []),
    fechar: async () => {},
  } as unknown as PdfAberto;
  return { caminho: "C:\\um.pdf", nome: "um.pdf", pdf, anotacoes: new LojaNaMemoria(), escaneado: false };
}

const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 120)));
const campo = () => document.querySelector<HTMLInputElement>("[role=dialog] input");
const numeros = () => document.querySelector("[role=dialog] [aria-hidden=true]:not(svg)")?.textContent;
const anunciado = () => document.querySelector("[role=dialog] [role=status]")?.textContent;
const marcados = () => document.querySelectorAll("[data-folha] i").length;
const pagina = (l: Leitura) => comandosDe(l).vista().pagina;

async function escreve(texto: string) {
  const c = campo()!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(c, texto);
    c.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await assenta();
}
async function tecla(atalho: string) {
  const e = apertar(atalho);
  await assenta();
  return e;
}

async function abre(paginas = PAGINAS) {
  const leitura = leituraDe(paginas);
  mostrar(
    <QuadroDaLeitura leitura={leitura}>
      <Folhas leitura={leitura} />
    </QuadroDaLeitura>,
  );
  await assenta();
  return leitura;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  esvaziarAbas();
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("Ctrl+F abre, conta, marca na folha, anda com Enter e F3 e fecha com Esc", async () => {
  await abre();
  const folhas = document.querySelector<HTMLElement>("[data-foco]")!;
  act(() => folhas.focus());
  await tecla("Ctrl+F");
  expect(document.activeElement).toBe(campo());

  await escreve("a");
  expect(numeros()).toBe("");
  await escreve("agua");
  expect(numeros()).toBe("1 de 3");
  expect(anunciado()).toBe("1 de 3");
  expect(marcados()).toBeGreaterThan(0);
  expect(document.querySelectorAll("[data-atual]")).toHaveLength(1);

  await tecla("Enter");
  expect(numeros()).toBe("2 de 3");
  expect(anunciado()).toBe("2 de 3");
  await tecla("F3");
  expect(numeros()).toBe("3 de 3");
  await tecla("Enter");
  expect(numeros()).toBe("1 de 3");
  await tecla("Shift+Enter");
  expect(numeros()).toBe("3 de 3");
  await tecla("Shift+F3");
  expect(numeros()).toBe("2 de 3");

  await escreve("jacaré");
  expect(numeros()).toBe("Nada");
  await tecla("Escape");
  expect(campo()).toBeNull();
  expect(marcados()).toBe(0);
  expect(document.activeElement).toBe(folhas);
});

it("a volta leva à página de onde a busca saiu, por mais achados que se ande", async () => {
  const leitura = await abre(["Nada.", "Nada.", "Um vaso.", "Outro vaso e mais um vaso.", "Fim."]);
  await tecla("Ctrl+F");
  await escreve("vaso");
  expect(pagina(leitura)).toBe(3);
  expect(voltaDe(leitura).ler()?.pagina).toBe(1);
  await tecla("Enter");
  await tecla("Enter");
  expect(pagina(leitura)).toBe(4);
  expect(voltaDe(leitura).ler()?.pagina).toBe(1);
});

it("com um trecho curto selecionado, o campo já vem com ele, e a tela fica onde está", async () => {
  const leitura = await abre();
  const selecao = selecaoDe(leitura.pdf);
  vi.spyOn(selecao, "atual").mockReturnValue({ de: { pagina: 1, letra: 13 }, ate: { pagina: 1, letra: 17 } });
  vi.spyOn(selecao, "copiar").mockResolvedValue("água");
  await tecla("Ctrl+F");
  expect(campo()!.value).toBe("água");
  expect(numeros()).toBe("1 de 3");
  expect(voltaDe(leitura).ler()).toBeNull();
  await tecla("Enter");
  expect(numeros()).toBe("2 de 3");
});

it("reaberta, lembra a palavra e só vai até o achado quando a pessoa pede", async () => {
  const leitura = await abre(["Nada.", "Nada.", "Um vaso e outro vaso."]);
  await tecla("Ctrl+F");
  await escreve("vaso");
  await tecla("Escape");
  act(() => comandosDe(leitura).irPara({ pagina: 1 }));
  clicar(achar("button", "Procurar no PDF"));
  await assenta();
  expect(campo()!.value).toBe("vaso");
  expect(numeros()).toBe("1 de 2");
  expect(pagina(leitura)).toBe(1);
  await tecla("Enter");
  expect(numeros()).toBe("1 de 2");
  expect(pagina(leitura)).toBe(3);
});

it("fechar a aba para a busca e esquece o texto", async () => {
  act(() => abrirPdf("C:\\um.pdf", "um.pdf"));
  const leitura = await abre();
  await tecla("Ctrl+F");
  await escreve("agua");
  expect(buscaDe(leitura.pdf).letrasGuardadas).toBeGreaterThan(0);
  act(() => fecharAba(abas().pdfs[0]!.id));
  expect(buscaDe(leitura.pdf).letrasGuardadas).toBe(0);
  expect(buscaDe(leitura.pdf).estado().total).toBe(0);
  expect(procurar("button", "Procurar no PDF")).toBeTruthy();
});

it("num PDF escaneado, a janelinha oferece reconhecer o texto, e o foco volta para o que se procura", async () => {
  const leitura = { ...leituraDe(["", ""]), escaneado: true };
  comTextoLido(leitura.pdf);
  const r = reconhecimentoDe(leitura)!;
  // Quem lê se prova em ../escaneado: aqui, só o que a janelinha mostra.
  const comecar = vi.spyOn(r, "comecar").mockImplementation(async () => r.fase.mudar(() => "lendo"));
  mostrar(
    <QuadroDaLeitura leitura={leitura}>
      <Folhas leitura={leitura} />
    </QuadroDaLeitura>,
  );
  await assenta();
  await tecla("Ctrl+F");
  await escreve("tomate");
  const janela = () => document.querySelector("[role=dialog]")!;
  expect(janela().textContent).toContain("As páginas são imagens");
  await act(async () => clicar(achar("button", "Reconhecer o texto")));
  expect(comecar).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(campo());
  expect(janela().textContent).toContain("Reconhecendo o texto…");
  expect(procurar("button", "Reconhecer o texto")).toBeUndefined();
  // A primeira página ficou pronta.
  act(() => textoLidoDe(leitura.pdf)!.por(1, [{ x: 50, y: 600, angulo: 0, tamanho: 12, palavras: [["Tomate", 0, 40]] }]));
  await assenta();
  expect(numeros()).toBe("1 de 1");
  expect(marcados()).toBe(1);
});
