import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Link, Trecho } from "../../contratos/pdf.ts";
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

it("só se abrem endereços da internet e de e-mail", () => {
  for (const sim of ["http://example.com", "https://example.com/a?b", "mailto:horta@example.com"]) expect(enderecoSeguro(sim)).not.toBeNull();
  for (const nao of ["javascript:alert(1)", "file:///C:/Windows/system32/calc.exe", "ftp://example.com", "C:\\nota.txt", "data:text/html,oi", "ms-settings:", "\\\\servidor\\pasta", ""]) expect(enderecoSeguro(nao)).toBeNull();
});

it("o programa instalado deixa abrir esses mesmos três tipos, e nenhum outro", () => {
  const { permissions } = JSON.parse(readFileSync("src-tauri/capabilities/default.json", "utf8")) as { permissions: (string | { identifier: string; allow: { url: string }[] })[] };
  const deAbrir = permissions.filter((p) => /opener:(default|allow-open|allow-default)/.test(JSON.stringify(p)));
  expect(deAbrir).toEqual([{ identifier: "opener:allow-open-url", allow: [{ url: "http://*" }, { url: "https://*" }, { url: "mailto:*" }] }]);
});
