import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { guardarMarca, marcaAtual } from "../anotacoes/pagina/marca.ts";
import { NoAa } from "../leitura/aparencia/Aparencia.tsx";
import { esvaziarAbas, irPara } from "../moldura/abas.ts";
import { apertar, clicar, fazer, achar, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import { leitorPadrao, type Situacao } from "../ponte/leitor-padrao.ts";
import { aparencia, lerGuardada, mudarAparencia, PADRAO } from "../tema/tema.ts";
import { ESCOLHAS_DE_SEMPRE, escolhas, mudarEscolhas } from "./escolhas.ts";
import { emPortugues } from "./Licencas.tsx";

const assenta = (ms = 0) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const grupo = (nome: string, fora: ParentNode = document) => fora.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${nome}"]`)!;
const opcao = (nome: string, valor: string, fora?: ParentNode) => grupo(nome, fora).querySelector<HTMLInputElement>(`input[value="${valor}"]`)!;
const marcada = (nome: string, fora?: ParentNode) => grupo(nome, fora).querySelector<HTMLInputElement>("input:checked");
const cor = (nome: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${nome}"]`)!;
const guardado = (chave: string) => localStorage.getItem(chave);
const escreve = (campo: HTMLInputElement, texto: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, texto);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });

let situacao: Situacao;
beforeEach(() => {
  esvaziarAbas();
  mudarAparencia(PADRAO);
  mudarEscolhas(ESCOLHAS_DE_SEMPRE);
  guardarMarca("amarelo");
  situacao = "nao";
  vi.restoreAllMocks();
  vi.spyOn(leitorPadrao, "situacao").mockImplementation(async () => situacao);
});

async function abre() {
  mostrar(<App />);
  act(() => irPara("configuracoes"));
  await assenta();
}

describe("a tela", () => {
  it("chega-se a ela pelo pé da barra lateral, e as seis seções têm nome", async () => {
    mostrar(<App />);
    clicar(achar("button", "Configurações"));
    await assenta();
    const secoes = [...document.querySelectorAll('section[aria-labelledby]:not([role])')].map((s) => document.getElementById(s.getAttribute("aria-labelledby")!)!.textContent);
    expect(secoes).toEqual(["No Windows", "Aparência", "Ao abrir um PDF", "Ao fechar um PDF com alterações", "Grifos e comentários", "Sobre"]);
    expect(document.body.textContent).toContain(`Versão ${__VERSAO__}`);
    expect(document.body.textContent).not.toMatch(/Gravar os grifos|versões de teste/);
    achar("button", "Procurar atualização");
  });

  it("cada escolha vale na hora e fica guardada", async () => {
    await abre();
    clicar(opcao("Programa", "windows"));
    clicar(opcao("Página", "papel"));
    clicar(opcao("Mostrar", "2"));
    expect(lerGuardada(guardado("leitor:aparencia"))).toMatchObject({ tema: "windows", pagina: "papel", juntas: 2 });
    clicar(opcao("Começar", "primeira"));
    clicar(document.querySelector<HTMLElement>('[role="switch"]')!);
    expect(marcada("Salvar")!.value).toBe("perguntar");
    clicar(opcao("Salvar", "sempre"));
    escreve(document.querySelector<HTMLInputElement>('input[type="text"]')!, "João Conceição");
    expect(JSON.parse(guardado("leitor:configuracoes")!)).toEqual({ comecar: "primeira", reabrir: false, salvar: "sempre", nome: "João Conceição" });
    vi.resetModules();
    expect((await import("./escolhas.ts")).escolhas.ler()).toEqual(escolhas.ler());
  });

  it("escolher Escuro escurece a página, como no 'Aa'", async () => {
    await abre();
    clicar(opcao("Programa", "escuro"));
    expect(marcada("Página")!.value).toBe("escura");
    clicar(opcao("Programa", "claro"));
    expect(marcada("Página")!.value).toBe("branca");
  });

  it("o que se guardou pela metade vira o de sempre", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [texto, esperado] of [
      ["{", ESCOLHAS_DE_SEMPRE],
      ["[]", ESCOLHAS_DE_SEMPRE],
      ['{"comecar":"ontem","nome":7}', ESCOLHAS_DE_SEMPRE],
      ['{"reabrir":false}', { ...ESCOLHAS_DE_SEMPRE, reabrir: false }],
    ] as const) {
      localStorage.setItem("leitor:configuracoes", texto);
      vi.resetModules();
      expect((await import("./escolhas.ts")).escolhas.ler()).toEqual(esperado);
    }
  });

  it("as Configurações e o 'Aa' mostram sempre o mesmo", async () => {
    await abre();
    const { leituraDeMentira } = await import("../anotacoes/pagina/para-testes.ts");
    mostrar(<NoAa leitura={leituraDeMentira() as never} />);
    clicar(achar("button", "Aparência"));
    const aa = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Aparência"]')!;
    clicar(opcao("Página", "papel"));
    clicar(opcao("Mostrar", "2"));
    expect([marcada("Cor da página", aa)!.value, marcada("Mostrar", aa)!.value]).toEqual(["papel", "2"]);
    clicar(opcao("Programa", "escuro", aa));
    clicar(opcao("Mostrar", "1", aa));
    const tela = document.querySelector("section")!.closest("div")!.parentElement!;
    expect([marcada("Programa", tela)!.value, marcada("Página", tela)!.value, marcada("Mostrar", tela)!.value]).toEqual(["escuro", "escura", "1"]);
    expect(aparencia()).toMatchObject({ tema: "escuro", pagina: "escura", juntas: 1 });
  });

  it("a cor do grifo é a mesma da barra, e com o sublinhado nenhuma fica marcada", async () => {
    await abre();
    clicar(cor("Lilás"));
    expect(marcaAtual()).toBe("lilas");
    expect(guardado("leitor:grifo")).toBe("lilas");
    fazer(() => guardarMarca("sublinhado"));
    expect(marcada("Cor ao grifar")).toBeNull();
    fazer(() => guardarMarca("verde"));
    expect(cor("Verde").checked).toBe(true);
  });
});

describe("o leitor padrão", () => {
  const ja = () => document.body.textContent!.includes("É o leitor padrão");

  it("o botão abre a tela do Windows, e a resposta muda quando a pessoa volta", async () => {
    const escolher = vi.spyOn(leitorPadrao, "escolher").mockResolvedValue();
    await abre();
    const botao = achar("button", "Tornar o leitor padrão…");
    fazer(() => botao.focus());
    clicar(botao);
    expect(escolher).toHaveBeenCalledOnce();
    expect(ja()).toBe(false);
    situacao = "sim";
    fazer(() => window.dispatchEvent(new Event("focus")));
    await assenta();
    expect(ja()).toBe(true);
    expect(procurar("button", "Tornar o leitor padrão…")).toBeUndefined();
    expect(nomeDoFoco()).toBe("É o leitor padrão");
    // E de volta, se a pessoa escolheu outro.
    situacao = "nao";
    fazer(() => window.dispatchEvent(new Event("focus")));
    await assenta();
    expect(ja()).toBe(false);
  });

  it("sem o instalador, o botão está lá, mas não promete o que não faz", async () => {
    situacao = "sem-instalador";
    await abre();
    expect(achar("button", "Tornar o leitor padrão…")).toHaveProperty("disabled", true);
    expect(ja()).toBe(false);
  });

  it("se o Windows não responde ou não abre a tela, nada quebra", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(leitorPadrao.situacao).mockRejectedValue("não deu");
    vi.spyOn(leitorPadrao, "escolher").mockRejectedValue("não deu");
    await abre();
    clicar(achar("button", "Tornar o leitor padrão…"));
    await assenta();
    expect(document.body.textContent).toContain("Não deu para abrir a tela do Windows");
  });
});

describe("as licenças", () => {
  it("lista as peças, abre o texto de uma e fecha com Esc", async () => {
    await abre();
    const botao = achar("button", "Ver as licenças");
    fazer(() => botao.focus());
    clicar(botao);
    await vi.waitFor(async () => {
      await assenta(20);
      expect(document.querySelectorAll('[role="dialog"] li').length).toBeGreaterThan(100);
    });
    const react = [...document.querySelectorAll<HTMLElement>('[role="dialog"] li > button')].find((b) => /^react \d/.test(b.textContent!))!;
    expect(react.textContent).toContain("MIT");
    clicar(react);
    expect(react.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(react.getAttribute("aria-controls")!)!.textContent).toContain("Permission is hereby granted");
    apertar("Escape");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(nomeDoFoco()).toBe("Ver as licenças");
  });

  it("os códigos das licenças se leem em português", () => {
    expect(emPortugues("(MIT OR Apache-2.0) AND Unicode-3.0")).toBe("(MIT ou Apache-2.0) e Unicode-3.0");
  });
});
