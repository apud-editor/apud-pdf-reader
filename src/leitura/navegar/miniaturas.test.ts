import { beforeEach, expect, it, vi } from "vitest";
import { ErroDaPagina } from "../../contratos/pdf.ts";
import { Miniaturas } from "./miniaturas.ts";

const espera = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const POUCO = { limite: 100 * 100 * 4 * 3, espera: 1 };
let ocupada = false;
let desenhadas: number[] = [];
beforeEach(() => {
  ocupada = false;
  desenhadas = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: () => {} } as never);
});
const pinta = async (n: number, tela: HTMLCanvasElement) => {
  desenhadas.push(n);
  tela.width = tela.height = 100;
};
const nova = (desenhar: (n: number, tela: HTMLCanvasElement, escala: number, parar?: AbortSignal) => Promise<void> = pinta, daFolha: HTMLCanvasElement | null = null) =>
  new Miniaturas({ desenhar }, { ocupada: () => ocupada, imagem: () => daFolha }, () => ({ largura: 100, altura: 100, escala: 0.2 }), POUCO);

it("enquanto a leitura precisa do computador, nenhuma miniatura é desenhada", async () => {
  const m = nova();
  ocupada = true;
  m.querer([1, 2]);
  await espera();
  expect(desenhadas).toEqual([]);
  ocupada = false;
  await espera();
  expect(desenhadas).toEqual([1, 2]);
});

it("a que está no meio para quando a leitura precisa, e volta depois", async () => {
  let vezes = 0;
  const m = nova((n, tela, _, parar) => {
    if (vezes++) return pinta(n, tela);
    return new Promise((r) => parar!.addEventListener("abort", () => r()));
  });
  m.querer([7]);
  await espera();
  ocupada = true;
  m.ceder();
  await espera();
  expect(m.tela(7)).toBeNull();
  ocupada = false;
  await espera();
  expect(m.tela(7)).not.toBeNull();
});

it("o que a folha já desenhou serve, sem pedir nada ao motor", async () => {
  const folha = Object.assign(document.createElement("canvas"), { width: 1000, height: 500 });
  const m = nova(pinta, folha);
  m.querer([1]);
  await espera();
  expect(desenhadas).toEqual([]);
  expect([m.tela(1)!.width, m.tela(1)!.height]).toEqual([100, 50]);
});

it("não passa do limite de memória, e larga as que estão mais longe", async () => {
  const m = nova();
  for (const n of [1, 2, 3, 4, 5]) (m.querer([n]), await espera(5));
  expect(m.memoria()).toBe(POUCO.limite);
  expect([1, 2, 3, 4, 5].filter((n) => m.tela(n))).toEqual([3, 4, 5]);
});

it("a página que não abre fica em branco, e as outras seguem", async () => {
  const m = nova(async (n, tela) => {
    if (n === 1) throw new ErroDaPagina(1);
    await pinta(n, tela);
  });
  m.querer([1, 2]);
  await espera();
  expect(m.tela(1)).toBeNull();
  expect(m.tela(2)).not.toBeNull();
});

it("fechar solta a memória toda", async () => {
  const m = nova();
  m.querer([1, 2]);
  await espera();
  m.fechar();
  expect(m.memoria()).toBe(0);
});
