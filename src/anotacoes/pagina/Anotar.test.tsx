// Grifar e comentar como a pessoa faz: selecionar, escolher na barrinha, escrever no cartão, e o teclado.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Anotacao, Grifo, Nota, TextoNaPagina } from "../../contratos/anotacoes.ts";
import type { AbaDePdf } from "../../moldura/abas.ts";
import { Avisos, mudouDeLugar } from "../../pecas/Aviso.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco } from "../../pecas/para-testes.tsx";
import { comandosDe } from "../../leitura/comandos.ts";
import { Folhas } from "../../leitura/Folhas.tsx";
import { mesaDoTexto } from "../../leitura/so-texto/mesa-do-texto.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { focoDe } from "../foco.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";
import { Anotar } from "./Anotar.tsx";
import { BotaoDaFerramenta } from "./BotaoDaFerramenta.tsx";
import { fecharCartao } from "./gestos.ts";
import { Grifar } from "./Grifar.tsx";
import { grifo, leituraDeMentira } from "./para-testes.ts";
import { ligar, sessaoDe } from "./sessao.ts";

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
const escrever = (texto: string, onde = campo()) =>
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(onde, texto);
    onde.dispatchEvent(new Event("input", { bubbles: true }));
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
      <BotaoDaFerramenta leitura={l} ferramenta="escrever" nome="Escrever" icone="escrever" />
      <BotaoDaFerramenta leitura={l} ferramenta="area" nome="Selecionar área" icone="selecionar-area" />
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
  // O jsdom não rola.
  HTMLElement.prototype.scrollIntoView = () => {};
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
  // Indo para outro PDF, o "Desfazer" não vai junto.
  clicar(achar("button", "Grifo azul: A horta. Comentário: Oi"));
  clicar(botao(cartao()!, "Apagar"));
  fazer(() => void mudouDeLugar());
  expect(document.body.textContent).not.toContain("Anotação apagada");
});

it("o cartão de uma anotação de outro programa só lê, copia e apaga", async () => {
  await abre(grifo("a", { deFora: true, comentario: "De fora" }));
  clicar(document.querySelector<HTMLElement>("[data-folha='1'] button[aria-label^='Grifo']")!);
  expect(cartao()!.querySelector("textarea")).toBeNull();
  expect(cartao()!.textContent).toContain("De fora");
  expect([...cartao()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Copiar o trecho", "Apagar"]);
});

const resposta = (id: string, dia: number, texto: string, respondeA: string, autor = "Ana Prado"): Nota => ({
  tipo: "nota", id, autor, criadaEm: `2026-12-0${dia}T10:00:00Z`, mudadaEm: `2026-12-0${dia}T10:00:00Z`, deFora: true, pagina: 1, texto, respondeA,
});
const naFolha = (seletor: string) => [...document.querySelectorAll<HTMLElement>(`[data-folha='1'] ${seletor}`)];

it("na página, a resposta não ganha balão nem parada do Tab: quem a diz é o comentário, no nome, no balão e no cartão", async () => {
  await abre(grifo("a", { comentario: "Qual?" }), resposta("r2", 5, "A alface.", "a", ""), resposta("r1", 4, "A rúcula.", "a"));
  expect(naFolha("[data-nota]")).toHaveLength(0);
  expect(naFolha("button:not([tabindex='-1'])").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Grifo amarelo: A horta. Comentário: Qual? Resposta de Ana Prado: A rúcula. Resposta sem nome: A alface.",
  ]);
  const doBalao = naFolha("[aria-label='Ver o comentário'] + span");
  expect(doBalao.map((b) => b.textContent)).toEqual(["Qual?Ana PradoA rúcula.Sem nomeA alface."]);
  clicar(naFolha("button")[0]!);
  const ditas = cartao()!.querySelector<HTMLElement>("ul[aria-label='Respostas']")!;
  expect([...ditas.children].map((li) => [...li.children].map((x) => x.textContent))).toEqual([["Ana Prado", "A rúcula."], ["Sem nome", "A alface."]]);
  // Só para ler, e o teclado chega nela para rolar.
  expect([ditas.tabIndex, ditas.querySelectorAll("button, textarea").length]).toEqual([0, 0]);
  expect(campo().value).toBe("Qual?");
  clicar(botao(cartao()!, "Apagar"));
  expect(document.body.textContent).toContain("Comentário e 2 respostas apagados");
  expect(lista()).toEqual([]);
  clicar(achar("button", "Desfazer"));
  expect(lista()).toHaveLength(3);
});

it("o grifo que só tem resposta ganha o pontinho e o balão, como o comentado, e os perde com ela", async () => {
  await abre(grifo("a"), grifo("mudo", { quadros: [{ x1: 72, y1: 660, x2: 200, y2: 672 }] }), resposta("r", 4, "A rúcula.", "a"));
  const sinais = () => [naFolha("i[class*=pontinho]").length, naFolha("[aria-label='Ver o comentário']").length];
  expect(sinais()).toEqual([1, 1]);
  // Tirar a cor deixa o trecho, com a resposta.
  clicar(naFolha("button")[0]!);
  clicar(botao(cartao()!, "Amarelo"));
  expect(lista()[0]).toMatchObject({ id: "a", cor: null });
  // Com o cartão aberto, a alça do fim toma o lugar do pontinho.
  expect(sinais()).toEqual([0, 1]);
  fazer(() => fecharCartao(l));
  expect(sinais()).toEqual([1, 1]);
  fazer(() => l.anotacoes.desfazer());
  fazer(() => l.anotacoes.apagar("r"));
  expect(sinais()).toEqual([0, 0]);
});

it("no lado a lado, o balão mostra a conversa, e nada se abre", async () => {
  l = leituraDeMentira(new LojaNaMemoria([grifo("a", { comentario: "Qual?" }), resposta("r", 4, "A rúcula.", "a")]));
  mostrar(<Folhas leitura={l} aoLado />);
  await assenta(200);
  const notas = naFolha("[role=note]");
  expect(notas.map((n) => n.getAttribute("aria-label"))).toEqual(["Grifo amarelo: A horta. Comentário: Qual? Resposta de Ana Prado: A rúcula."]);
  fazer(() => notas[0]!.focus());
  expect(naFolha("[data-lido] span").map((b) => b.textContent)[0]).toBe("Qual?Ana PradoA rúcula.");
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
  expect(sessaoDe(l).ler().ferramenta).toBe("grifar");
  expect(localStorage.getItem("leitor:grifo")).toContain("lilas");
  await selecionar(0, 7);
  clicar(achar("button", "Grifar"));
  await assenta();
  expect(resumo()).toEqual([["lilas", "A horta", ""]]);
});

it("Esc fecha uma coisa de cada vez: o cartão, a seleção, o Grifar", async () => {
  await abre(grifo("a"));
  fazer(() => ligar(l, "grifar"));
  await selecionar(0, 7, 2);
  fazer(() => folhas().focus());
  apertar("Escape");
  document.dispatchEvent(new Event("selectionchange"));
  await assenta();
  expect([selecaoDe(l.pdf).atual(), sessaoDe(l).ler().ferramenta]).toEqual([null, "grifar"]);
  apertar("Escape");
  expect(sessaoDe(l).ler().ferramenta).toBe(null);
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
    ligar(l, "grifar");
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

const ligadas = () => ["Grifar", "Escrever", "Selecionar área"].filter((n) => achar("button", n).getAttribute("aria-pressed") === "true");
const areaNova = () => document.querySelector<HTMLElement>("[data-area-nova]");
const daArea = () => document.querySelector<HTMLElement>("[role=toolbar][aria-label='Área selecionada']");
const caixa = () => document.querySelector<HTMLTextAreaElement>("[data-escrita] textarea");
const texto = (mais: Partial<TextoNaPagina> = {}): TextoNaPagina => ({
  tipo: "texto", id: "t", autor: "", criadaEm: "2026-12-24T10:00:00Z", mudadaEm: "2026-12-24T10:00:00Z", deFora: false,
  pagina: 1, quadro: { x1: 100, y1: 500, x2: 220, y2: 524 }, texto: "Comprar terra", ...mais,
});

it("ligar um botão da barra desliga o outro", async () => {
  await abre();
  for (const nome of ["Grifar", "Escrever", "Selecionar área", "Grifar"]) {
    // Com o mouse: pelo teclado, a caixa e a área já nasceriam.
    fazer(() => void achar("button", nome).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    await assenta();
    expect(ligadas()).toEqual([nome]);
  }
});

it("Selecionar área pelo teclado: Enter leva às cores, a cor a guarda e o foco volta às folhas", async () => {
  await abre();
  clicar(achar("button", "Selecionar área"));
  await assenta();
  expect(document.activeElement).toBe(areaNova());
  expect([...daArea()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
    "Amarelo", "Laranja", "Rosa", "Lilás", "Azul", "Verde", "Comentar", "Copiar como imagem", "Cancelar",
  ]);
  apertar("Enter");
  expect(nomeDoFoco()).toBe("Amarelo");
  clicar(document.activeElement as HTMLElement);
  await assenta();
  expect(l.anotacoes.lista()).toEqual([expect.objectContaining({ tipo: "area", pagina: 1, cor: "amarelo", comentario: "" })]);
  expect([areaNova(), ligadas()]).toEqual([null, []]);
  expect(document.activeElement).toBe(folhas());
});

it("comentar a área abre o cartão, e sem comentário não fica nada", async () => {
  await abre();
  clicar(achar("button", "Selecionar área"));
  await assenta();
  clicar(botao(daArea()!, "Comentar"));
  await assenta();
  expect(nomeDoFoco()).toBe("Comentário");
  apertar("Enter");
  expect([l.anotacoes.lista(), cartao()]).toEqual([[], null]);
});

it("Esc desliga a área, também com o foco nas cores dela", async () => {
  await abre();
  for (const comEnter of [false, true]) {
    clicar(achar("button", "Selecionar área"));
    await assenta();
    if (comEnter) apertar("Enter");
    for (let i = 0; i < 2 && ligadas().length; i++) apertar("Escape");
    expect([areaNova(), daArea(), ligadas()]).toEqual([null, null, []]);
  }
});

it("Escrever pelo teclado: Esc guarda e deixa o foco no texto, as setas movem e Delete apaga", async () => {
  await abre();
  clicar(achar("button", "Escrever"));
  await assenta();
  expect([document.activeElement, ligadas()]).toEqual([caixa(), []]);
  escrever("Comprar\nterra", caixa()!);
  apertar("Escape");
  await assenta();
  const guardado = () => l.anotacoes.lista()[0] as TextoNaPagina;
  expect(guardado().texto).toBe("Comprar\nterra");
  expect(nomeDoFoco()).toBe("Texto na página: Comprar\nterra");
  const { x1, y1 } = guardado().quadro;
  apertar("ArrowRight");
  apertar("ArrowUp");
  expect([guardado().quadro.x1 > x1, guardado().quadro.y1 > y1]).toEqual([true, true]);
  apertar("Delete");
  expect(l.anotacoes.lista()).toEqual([]);
  expect(document.activeElement).toBe(folhas());
  clicar(achar("button", "Desfazer"));
  expect(guardado().texto).toBe("Comprar\nterra");
});

it("clicar no texto escrito o muda ali mesmo; o vazio some; o de outro programa abre o cartão", async () => {
  await abre(texto());
  clicar(achar("button", "Texto na página: Comprar terra"));
  await assenta();
  expect([caixa()!.value, cartao()]).toEqual(["Comprar terra", null]);
  escrever("", caixa()!);
  // Esvaziar para escrever outra coisa não fecha a caixa.
  expect(document.activeElement).toBe(caixa());
  apertar("Escape");
  expect([l.anotacoes.lista(), caixa()]).toEqual([[], null]);

  await abre(texto({ deFora: true }));
  clicar(document.querySelector<HTMLElement>("[data-folha='1'] button[aria-label^='Texto na página']")!);
  expect(caixa()).toBeNull();
  expect(cartao()!.textContent).toContain("Comprar terra");
});

it("a página girou depois: o texto aparece deitado com ela, numa linha só, e as setas seguem o que se vê", async () => {
  const guardado = () => l.anotacoes.lista()[0] as TextoNaPagina;
  // Escrito com a folha deitada: a caixa é estreita e alta na folha em pé.
  await abre(texto({ quadro: { x1: 300, y1: 400, x2: 324, y2: 520 }, giro: 270 }));
  const escrito = () => document.querySelector<HTMLElement>("[data-escrita]")!;
  expect(escrito().querySelectorAll("span")).toHaveLength(1);
  expect(escrito().closest<HTMLElement>("[data-deitado]")!.style.transform).toContain("rotate(90deg)");
  expect(parseFloat(escrito().style.width)).toBeCloseTo(5 * parseFloat(escrito().style.height));

  act(() => escrito().focus());
  apertar("ArrowRight");
  const { x1, y1, x2, y2 } = guardado().quadro;
  expect([x1 > 300, y1, Math.round(x2 - x1), y2]).toEqual([true, 400, 24, 520]);
  // Estica pelo comprimento da linha, que na tela desce.
  apertar("Shift+ArrowDown");
  expect([guardado().quadro.y1 < 400, guardado().quadro.y2, guardado().giro]).toEqual([true, 520, 270]);

  clicar(escrito());
  await assenta();
  escrever("Comprar adubo", caixa()!);
  apertar("Escape");
  expect(guardado()).toMatchObject({ texto: "Comprar adubo", giro: 270 });
  expect(escrito().querySelectorAll("span")).toHaveLength(1);
});
