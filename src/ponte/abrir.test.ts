import { describe, expect, it, vi } from "vitest";
import { criarAbrirDeFora, type FonteDeFora } from "./abrir.ts";
import type { ArquivoEscolhido } from "./index.ts";

const pdf = (nome: string): ArquivoEscolhido => ({ caminho: `C:\\Meus PDFs\\${nome}`, nome });

/** O programa de mentira: uma fila e um aviso. */
function programa(...jaEsperando: ArquivoEscolhido[]) {
  const fila = [...jaEsperando];
  let avisar = () => {};
  const fonte: FonteDeFora = {
    pegar: async () => fila.splice(0),
    vigiar: async (chegou) => {
      avisar = chegou;
    },
  };
  return {
    fonte,
    fila,
    chegar(...novos: ArquivoEscolhido[]) {
      fila.push(...novos);
      avisar();
    },
  };
}

const assentar = () => new Promise((r) => setTimeout(r));

describe("abrir de fora", () => {
  it("entrega o que já esperava e depois os próximos, na ordem", async () => {
    const p = programa(pdf("um.pdf"), pdf("relatório de João.pdf"));
    const ouvinte = vi.fn();
    criarAbrirDeFora(p.fonte)(ouvinte);
    await assentar();
    p.chegar(pdf("três.pdf"));
    await assentar();
    expect(ouvinte.mock.calls.map(([a]) => a)).toEqual([[pdf("um.pdf"), pdf("relatório de João.pdf")], [pdf("três.pdf")]]);
  });

  it("não perde nada quando quem ouve sai e volta antes da resposta (modo estrito do React)", async () => {
    const p = programa(pdf("um.pdf"));
    const aoAbrir = criarAbrirDeFora(p.fonte);
    const primeiro = vi.fn();
    const segundo = vi.fn();
    aoAbrir(primeiro)();
    aoAbrir(segundo);
    await assentar();
    expect(primeiro).not.toHaveBeenCalled();
    expect(segundo).toHaveBeenCalledExactlyOnceWith([pdf("um.pdf")]);
  });

  it("guarda o que chega sem ninguém ouvindo", async () => {
    const p = programa();
    const aoAbrir = criarAbrirDeFora(p.fonte);
    const parar = aoAbrir(() => {});
    await assentar();
    parar();
    p.chegar(pdf("um.pdf"));
    await assentar();
    const ouvinte = vi.fn();
    aoAbrir(ouvinte);
    expect(ouvinte).toHaveBeenCalledExactlyOnceWith([pdf("um.pdf")]);
  });

  it("se não conseguir ligar, tenta de novo da próxima vez", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = programa(pdf("um.pdf"));
    const vigiar = vi.fn(p.fonte.vigiar).mockRejectedValueOnce(new Error("ainda não"));
    const aoAbrir = criarAbrirDeFora({ ...p.fonte, vigiar });
    const ouvinte = vi.fn();
    aoAbrir(ouvinte);
    await assentar();
    expect(p.fila).toHaveLength(1);
    aoAbrir(ouvinte);
    await assentar();
    expect(ouvinte).toHaveBeenCalledExactlyOnceWith([pdf("um.pdf")]);
    erro.mockRestore();
  });

  it("quem arruma as abas pega antes os que já esperavam, e eles não chegam de novo", async () => {
    const p = programa(pdf("um.pdf"));
    const deFora = criarAbrirDeFora(p.fonte);
    expect(await deFora.pegar()).toEqual([pdf("um.pdf")]);
    const ouvinte = vi.fn();
    deFora(ouvinte);
    await assentar();
    expect(ouvinte).not.toHaveBeenCalled();
    p.chegar(pdf("dois.pdf"));
    await assentar();
    expect(ouvinte.mock.calls).toEqual([[[pdf("dois.pdf")]]]);
  });
});
