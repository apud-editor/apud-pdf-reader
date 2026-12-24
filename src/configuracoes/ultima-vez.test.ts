// O programa que fecha e abre de novo: cada `abrirPrograma` começa do zero, só com o que ficou guardado no computador.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArquivoEscolhido } from "../ponte/index.ts";

const CHAVE = "leitor:ultima-vez";
const pdf = (nome: string): ArquivoEscolhido => ({ caminho: `C:\\PDFs\\${nome}.pdf`, nome: `${nome}.pdf` });
const muitos = (n: number) => Array.from({ length: n }, (_, i) => pdf(`livro ${i + 1}`));

interface Mundo {
  deFora?: ArquivoEscolhido[];
  ficha?: (caminho: string) => Promise<{ naNuvem: boolean }>;
}

async function abrirPrograma({ deFora = [], ficha = async () => ({ naNuvem: false }) }: Mundo = {}) {
  vi.resetModules();
  const olhados: string[] = [];
  vi.doMock("../ponte/abrir.ts", () => ({ pegarDeFora: async () => deFora }));
  vi.doMock("../ponte/pastas.ts", () => ({ pastas: { ficha: (c: string) => (olhados.push(c), ficha(c)) } }));
  const abas = await import("../moldura/abas.ts");
  const { mudarEscolhas } = await import("./escolhas.ts");
  const { trazerDaUltimaVez } = await import("./ultima-vez.ts");
  const pronto = trazerDaUltimaVez();
  const naTela = () => {
    const { pdfs, ativa } = abas.abas();
    return { nomes: pdfs.map((p) => p.nome), frente: pdfs.find((p) => p.id === ativa)?.nome ?? ativa };
  };
  return { ...abas, mudarEscolhas, trazerDaUltimaVez, pronto, naTela, olhados };
}
const aberto = async (mundo?: Mundo) => {
  const p = await abrirPrograma(mundo);
  await p.pronto;
  return p;
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("abrir de novo os PDFs da última vez", () => {
  it.each([0, 1, 12])("com %i abertos: os mesmos, na mesma ordem, e o mesmo na frente", async (n) => {
    const antes = await aberto();
    antes.abrirPdfs(muitos(n));
    if (n > 5) antes.ativarAba(antes.abas().pdfs[4]!.id);
    const era = antes.naTela();
    const depois = await aberto();
    expect(depois.naTela()).toEqual(era);
    // Só se olha, e só vai para a frente, o que estava na frente.
    expect(depois.olhados).toHaveLength(n ? 1 : 0);
    expect(depois.abas().recentes).toHaveLength(n ? 1 : 0);
  });

  it("vale depois de uma queda: cada mudança se guarda na hora", async () => {
    const p = await aberto();
    p.abrirPdfs(muitos(3));
    p.moverAba(p.abas().pdfs[2]!.id, 0);
    p.fecharAba(p.abas().pdfs[1]!.id);
    p.trocarPdfDaAba(p.abas().pdfs[1]!.id, "C:\\PDFs\\cópia.pdf", "cópia.pdf");
    expect((await aberto()).naTela()).toEqual({ nomes: ["livro 3.pdf", "cópia.pdf"], frente: "livro 3.pdf" });
  });

  it("quem estava no Início volta ao Início, com as abas lá", async () => {
    const p = await aberto();
    p.abrirPdfs(muitos(2));
    p.irPara("inicio");
    const depois = await aberto();
    expect(depois.naTela()).toEqual({ nomes: ["livro 1.pdf", "livro 2.pdf"], frente: "inicio" });
    expect(depois.olhados).toEqual([]);
  });

  it("fechar todos também se guarda", async () => {
    const p = await aberto();
    p.abrirPdfs(muitos(1));
    p.fecharAba(p.abas().ativa);
    expect(localStorage.getItem(CHAVE)).toBeNull();
    expect((await aberto()).naTela()).toEqual({ nomes: [], frente: "inicio" });
  });

  it("com um PDF de fora, ele fica na frente e os outros atrás, sem repetir", async () => {
    (await aberto()).abrirPdfs(muitos(3));
    const novo = await aberto({ deFora: [pdf("carta")] });
    expect(novo.naTela()).toEqual({ nomes: ["livro 1.pdf", "livro 2.pdf", "livro 3.pdf", "carta.pdf"], frente: "carta.pdf" });
    expect(novo.olhados).toEqual([]);
    const mesmo = await aberto({ deFora: [{ ...pdf("livro 2"), caminho: "c:/pdfs/LIVRO 2.pdf" }] });
    expect(mesmo.naTela()).toEqual({ nomes: ["livro 1.pdf", "livro 2.pdf", "livro 3.pdf", "carta.pdf"], frente: "livro 2.pdf" });
  });

  it("o que está só na nuvem não vem para a frente: lê-lo o baixaria", async () => {
    (await aberto()).abrirPdfs(muitos(2));
    expect((await aberto({ ficha: async () => ({ naNuvem: true }) })).naTela()).toEqual({ nomes: ["livro 1.pdf", "livro 2.pdf"], frente: "inicio" });
  });

  it("o que sumiu vem do mesmo jeito: a aba dele diz o que houve", async () => {
    (await aberto()).abrirPdfs(muitos(2));
    expect((await aberto({ ficha: () => Promise.reject("sumiu") })).naTela().frente).toBe("livro 2.pdf");
  });

  it("um disco que não responde não segura o programa, e quem já foi a outro lugar fica nele", async () => {
    (await aberto()).abrirPdfs(muitos(2));
    vi.useFakeTimers();
    const p = await abrirPrograma({ ficha: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(5000);
    await p.pronto;
    vi.useRealTimers();
    expect(p.naTela()).toEqual({ nomes: ["livro 1.pdf", "livro 2.pdf"], frente: "inicio" });

    p.ativarAba(p.abas().pdfs[1]!.id);
    let responder = (_: { naNuvem: boolean }) => {};
    const outro = await abrirPrograma({ ficha: () => new Promise((r) => (responder = r)) });
    await vi.waitFor(() => expect(outro.olhados).toHaveLength(1));
    outro.irPara("ferramentas");
    responder({ naNuvem: false });
    await outro.pronto;
    expect(outro.naTela().frente).toBe("inicio");
  });

  it.each(["{", "[]", "7", '{"pdfs":7}', '{"pdfs":[null],"frente":0}', '{"pdfs":[{"caminho":3,"nome":"a"}]}', '{"pdfs":[{"caminho":"","nome":"a"}]}'])("lista estragada (%s): começa pelo Início", async (texto) => {
    localStorage.setItem(CHAVE, texto);
    expect((await aberto()).naTela()).toEqual({ nomes: [], frente: "inicio" });
  });

  it("uma posição que não existe não põe nada na frente", async () => {
    localStorage.setItem(CHAVE, JSON.stringify({ pdfs: muitos(2), frente: 9 }));
    expect((await aberto()).naTela()).toEqual({ nomes: ["livro 1.pdf", "livro 2.pdf"], frente: "inicio" });
  });

  it("desligar a chave apaga a lista na hora, e ligar de novo a refaz", async () => {
    const p = await aberto();
    p.abrirPdfs(muitos(2));
    expect(localStorage.getItem(CHAVE)).not.toBeNull();
    p.mudarEscolhas({ reabrir: false });
    expect(localStorage.getItem(CHAVE)).toBeNull();
    p.abrirPdfs([pdf("outro")]);
    expect(localStorage.getItem(CHAVE)).toBeNull();
    const depois = await aberto();
    expect(depois.naTela().nomes).toEqual([]);
    depois.abrirPdfs(muitos(1));
    depois.mudarEscolhas({ reabrir: true });
    expect((await aberto()).naTela().nomes).toEqual(["livro 1.pdf"]);
  });

  it("só guarda o endereço e o nome, e só traz uma vez", async () => {
    const p = await aberto();
    p.abrirPdfs(muitos(1));
    p.continuarDaqui(pdf("livro 1").caminho);
    expect(JSON.parse(localStorage.getItem(CHAVE)!)).toEqual({ pdfs: muitos(1), frente: 0 });
    const depois = await aberto();
    await depois.trazerDaUltimaVez();
    expect(depois.naTela().nomes).toHaveLength(1);
  });
});
