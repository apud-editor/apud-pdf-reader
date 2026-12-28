// O PDF SÓ MUDA QUANDO A PESSOA MANDA: a loja de quem escolheu "Perguntar", e o rascunho que uma queda não leva.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import exemplo from "../../testes/contratos/anotacoes.json";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import type { Anotacao, Nota } from "../contratos/anotacoes.ts";
import type { Campo } from "../contratos/formulario.ts";
import { campo, formularioDe } from "../formulario/para-testes.ts";
import { abrirLoja, dizemOMesmo, gravarOQueFalta, gravarTudo, perguntarCom, podeFecharAJanela, type LojaNoPdf, type Resposta } from "./loja-no-pdf.ts";
import { ErroDaOficina, oficinaDeMentira, type Motivo, type Mudanca, type Oficina, type PdfLido } from "./oficina.ts";
import { lerRascunho, rascunhosDeMentira, type Rascunho } from "./rascunho.ts";

const nota = (id: string, texto = id, mais: Partial<Nota> = {}): Nota => ({
  tipo: "nota", id, autor: "Joana", criadaEm: "2026-12-23T18:00:00Z", mudadaEm: "2026-12-23T18:00:00Z", deFora: false, pagina: 1, texto, ...mais,
});
const daPessoa = (exemplo as Anotacao[]).filter((a) => !a.deFora && !(a.tipo === "nota" && a.respondeA));

/** Um PDF no disco, com a pasta do programa ao lado. Fechar o programa de repente é perder a loja e ficar com isto. */
function disco(inicio: Anotacao[] = [], campos: Campo[] = []) {
  let arquivo = oficinaDeMentira({ "a.pdf": inicio }, async () => (campos.length ? formularioDe(...campos) : undefined));
  const pasta = new Map<string, string>();
  const base = rascunhosDeMentira({ getItem: (c) => pasta.get(c) ?? null, setItem: (c, v) => void pasta.set(c, v), removeItem: (c) => void pasta.delete(c) });
  const d = {
    gravacoes: [] as Mudanca[][],
    falha: null as Motivo | null,
    demora: 0,
    lido: {} as Partial<PdfLido>,
    soLeitura: false,
    perguntou: 0,
    /** Outro programa mudou o PDF. */
    trocar: (anotacoes: Anotacao[], campos: Campo[] = []) => {
      const outro = oficinaDeMentira({ "a.pdf": anotacoes }, async () => (campos.length ? formularioDe(...campos) : undefined));
      arquivo = { ...outro, ler: async (...x) => ({ ...(await outro.ler(...x)), marca: "outra" }), gravar: async (c, s, _m, x) => (await outro.gravar(c, s, String((await outro.ler(c, s)).marca), x), "outra+") };
    },
    noArquivo: async () => (await arquivo.ler("a.pdf", "")).anotacoes.map((a) => ("texto" in a ? a.texto : a.id)),
    camposNoArquivo: async () => (await arquivo.ler("a.pdf", "")).formulario!.campos.map((c) => c.valor.join()),
    rascunho: () => lerRascunho(pasta.get("rascunho:a.pdf") ?? ""),
    escrito: () => [...pasta.values()].join(),
    guardou: vi.fn<(comSenha: boolean) => void>(),
    rascunhos: { ...base, guardar: async (caminho: string, comSenha: boolean, r: Rascunho) => (d.guardou(comSenha), base.guardar(caminho, comSenha, r)) },
    oficina: null as unknown as Oficina,
  };
  d.oficina = {
    ...arquivo,
    ler: async (...x) => ({ ...(await arquivo.ler(...x)), paginas: 3, ...d.lido }),
    async gravar(caminho, senha, marca, mudancas) {
      const { falha } = d;
      if (d.demora) await new Promise((r) => setTimeout(r, d.demora));
      if (falha) throw new ErroDaOficina(falha);
      d.gravacoes.push([...mudancas]);
      return arquivo.gravar(caminho, senha, marca, mudancas);
    },
    async aceitaMudancas() {
      d.perguntou++;
      if (d.soLeitura) throw new ErroDaOficina("so-leitura");
    },
  };
  return d;
}

let abertas: LojaNoPdf[] = [];
const abrir = async (d: ReturnType<typeof disco>, senha = "") => {
  const loja = await abrirLoja("a.pdf", senha, d.oficina, undefined, d.rascunhos);
  abertas.push(loja);
  return loja;
};
/** O programa caiu: ninguém gravou, fechou nem apagou nada. */
const cair = () => abertas.forEach((l) => l.largar());
const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const textos = (l: LojaNoPdf) => l.lista().map((a) => ("texto" in a ? a.texto : a.id));

beforeEach(() => {
  mudarEscolhas({ salvar: "perguntar" });
  vi.useFakeTimers();
});
afterEach(() => {
  cair();
  abertas = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("enquanto a pessoa lê", () => {
  it.each(daPessoa.map((a) => [a.tipo, a] as const))("%s: nada vai para o PDF, só para o rascunho, até ela mandar", async (_tipo, a) => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(a);
    expect(loja.estado()).toBe("por-salvar");
    await passar(60_000);
    expect(d.gravacoes).toEqual([]);
    expect(await d.noArquivo()).toEqual([]);
    expect(d.rascunho()!.agora).toMatchObject({ marca: "0", paginas: 3, mudancas: [{ fazer: "por", anotacao: a }] });
    expect(await loja.gravarJa()).toBe(true);
    expect(d.gravacoes).toEqual([[{ fazer: "por", anotacao: a }]]);
    expect([loja.estado(), d.rascunho()]).toEqual(["gravado", null]);
  });

  it("os campos do formulário também; a senha escrita num campo não vai nem para o rascunho", async () => {
    const d = disco([], [campo("nome"), campo("cofre", { senha: true })]);
    const loja = await abrir(d);
    loja.preencher("cofre", ["segredo"]);
    await passar(60_000);
    expect([loja.estado(), d.escrito()]).toEqual(["gravado", ""]);
    loja.preencher("nome", ["Rosa"]);
    await passar(60_000);
    expect(d.rascunho()!.agora.mudancas).toEqual([{ fazer: "preencher", campo: "nome", valor: ["Rosa"] }]);
    expect(d.escrito()).not.toContain("segredo");
    expect([d.gravacoes, await d.camposNoArquivo()]).toEqual([[], ["", ""]]);
    await loja.gravarJa();
    expect(await d.camposNoArquivo()).toEqual(["Rosa", ""]);
  });

  it("mudar e apagar o que está no arquivo também espera", async () => {
    const d = disco([nota("a"), nota("b")]);
    const loja = await abrir(d);
    loja.mudar(nota("a", "outra coisa"));
    loja.apagar("b");
    await passar(60_000);
    expect(await d.noArquivo()).toEqual(["a", "b"]);
    await loja.gravarJa();
    expect(await d.noArquivo()).toEqual(["outra coisa"]);
  });

  it("desfazer até o que está no arquivo: não há o que salvar, e o rascunho some na hora", async () => {
    const d = disco([nota("a")]);
    const loja = await abrir(d);
    loja.apagar("a");
    await passar(2000);
    expect(d.rascunho()).not.toBeNull();
    loja.desfazer();
    await passar(0);
    expect([loja.estado(), loja.porSalvar(), d.rascunho()]).toEqual(["gravado", false, null]);
  });

  it("o PDF que não aceita mudanças avisa na primeira marcação, sem que nada se escreva nele", async () => {
    const protegido = disco();
    protegido.lido = { recusa: "protegido" };
    const um = await abrir(protegido);
    um.criar(nota("a"));
    expect([um.estado(), um.motivo(), um.porSalvar()]).toEqual(["nao-aceita", "protegido", false]);
    cair();

    const soLeitura = disco();
    soLeitura.soLeitura = true;
    const outro = await abrir(soLeitura);
    outro.criar(nota("a"));
    await passar(0);
    expect([outro.estado(), outro.motivo()]).toEqual(["nao-aceita", "so-leitura"]);
    outro.criar(nota("b"));
    await passar(60_000);
    expect([soLeitura.perguntou, soLeitura.gravacoes]).toEqual([1, []]);
    // Desfeito tudo, a próxima marcação pergunta de novo: ela pode ter tirado a proteção.
    outro.desfazer();
    outro.desfazer();
    soLeitura.soLeitura = false;
    outro.criar(nota("c"));
    await passar(0);
    expect([soLeitura.perguntou, outro.estado()]).toEqual([2, "por-salvar"]);
  });

  it("salvar que falha diz por quê e não tenta sozinho; nada se perde", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("a"));
    d.falha = "trancado";
    expect(await loja.gravarJa()).toBe(false);
    expect([loja.estado(), loja.motivo(), loja.porSalvar()]).toEqual(["erro", "trancado", false]);
    d.falha = null;
    await passar(120_000);
    expect(d.gravacoes).toEqual([]);
    expect(d.rascunho()!.agora.mudancas).toHaveLength(1);
    expect(await loja.gravarJa()).toBe(true);
    expect([await d.noArquivo(), d.rascunho()]).toEqual([["a"], null]);
  });

  it("o que ela faz enquanto se salva fica por salvar", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("a"));
    d.demora = 3000;
    const salvou = loja.gravarJa();
    await passar(1000);
    loja.criar(nota("b"));
    await passar(3000);
    expect(await salvou).toBe(false);
    expect([loja.estado(), await d.noArquivo()]).toEqual(["por-salvar", ["a"]]);
    await passar(60_000);
    expect(d.rascunho()!.agora.mudancas).toEqual([{ fazer: "por", anotacao: nota("b") }]);
    expect(await d.noArquivo()).toEqual(["a"]);
  });

  it("quem passa para 'Sempre' tem gravado na hora o que faltava; quem volta a 'Perguntar', não grava mais", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("a"));
    await passar(5000);
    mudarEscolhas({ salvar: "sempre" });
    await passar(0);
    expect([await d.noArquivo(), loja.estado(), d.rascunho()]).toEqual([["a"], "gravado", null]);
    loja.criar(nota("b"));
    mudarEscolhas({ salvar: "perguntar" });
    await passar(60_000);
    expect([await d.noArquivo(), loja.estado()]).toEqual([["a"], "por-salvar"]);
    expect(d.rascunho()!.agora.mudancas).toHaveLength(1);
  });

  it("o rascunho que o disco não deixou guardar se tenta de novo, sem mexer no estado", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const d = disco();
    const cheio = vi.spyOn(d.rascunhos, "guardar").mockRejectedValueOnce(new Error("disco cheio"));
    const loja = await abrir(d);
    loja.criar(nota("a"));
    await passar(1000);
    expect([cheio.mock.calls.length, d.rascunho(), loja.estado()]).toEqual([1, null, "por-salvar"]);
    await passar(3000);
    expect(d.rascunho()!.agora.mudancas).toHaveLength(1);
  });

  it("o PDF com senha pede o rascunho cifrado, e a senha não vai nele", async () => {
    const d = disco();
    const loja = await abrir(d, "maçã7");
    loja.criar(nota("a"));
    await passar(5000);
    expect(d.guardou.mock.calls).toEqual([[true]]);
    expect(d.escrito()).not.toContain("maçã7");
  });
});

describe("fechar e abrir de novo", () => {
  it("a aba que saiu da tela sem decisão não grava: a loja nova recebe o que faltava", async () => {
    const d = disco([nota("a")]);
    const loja = await abrir(d);
    loja.criar(nota("b"));
    await loja.encerrar();
    expect([d.gravacoes, d.rascunho()!.agora.mudancas.length]).toEqual([[], 1]);
    const nova = await abrir(d);
    expect([textos(nova), nova.estado(), nova.recuperou()]).toEqual([["a", "b"], "por-salvar", false]);
    expect(d.gravacoes).toEqual([]);
    // Desfazer não a tira: ela já estava ali quando esta loja começou.
    expect(nova.podeDesfazer()).toBe(false);
  });

  it("o que ela escolheu não salvar não volta", async () => {
    const d = disco([nota("a")]);
    const loja = await abrir(d);
    loja.criar(nota("b"));
    await passar(5000);
    await loja.descartar();
    expect(d.rascunho()).toBeNull();
    loja.largar();
    const nova = await abrir(d);
    expect([textos(nova), nova.estado(), await d.noArquivo()]).toEqual([["a"], "gravado", ["a"]]);
  });

  it("descartou, mas o programa não fechou: tudo volta a valer", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("b"));
    await loja.descartar();
    expect([loja.porSalvar(), loja.descartou(), await gravarTudo()]).toEqual([false, true, true]);
    await loja.retomar();
    expect([loja.porSalvar(), d.rascunho()!.agora.mudancas.length, d.gravacoes]).toEqual([true, 1, []]);
  });

  it("gravarTudo e gravarOQueFalta não gravam; dizem se algo falhou, e se o arquivo é o que está na tela", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("a"));
    expect([await gravarOQueFalta("A.pdf"), await gravarTudo()]).toEqual([false, true]);
    expect([d.gravacoes, d.rascunho()!.agora.mudancas.length]).toEqual([[], 1]);
    d.falha = "sem-espaco";
    await loja.gravarJa();
    expect(await gravarTudo()).toBe(false);
  });
});

describe("depois de uma queda", () => {
  async function queda(d: ReturnType<typeof disco>, faz: (l: LojaNoPdf) => void) {
    const loja = await abrir(d);
    faz(loja);
    await passar(1000);
    cair();
  }

  it("tudo volta, ainda por salvar, e a pessoa pode descartar só o que voltou", async () => {
    const d = disco([nota("a"), nota("velha")], [campo("nome", { valor: ["Ana"] })]);
    await queda(d, (l) => {
      l.criar(nota("b"));
      l.mudar(nota("a", "mudada"));
      l.apagar("velha");
      l.preencher("nome", ["Rosa"]);
    });
    const loja = await abrir(d);
    expect([textos(loja), loja.campos()[0]!.valor, loja.estado(), loja.recuperou()]).toEqual([["mudada", "b"], ["Rosa"], "por-salvar", true]);
    expect(d.gravacoes).toEqual([]);
    loja.criar(nota("c"));
    loja.descartarRecuperadas();
    expect([textos(loja).sort(), loja.campos()[0]!.valor, loja.recuperou()]).toEqual([["a", "c", "velha"], ["Ana"], false]);
    await passar(1000);
    expect(d.rascunho()!.agora.mudancas).toEqual([{ fazer: "por", anotacao: nota("c") }]);
    // Descartar é um passo do desfazer.
    loja.desfazer();
    expect(textos(loja)).toEqual(["mudada", "b", "c"]);
  });

  it("caiu outra vez antes de salvar: volta de novo; salvo, não volta mais", async () => {
    const d = disco();
    await queda(d, (l) => l.criar(nota("b")));
    await queda(d, () => {});
    const loja = await abrir(d);
    expect([textos(loja), loja.recuperou()]).toEqual([["b"], true]);
    await loja.gravarJa();
    expect([loja.recuperou(), await d.noArquivo(), d.rascunho()]).toEqual([false, ["b"], null]);
  });

  it("caiu depois de salvar e antes de apagar o rascunho: nada volta em dobro, nem avisa", async () => {
    const d = disco();
    await queda(d, (l) => l.criar(nota("b")));
    d.trocar([{ ...nota("b"), criadaEm: "2026-12-23T18:00:00.000Z" }]);
    const loja = await abrir(d);
    expect([textos(loja), loja.recuperou(), loja.estado()]).toEqual([["b"], false, "gravado"]);
    await passar(1000);
    expect(d.rascunho()).toBeNull();
  });

  it("o arquivo mudou nesse meio-tempo: o que o outro programa fez fica, e o que faltava vai por cima", async () => {
    const d = disco([nota("a")]);
    await queda(d, (l) => (l.criar(nota("b")), l.apagar("a")));
    d.trocar([nota("a"), nota("de fora")]);
    const loja = await abrir(d);
    expect([textos(loja), loja.recuperou()]).toEqual([["de fora", "b"], true]);
    await loja.gravarJa();
    expect(await d.noArquivo()).toEqual(["de fora", "b"]);
  });

  it("a versão nova tem menos páginas: nada se aplica nem se apaga, e o que sobrou vai numa cópia", async () => {
    const d = disco([nota("a")]);
    await queda(d, (l) => l.criar(nota("b")));
    d.trocar([nota("a")]);
    d.lido = { paginas: 2 };
    const loja = await abrir(d);
    expect([textos(loja), loja.recuperou(), loja.estado()]).toEqual([["a"], false, "gravado"]);
    expect(loja.sobra()).toMatchObject({ tirou: "páginas", mudancas: [{ fazer: "por", anotacao: { id: "b" } }], oQue: { anotou: true } });
    // Continua guardado, também junto do que ela fizer agora, e depois de outra queda.
    loja.criar(nota("c"));
    await passar(1000);
    cair();
    const outra = await abrir(d);
    expect([textos(outra), outra.sobra()!.mudancas.length]).toEqual([["a", "c"], 1]);
    await outra.gravarJa();
    expect([await d.noArquivo(), d.rascunho()!.sobrou!.mudancas.length]).toEqual([["a", "c"], 1]);
    outra.descartarSobra();
    await passar(0);
    expect([outra.sobra(), d.rascunho()]).toEqual([null, null]);
  });

  it("a versão nova não tem mais o campo preenchido: também sobra, e diz que é o campo", async () => {
    const d = disco([], [campo("nome"), campo("rua")]);
    await queda(d, (l) => l.preencher("rua", ["das Flores"]));
    d.trocar([], [campo("nome")]);
    const loja = await abrir(d);
    expect(loja.sobra()).toMatchObject({ tirou: "campos", oQue: { anotou: false, preencheu: true } });
  });

  it("a mesma anotação, como o PDF a devolve: medidas com menos casas, horas sem os milésimos", () => {
    const antes = { quadros: [{ x1: 72.0049, y1: 1 }], criadaEm: "2026-12-23T18:00:00.123Z", texto: "ação" };
    expect(dizemOMesmo(antes, { quadros: [{ x1: 72, y1: 1.004 }], criadaEm: "2026-12-23T18:00:00Z", texto: "ação" })).toBe(true);
    for (const outra of [{ ...antes, texto: "acao" }, { ...antes, quadros: [] }, { ...antes, cor: "azul" }, { ...antes, criadaEm: "2026-12-23T18:00:02Z" }]) expect(dizemOMesmo(antes, outra)).toBe(false);
  });
});

describe("fechar a janela do programa", () => {
  let parar = () => {};
  afterEach(() => parar());
  const responder = (resposta: () => Promise<Resposta>, mostrar = () => {}) => (parar = perguntarCom(resposta, mostrar));

  it("fecha só depois da resposta; quem volta à leitura não perde nada; e só no fim se joga fora", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("a"));
    responder(async () => "voltou");
    expect([await podeFecharAJanela(), loja.porSalvar(), d.gravacoes]).toEqual([false, true, []]);
    responder(async () => ({ largar: () => loja.descartar(), voltar: () => loja.retomar() }));
    expect([await podeFecharAJanela(), d.rascunho(), d.gravacoes]).toEqual([true, null, []]);
  });

  it("fechar de novo com a pergunta aberta só a mostra", async () => {
    const d = disco();
    (await abrir(d)).criar(nota("a"));
    let responde!: (r: Resposta) => void;
    const mostrou = vi.fn();
    responder(() => new Promise((r) => (responde = r)), mostrou);
    const primeira = podeFecharAJanela();
    await passar(0);
    expect([await podeFecharAJanela(), mostrou.mock.calls.length]).toEqual([false, 1]);
    responde("voltou");
    expect(await primeira).toBe(false);
  });

  it("'feche de novo para sair assim mesmo' é só para o que falhou, e a pergunta não se pula", async () => {
    const d = disco();
    const loja = await abrir(d);
    loja.criar(nota("a"));
    const pergunta = vi.fn(async (): Promise<Resposta> => "voltou");
    responder(pergunta);
    expect([await podeFecharAJanela(), await podeFecharAJanela(), await podeFecharAJanela()]).toEqual([false, false, false]);
    expect(pergunta).toHaveBeenCalledTimes(3);
    d.falha = "trancado";
    await loja.gravarJa();
    responder(async () => ({ largar: async () => {}, voltar: async () => {} }));
    expect([await podeFecharAJanela(), await podeFecharAJanela()]).toEqual([false, true]);
    // O que falhou fica no rascunho: na próxima vez, volta.
    expect(d.rascunho()!.agora.mudancas).toHaveLength(1);
  });
});
