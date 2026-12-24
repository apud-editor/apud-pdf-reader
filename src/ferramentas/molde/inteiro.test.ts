import { expect, it, vi } from "vitest";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { motorDeMentira, bytes } from "../para-testes.ts";
import { Inteiros, type ParaInteirar } from "./inteiro.ts";

const dizer = (b: ArrayBuffer) => new TextDecoder().decode(b);
const com = (noDisco: string, paginas: number | null) => {
  const oficina: ParaInteirar = {
    ler: vi.fn(async () => {
      if (paginas === null) throw new ErroDaOficina("estragado");
      return { paginas } as Awaited<ReturnType<ParaInteirar["ler"]>>;
    }),
    remontar: vi.fn(async () => ({ pdf: bytes(String(paginas)), perdidas: [5] })),
  };
  return { oficina, inteiros: new Inteiros(motorDeMentira, async () => bytes(noDisco).buffer, oficina) };
};

it("com menos páginas do que a oficina vê, tudo passa a sair do PDF remontado, e se sabe quais se perderam", async () => {
  const { inteiros } = com("4", 6);
  const aberto = await inteiros.abrir("a.pdf");
  expect(aberto.paginas).toBe(6);
  expect(dizer(await inteiros.ler("a.pdf"))).toBe("6");
  expect(inteiros.perdidas("a.pdf")).toEqual([5]);
  await aberto.fechar();
  expect(motorDeMentira.abertos).toBe(0);
});

it("o que o PDF.js não abre, a oficina ainda pode salvar", async () => {
  const { inteiros } = com("x", 3);
  expect((await inteiros.abrir("a.pdf")).paginas).toBe(3);
});

it("o PDF bom fica como está; o que ninguém abre está estragado; o que tem senha pede a senha", async () => {
  const bom = com("4", 4);
  expect((await bom.inteiros.abrir("a.pdf")).paginas).toBe(4);
  expect(dizer(await bom.inteiros.ler("a.pdf"))).toBe("4");
  expect(bom.oficina.remontar).not.toHaveBeenCalled();
  // A oficina falhou, mas o PDF.js abriu.
  expect((await com("4", null).inteiros.abrir("a.pdf")).paginas).toBe(4);
  await expect(com("x", null).inteiros.abrir("a.pdf")).rejects.toMatchObject({ motivo: "estragado" });
  await expect(com("senha:abc:3", 3).inteiros.abrir("a.pdf")).rejects.toMatchObject({ motivo: "pede-senha" });
});
