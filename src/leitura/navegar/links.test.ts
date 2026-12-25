// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Link, Trecho } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { arrumar } from "../texto/linhas.ts";
import { enderecoSeguro, prepararLinks } from "./links.ts";

const trecho = (texto: string, x1: number, y1: number): Trecho => ({ texto, quadro: { x1, y1, x2: x1 + texto.length * 10, y2: y1 + 12 }, fimDaLinha: true });
const regua = (texto: string) => texto.length * 10;

it("o nome do link é o que está escrito embaixo dele, e o que quebra a linha é um link só", () => {
  const texto = arrumar([trecho("veja a Figura", 0, 100), trecho("1 e regue", 0, 80)]);
  const lugar = { pagina: 3, y: 500 };
  const links: Link[] = [
    { tipo: "dentro", lugar, quadro: { x1: 70, y1: 100, x2: 130, y2: 112 } },
    { tipo: "dentro", lugar, quadro: { x1: 0, y1: 80, x2: 10, y2: 92 } },
    { tipo: "fora", endereco: "https://example.com/", quadro: { x1: 300, y1: 0, x2: 320, y2: 12 } },
  ];
  expect(prepararLinks(links, texto, regua).map((l) => [l.texto, l.continua])).toEqual([["Figura 1", false], ["1", true], ["", false]]);
});

it("a mesma citação duas vezes são dois links, e o de três linhas é um só", () => {
  const texto = arrumar([trecho("terra [1], agua [1].", 0, 100), trecho("[1] e o sol, que", 0, 80), trecho("O canteiro visto de cima", 0, 60), trecho("com as setas e os nomes", 0, 40), trecho("da chuva.", 0, 20)]);
  const link = (pagina: number, x1: number, y1: number, x2: number): Link => ({ tipo: "dentro", lugar: { pagina }, quadro: { x1, y1, x2, y2: y1 + 12 } });
  // "[1]" duas vezes na mesma linha, a segunda antes do ponto final, e outra no começo da linha de baixo.
  const citacoes = [link(9, 60, 100, 90), link(9, 160, 100, 190), link(9, 0, 80, 30)];
  const figura = [link(5, 0, 60, 240), link(5, 0, 40, 230), link(5, 0, 20, 90)];
  expect(prepararLinks([...citacoes, ...figura], texto, regua).map((l) => [l.texto, l.continua])).toEqual([
    ["[1]", false], ["[1]", false], ["[1]", false],
    ["O canteiro visto de cima com as setas e os nomes da chuva.", false], ["com as setas e os nomes", true], ["da chuva.", true],
  ]);
});

it("formulas.pdf: cada citação da página tem o seu link", async () => {
  const pdf = await (await motorDosTestes()).abrir(pdfDeProva("formulas.pdf"));
  const prontos = prepararLinks(await pdf.links(1), arrumar(await pdf.texto(1)), regua);
  expect(prontos.filter((l) => l.continua)).toEqual([]);
  expect(prontos.filter((l) => l.texto.startsWith("1]"))).toHaveLength(3);
});

it("só se abrem endereços da internet e de e-mail", () => {
  for (const sim of ["http://example.com", "https://example.com/a?b", "mailto:horta@example.com"]) expect(enderecoSeguro(sim)).not.toBeNull();
  for (const nao of ["javascript:alert(1)", "file:///C:/Windows/system32/calc.exe", "ftp://example.com", "C:\\nota.txt", "data:text/html,oi", "ms-settings:", "\\\\servidor\\pasta", ""]) expect(enderecoSeguro(nao)).toBeNull();
});

it("o programa instalado deixa abrir esses mesmos três tipos, e nenhum outro", () => {
  const { permissions } = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as { permissions: (string | { identifier: string; allow: { url: string }[] })[] };
  const deAbrir = permissions.filter((p) => /opener:(default|allow-open|allow-default)/.test(JSON.stringify(p)));
  expect(deAbrir).toEqual([{ identifier: "opener:allow-open-url", allow: [{ url: "http://*" }, { url: "https://*" }, { url: "mailto:*" }] }]);
});
