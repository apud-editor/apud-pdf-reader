// @vitest-environment node
// NADA SAI DO COMPUTADOR por causa de uma assinatura: o leitor só sabe o endereço de dois sites, e só os abre no navegador da
// pessoa. Que é só depois do clique, provam NaBarra.test.tsx e src/ferramentas/assinar/govbr.test.tsx.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/** O código do programa, sem os testes. */
const arquivos = (pasta: string, final: RegExp) =>
  readdirSync(pasta, { recursive: true, encoding: "utf8" })
    .map((a) => join(pasta, a).replaceAll("\\", "/"))
    .filter((a) => final.test(a) && !/\.test\.|\/prova\/|\/(testes|golpes|ataque)\.rs$/.test(a))
    .map((a) => [a, readFileSync(a, "utf8")] as const);

it("a interface só tem o endereço dos dois sites do governo, e só três telas abrem um endereço", () => {
  const daInterface = arquivos("src", /\.tsx?$/);
  // Os de schemas.openxmlformats.org e do w3.org são nomes, de um arquivo do Office e de um desenho: ninguém vai até lá.
  const eNome = (endereco: string) => /^http:\/\/(schemas\.openxmlformats\.org|www\.w3\.org)\//.test(endereco);
  const enderecos = daInterface.flatMap(([a, codigo]) => [...codigo.matchAll(/["'`](https?:\/\/[^"'`\s]+)/g)].filter((m) => !eNome(m[1]!)).map((m) => `${a}: ${m[1]}`));
  expect(enderecos).toEqual(["src/ponte/assinaturas.ts: https://assinador.iti.br", "src/ponte/assinaturas.ts: https://validar.iti.gov.br"]);
  const quemAbre = daInterface.filter(([a, codigo]) => !a.startsWith("src/ponte/") && codigo.includes("abrirEndereco(")).map(([a]) => a);
  expect(quemAbre.sort()).toEqual(["src/assinaturas/NaBarra.tsx", "src/ferramentas/assinar/govbr.ts", "src/leitura/navegar/CamadaDeLinks.tsx"]);
});

it("quem confere as assinaturas não sabe falar com a internet", () => {
  const oficina = readFileSync("src-tauri/caixas/oficina/Cargo.toml", "utf8");
  expect(oficina).not.toMatch(/reqwest|ureq|hyper|curl|ocsp/i);
  for (const [a, codigo] of arquivos("src-tauri/caixas/oficina/src/verificar", /\.rs$/)) expect(codigo, a).not.toMatch(/std::net|TcpStream|https?:\/\//);
});
