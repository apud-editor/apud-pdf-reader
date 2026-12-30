// A tela Imprimir com impressoras de mentira: o que ela mostra, o que manda, e o que diz quando não dá.
import { act } from "react";
import { beforeEach, describe, expect, it, vi, type Mocked } from "vitest";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import type { PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { campo, formularioDe } from "../formulario/para-testes.ts";
import { Avisos, mudouDeLugar, tirarAviso } from "../pecas/Aviso.tsx";
import { Camada } from "../pecas/Camada.tsx";
import { achar, apertar, clicar, mostrar, procurar } from "../pecas/para-testes.tsx";
import type { NaTela, noDiscoComoNaTela } from "../ponte/como-na-tela.ts";
import type { Impressao, OQueFaz, Trabalho } from "../ponte/imprimir.ts";
import { abrirLoja } from "../ponte/loja-no-pdf.ts";
import { ErroDaOficina, oficinaDeMentira } from "../ponte/oficina.ts";
import { abrirImprimir } from "./abertas.ts";
import { TelaDeImprimir } from "./Imprimir.tsx";
import { AVISO } from "./trabalhos.ts";

const A4 = { largura: 595, altura: 842, util: { x: 10, y: 10, largura: 575, altura: 822 } };
const FAZ: Record<string, OQueFaz> = {
  Sala: { cor: true, frenteEVerso: true, papel: A4, arquivo: null },
  Simples: { cor: false, frenteEVerso: false, papel: A4, arquivo: null },
  Arquivo: { cor: true, frenteEVerso: false, papel: A4, arquivo: "pdf" },
};

function deMentira(mais: Partial<Impressao> = {}): Mocked<Impressao> {
  return {
    impressoras: vi.fn(async () => [{ nome: "Simples", padrao: false }, { nome: "Sala", padrao: true }, { nome: "Arquivo", padrao: false }]),
    oQueFaz: vi.fn(async (nome: string) => FAZ[nome]!),
    pdf: vi.fn(async () => ({ deixa: true, paginas: Array.from({ length: 6 }, () => ({ largura: 595, altura: 842 })) })),
    pagina: vi.fn(async (_q: unknown, _n: number, t: { largura: number; altura: number }) => ({ ...t, pontos: new Uint8ClampedArray(t.largura * t.altura * 4) })),
    ondeGravar: vi.fn(async () => "C:\\Casa\\novo.pdf" as string | null),
    imprimir: vi.fn<Impressao["imprimir"]>(async () => null),
    fechar: vi.fn(async () => {}),
    ...mais,
  } as Mocked<Impressao>;
}

const umaLeitura = (mais: Partial<Leitura> = {}): Leitura => ({
  caminho: "C:\\Casa\\Horta.pdf",
  nome: "Horta.pdf",
  pdf: { paginas: 6 } as PdfAberto,
  anotacoes: new LojaNaMemoria(),
  escaneado: false,
  ...mais,
});

const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 5)));
const texto = () => document.querySelector("main[aria-label=Imprimir]")?.textContent ?? "";
const botao = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Imprimir") as HTMLButtonElement;
const caixa = (nome: string) => [...document.querySelectorAll("label")].find((l) => l.textContent === nome)!.querySelector("input")!;

async function escrever(campo: HTMLInputElement | HTMLSelectElement, valor: string) {
  const dono = campo instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(dono.prototype, "value")!.set!.call(campo, valor);
    campo.dispatchEvent(new Event(campo instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await assenta();
}
const trocarImpressora = (nome: string) => escrever(document.querySelector("select")!, nome);

async function abrir(impressao = deMentira(), leitura = umaLeitura(), noDisco?: typeof noDiscoComoNaTela) {
  mostrar(
    <>
      <Camada>
        <button type="button">Embaixo</button>
        <TelaDeImprimir leitura={leitura} senha="segredo" impressao={impressao} noDisco={noDisco} />
      </Camada>
      <Avisos />
    </>,
  );
  achar("button", "Embaixo").focus();
  act(() => abrirImprimir(leitura));
  await assenta();
  return { impressao, leitura };
}

beforeEach(() => {
  tirarAviso(AVISO);
  mudarEscolhas({ salvar: "perguntar" });
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("ImageData", class {});
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(595);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(842);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData: () => {} } as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => (vi.unstubAllGlobals(), vi.restoreAllMocks());
});

it("começa na impressora padrão, com tudo o que ela faz ligado, e conta as folhas", async () => {
  const { impressao } = await abrir();
  expect(document.querySelector("select")!.value).toBe("Sala");
  expect(caixa("Frente e verso").checked).toBe(true);
  expect(texto()).toContain("Folha 1 de 3");
  expect(texto()).toContain("3 folhas");
  apertar("PageDown");
  expect(texto()).toContain("Folha 1 de 3, verso");
  // A prévia pede a página ao mesmo desenho da impressora, com a senha.
  expect(impressao.pagina).toHaveBeenCalledWith({ caminho: "C:\\Casa\\Horta.pdf", senha: "segredo" }, 2, expect.anything(), { grifos: true, cor: true });
});

it("o que a impressora não faz aparece desligado, e a conta acompanha", async () => {
  await abrir();
  await trocarImpressora("Simples");
  expect(caixa("Frente e verso").disabled && !caixa("Frente e verso").checked).toBe(true);
  expect(caixa("Colorida").disabled && caixa("Preto e branco").checked).toBe(true);
  expect(texto()).toContain("6 folhas");
  // De volta à outra, a escolha da pessoa continua.
  await trocarImpressora("Sala");
  expect(caixa("Frente e verso").checked && caixa("Colorida").checked).toBe(true);
});

it("quais páginas, quantas por folha e quantas cópias", async () => {
  const { impressao } = await abrir();
  clicar(caixa("Algumas"));
  expect(botao().disabled).toBe(true);
  const campo = document.querySelector<HTMLInputElement>("input[type=text]")!;
  await escrever(campo, "7-9");
  expect(texto()).toContain("Este PDF tem 6 páginas.");
  expect(botao().disabled).toBe(true);
  await escrever(campo, "4-2, 6");
  clicar(achar("button", "Aumentar"));
  expect(texto()).toContain("4 folhas");
  clicar(caixa("2"));
  expect(texto()).toContain("2 folhas");
  clicar(botao());
  await assenta();
  const trabalho = impressao.imprimir.mock.calls[0]![1];
  expect(trabalho.lados.map((l) => l.map((p) => p.numero))).toEqual([[2, 3], [4, 6], [2, 3], [4, 6]]);
  expect(trabalho).toMatchObject({ impressora: "Sala", nome: "Horta", cor: true, frenteEVerso: true, grifos: true, arquivo: null, papel: A4 } satisfies Partial<Trabalho>);
});

it("diz em que folha está, e só diz que enviou quando o Windows aceitou", async () => {
  let andar = (_: number) => {};
  let aceitar = () => {};
  const { impressao } = await abrir(
    deMentira({
      imprimir: vi.fn<Impressao["imprimir"]>((_q, _t, aoAndar) => {
        andar = (n) => act(() => aoAndar(n));
        return new Promise((sim) => (aceitar = () => sim("sem-papel")));
      }),
    }),
  );
  clicar(botao());
  await assenta();
  expect(texto()).toContain("Folha 1 de 3Cancelar");
  andar(3);
  expect(texto()).toContain("Folha 2 de 3Cancelar");
  andar(6);
  expect(document.body.textContent).not.toContain("Enviado");
  aceitar();
  await assenta();
  expect(texto()).toBe("");
  expect(document.body.textContent).toContain("Enviado para Sala, que está sem papel.");
  expect(impressao.fechar).toHaveBeenCalled();
});

it("se falhou, diz o motivo e continua na tela", async () => {
  await abrir(deMentira({ imprimir: () => Promise.reject(new ErroDaOficina("impressora-falhou", "Acesso negado.")) }));
  clicar(botao());
  await assenta();
  expect(texto()).toContain("O Windows respondeu: “Acesso negado.”");
  expect(botao().disabled).toBe(false);
  expect(document.body.textContent).not.toContain("Enviado");
});

it("se o papel mudou no Windows, a folha se refaz com o novo", async () => {
  const carta = { largura: 612, altura: 792, util: { x: 0, y: 0, largura: 612, altura: 792 } };
  const impressao = deMentira({ imprimir: () => Promise.reject(new ErroDaOficina("impressora-mudou")) });
  await abrir(impressao);
  impressao.oQueFaz.mockResolvedValue({ ...FAZ.Sala!, papel: carta });
  clicar(botao());
  await assenta();
  expect(texto()).toContain("O papel da impressora mudou.");
  const folha = document.querySelector<HTMLElement>("[role=img]")!;
  expect(parseFloat(folha.style.width) / parseFloat(folha.style.height)).toBeCloseTo(612 / 792);
});

it("cancelar para o trabalho, e não diz mais nada", async () => {
  await abrir(
    deMentira({
      imprimir: (_q, _t, _a, parar) => new Promise((_, nao) => parar.addEventListener("abort", () => setTimeout(() => nao(new ErroDaOficina("cancelou")), 1))),
    }),
  );
  clicar(botao());
  await assenta();
  clicar(achar("button", "Cancelar"));
  expect((achar("button", "Cancelar") as HTMLButtonElement).disabled).toBe(true);
  await assenta();
  expect(botao().disabled).toBe(false);
  expect(document.querySelector("[role=alert]:not(:empty)")).toBeNull();
});

it("a que grava em arquivo pergunta onde, e desistir ali não imprime", async () => {
  const { impressao } = await abrir();
  await trocarImpressora("Arquivo");
  impressao.ondeGravar.mockResolvedValueOnce(null);
  clicar(botao());
  await assenta();
  expect(impressao.imprimir).not.toHaveBeenCalled();
  clicar(botao());
  await assenta();
  expect(impressao.ondeGravar).toHaveBeenCalledWith("C:\\Casa\\Horta (impresso).pdf", "pdf");
  expect(impressao.imprimir.mock.calls[0]![1].arquivo).toBe("C:\\Casa\\novo.pdf");
  expect(procurar("button", "Mostrar na pasta")).toBeDefined();
});

it("sem impressora, e PDF que não deixa imprimir", async () => {
  await abrir(deMentira({ impressoras: async () => [] }));
  expect(texto()).toContain("Nenhuma impressora no Windows");
  expect(botao().disabled).toBe(true);
  document.body.replaceChildren();
  const impressao = deMentira({ pdf: async () => ({ deixa: false, paginas: [{ largura: 595, altura: 842 }] }) });
  await abrir(impressao);
  expect(texto()).toContain("Quem fez este PDF não deixa imprimir.");
  expect(botao().disabled).toBe(true);
  expect(impressao.pagina).not.toHaveBeenCalled();
});

it("em 'Sempre', espera gravar as anotações antes de ler o PDF, e avisa quando não gravou", async () => {
  mudarEscolhas({ salvar: "sempre" });
  const ordem: string[] = [];
  let gravou = (_: boolean) => {};
  const anotacoes = Object.assign(new LojaNaMemoria(), {
    gravarJa: () => (ordem.push("gravar"), new Promise<boolean>((sim) => (gravou = sim))),
  });
  const impressao = deMentira();
  impressao.pdf.mockImplementation(async () => (ordem.push("ler"), { deixa: true, paginas: [{ largura: 595, altura: 842 }] }));
  await abrir(impressao, umaLeitura({ anotacoes }));
  expect(ordem).toEqual(["gravar"]);
  expect(botao().disabled).toBe(true);
  gravou(false);
  await assenta();
  expect(ordem).toEqual(["gravar", "ler"]);
  expect(texto()).toContain("não foram gravadas no PDF não saem no papel");
  clicar(caixa("Imprimir também os grifos"));
  expect(texto()).not.toContain("não saem no papel");
});

it("em 'Sempre', o campo do formulário que não foi gravado também se avisa, com ou sem os grifos", async () => {
  mudarEscolhas({ salvar: "sempre" });
  const oficina = oficinaDeMentira({}, async () => formularioDe(campo("1")));
  oficina.gravar = async () => Promise.reject(new ErroDaOficina("trancado"));
  const anotacoes = new LojaDaAba("C:\\Casa\\ficha.pdf", undefined, (c, s) => abrirLoja(c, s, oficina));
  await anotacoes.pronta();
  anotacoes.preencher("1", ["Rosa"]);
  await abrir(deMentira(), umaLeitura({ anotacoes }));
  expect(texto()).toContain("O que você preencheu e ainda não foi gravado no PDF não sai no papel.");
  expect(texto()).not.toContain("As anotações que ainda não foram");
  clicar(caixa("Imprimir também os grifos"));
  expect(texto()).toContain("O que você preencheu");
  anotacoes.largar();
});

describe("em 'Perguntar', com algo por salvar", () => {
  const COPIA = "D:\\dados\\passagem\\1.pdf";
  async function porSalvar(completo = true) {
    const oficina = oficinaDeMentira();
    const gravar = vi.spyOn(oficina, "gravar");
    const anotacoes = new LojaDaAba("C:\\Casa\\Horta.pdf", undefined, (c, s) => abrirLoja(c, s, oficina));
    await anotacoes.pronta();
    anotacoes.criar({ tipo: "nota", id: "n", autor: "", criadaEm: "2026-12-28T10:00:00Z", mudadaEm: "2026-12-28T10:00:00Z", deFora: false, pagina: 1, texto: "Regar" });
    const largar = vi.fn(async () => {});
    const noDisco = vi.fn(async (): Promise<NaTela> => (completo ? { caminho: COPIA, completo, largar } : { caminho: "C:\\Casa\\Horta.pdf", completo, largar }));
    return { anotacoes, gravar, largar, noDisco, fim: () => (expect(gravar).not.toHaveBeenCalled(), anotacoes.largar()) };
  }

  it("a prévia e o papel saem da cópia de passagem, com o nome e a pasta do original, e ela some ao sair", async () => {
    const { anotacoes, noDisco, largar, fim } = await porSalvar();
    const { impressao } = await abrir(deMentira(), umaLeitura({ anotacoes }), noDisco);
    expect(texto()).not.toContain("não saem no papel");
    expect(impressao.pdf).toHaveBeenCalledWith({ caminho: COPIA, senha: "segredo" });
    expect(impressao.pagina.mock.calls.every(([qual]) => qual.caminho === COPIA)).toBe(true);
    await trocarImpressora("Arquivo");
    clicar(botao());
    await assenta();
    expect(impressao.ondeGravar).toHaveBeenCalledWith("C:\\Casa\\Horta (impresso).pdf", "pdf");
    expect(impressao.imprimir.mock.lastCall!.slice(0, 2)).toMatchObject([{ caminho: COPIA }, { nome: "Horta" }]);
    await assenta();
    expect(largar).toHaveBeenCalledOnce();
    fim();
  });

  it("voltar à leitura com o trabalho indo: a cópia espera a impressora acabar", async () => {
    const { anotacoes, noDisco, largar, fim } = await porSalvar();
    let acabar!: () => void;
    const impressao = deMentira({ imprimir: () => new Promise((r) => (acabar = () => r(null))) });
    await abrir(impressao, umaLeitura({ anotacoes }), noDisco);
    clicar(botao());
    await assenta();
    apertar("Esc");
    await assenta();
    expect(procurar("main", "Imprimir")).toBeUndefined();
    expect(largar).not.toHaveBeenCalled();
    acabar();
    await assenta();
    expect(largar).toHaveBeenCalledOnce();
    fim();
  });

  it("o que a cópia não pôde levar se diz", async () => {
    const { anotacoes, noDisco, fim } = await porSalvar(false);
    await abrir(deMentira(), umaLeitura({ anotacoes }), noDisco);
    expect(texto()).toContain("As anotações que ainda não foram gravadas no PDF não saem no papel.");
    fim();
  });
});

it("a leitura fica embaixo, parada, e o Esc devolve o foco a ela", async () => {
  await abrir();
  expect(procurar("button", "Embaixo")).toBeUndefined();
  apertar("Esc");
  await assenta();
  expect(texto()).toBe("");
  expect(document.activeElement).toBe(achar("button", "Embaixo"));
});

/** Passa um minuto, bem mais que o tempo de um aviso que some sozinho. */
const passaUmMinuto = () => act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
const irAOutroLugar = () => act(() => void mudouDeLugar());
const avisoNaTela = () => document.querySelector("[data-aviso]")?.textContent ?? "";

it("o aviso do que foi enviado some quando a pessoa vai a outro lugar", async () => {
  await abrir();
  await trocarImpressora("Arquivo");
  clicar(botao());
  await assenta();
  // Com "Mostrar na pasta", ele não some com o tempo: só a mudança de lugar o tira.
  expect(avisoNaTela()).toContain("Enviado para Arquivo.");
  irAOutroLugar();
  expect(avisoNaTela()).toBe("");
});

it("com um problema na impressora, o aviso continua até a pessoa fechar", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await abrir(deMentira({ imprimir: async () => "sem-papel" }));
    clicar(botao());
    await assenta();
    await passaUmMinuto();
    irAOutroLugar();
    expect(avisoNaTela()).toContain("Enviado para Sala, que está sem papel.");
    clicar(achar("button", "Fechar"));
    expect(avisoNaTela()).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

it("quem saiu de Imprimir antes de a impressão acabar vê o aviso onde estiver", async () => {
  let aceitar = () => {};
  await abrir(deMentira({ imprimir: () => new Promise((sim) => (aceitar = () => sim(null))) }));
  clicar(botao());
  await assenta();
  apertar("Esc");
  await assenta();
  expect(texto()).toBe("");
  irAOutroLugar();
  aceitar();
  await assenta();
  expect(avisoNaTela()).toContain("Enviado para Sala.");
  irAOutroLugar();
  expect(avisoNaTela()).toBe("");
});
