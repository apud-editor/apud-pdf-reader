import { expect, it } from "vitest";
import { comporSenha, problemaDaSenha } from "./problema.ts";

it.each(["abelha", "Pé de maçã 7", "çÇãÕ!@#$%&*()_+-=[]{};:'\",.<>/?\\|~^`", "a".repeat(127), "日本", "€ ß"])("%s serve", (senha) => {
  expect(problemaDaSenha(senha)).toBeUndefined();
});

it.each(["nº 1", "1ª", "m²", "oi🙂", "a\u00a0b", "a\tb", "a\u200bb"])("%s não serve, e a frase não repete a senha", (senha) => {
  expect(problemaDaSenha(senha)).toBe("Nem todo leitor aceita º, ª, emoji e sinais parecidos");
});

it("mais de 127 bytes, contando os acentos, é comprida demais", () => {
  expect(problemaDaSenha("a".repeat(128))).toBe("A senha é comprida demais");
  expect(problemaDaSenha("ã".repeat(64))).toBe("A senha é comprida demais");
});

it("o acento solto vira um sinal só", () => {
  expect(comporSenha("mac\u0327a\u0303")).toBe("maçã");
  expect(problemaDaSenha("mac\u0327a\u0303")).toBeUndefined();
});
