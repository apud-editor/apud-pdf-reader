import { expect, it, vi } from "vitest";
import { comFinal, ErroAoSalvar, escreverPasta, finalDe, noCabecalho, pastaDe, salvadorDeMentira, salvarTodos, semFinal, type ParaSalvar } from "./salvar.ts";

const arquivos = (...nomes: string[]): ParaSalvar[] => nomes.map((nome) => ({ nome, bytes: new Uint8Array([1]) }));

it("um falha: os que já tinham entrado saem, e quem chamou sabe por quê", async () => {
  const desfazer = vi.fn(async () => {});
  const um = vi.fn(async (_g: string, pasta: string, a: ParaSalvar) => {
    if (a.nome === "3.jpg") throw new ErroAoSalvar("sem-espaco", a.nome);
    return `${pasta}\\${a.nome}`;
  });
  await expect(salvarTodos({ um, desfazer }, "C:\\x", arquivos("1.jpg", "2.jpg", "3.jpg", "4.jpg"))).rejects.toMatchObject({ motivo: "sem-espaco", nome: "3.jpg" });
  expect(um).toHaveBeenCalledTimes(3);
  expect(desfazer).toHaveBeenCalledExactlyOnceWith(um.mock.calls[0]![0]);
});

it("cancelar no meio, ou logo depois do último, também desfaz", async () => {
  for (const quando of [1, 2]) {
    const desfazer = vi.fn(async () => {});
    const parar = new AbortController();
    let vez = 0;
    const um = async () => {
      if (++vez === quando) parar.abort();
      return "C:\\x\\a.jpg";
    };
    await expect(salvarTodos({ um, desfazer }, "C:\\x", arquivos("1.jpg", "2.jpg"), parar.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(desfazer).toHaveBeenCalledOnce();
  }
});

it("a versão de mentira segue a regra do nome repetido", async () => {
  const s = salvadorDeMentira(["Horta.docx"], () => "memoria:");
  expect(await s.prever("x", ["horta.docx", "Horta.docx", "b.pdf"])).toEqual(["horta (2).docx", "Horta (3).docx", "b.pdf"]);
  expect((await s.salvar("x", arquivos("Horta.docx", "Horta.docx"))).map((a) => a.nome)).toEqual(["Horta (2).docx", "Horta (3).docx"]);
});

it("escreve a pasta como a pessoa a conhece", () => {
  const conhecidas = [
    { pasta: "C:\\Users\\Ana", nome: "" },
    { pasta: "C:\\Users\\Ana\\Documents", nome: "Documentos" },
    { pasta: "C:\\Users\\Ana\\OneDrive\\Imagens\\", nome: "Imagens" },
    { pasta: "", nome: "Vídeos" },
  ];
  const casos: [string, string][] = [
    ["C:\\Users\\Ana\\Documents\\Casa", "Documentos › Casa"],
    ["c:\\users\\ana\\documents", "Documentos"],
    ["C:\\Users\\Ana\\Documents 2", "Documents 2"],
    ["C:\\Users\\Ana\\OneDrive\\Imagens\\Recibos", "Imagens › Recibos"],
    ["C:\\Users\\Ana", "Ana"],
    ["D:\\Fotos\\2024", "D: › Fotos › 2024"],
    ["\\\\servidor\\geral", "servidor › geral"],
  ];
  for (const [pasta, escrita] of casos) expect(escreverPasta(pasta, conhecidas)).toBe(escrita);
});

it("o nome, o final e a pasta", () => {
  expect(pastaDe("C:\\Casa\\a.pdf")).toBe("C:\\Casa");
  expect([finalDe("a.b.pdf"), semFinal("a.b.pdf"), finalDe("sem")]).toEqual([".pdf", "a.b", ""]);
  expect([comFinal("Carta", ".docx"), comFinal("Carta.DOCX", ".docx"), comFinal("Carta.txt", ".docx")]).toEqual(["Carta.docx", "Carta.DOCX", "Carta.txt.docx"]);
});

it("o pedido cabe num cabeçalho, e volta igual", () => {
  const pedido = { pasta: "C:\\Ações\\日本 🐝", nome: 'a\u007f"b.pdf' };
  const escrito = noCabecalho(pedido);
  expect(escrito).toMatch(/^[\x20-\x7e]+$/);
  expect(JSON.parse(escrito)).toEqual(pedido);
});
