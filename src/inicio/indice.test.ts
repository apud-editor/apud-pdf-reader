import { expect, it, vi } from "vitest";
import { armarioNaMemoria } from "./armario.ts";
import type { ComCapa } from "./capas.ts";
import { Indice } from "./indice.ts";
import { Registro } from "./registro.ts";

const pdf = (chave: string, mais: Partial<ComCapa> = {}): ComCapa => ({ chave, caminho: chave, marca: "1-1", ...mais });

function montar() {
  const armario = armarioNaMemoria();
  const registro = new Registro(armario);
  const ocupado = { sim: false };
  const lendo: string[] = [];
  let espera: Promise<void> = Promise.resolve();
  const ler = vi.fn(async (caminho: string, _comCapa: boolean, sinal: AbortSignal) => {
    lendo.push(caminho);
    await Promise.race([espera, new Promise((_, nao) => sinal.addEventListener("abort", () => nao(sinal.reason)))]);
    return { paginas: ["Água", caminho], quantas: 2 };
  });
  const ficha = async (caminho: string) => ({ caminho, nome: caminho, tamanho: 1, mudou: 1, naNuvem: caminho === "nuvem" });
  const indice = new Indice({ registro, ficha, ler, ocupado: () => ocupado.sim, descanso: 1, comeco: 0 });
  return { armario, registro, indice, ler, lendo, ocupado, prender: (p: Promise<void>) => (espera = p) };
}
const parado = (indice: Indice, lendo: string[], quantos: number) => vi.waitFor(() => expect(lendo).toHaveLength(quantos)).then(() => new Promise((r) => setTimeout(r, 20)));

it("lê um por vez, na ordem, e guarda o texto simplificado", async () => {
  const { armario, registro, indice, lendo } = montar();
  indice.cuidarDe([pdf("a"), pdf("b")]);
  indice.ligar();
  await parado(indice, lendo, 2);
  expect(lendo).toEqual(["a", "b"]);
  expect(await armario.pegar("texto", "a")).toBe("agua\fa");
  expect(registro.ler("b")).toMatchObject({ paginas: 2, tentativas: 0, texto: { bytes: 6 } });
});

it("para na hora quando a pessoa vai ler, e recomeça na volta, sem culpar o PDF", async () => {
  const { registro, indice, lendo, prender } = montar();
  prender(new Promise(() => {}));
  indice.cuidarDe([pdf("a")]);
  indice.ligar();
  await parado(indice, lendo, 1);
  indice.pausar();
  await new Promise((r) => setTimeout(r, 20));
  expect(registro.ler("a")).toMatchObject({ tentativas: 0 });
  expect(registro.ler("a")?.texto).toBeUndefined();
  prender(Promise.resolve());
  indice.ligar();
  await parado(indice, lendo, 2);
  expect(registro.ler("a")?.texto).toBeDefined();
});

it("espera as capas que a pessoa está vendo", async () => {
  const { indice, lendo, ocupado } = montar();
  ocupado.sim = true;
  indice.cuidarDe([pdf("a")]);
  indice.ligar();
  await new Promise((r) => setTimeout(r, 30));
  expect(lendo).toEqual([]);
  ocupado.sim = false;
  await parado(indice, lendo, 1);
});

it("não abre o que está só na nuvem", async () => {
  const { indice, lendo } = montar();
  indice.cuidarDe([pdf("a", { naNuvem: true }), pdf("nuvem", { marca: undefined }), pdf("b")]);
  indice.ligar();
  await parado(indice, lendo, 1);
  expect(lendo).toEqual(["b"]);
});

it("um que não se deixa ler não para a fila nem se repete", async () => {
  const { indice, ler, lendo } = montar();
  ler.mockImplementationOnce(async (c) => {
    lendo.push(c);
    throw "sumiu";
  });
  indice.cuidarDe([pdf("a"), pdf("b")]);
  indice.ligar();
  await parado(indice, lendo, 2);
  expect(lendo).toEqual(["a", "b"]);
});

it("chegou PDF novo: volta a trabalhar", async () => {
  const { indice, lendo } = montar();
  indice.cuidarDe([pdf("a")]);
  indice.ligar();
  await parado(indice, lendo, 1);
  indice.cuidarDe([pdf("a"), pdf("b")]);
  await parado(indice, lendo, 2);
  expect(lendo).toEqual(["a", "b"]);
});
