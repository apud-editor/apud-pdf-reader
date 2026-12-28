import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import exemplo from "../../testes/contratos/anotacoes.json";
import type { Anotacao, Nota } from "../contratos/anotacoes.ts";
import type { Formulario } from "../contratos/formulario.ts";
import { campo, formularioDe } from "../formulario/para-testes.ts";
import { abrirLoja, aJanelaFicou, gravarOQueFalta, podeFecharAJanela, type LojaNoPdf } from "./loja-no-pdf.ts";
import { ErroDaOficina, oficinaDeMentira, type Motivo, type Mudanca, type Oficina } from "./oficina.ts";

const nota = (id: string, texto = id): Nota => ({
  tipo: "nota", id, autor: "Joana", criadaEm: "2026-12-23T18:00:00Z", mudadaEm: "2026-12-23T18:00:00Z", deFora: false, pagina: 1, texto,
});

/** A de mentira, que conta as gravações, demora e falha quando se pede. */
function prova(inicio: Anotacao[] = [], formulario?: Formulario & { recusa: Motivo | null }) {
  const base = oficinaDeMentira({ "a.pdf": inicio }, async () => formulario);
  const p = {
    gravacoes: [] as Mudanca[][],
    demora: 0,
    falha: null as Motivo | null,
    /** O id de uma anotação que a oficina não aceita. */
    defeito: "",
    oficina: null as unknown as Oficina,
    camposNoArquivo: async () => Object.fromEntries((await base.ler("a.pdf", "")).formulario!.campos.map((c) => [c.id, c.valor.join()])),
    noArquivo: async () => (await base.ler("a.pdf", "")).anotacoes.map((a) => ("texto" in a ? a.texto : a.id)),
  };
  p.oficina = {
    ...base,
    async gravar(caminho, senha, marca, mudancas) {
      const { falha } = p;
      if (p.demora) await new Promise((r) => setTimeout(r, p.demora));
      if (falha) throw new ErroDaOficina(falha);
      if (mudancas.some((m) => m.fazer === "por" && m.anotacao.id === p.defeito)) throw new ErroDaOficina("pedido-errado");
      p.gravacoes.push([...mudancas]);
      return base.gravar(caminho, senha, marca, mudancas);
    },
  };
  return p;
}

let abertas: LojaNoPdf[] = [];
const abrir = async (p: ReturnType<typeof prova>) => {
  const loja = await abrirLoja("a.pdf", "", p.oficina);
  abertas.push(loja);
  return loja;
};
const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms);

// Quem salva sempre: o leitor grava sozinho. O que muda para quem escolheu "Perguntar" está em perguntar*.test.
beforeEach(() => mudarEscolhas({ salvar: "sempre" }));
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  for (const l of abertas) l.largar();
  abertas = [];
  vi.useRealTimers();
});

it("mostra o que está no arquivo, sem gravar nada", async () => {
  const p = prova(exemplo as Anotacao[]);
  const loja = await abrir(p);
  expect(loja.lista()).toEqual(exemplo);
  await passar(60_000);
  expect(p.gravacoes).toEqual([]);
  expect(loja.estado()).toBe("gravado");
});

it("mudanças rápidas viram uma gravação só", async () => {
  const p = prova();
  const loja = await abrir(p);
  loja.criar(nota("a", "L"));
  for (const texto of ["Le", "Lev", "Leva", "Levar"]) {
    expect(loja.estado()).toBe("gravando");
    await passar(100);
    loja.mudar(nota("a", texto));
  }
  loja.criar(nota("b"));
  await passar(2000);
  expect(p.gravacoes).toHaveLength(1);
  expect(await p.noArquivo()).toEqual(["Levar", "b"]);
  expect(loja.estado()).toBe("gravado");
});

it("quem não para de escrever também tem o texto gravado", async () => {
  const p = prova();
  const loja = await abrir(p);
  loja.criar(nota("a", ""));
  for (let i = 0; i < 120; i++) {
    await passar(100);
    loja.mudar(nota("a", `letra ${i}`));
  }
  expect(p.gravacoes.length).toBeGreaterThanOrEqual(2);
  expect(p.gravacoes.length).toBeLessThanOrEqual(3);
});

it("desfazer antes de gravar não grava nada, e depois de gravar volta o arquivo ao que era", async () => {
  const p = prova([nota("a")]);
  const loja = await abrir(p);
  loja.apagar("a");
  loja.desfazer();
  expect(loja.estado()).toBe("gravado");
  await passar(60_000);
  expect(p.gravacoes).toEqual([]);

  loja.apagar("a");
  await passar(1000);
  expect(await p.noArquivo()).toEqual([]);
  loja.desfazer();
  await passar(1000);
  expect(await p.noArquivo()).toEqual(["a"]);
});

it("desfazer enquanto grava também chega ao arquivo", async () => {
  const p = prova();
  p.demora = 500;
  const loja = await abrir(p);
  loja.criar(nota("a"));
  await passar(900); // gravando
  loja.desfazer();
  expect(loja.estado()).toBe("gravando");
  await passar(5000);
  expect(await p.noArquivo()).toEqual([]);
  expect(loja.estado()).toBe("gravado");
});

it("diz na hora que não gravou, tenta de novo sozinha e volta a gravado", async () => {
  const p = prova();
  p.falha = "trancado";
  const loja = await abrir(p);
  const estados: string[] = [];
  loja.ouvir(() => estados.at(-1) !== loja.estado() && estados.push(loja.estado()));
  loja.criar(nota("a"));
  await passar(1000);
  expect([loja.estado(), loja.motivo()]).toEqual(["erro", "trancado"]);
  await passar(10_000);
  p.falha = null;
  await passar(60_000);
  expect(await p.noArquivo()).toEqual(["a"]);
  // Não pisca a cada tentativa.
  expect(estados).toEqual(["gravando", "erro", "gravado"]);
  expect(loja.motivo()).toBeNull();
});

it("o que mudou no disco não se atropela nem se insiste, e nada some da tela", async () => {
  const p = prova();
  const loja = await abrir(p);
  await p.oficina.gravar("a.pdf", "", "0", [{ fazer: "por", anotacao: nota("de outro programa") }]);
  loja.criar(nota("a"));
  await passar(120_000);
  expect([loja.estado(), loja.motivo()]).toEqual(["erro", "mudou-no-disco"]);
  expect(await p.noArquivo()).toEqual(["de outro programa"]);
  expect(loja.lista()).toEqual([nota("a")]);
});

it("o PDF que não aceita diz logo, sem tentar", async () => {
  const p = prova();
  const ler = p.oficina.ler;
  p.oficina.ler = async (c, s) => ({ ...(await ler(c, s)), recusa: "assinado" });
  const loja = await abrir(p);
  expect([loja.estado(), loja.recusa]).toEqual(["gravado", "assinado"]);
  loja.criar(nota("a"));
  expect([loja.estado(), loja.motivo()]).toEqual(["nao-aceita", "assinado"]);
  await passar(60_000);
  expect(p.gravacoes).toEqual([]);
  loja.desfazer();
  expect(loja.estado()).toBe("gravado");
});

it("só leitura: não insiste, mas a mudança seguinte tenta de novo", async () => {
  const p = prova();
  p.falha = "so-leitura";
  const loja = await abrir(p);
  loja.criar(nota("a"));
  await passar(60_000);
  expect([loja.estado(), loja.motivo()]).toEqual(["nao-aceita", "so-leitura"]);
  p.falha = null;
  loja.criar(nota("b"));
  await passar(1000);
  expect(await p.noArquivo()).toEqual(["a", "b"]);
  expect(loja.estado()).toBe("gravado");
});

it("uma anotação com defeito não impede as outras", async () => {
  const p = prova();
  p.defeito = "ruim";
  const loja = await abrir(p);
  for (const id of ["a", "ruim", "b"]) loja.criar(nota(id));
  await passar(1000);
  expect(await p.noArquivo()).toEqual(["a", "b"]);
  expect([loja.estado(), loja.motivo()]).toEqual(["erro", "pedido-errado"]);
  loja.apagar("ruim");
  expect(loja.estado()).toBe("gravado");
});

it("a de outro programa se apaga, mas não se muda", async () => {
  const deFora = { ...nota("fora-3-0"), deFora: true };
  const p = prova([deFora]);
  const loja = await abrir(p);
  expect(() => loja.mudar({ ...deFora, texto: "outro" })).toThrow();
  loja.apagar(deFora.id);
  await passar(1000);
  expect(await p.noArquivo()).toEqual([]);
});

it("fechar grava o que falta, e abrir de novo lê o que ficou", async () => {
  const p = prova();
  p.demora = 300;
  const loja = await abrir(p);
  loja.criar(nota("a"));
  const fechando = loja.fechar();
  const outra = abrir(p);
  await passar(1000);
  expect(await fechando).toBe(true);
  expect((await outra).lista()).toEqual([nota("a")]);
  expect(await outra).not.toBe(loja);
});

it("se não conseguiu gravar ao fechar, abrir de novo devolve o que não foi gravado", async () => {
  const p = prova();
  p.falha = "sumiu";
  const loja = await abrir(p);
  loja.criar(nota("a"));
  expect(await loja.fechar()).toBe(false);
  expect(await abrir(p)).toBe(loja);
  loja.largar();
  p.falha = null;
  expect((await abrir(p)).lista()).toEqual([]);
});

it("a janela só fecha com tudo gravado, ou se a pessoa insistir", async () => {
  const p = prova();
  const loja = await abrir(p);
  expect(await podeFecharAJanela()).toBe(true);
  loja.criar(nota("a"));
  expect(await podeFecharAJanela()).toBe(true);
  expect(await p.noArquivo()).toEqual(["a"]);

  p.falha = "sem-espaco";
  loja.criar(nota("b"));
  expect(await podeFecharAJanela()).toBe(false);
  expect(loja.estado()).toBe("erro");
  expect(await podeFecharAJanela()).toBe(true);
});

it("o que se anota depois do aviso pede outro aviso, e não some com a janela", async () => {
  const p = prova();
  const loja = await abrir(p);
  p.falha = "sem-espaco";
  loja.criar(nota("a"));
  expect(await podeFecharAJanela()).toBe(false);
  loja.criar(nota("b"));
  expect(await podeFecharAJanela()).toBe(false);
  expect(await podeFecharAJanela()).toBe(true);
});

it("a janela não espera para sempre por um disco preso", async () => {
  const p = prova();
  p.demora = 1_000_000;
  const loja = await abrir(p);
  loja.criar(nota("a"));
  const pode = podeFecharAJanela();
  await passar(10_000);
  expect(await pode).toBe(false);
  // Deixa a espera acabar, para não sobrar para o próximo teste.
  await passar(1_000_000);
  expect(await podeFecharAJanela()).toBe(true);
});

it("gravar na versão nova: fica o que o outro programa fez, e entra só o que faltava", async () => {
  const p = prova([nota("a"), nota("b")]);
  const loja = await abrir(p);
  // Outro programa apagou a "b" e pôs a "c".
  const { marca } = await p.oficina.ler("a.pdf", "");
  await p.oficina.gravar("a.pdf", "", marca, [{ fazer: "apagar", id: "b" }, { fazer: "por", anotacao: nota("c") }]);
  loja.criar(nota("d"));
  loja.mudar({ ...nota("a"), texto: "a mudada" });
  await passar(1000);
  expect(loja.motivo()).toBe("mudou-no-disco");
  expect(await p.noArquivo()).toEqual(["a", "c"]);
  await expect(loja.gravarNaVersaoNova()).resolves.toBe(true);
  expect((await p.noArquivo()).sort()).toEqual(["a mudada", "c", "d"]);
  expect(loja.lista().map((a) => a.id).sort()).toEqual(["a", "c", "d"]);
  expect([loja.estado(), loja.motivo(), loja.podeDesfazer()]).toEqual(["gravado", null, false]);
});

it("a versão nova que não se lê deixa tudo como estava, por gravar", async () => {
  const p = prova();
  const loja = await abrir(p);
  loja.criar(nota("a"));
  p.falha = "mudou-no-disco";
  await passar(1000);
  p.oficina.ler = async () => Promise.reject(new ErroDaOficina("sumiu"));
  await expect(loja.gravarNaVersaoNova()).resolves.toBe(false);
  expect(loja.lista().map((a) => a.id)).toEqual(["a"]);
  expect(loja.estado()).toBe("erro");
});

it("quando a janela não fecha, quem está na tela fica sabendo", async () => {
  const p = prova();
  const loja = await abrir(p);
  const aviso = vi.fn();
  aJanelaFicou.add(aviso);
  loja.criar(nota("a"));
  p.falha = "trancado";
  await expect(podeFecharAJanela()).resolves.toBe(false);
  expect(aviso).toHaveBeenCalledTimes(1);
  aJanelaFicou.delete(aviso);
  p.falha = null;
  await expect(podeFecharAJanela()).resolves.toBe(true);
});

it("quem vai ler o PDF do disco grava antes o que falta, e fica sabendo se não deu", async () => {
  const p = prova();
  const loja = await abrir(p);
  loja.criar(nota("1", "grifei agora"));
  expect(await gravarOQueFalta("A.pdf")).toBe(true);
  expect(await p.noArquivo()).toEqual(["grifei agora"]);
  p.falha = "so-leitura";
  loja.criar(nota("2"));
  expect(await gravarOQueFalta("a.pdf")).toBe(false);
  // Um PDF que não está aberto não tem o que gravar.
  expect(await gravarOQueFalta("outro.pdf")).toBe(true);
});

const doisCampos = () => formularioDe(campo("nome"), campo("cidade", { valor: ["Itajaí"] }), campo("senha", { senha: true }));

it("os campos vão na mesma gravação das anotações, e o que voltou ao que era não se grava", async () => {
  const p = prova([], doisCampos());
  const loja = await abrir(p);
  loja.preencher("nome", ["An"]);
  loja.criar(nota("a"));
  loja.preencher("nome", ["Ana"]);
  loja.preencher("cidade", []);
  loja.preencher("cidade", ["Itajaí"]);
  await passar(1000);
  expect(p.gravacoes).toEqual([[{ fazer: "por", anotacao: nota("a") }, { fazer: "preencher", campo: "nome", valor: ["Ana"] }]]);
  expect([loja.estado(), await p.camposNoArquivo()]).toEqual(["gravado", { nome: "Ana", cidade: "Itajaí", senha: "" }]);
  // Ao abrir, era outro: é o que falta ao PDF que está na memória.
  expect([loja.falta(), loja.faltaAoAbrir()]).toEqual([[], p.gravacoes[0]]);
  while (loja.podeDesfazer()) loja.desfazer();
  await passar(1000);
  expect([await p.camposNoArquivo(), await p.noArquivo()]).toEqual([{ nome: "", cidade: "Itajaí", senha: "" }, []]);
});

it("preencher e anotar depressa, alternando, com o disco lento: tudo chega ao arquivo", async () => {
  const p = prova([], doisCampos());
  p.demora = 300;
  const loja = await abrir(p);
  for (let i = 0; i < 60; i++) {
    loja.preencher("nome", [`letra ${i}`]);
    await passar(70);
    loja.criar(nota(`n${i}`));
    await passar(i % 9 ? 40 : 900);
    if (i % 7 === 3) loja.preencher("cidade", [`cidade ${i}`]);
  }
  const [fechou] = await Promise.all([loja.fechar(), passar(2000)]);
  expect([fechou, await p.camposNoArquivo()]).toEqual([true, { nome: "letra 59", cidade: "cidade 59", senha: "" }]);
  expect(await p.noArquivo()).toHaveLength(60);
});

it("a senha de um campo fica na tela, e nunca vai para o arquivo nem falta a ele", async () => {
  const p = prova([], doisCampos());
  const loja = await abrir(p);
  loja.preencher("senha", ["segredo"]);
  await passar(10_000);
  expect([p.gravacoes, loja.estado(), loja.falta(), loja.faltaAoAbrir()]).toEqual([[], "gravado", [], []]);
  expect(loja.campos()[2]!.valor).toEqual(["segredo"]);
});

it("quem fez o PDF deixa preencher e não anotar: o campo se grava, a anotação não, e o aviso fala só dela", async () => {
  const p = prova([], doisCampos());
  p.oficina.ler = async () => ({ marca: "0", paginas: 1, anotacoes: [], recusa: "protegido", noPdfJs: {}, formulario: doisCampos() });
  const loja = await abrir(p);
  loja.preencher("nome", ["Ana"]);
  expect(loja.estado()).toBe("gravando");
  await passar(1000);
  expect([loja.estado(), p.gravacoes.length]).toEqual(["gravado", 1]);
  loja.criar(nota("a"));
  loja.preencher("nome", ["Ana Lúcia"]);
  expect([loja.estado(), loja.motivo(), loja.oQueFalta()]).toEqual(["nao-aceita", "protegido", { anotou: true, preencheu: false, soSePreenche: true }]);
  await passar(60_000);
  expect(p.gravacoes.slice(1)).toEqual([[{ fazer: "preencher", campo: "nome", valor: ["Ana Lúcia"] }]]);
  expect(await loja.gravarJa()).toBe(false);
});

it("o PDF que não deixa preencher diz logo, sem tentar", async () => {
  const p = prova([], { ...doisCampos(), recusa: "assinado" });
  const loja = await abrir(p);
  loja.preencher("nome", ["Ana"]);
  expect([loja.estado(), loja.motivo(), loja.oQueFalta()]).toEqual(["nao-aceita", "assinado", { anotou: false, preencheu: true, soSePreenche: false }]);
  await passar(60_000);
  expect(p.gravacoes).toEqual([]);
  // A cópia leva o que não se gravou.
  expect(loja.falta()).toEqual([{ fazer: "preencher", campo: "nome", valor: ["Ana"] }]);
});

it("quem vai ler o PDF do disco espera também pelos campos", async () => {
  const p = prova([], doisCampos());
  const loja = await abrir(p);
  loja.preencher("nome", ["Ana"]);
  expect(await gravarOQueFalta("A.PDF")).toBe(true);
  expect((await p.camposNoArquivo()).nome).toBe("Ana");
});

it("gravar na versão nova: entra só o campo que faltava, e se ele não existe mais nada se grava", async () => {
  const p = prova([], doisCampos());
  const loja = await abrir(p);
  const { marca } = await p.oficina.ler("a.pdf", "");
  await p.oficina.gravar("a.pdf", "", marca, [{ fazer: "preencher", campo: "cidade", valor: ["Lages"] }]);
  loja.preencher("nome", ["Ana"]);
  await passar(1000);
  expect(loja.motivo()).toBe("mudou-no-disco");
  const { ler } = p.oficina;
  p.oficina.ler = async (...a) => ({ ...(await ler(...a)), formulario: formularioDe(campo("cidade", { valor: ["Lages"] })) });
  expect([await loja.gravarNaVersaoNova(), loja.perdeuCampos(), loja.campos()[0]!.valor]).toEqual([false, true, ["Ana"]]);
  p.oficina.ler = ler;
  expect([await loja.gravarNaVersaoNova(), loja.perdeuCampos()]).toEqual([true, false]);
  expect(await p.camposNoArquivo()).toEqual({ nome: "Ana", cidade: "Lages", senha: "" });
});
