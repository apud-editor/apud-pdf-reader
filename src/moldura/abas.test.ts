import { beforeEach, expect, it } from "vitest";
import {
  abas,
  abrirFerramenta,
  abrirPdf,
  andarNasAbas,
  ativarAba,
  ativarNumero,
  esvaziarAbas,
  fecharAba,
  guardarAba,
  INICIO,
  irPara,
  moverAba,
  reabrirAba,
  semPdf,
} from "./abas.ts";

const id = (nome: string) => abas().pdfs.find((p) => p.nome === nome)!.id;
const nomes = () => abas().pdfs.map((p) => p.nome).join("");
const ativa = () => abas().pdfs.find((p) => p.id === abas().ativa)?.nome ?? abas().ativa;

beforeEach(() => {
  esvaziarAbas();
  for (const n of ["a", "b", "c"]) abrirPdf(`C:\\pdfs\\${n}.pdf`, n);
});

it("o PDF novo abre no fim e vem para a frente", () => {
  expect(nomes()).toBe("abc");
  expect(ativa()).toBe("c");
});

it("abrir de novo o mesmo arquivo vai até a aba dele", () => {
  abrirPdf("c:/PDFS/A.pdf", "A");
  expect(nomes()).toBe("abc");
  expect(ativa()).toBe("a");
});

it("fechar a do meio traz a da direita; fechar a última, a da esquerda; sem nenhuma, o Início", () => {
  ativarAba(id("b"));
  fecharAba(id("b"));
  expect(nomes()).toBe("ac");
  expect(ativa()).toBe("c");
  fecharAba(id("c"));
  expect(ativa()).toBe("a");
  fecharAba(id("a"));
  expect(ativa()).toBe(INICIO);
});

it("fechar uma de trás não muda a da frente, e o Início não fecha", () => {
  fecharAba(id("a"));
  expect(ativa()).toBe("c");
  fecharAba(INICIO);
  expect(nomes()).toBe("bc");
});

it("reabrir traz a última fechada no lugar dela, e depois a anterior", () => {
  fecharAba(id("b"));
  fecharAba(id("a"));
  reabrirAba();
  expect(nomes()).toBe("ac");
  expect(ativa()).toBe("a");
  reabrirAba();
  expect(nomes()).toBe("abc");
  reabrirAba();
  expect(nomes()).toBe("abc");
});

it("reabrir a que a pessoa já abriu de novo não a repete", () => {
  fecharAba(id("b"));
  abrirPdf("C:\\pdfs\\b.pdf", "b");
  ativarAba(INICIO);
  reabrirAba();
  expect(nomes()).toBe("acb");
  expect(ativa()).toBe("b");
});

it("reordenar", () => {
  moverAba(id("a"), 2);
  expect(nomes()).toBe("bca");
  moverAba(id("a"), 0);
  expect(nomes()).toBe("abc");
  moverAba(id("c"), 99);
  moverAba(id("a"), -1);
  expect(nomes()).toBe("abc");
  expect(ativa()).toBe("c");
});

it("a seguinte e a anterior dão a volta, passando pelo Início", () => {
  andarNasAbas(1);
  expect(ativa()).toBe(INICIO);
  andarNasAbas(-1);
  expect(ativa()).toBe("c");
  andarNasAbas(-1);
  expect(ativa()).toBe("b");
});

it("o número escolhe a aba: 1 é o Início, 9 é a última, e um que não existe não faz nada", () => {
  ativarNumero(2);
  expect(ativa()).toBe("a");
  ativarNumero(8);
  expect(ativa()).toBe("a");
  ativarNumero(9);
  expect(ativa()).toBe("c");
  ativarNumero(1);
  expect(ativa()).toBe(INICIO);
});

it("uma tela e uma ferramenta tomam a primeira aba", () => {
  irPara("configuracoes");
  expect(abas()).toMatchObject({ ativa: INICIO, inicio: { tela: "configuracoes" } });
  abrirFerramenta("dividir", "C:\\pdfs\\a.pdf");
  expect(abas().inicio).toEqual({ ferramenta: "dividir", arquivo: "C:\\pdfs\\a.pdf" });
  expect(nomes()).toBe("abc");
});

it("o nome na aba vai sem o .pdf", () => {
  expect(["Horta em vasos.PDF", "conta", ".pdf"].map(semPdf)).toEqual(["Horta em vasos", "conta", ".pdf"]);
});

it("lembra os PDFs que estiveram na frente, o mais recente primeiro", () => {
  esvaziarAbas();
  for (const n of ["a", "b", "c"]) abrirPdf(`C:\\${n}.pdf`, n);
  const [a, b, c] = abas().pdfs.map((p) => p.id);
  expect(abas().recentes).toEqual([c, b, a]);
  ativarAba(a!);
  expect(abas().recentes).toEqual([a, c, b]);
  // O Início na frente não mexe na lista; a aba fechada sai dela.
  ativarAba(INICIO);
  fecharAba(c!);
  expect(abas().recentes).toEqual([a, b]);
});

it("a aba guardada só fecha quando quem a guarda deixa", () => {
  let pode = false;
  const a = id("a");
  const deixa = guardarAba(a, () => pode);
  fecharAba(a);
  expect(nomes()).toBe("abc");
  // Quem guarda resolveu, e fecha sem que se pergunte de novo.
  fecharAba(a, true);
  expect(nomes()).toBe("bc");
  deixa();
  const b = guardarAba(id("b"), () => pode);
  pode = true;
  fecharAba(id("b"));
  expect(nomes()).toBe("c");
  b();
});

it("com dois guardas, o que chegou por último responde primeiro, e os dois têm de deixar", () => {
  const perguntou: string[] = [];
  const podem = { grava: false, tela: false };
  const guarda = (qual: keyof typeof podem) => guardarAba(id("a"), () => (perguntou.push(qual), podem[qual]));
  guarda("grava");
  const soltar = guarda("tela");
  fecharAba(id("a"));
  expect(perguntou).toEqual(["tela"]);
  podem.tela = true;
  fecharAba(id("a"));
  expect(perguntou).toEqual(["tela", "tela", "grava"]);
  expect(nomes()).toBe("abc");
  soltar();
  podem.grava = true;
  fecharAba(id("a"));
  expect(perguntou.at(-1)).toBe("grava");
  expect(nomes()).toBe("bc");
});
