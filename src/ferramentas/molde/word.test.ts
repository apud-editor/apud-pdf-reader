// O arquivo do Word na lista de uma ferramenta: o que se descobre antes de converter. A primeira página, desenhada de verdade,
// se vê em src/moldura/telas.chrome.test.ts.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { eDoTipo } from "../../ponte/escolher.ts";
import { noCartao, problemaDe } from "./motivos.ts";
import { abrirWord } from "./word.ts";

const word = (nome: string) => new Uint8Array(readFileSync(`testes/words/${nome}`)).buffer;
const problema = async (dados: ArrayBuffer, temWord = false) => problemaDe(await abrirWord(dados, async () => temWord).then(() => "abriu", (e: unknown) => e));

it("diz no cartão por que o arquivo não serve", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const diz = async (dados: ArrayBuffer) => noCartao(await problema(dados), "word");
  expect(await diz(word("com-senha.docx"))).toBe("Este arquivo do Word tem senha. Tire a senha no Word e tente de novo.");
  expect(await diz(word("antigo.doc"))).toBe("Para converter um arquivo .doc antigo, é preciso ter o Word neste computador.");
  expect(await diz(new TextEncoder().encode("oi").buffer)).toBe("Não é um arquivo do Word");
  expect(await diz(word("oficio.docx").slice(0, 3000))).toBe("Está estragado");
  // O mesmo problema num PDF continua com as palavras de sempre.
  expect(noCartao("nao-serve", "pdf")).toBe("Não é um PDF");
});

it("com o Word no computador, o .doc antigo entra, com uma folha em branco no lugar da capa", async () => {
  const aberto = await abrirWord(word("antigo.doc"), async () => true);
  expect(aberto.word).toEqual({ tamanho: 13824, temMais: false });
  expect(await aberto.pagina(1)).toEqual({ numero: 1, largura: 595, altura: 842, giro: 0 });
});

it("escolhe pelo nome só o que é do Word", () => {
  expect(["A.docx", "B.DOC", "C.docm", "D.pdf", "E.dotx", "docx"].filter((n) => eDoTipo("word", n))).toEqual(["A.docx", "B.DOC", "C.docm"]);
});
