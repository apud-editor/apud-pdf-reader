// O que se diz a quem está anotando quando algo não vai para o arquivo.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tirarAviso, type Aviso } from "../../pecas/Aviso.tsx";
import { abrirLoja, aJanelaFicou } from "../../ponte/loja-no-pdf.ts";
import { ErroDaOficina, MOTIVOS, oficinaDeMentira, type Motivo } from "../../ponte/oficina.ts";
import { porqueNaoGravou, vigiarAGravacao } from "./gravacao.ts";
import { LojaDaAba } from "./loja-da-aba.ts";
import { grifo } from "./para-testes.ts";

const tela = vi.hoisted(() => ({ avisos: [] as Aviso[] }));
vi.mock("../../pecas/Aviso.tsx", () => ({
  avisar: (a: Aviso) => void (tela.avisos = [...tela.avisos.filter((x) => x.id !== a.id), a]),
  tirarAviso: (id: string) => void (tela.avisos = tela.avisos.filter((x) => x.id !== id)),
  estaAvisando: (id: string) => tela.avisos.some((x) => x.id === id),
}));

const COPIA = "Salvar uma cópia…";
let quantos = 0;
const parar: (() => void)[] = [];
async function prova({ falhaAoLer = null as Motivo | null } = {}) {
  const caminho = `g${++quantos}.pdf`;
  const base = oficinaDeMentira();
  const p = {
    falha: null as Motivo | null,
    falhaAoLer,
    nome: undefined as string | undefined,
    paginas: 3,
    abriu: vi.fn(),
    copiou: vi.fn(),
    loja: null as unknown as LojaDaAba,
    vigia: null as unknown as ReturnType<typeof vigiarAGravacao>,
    oficina: base,
    caminho,
  };
  p.oficina = {
    ...base,
    ler: async (...a) => (p.falhaAoLer ? Promise.reject(new ErroDaOficina(p.falhaAoLer)) : { ...(await base.ler(...a)), paginas: p.paginas, recusa: p.falha === "protegido" ? "protegido" : null }),
    gravar: async (...a) => (p.falha ? Promise.reject(new ErroDaOficina(p.falha)) : base.gravar(...a)),
  };
  p.loja = new LojaDaAba(caminho, undefined, (c, s) => abrirLoja(c, s, p.oficina));
  await p.loja.pronta();
  p.vigia = vigiarAGravacao({ loja: p.loja, nome: () => p.nome, abrirDeNovo: p.abriu, salvarCopia: p.copiou });
  parar.push(p.vigia.parar, () => p.loja.largar());
  return p;
}
const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const naTela = () => tela.avisos.map((a) => [a.texto, ...(a.acoes ?? []).map((x) => x.nome)]);
const fazer = async (nome: string) => (tela.avisos.flatMap((a) => a.acoes ?? []).find((x) => x.nome === nome)!.aoClicar(), passar(0));

beforeEach(() => (vi.useFakeTimers(), void (tela.avisos = [])));
afterEach(() => (parar.splice(0).forEach((f) => f()), vi.useRealTimers()));

it("tudo gravado: não diz nada", async () => {
  const p = await prova();
  p.loja.criar(grifo("a"));
  await passar(1000);
  expect(naTela()).toEqual([]);
});

it.each<[Motivo, string]>([
  ["caiu", "Suas anotações não foram gravadas."],
  ["so-leitura", "O Windows não deixa mudar este PDF. Suas anotações não foram gravadas."],
  ["trancado", "Outro programa está usando este PDF. Suas anotações não foram gravadas."],
  ["sem-espaco", "O disco está cheio. Suas anotações não foram gravadas."],
  ["sumiu", "Este PDF não está mais na pasta em que estava. Suas anotações não foram gravadas."],
])("%s: diz o motivo e oferece tentar de novo; quando grava, o aviso sai", async (falha, texto) => {
  const p = await prova();
  p.falha = falha;
  p.loja.criar(grifo("a"));
  await passar(1000);
  expect(naTela()).toEqual([[texto, "Tentar de novo", COPIA]]);
  expect(tela.avisos[0]!.naoGravou).toBe(true);
  await fazer("Tentar de novo");
  expect(naTela()).toHaveLength(1);
  p.falha = null;
  await fazer("Tentar de novo");
  expect([naTela(), p.loja.falta()]).toEqual([[], false]);
});

it("o PDF que não aceita: diz já na primeira anotação, e a saída é uma cópia", async () => {
  const p = await prova();
  p.falha = "protegido";
  const outra = new LojaDaAba(p.caminho, undefined, (c, s) => abrirLoja(c, s, p.oficina));
  await outra.pronta();
  const v = vigiarAGravacao({ loja: outra, nome: () => undefined, abrirDeNovo: () => {}, salvarCopia: () => {} });
  expect(naTela()).toEqual([]);
  outra.criar(grifo("a"));
  expect(naTela()).toEqual([["Este PDF não aceita mudanças. Suas anotações não foram gravadas.", COPIA]]);
  (v.parar(), outra.largar());
});

it("outro programa mudou o arquivo: não grava por cima; na versão nova entra só o que faltava, e o PDF se abre de novo", async () => {
  const p = await prova();
  const { marca } = await p.oficina.ler(p.caminho, "");
  await p.oficina.gravar(p.caminho, "", marca, [{ fazer: "por", anotacao: grifo("dele") }]);
  p.loja.criar(grifo("minha"));
  await passar(1000);
  expect(naTela()).toEqual([["Outro programa mudou este PDF. Suas anotações não foram gravadas.", "Gravar na versão nova", COPIA]]);
  expect((await p.oficina.ler(p.caminho, "")).anotacoes.map((a) => a.id)).toEqual(["dele"]);
  await fazer("Gravar na versão nova");
  expect((await p.oficina.ler(p.caminho, "")).anotacoes.map((a) => a.id)).toEqual(["dele", "minha"]);
  expect([naTela(), p.abriu.mock.calls.length]).toEqual([[], 1]);
});

it("a versão nova tem menos páginas: nada se grava nela, e o que a pessoa escreveu vai para uma cópia", async () => {
  const p = await prova();
  const { marca } = await p.oficina.ler(p.caminho, "");
  await p.oficina.gravar(p.caminho, "", marca, [{ fazer: "por", anotacao: grifo("dele") }]);
  p.loja.criar(grifo("minha"));
  await passar(1000);
  p.paginas = 2;
  await fazer("Gravar na versão nova");
  expect(naTela()).toEqual([["Outro programa tirou páginas deste PDF. Suas anotações não foram gravadas.", COPIA]]);
  expect((await p.oficina.ler(p.caminho, "")).anotacoes.map((a) => a.id)).toEqual(["dele"]);
  expect([p.loja.lista().map((a) => a.id), p.loja.falta(), p.abriu.mock.calls.length]).toEqual([["minha"], true, 0]);
  await fazer(COPIA);
  expect(p.copiou).toHaveBeenCalledOnce();
});

it("não leu as anotações: avisa ao abrir, e tentar de novo resolve", async () => {
  const p = await prova({ falhaAoLer: "caiu" });
  expect(naTela()).toEqual([["Não deu para abrir as anotações deste PDF. O que você anotar nele não será gravado.", "Tentar de novo", COPIA]]);
  await fazer("Tentar de novo");
  expect(naTela()).toHaveLength(1);
  p.falhaAoLer = null;
  await fazer("Tentar de novo");
  expect(naTela()).toEqual([]);
});

it("com outra aba na frente, o aviso diz o nome do PDF; o que a pessoa fechou não volta sozinho", async () => {
  const p = await prova();
  p.falha = "trancado";
  p.loja.criar(grifo("a"));
  await passar(1000);
  p.nome = "horta";
  p.vigia.trocarDeAba();
  expect(naTela()[0]![0]).toBe("Outro programa está usando “horta”. Suas anotações não foram gravadas.");
  tirarAviso(tela.avisos[0]!.id!);
  p.vigia.trocarDeAba();
  expect(naTela()).toEqual([]);
});

it("a janela não fechou por causa dele: diz, mesmo que o aviso já tenha sido fechado", async () => {
  const [p, limpo] = [await prova(), await prova()];
  p.falha = "caiu";
  p.loja.criar(grifo("a"));
  await passar(1000);
  tirarAviso(tela.avisos[0]!.id!);
  for (const f of aJanelaFicou) f();
  expect(limpo.loja.falta()).toBe(false);
  expect(naTela()).toEqual([["Suas anotações não foram gravadas. Para sair assim mesmo, feche a janela de novo.", COPIA]]);
});

it("todo motivo tem uma frase inteira", () => {
  for (const m of MOTIVOS) for (const nome of [undefined, "horta"]) expect(porqueNaoGravou(m, nome)).toMatch(/^[A-Z“].*não foram gravadas\.$/);
});
