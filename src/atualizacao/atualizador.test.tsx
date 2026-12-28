// Quando o programa procura, o que ele diz e, no "Atualizar", a ordem: gravar tudo, conferir e só então instalar.
import { act, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Anotar } from "../anotacoes/pagina/Anotar.tsx";
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { grifo, leituraDeMentira } from "../anotacoes/pagina/para-testes.ts";
import { SalvarAntesDeSair } from "../anotacoes/pagina/SalvarAntesDeSair.tsx";
import { Escrever } from "../anotacoes/painel/Escrever.tsx";
import { rascunhoDe, SEM_RASCUNHO } from "../anotacoes/painel/rascunho.ts";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import type { Nota } from "../contratos/anotacoes.ts";
import { campo, formularioDe } from "../formulario/para-testes.ts";
import type { AbaDePdf } from "../moldura/abas.ts";
import { telaCheia } from "../moldura/tela-cheia.ts";
import { avisar, Avisos, tirarAviso } from "../pecas/Aviso.tsx";
import { clicar, mostrar, procurar } from "../pecas/para-testes.tsx";
import type { PonteDaAtualizacao } from "../ponte/atualizacao.ts";
import { abrirLoja } from "../ponte/loja-no-pdf.ts";
import { ErroDaOficina, oficinaDeMentira, type Motivo } from "../ponte/oficina.ts";
import { criarAtualizador, DEPOIS_DE_ABRIR, UM_DIA, type Atualizador } from "./atualizador.ts";
import { impedeDeAtualizar, semInterromper } from "./impede.ts";

const HA = "Há uma versão nova do Apud PDF Reader";
const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const naTela = () => document.querySelector("[data-aviso]")?.textContent ?? "";

/** O programa de fora: o que ele responde, e o que se pediu a ele, na ordem. */
function programa(resposta: string | null | Error = "0.1.41") {
  const feito: string[] = [];
  const p = {
    resposta,
    feito,
    baixar: null as Error | null,
    aoInstalar: async () => {},
  };
  const ponte: PonteDaAtualizacao = {
    async procurar() {
      feito.push("procurar");
      if (p.resposta instanceof Error) throw p.resposta;
      return p.resposta;
    },
    recebeTestes: async () => false,
    async baixar(versao, aoAndar) {
      feito.push(`baixar ${versao}`);
      aoAndar(50);
      await new Promise((r) => setTimeout(r, 5000));
      if (p.baixar) throw p.baixar;
      aoAndar(100);
    },
    async instalar(versao) {
      await p.aoInstalar();
      feito.push(`instalar ${versao}`);
      // O programa se encerra aqui.
      await new Promise(() => {});
    },
  };
  return { p, ponte };
}

let parar: (() => void) | undefined;
beforeEach(() => {
  mudarEscolhas({ salvar: "sempre" });
  vi.useFakeTimers();
});
afterEach(() => {
  parar?.();
  parar = undefined;
  tirarAviso("atualizacao");
  document.body.removeAttribute("inert");
  // Quem "instalou" deixou a tela parada: aqui o programa continua, e ela se solta.
  soltarATela();
  vi.useRealTimers();
});

/** A atualização calou as teclas da janela inteira. No programa, ele se encerra; no teste, a próxima precisa delas. */
let calados: AbortController[] = [];
const abortar = AbortController;
beforeEach(() => {
  calados = [];
  vi.stubGlobal("AbortController", class extends abortar {
    constructor() {
      super();
      calados.push(this);
    }
  });
});
const soltarATela = () => {
  calados.forEach((c) => c.abort());
  vi.unstubAllGlobals();
};

describe("procurar", () => {
  const ligado = (resposta?: string | null | Error) => {
    const { p, ponte } = programa(resposta);
    const a = criarAtualizador(ponte, async () => true);
    mostrar(<Avisos />);
    parar = a.ligar();
    return { p, a };
  };

  it("alguns segundos depois de abrir, e uma vez por dia com o programa aberto; avisa uma vez só, e nada se baixa sem o clique", async () => {
    const { p } = ligado();
    await passar(DEPOIS_DE_ABRIR - 1);
    expect(p.feito).toEqual([]);
    await passar(1);
    expect(p.feito).toEqual(["procurar"]);
    expect(naTela()).toContain(HA);
    clicar(procurar("button", "Fechar")!);
    await passar(UM_DIA - 60 * 60 * 1000);
    expect(p.feito).toHaveLength(1);
    await passar(2 * 60 * 60 * 1000);
    expect(p.feito).toEqual(["procurar", "procurar"]);
    expect(naTela()).toBe("");
  });

  it("sem novidade ou sem internet, sozinho não diz nada", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { p, a } = ligado(null);
    await passar(DEPOIS_DE_ABRIR);
    p.resposta = new Error("sem internet");
    await passar(UM_DIA + 60 * 60 * 1000);
    expect(p.feito).toHaveLength(2);
    expect(naTela()).toBe("");
    expect(a.estado.ler()).toEqual({ tipo: "parado" });
    aviso.mockRestore();
  });

  it("a pessoa pediu: a resposta fica na linha da versão, e não num aviso", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { p, ponte } = programa(null);
    const a = criarAtualizador(ponte, async () => true);
    mostrar(<Avisos />);
    await a.procurar();
    expect(a.estado.ler().tipo).toBe("em-dia");
    p.resposta = new Error("sem internet");
    await a.procurar();
    expect(a.estado.ler().tipo).toBe("falhou");
    a.esquecerAResposta();
    expect(a.estado.ler().tipo).toBe("parado");
    p.resposta = "0.1.41";
    await a.procurar();
    expect(a.estado.ler()).toEqual({ tipo: "nova", versao: "0.1.41" });
    expect(naTela()).toBe("");
    aviso.mockRestore();
  });

  it("não toma o lugar de outro aviso, nem aparece na tela cheia: espera a vez", async () => {
    ligado();
    act(() => void avisar({ id: "outro", texto: "Página apagada", acoes: [{ nome: "Desfazer", aoClicar: () => {} }] }));
    act(() => telaCheia(true));
    await passar(DEPOIS_DE_ABRIR);
    expect(naTela()).toContain("Página apagada");
    act(() => tirarAviso("outro"));
    await passar(10);
    expect(naTela()).toBe("");
    act(() => telaCheia(false));
    await passar(10);
    expect(naTela()).toContain(HA);
  });

  it("a versão retirada do ar leva o aviso dela", async () => {
    const { p, a } = ligado();
    await passar(DEPOIS_DE_ABRIR);
    expect(naTela()).toContain(HA);
    p.resposta = null;
    await act(() => a.procurar(true));
    expect(naTela()).toBe("");
    expect(a.estado.ler().tipo).toBe("parado");
  });
});

describe("atualizar", () => {
  /** Clica em "Atualizar" no aviso e deixa tudo andar. */
  async function atualizar(a: Atualizador) {
    await act(() => a.procurar(true));
    clicar(procurar("button", "Atualizar")!);
    await passar(20_000);
  }

  it("se o download cai ou não confere, diz por quê, nada se instala, e a pessoa tenta de novo", async () => {
    const { p, ponte } = programa();
    p.baixar = new Error("o arquivo que veio não passou na conferência de segurança");
    const a = criarAtualizador(ponte, async () => true);
    mostrar(<Avisos />);
    await atualizar(a);
    expect(naTela()).toContain("Não deu para baixar a versão nova: o arquivo que veio não passou na conferência de segurança.");
    expect(p.feito).not.toContain("instalar 0.1.41");
    // Tentar de novo procura outra vez: o que falhou pode já ter sido trocado por outro.
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    p.resposta = new Error("sem internet");
    clicar(procurar("button", "Tentar de novo")!);
    await passar(10_000);
    expect(naTela()).toContain("Não deu para baixar a versão nova: confira a internet.");
    aviso.mockRestore();
    p.baixar = null;
    p.resposta = "0.1.42";
    clicar(procurar("button", "Tentar de novo")!);
    await passar(1000);
    expect(a.estado.ler()).toEqual({ tipo: "baixando", versao: "0.1.42", porcento: 50 });
    await passar(3500);
    expect(naTela()).toContain("Baixando a versão nova…");
    await passar(10_000);
    expect(p.feito.at(-1)).toBe("instalar 0.1.42");
  });

  it("enquanto grava e instala, a tela não aceita nada; se o instalador não abre, ela volta, com o foco", async () => {
    const { p, ponte } = programa();
    let noMeio = {};
    const atalho = vi.fn();
    window.addEventListener("keydown", atalho);
    p.aoInstalar = async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      noMeio = { parada: document.body.hasAttribute("inert"), atalhos: atalho.mock.calls.length };
      throw new Error("o Windows não deixou o instalador abrir");
    };
    const a = criarAtualizador(ponte, async () => true);
    mostrar(
      <>
        <button>Lendo</button>
        <Avisos />
      </>,
    );
    await act(() => a.procurar());
    const botao = procurar("button", "Lendo")!;
    botao.focus();
    void a.atualizar();
    await passar(20_000);
    expect(noMeio).toEqual({ parada: true, atalhos: 0 });
    expect(naTela()).toContain("O programa não foi atualizado: o Windows não deixou o instalador abrir.");
    expect(document.body.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(botao);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", bubbles: true }));
    expect(atalho).toHaveBeenCalledOnce();
    window.removeEventListener("keydown", atalho);
  });

  // ── Nada se perde: um teste para cada coisa que fechar o programa gravaria ou perguntaria ──

  const NOTA: Nota = { ...grifo("n"), tipo: "nota", texto: "Regar às sete" } as unknown as Nota;
  /** Um PDF aberto, com a loja de verdade, e o que estava no disco na hora em que o instalador abriu. */
  async function comPdf(falha: Motivo | null = null, demora = 0) {
    const base = oficinaDeMentira({}, async () => formularioDe(campo("nome")));
    const oficina = {
      ...base,
      gravar: async (...pedido: Parameters<typeof base.gravar>) => {
        await new Promise((r) => setTimeout(r, demora));
        if (falha) throw new ErroDaOficina(falha);
        return base.gravar(...pedido);
      },
    };
    const caminho = `C:\\${crypto.randomUUID()}.pdf`;
    const loja = new LojaDaAba(caminho, "", (c, s) => abrirLoja(c, s, oficina));
    await loja.pronta();
    const leitura = { ...leituraDeMentira(), caminho, anotacoes: loja };
    const { p, ponte } = programa();
    const disco = { texto: null as string | null, campo: null as string | null };
    p.aoInstalar = async () => {
      const { anotacoes, formulario } = await base.ler(caminho, "");
      const a = anotacoes[0] as { texto?: string; comentario?: string } | undefined;
      Object.assign(disco, { texto: a?.texto || a?.comentario || null, campo: formulario!.campos[0]!.valor.join() || null });
    };
    const aba = { id: caminho, caminho, nome: "horta.pdf" } as AbaDePdf;
    const Tela = ({ children }: { children?: React.ReactNode }) => {
      const nada = useRef(() => {});
      return (
        <>
          <Anotar aba={aba} leitura={leitura} comFolhas={false} abrirDeNovo={nada.current} />
          {children}
          <Avisos />
        </>
      );
    };
    return { p, a: criarAtualizador(ponte), loja, leitura, disco, Tela };
  }
  const instalou = (p: { feito: string[] }) => p.feito.includes("instalar 0.1.41");

  it("as anotações na fila são gravadas antes, mesmo num disco lento", async () => {
    const { p, a, loja, disco, Tela } = await comPdf(null, 3000);
    mostrar(<Tela />);
    await act(() => a.procurar());
    void a.atualizar();
    await passar(4990);
    act(() => loja.criar(NOTA));
    await passar(20_000);
    expect(instalou(p)).toBe(true);
    expect(disco.texto).toBe("Regar às sete");
    loja.largar();
  });

  it("o comentário pela metade, ainda no campo, é gravado antes", async () => {
    const { p, a, loja, disco, Tela } = await comPdf();
    loja.criar(grifo("g"));
    mostrar(
      <Tela>
        <Escrever nome="Comentário" valor="" aoGuardar={(comentario) => loja.mudar(grifo("g", { comentario }))} aoSair={() => {}} />
      </Tela>,
    );
    await act(() => a.procurar());
    void a.atualizar();
    await passar(4990);
    const caixa = document.querySelector("textarea")!;
    act(() => {
      caixa.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(caixa, "Colher as pon");
      caixa.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await passar(20_000);
    expect(instalou(p)).toBe(true);
    expect(disco.texto).toBe("Colher as pon");
    loja.largar();
  });

  it("a ficha preenchida é gravada antes", async () => {
    const { p, a, loja, disco, Tela } = await comPdf();
    mostrar(<Tela />);
    await act(() => a.procurar());
    void a.atualizar();
    await passar(4990);
    act(() => loja.preencher(loja.campos()[0]!.id, ["Joana"]));
    await passar(20_000);
    expect(instalou(p)).toBe(true);
    expect(disco.campo).toBe("Joana");
    loja.largar();
  });

  it("o PDF que não aceita gravação: não instala, diz por quê, e instala quando a pessoa resolve", async () => {
    const { p, a, loja, Tela } = await comPdf("so-leitura");
    mostrar(<Tela />);
    loja.criar(NOTA);
    await atualizar(a);
    expect(instalou(p)).toBe(false);
    expect(naTela()).toContain("O programa não foi atualizado. O Windows não deixa mudar “horta”. Suas anotações não foram gravadas.");
    expect(document.body.hasAttribute("inert")).toBe(false);
    act(() => loja.desfazer());
    clicar(procurar("button", "Tentar de novo")!);
    await passar(20_000);
    expect(instalou(p)).toBe(true);
    loja.largar();
  });

  it("um disco preso não segura a tela para sempre, e nada se instala", async () => {
    const { p, a, loja, Tela } = await comPdf(null, 60_000);
    mostrar(<Tela />);
    loja.criar(NOTA);
    await atualizar(a);
    expect(instalou(p)).toBe(false);
    expect(naTela()).toContain("Suas anotações em “horta” não foram gravadas.");
    expect(document.body.hasAttribute("inert")).toBe(false);
    loja.largar();
  });

  it("a anotação que se começou a escrever no painel: não instala até ela ser salva ou apagada", async () => {
    const { p, a, loja, leitura, Tela } = await comPdf();
    mostrar(<Tela />);
    rascunhoDe(leitura).mudar(() => ({ aberto: false, texto: "Comprar terra", onde: "pagina" }));
    await atualizar(a);
    expect(instalou(p)).toBe(false);
    expect(naTela()).toContain("Falta salvar a anotação que você começou em “horta”.");
    rascunhoDe(leitura).mudar(() => SEM_RASCUNHO);
    clicar(procurar("button", "Tentar de novo")!);
    await passar(20_000);
    expect(instalou(p)).toBe(true);
    loja.largar();
  });

  it("o que diz que se perderia segura a instalação, e um trabalho só enquanto anda", async () => {
    const { p, ponte } = programa();
    const a = criarAtualizador(ponte, async () => true);
    mostrar(<Avisos />);
    const soltar = impedeDeAtualizar(() => "Falta algo.");
    let acabar = () => {};
    void semInterromper("A impressão ainda não terminou.", new Promise<void>((r) => (acabar = r)));
    await atualizar(a);
    expect(naTela()).toContain("O programa não foi atualizado. Falta algo.");
    soltar();
    clicar(procurar("button", "Tentar de novo")!);
    await passar(20_000);
    expect(naTela()).toContain("A impressão ainda não terminou.");
    expect(instalou(p)).toBe(false);
    acabar();
    clicar(procurar("button", "Tentar de novo")!);
    await passar(20_000);
    expect(instalou(p)).toBe(true);
  });

  it("algo não foi gravado e ninguém sabe dizer o quê: também não instala", async () => {
    const { p, ponte } = programa();
    const a = criarAtualizador(ponte, async () => false);
    mostrar(<Avisos />);
    await atualizar(a);
    expect(instalou(p)).toBe(false);
    expect(naTela()).toContain("O que você fez num PDF não foi gravado.");
  });

  describe("em 'Perguntar', com algo por salvar", () => {
    beforeEach(() => void mudarEscolhas({ salvar: "perguntar" }));

    async function porSalvar(falha: Motivo | null = null) {
      const { Tela, ...resto } = await comPdf(falha);
      mostrar(
        <Tela>
          <SalvarAntesDeSair />
        </Tela>,
      );
      act(() => resto.loja.criar(NOTA));
      await atualizar(resto.a);
      return resto;
    }
    const pergunta = () => document.querySelector("[role=dialog][aria-modal]")?.getAttribute("aria-label") ?? document.querySelector("[role=dialog][aria-modal]")?.textContent ?? "";
    const responder = async (nome: string) => {
      clicar(procurar("button", nome)!);
      await passar(20_000);
    };

    it("pergunta antes de instalar; 'Salvar' salva e instala", async () => {
      const { p, disco, loja } = await porSalvar();
      expect([instalou(p), pergunta()]).toEqual([false, expect.stringContaining("Salvar as alterações em “horta”?")]);
      expect(document.body.hasAttribute("inert")).toBe(false);
      await responder("Salvar");
      expect([instalou(p), disco.texto]).toEqual([true, "Regar às sete"]);
      loja.largar();
    });

    it("'Não salvar' instala, e o PDF fica como estava", async () => {
      const { p, disco, loja } = await porSalvar();
      await responder("Não salvar");
      expect([instalou(p), disco.texto]).toEqual([true, null]);
      loja.largar();
    });

    it("o ✕ cancela a atualização: nada se salva nem se instala, e a versão nova continua lá", async () => {
      const { p, a, loja } = await porSalvar();
      await responder("Fechar");
      expect([instalou(p), pergunta(), a.estado.ler().tipo, naTela()]).toEqual([false, "", "nova", ""]);
      expect([loja.porSalvar(), document.body.hasAttribute("inert")]).toEqual([true, false]);
      loja.largar();
    });

    it("não salvar e, mesmo assim, o instalador não abre: o que faltava volta a valer", async () => {
      const { p, loja } = await porSalvar();
      p.aoInstalar = async () => Promise.reject(new Error("o Windows não deixou"));
      await responder("Não salvar");
      expect(naTela()).toContain("O programa não foi atualizado: o Windows não deixou.");
      expect(loja.porSalvar()).toBe(true);
      loja.largar();
    });

    it("'Salvar' que falha não instala: a pessoa lê por quê e decide", async () => {
      const { p, loja } = await porSalvar("trancado");
      await responder("Salvar");
      expect([instalou(p), pergunta()]).toEqual([false, expect.stringContaining("Fechar “horta”?")]);
      await responder("Fechar sem gravar");
      expect(instalou(p)).toBe(true);
      loja.largar();
    });
  });
});
