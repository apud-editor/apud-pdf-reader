import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
// @ts-expect-error: é um .mjs sem tipos
import { NOME_DA_MARCA, PASSOS } from "./conferir-tudo.mjs";

it("o conferir-tudo roda exatamente o que o check do GitHub roda, na mesma ordem", () => {
  const receita = readFileSync(".github/workflows/testes.yml", "utf8").split("\n  windows:")[0]!;
  const doGithub = [...receita.matchAll(/^ {6}- run: (.+)$/gm)].map((m) => m[1]).filter((c) => c !== "npm ci");
  expect((PASSOS as { comando: string }[]).map((p) => p.comando)).toEqual(doGithub);
});

it("o gancho procura a mesma marca que o conferir-tudo grava", () => {
  expect(readFileSync(".claude/hooks/antes-do-pr.mjs", "utf8")).toContain(`"${NOME_DA_MARCA}"`);
});
