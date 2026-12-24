import { expect, it, vi } from "vitest";
import { armarioDoComputador, armarioNaMemoria, type Armario, type Ficha } from "./armario.ts";
import { Registro, TENTATIVAS } from "./registro.ts";

const imagem = (bytes: number) => new Blob([new Uint8Array(bytes)]);
const capa = (bytes: number) => ({ largura: 300, altura: 400, cor: "", bytes });
const contar = () => "contar" as const;

it("se o arquivo mudou, o que se sabia do antigo sai", async () => {
  const armario = armarioNaMemoria();
  const r = new Registro(armario);
  await r.anotar("a", "1", { paginas: 6, capa: capa(3), texto: { bytes: 3 } }, { capa: imagem(3), texto: "sol" });
  expect(r.ler("a", "1")?.paginas).toBe(6);
  expect(r.ler("a", "2")).toBeUndefined();
  await r.anotar("a", "2", { tentativas: 1 });
  expect(r.ler("a")?.paginas).toBeUndefined();
  expect(await armario.pegar("texto", "a")).toBeUndefined();
});

it("passou do limite: saem as capas que há mais tempo não aparecem, e o texto fica", async () => {
  const armario = armarioNaMemoria();
  const r = new Registro(armario, { imagens: 100, textos: 1000 });
  for (const [i, chave] of ["velha", "meio", "nova"].entries())
    await r.anotar(chave, "1", { usada: i, capa: capa(40), texto: { bytes: 3 } }, { capa: imagem(40), texto: "sol" });
  expect(r.ler("velha")?.capa).toBeUndefined();
  expect(await armario.pegar("capa", "velha")).toBeUndefined();
  expect(await armario.pegar("texto", "velha")).toBe("sol");
  expect(r.ler("nova")?.capa).toBeDefined();
});

it("com o texto no limite, o índice sabe que deve parar", async () => {
  const r = new Registro(armarioNaMemoria(), { imagens: 100, textos: 5 });
  await r.anotar("a", "1", { texto: { bytes: 5 } }, { texto: "chuva" });
  expect(r.cheioDeTexto).toBe(true);
  await r.podar(() => false);
  expect(r.cheioDeTexto).toBe(false);
  expect(r.ler("a")).toBeUndefined();
});

it("um guardado estragado não derruba nada: as fichas sem pé nem cabeça ficam de fora", async () => {
  const armario = armarioNaMemoria();
  armario.fichas = async () => [null, 3, { chave: "sem marca" }, { chave: "boa", marca: "1", usada: 1 }] as unknown as Ficha[];
  const r = new Registro(armario);
  await r.pronto;
  expect(r.ler("sem marca")).toBeUndefined();
  expect(r.ler("boa")).toBeDefined();
});

it("sem poder ler nem gravar, o Início continua com o que está na memória", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const nao = async () => Promise.reject(new Error("disco cheio"));
  const r = new Registro({ fichas: nao, guardar: nao, pegar: nao, apagar: nao } as Armario);
  await r.pronto;
  await r.anotar("a", "1", { paginas: 6 });
  expect(r.ler("a")?.paginas).toBe(6);
});

it("sem banco no navegador, guarda na memória", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const a = armarioDoComputador();
  expect(await a.soNaMemoria?.()).toBe(true);
  await a.guardar({ chave: "a", marca: "1", usada: 1 }, { texto: "sol" });
  expect(await a.pegar("texto", "a")).toBe("sol");
});

it("um PDF que derruba o programa só o derruba duas vezes", async () => {
  const armario = armarioNaMemoria();
  for (let i = 0; i < TENTATIVAS; i++) {
    const r = new Registro(armario);
    await r.pronto;
    expect(r.daParaAbrir("a", "1")).toBe(true);
    // Começa e nunca acaba: é o que fica no disco quando o programa cai.
    void r.tentar("a", "1", () => new Promise(() => {}), contar);
    await vi.waitFor(async () => expect((await armario.fichas())[0]?.tentativas).toBe(i + 1));
  }
  const r = new Registro(armario);
  await r.pronto;
  expect(r.daParaAbrir("a", "1")).toBe(false);
  // Se o arquivo mudou, vale tentar de novo.
  expect(r.daParaAbrir("a", "2")).toBe(true);
});

it("duas visitas ao mesmo tempo ao mesmo PDF contam como uma", async () => {
  const r = new Registro(armarioNaMemoria());
  let solta = () => {};
  const presa = new Promise<void>((s) => (solta = s));
  const visita = () => r.tentar("a", "1", () => presa.then(() => ({ ficha: {} })), contar);
  const duas = Promise.all([visita(), visita()]);
  expect(r.daParaAbrir("a", "1")).toBe(true);
  solta();
  await duas;
  expect(r.ler("a", "1")?.tentativas).toBe(0);
});

it("PDF com senha não se tenta de novo; o que parou no meio, sim", async () => {
  const r = new Registro(armarioNaMemoria());
  const erra = (chave: string, fazer: "neutra" | "depois") => r.tentar(chave, "1", () => Promise.reject(new Error(chave)), () => fazer).catch(() => {});
  await erra("senha", "neutra");
  await erra("parou", "depois");
  expect(r.daParaAbrir("senha", "1")).toBe(false);
  expect(r.daParaAbrir("parou", "1")).toBe(true);
  expect(r.ler("parou", "1")?.tentativas).toBe(0);
});
