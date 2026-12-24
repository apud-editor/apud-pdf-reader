// Grifar e comentar como a pessoa faz: selecionar, escolher na barrinha, escrever no cartão, e o teclado.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Anotacao, Grifo } from "../../contratos/anotacoes.ts";
import type { AbaDePdf } from "../../moldura/abas.ts";
import { Avisos } from "../../pecas/Aviso.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco } from "../../pecas/para-testes.tsx";
import { comandosDe } from "../../leitura/comandos.ts";
import { Folhas } from "../../leitura/Folhas.tsx";
import { mesaDoTexto } from "../../leitura/so-texto/mesa-do-texto.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { focoDe } from "../foco.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";
import { Anotar } from "./Anotar.tsx";
import { Grifar } from "./Grifar.tsx";
import { grifo, leituraDeMentira } from "./para-testes.ts";
import { sessaoDe } from "./sessao.ts";

let l: ReturnType<typeof leituraDeMentira>;
const colado = vi.fn(async (_: string) => {});
const assenta = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const lista = () => l.anotacoes.lista() as Grifo[];
const resumo = () => lista().map((a) => [a.tipo === "grifo" ? a.cor : a.tipo, a.trecho, a.comentario]);
const folhas = () => document.querySelector<HTMLElement>("[data-foco]")!;
const barrinha = () => document.querySelector<HTMLElement>("[role=toolbar][aria-label='Trecho selecionado']");
const cartao = () => document.querySelector<HTMLElement>("[role=dialog][aria-label='Anotação'], [role=dialog][aria-label='Nota']");
const campo = () => cartao()!.querySelector("textarea")!;
const botao = (onde: HTMLElement, nome: string) => [...onde.querySelectorAll("button")].find((b) => (b.ariaLabel ?? b.getAttribute("aria-label") ?? b.textContent) === nome)!;
const escrever = (texto: string) =>
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(campo(), texto);
    campo().dispatchEvent(new Event("input", { bubbles: true }));
  });
async function selecionar(de: number, ate: number, pagina = 1, ateAPagina = pagina) {
  act(() => {
    selecaoDe(l.pdf).selecionar({ pagina, letra: de }, { pagina: ateAPagina, letra: ate });
    document.dispatchEvent(new Event("selectionchange"));
  });
  await assenta();
}
async function abre(...anotacoes: Anotacao[]) {
  l = leituraDeMentira(new LojaNaMemoria(anotacoes));
  mostrar(
    <main>
      <Grifar leitura={l} />
      <Folhas leitura={l} />
      <Anotar aba={{ id: "1", caminho: l.caminho, nome: l.nome } as AbaDePdf} leitura={l} comFolhas abrirDeNovo={() => {}} />
      <Avisos />
    </main>,
  );
  await assenta(200);
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: colado } }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  colado.mockClear();
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("o trecho selecionado mostra a barrinha, e uma cor o grifa com as palavras inteiras", async () => {
  await abre();
  expect(barrinha()).toBeNull();
  await selecionar(3, 12);
  expect([...barrinha()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
    "Amarelo", "Laranja", "Rosa", "Lilás", "Azul", "Verde", "Sublinhar", "Comentar", "Copiar",
  ]);
  clicar(botao(barrinha()!, "Verde"));
  await assenta();
  expect(resumo()).toEqual([["verde", "horta começa", ""]]);
  expect(barrinha()).toBeNull();
});

it("copiar, pela barrinha", async () => {
  await abre();
  await selecionar(0, 7);
  clicar(botao(barrinha()!, "Copiar"));
  await assenta();
  expect(colado).toHaveBeenCalledWith("A horta");
  expect(document.body.textContent).toContain("Trecho copiado");
});

it("comentar abre o cartão já para escrever; Enter confirma e Shift+Enter não", async () => {
  await abre();
  await selecionar(0, 7);
  clicar(botao(barrinha()!, "Comentar"));
  await assenta();
  expect(nomeDoFoco()).toBe("Comentário");
  escrever("Olhar no sábado");
  apertar("Shift+Enter");
  expect(cartao()).not.toBeNull();
  apertar("Enter");
  expect(cartao()).toBeNull();
  expect(document.activeElement).toBe(folhas());
  expect(resumo()).toEqual([[null, "A horta", "Olhar no sábado"]]);
});

it("clicar num grifo abre o cartão dele: trocar a cor, copiar, apagar e desfazer", async () => {
  await abre(grifo("a", { comentario: "Oi" }));
  clicar(achar("button", "Grifo amarelo: A horta. Comentário: Oi"));
  expect(campo().value).toBe("Oi");
  expect(botao(cartao()!, "Amarelo").getAttribute("aria-pressed")).toBe("true");
  clicar(botao(cartao()!, "Azul"));
  expect(resumo()).toEqual([["azul", "A horta", "Oi"]]);
  clicar(botao(cartao()!, "Copiar o trecho"));
  await assenta();
  expect(colado).toHaveBeenCalledWith("A horta");
  clicar(botao(cartao()!, "Apagar"));
  expect([lista(), cartao()]).toEqual([[], null]);
  clicar(achar("button", "Desfazer"));
  expect(resumo()).toEqual([["azul", "A horta", "Oi"]]);
});

it("o cartão de uma anotação de outro programa só lê, copia e apaga", async () => {
  await abre(grifo("a", { deFora: true, comentario: "De fora" }));
  clicar(document.querySelector<HTMLElement>("[data-folha='1'] button[aria-label^='Grifo']")!);
  expect(cartao()!.querySelector("textarea")).toBeNull();
  expect(cartao()!.textContent).toContain("De fora");
  expect([...cartao()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Copiar o trecho", "Apagar"]);
});

it("Grifar: liga e desliga sem trecho; com trecho, grifa com a cor de agora", async () => {
  await abre();
  const ligado = () => achar("button", "Grifar").getAttribute("aria-pressed");
  clicar(achar("button", "Grifar"));
  await assenta();
  expect([ligado(), folhas().dataset.grifando]).toEqual(["true", ""]);
  // Ligado, soltar o mouse sobre o texto grifa, sem barrinha.
  const folha = document.querySelector("[data-folha='1']")!;
  fazer(() => void folha.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
  await selecionar(0, 7);
  expect(barrinha()).toBeNull();
  fazer(() => void window.dispatchEvent(new MouseEvent("mouseup")));
  await assenta();
  expect(resumo()).toEqual([["amarelo", "A horta", ""]]);
  fazer(() => folhas().focus());
  apertar("Escape");
  expect([ligado(), folhas().dataset.grifando]).toEqual(["false", undefined]);
  await selecionar(0, 7, 2);
  clicar(achar("button", "Grifar"));
  await assenta();
  expect([ligado(), resumo().length]).toEqual(["false", 2]);
});

it("a cor escolhida na barra fica guardada para a próxima vez", async () => {
  await abre();
  clicar(achar("button", "Cor do grifo"));
  clicar(achar("button", "Lilás"));
  await assenta();
  expect(sessaoDe(l).ler().grifando).toBe(true);
  expect(localStorage.getItem("leitor:grifo")).toContain("lilas");
  await selecionar(0, 7);
  clicar(achar("button", "Grifar"));
  await assenta();
  expect(resumo()).toEqual([["lilas", "A horta", ""]]);
});

it("Esc fecha uma coisa de cada vez: o cartão, a seleção, o Grifar", async () => {
  await abre(grifo("a"));
  fazer(() => sessaoDe(l).mudar((s) => ({ ...s, grifando: true })));
  await selecionar(0, 7, 2);
  fazer(() => folhas().focus());
  apertar("Escape");
  document.dispatchEvent(new Event("selectionchange"));
  await assenta();
  expect([selecaoDe(l.pdf).atual(), sessaoDe(l).ler().grifando]).toEqual([null, true]);
  apertar("Escape");
  expect(sessaoDe(l).ler().grifando).toBe(false);
  clicar(achar("button", "Grifo amarelo: A horta"));
  apertar("Escape");
  expect(cartao()).toBeNull();
});

it("só com o teclado: Enter leva à barrinha, as setas andam nela, Enter grifa e o foco volta às folhas", async () => {
  await abre();
  fazer(() => folhas().focus());
  await selecionar(0, 7);
  apertar("Enter");
  expect(nomeDoFoco()).toBe("Amarelo");
  apertar("ArrowRight");
  expect(nomeDoFoco()).toBe("Laranja");
  clicar(document.activeElement as HTMLElement);
  await assenta();
  expect(resumo()).toEqual([["laranja", "A horta", ""]]);
  expect(document.activeElement).toBe(folhas());
});

it("Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z; dentro do comentário, quem desfaz é o campo", async () => {
  await abre(grifo("a"));
  fazer(() => l.anotacoes.apagar("a"));
  fazer(() => folhas().focus());
  apertar("Ctrl+z");
  expect(lista()).toHaveLength(1);
  apertar("Ctrl+y");
  expect(lista()).toHaveLength(0);
  apertar("Ctrl+z");
  apertar("Ctrl+Shift+Z");
  expect(lista()).toHaveLength(0);
  apertar("Ctrl+z");
  clicar(achar("button", "Grifo amarelo: A horta"));
  expect(apertar("Ctrl+z").defaultPrevented).toBe(false);
  expect(lista()).toHaveLength(1);
});

it("desfazer com o cartão aberto numa anotação que some fecha o cartão", async () => {
  await abre();
  fazer(() => l.anotacoes.criar(grifo("a")));
  clicar(achar("button", "Grifo amarelo: A horta"));
  fazer(() => l.anotacoes.desfazer());
  expect([cartao(), focoDe(l).ler().escrevendo]).toEqual([null, null]);
});

it("o trecho comentado sem cor fica limpo: a marca cinza só aparece com o mouse em cima", async () => {
  await abre(grifo("a", { cor: null, comentario: "Oi" }));
  const folha = document.querySelector("[data-folha='1']")!;
  const tinta = () => folha.querySelectorAll("[class*=cinza]").length;
  const olhar = (olhada: string | null) => fazer(() => focoDe(l).mudar((f) => ({ ...f, olhada })));
  expect([tinta(), folha.querySelectorAll("[class*=pontinho]").length]).toEqual([0, 1]);
  olhar("a");
  expect(tinta()).toBe(1);
  olhar(null);
  expect(tinta()).toBe(0);
});

it("no “Só o texto”, Grifar volta à página já ligado", async () => {
  await abre();
  const { aberto } = mesaDoTexto(l.pdf);
  fazer(() => {
    sessaoDe(l).mudar((s) => ({ ...s, grifando: true }));
    aberto.mudar(() => true);
  });
  const grifar = achar("button", "Grifar");
  expect(grifar.getAttribute("aria-pressed")).toBe("false");
  const volta = vi.spyOn(comandosDe(l), "voltarAPagina").mockImplementation(async () => aberto.mudar(() => false));
  clicar(grifar);
  await assenta();
  expect(volta).toHaveBeenCalledOnce();
  expect(grifar.getAttribute("aria-pressed")).toBe("true");
});
