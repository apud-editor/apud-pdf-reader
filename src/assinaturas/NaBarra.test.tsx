// O botão das assinaturas na barra: quando aparece, o que diz, e que só o clique leva a pessoa ao site do governo.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import contrato from "../../testes/contratos/assinaturas.json" with { type: "json" };
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { leituraDeMentira, pdfDeMentira } from "../anotacoes/pagina/para-testes.ts";
import type { Leitura } from "../encaixes/index.ts";
import { marcarRemontado } from "../nada-se-perde/remontado.ts";
import { clicar, mostrar } from "../pecas/para-testes.tsx";
import type { Assinatura, Verificado } from "../ponte/assinaturas.ts";
import type { DadosDoArquivo } from "../ponte/informacoes.ts";
import { abrirLoja } from "../ponte/loja-no-pdf.ts";
import { oficinaDeMentira } from "../ponte/oficina.ts";
import { NaBarra } from "./NaBarra.tsx";
import { mostrarAoAbrir } from "./verificadas.ts";

const fora = vi.hoisted(() => ({ pediu: [] as string[], fez: [] as string[], responde: (() => Promise.reject(new Error("sem resposta"))) as () => Promise<unknown>, arquivo: null as unknown }));
vi.mock("../ponte/assinaturas.ts", async (original) => ({ ...(await original<object>()), verificar: (caminho: string, senha: string) => (fora.pediu.push(`${caminho} ${senha}`), fora.responde()) }));
vi.mock("../ponte/informacoes.ts", () => ({ dadosDoArquivo: async () => fora.arquivo }));
vi.mock("../ponte/index.ts", async (original) => {
  const { ponte } = await original<typeof import("../ponte/index.ts")>();
  return { ponte: { ...ponte, mostrarNaPasta: async (c: string) => void fora.fez.push(`pasta ${c}`), abrirEndereco: async (e: string) => void fora.fez.push(`site ${e}`) } };
});

const de = contrato as unknown as Record<string, Assinatura[]>;
const responder = (marca: string, qual: string) => void (fora.responde = async (): Promise<Verificado> => ({ marca, assinaturas: de[qual]! }));
const noDisco = (mudado: number): DadosDoArquivo => ({ bytes: 1000, criado: 1, mudado });
const encerrar: (() => void)[] = [];

/** Uma aba com o PDF aberto. `vez` é a marca do arquivo na oficina de mentira. */
async function abrir({ assinado = true, remontado = false } = {}) {
  const arquivo = { marca: "0" };
  const base = oficinaDeMentira();
  const oficina = { ...base, ler: async (...a: Parameters<typeof base.ler>) => ({ ...(await base.ler(...a)), marca: arquivo.marca, assinado, recusa: null }), gravar: async () => (arquivo.marca = "1") };
  const loja = new LojaDaAba("C:\\Contrato.pdf", "vaso", (c, s) => abrirLoja(c, s, oficina));
  await loja.pronta();
  const pdf = pdfDeMentira();
  if (remontado) marcarRemontado(pdf, []);
  const leitura = { ...leituraDeMentira(), caminho: "C:\\Contrato.pdf", pdf, anotacoes: loja } as Leitura;
  encerrar.push(() => loja.largar());
  mostrar(<NaBarra leitura={leitura} />);
  await act(async () => {});
  return { loja, leitura };
}
const botao = () => document.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]");
const janelinha = () => document.querySelector("[role=dialog]");
const voltarParaAJanela = async () => {
  window.dispatchEvent(new Event("focus"));
  await act(() => new Promise((r) => setTimeout(r, 20)));
};

beforeEach(() => ((fora.pediu = []), (fora.fez = []), (fora.arquivo = noDisco(1)), responder("0", "govbr")));
afterEach(() => encerrar.splice(0).forEach((f) => f()));

it("o PDF sem assinatura nem se pergunta; o que o leitor remontou também não", async () => {
  await abrir({ assinado: false });
  await abrir({ remontado: true });
  expect([fora.pediu, botao()]).toEqual([[], null]);
});

it("com a resposta, o botão diz a situação e abre a janelinha; nada se abre fora do leitor", async () => {
  await abrir();
  expect(fora.pediu).toEqual(["C:\\Contrato.pdf vaso"]);
  expect(botao()!.getAttribute("aria-label")).toBe("Assinado");
  expect(janelinha()).toBeNull();
  await clicar(botao()!);
  expect(botao()!.getAttribute("aria-expanded")).toBe("true");
  expect(janelinha()!.textContent).toContain("Joana Prates assinou");
  // Quem ouve a tela ouve tudo ao abrir, e não só o nome do primeiro botão.
  expect(document.getElementById(janelinha()!.getAttribute("aria-describedby")!)!.textContent).toContain("O PDF não mudou depois da assinatura");
  expect(fora.fez).toEqual([]);
});

it("“Conferir no site do governo…”: mostra o PDF na pasta e abre o site, só depois do clique", async () => {
  await abrir();
  await clicar(botao()!);
  await clicar([...janelinha()!.querySelectorAll("button")].find((b) => b.textContent === "Conferir no site do governo…")!);
  expect(fora.fez).toEqual(["pasta C:\\Contrato.pdf", "site https://validar.iti.gov.br"]);
  expect(janelinha()).toBeNull();
});

it("sem resposta, não há botão nenhum: nunca se diz que está certo por falta de notícia", async () => {
  fora.responde = () => Promise.reject(new Error("caiu"));
  await abrir();
  expect([fora.pediu.length, botao()]).toEqual([1, null]);
});

it("o leitor gravou no PDF: verifica de novo", async () => {
  const { loja } = await abrir();
  responder("1", "anotado-depois");
  loja.criar({ tipo: "comentario", id: "a" } as never);
  await act(() => loja.salvar());
  await act(async () => {});
  expect([fora.pediu.length, botao()!.getAttribute("aria-label")]).toEqual([2, "Assinado: vale conferir"]);
});

it("outro programa trocou o arquivo: verifica de novo quando a pessoa volta, e só então", async () => {
  await abrir();
  await voltarParaAJanela();
  expect(fora.pediu).toHaveLength(1);
  fora.arquivo = noDisco(2);
  responder("outra", "trocado");
  await voltarParaAJanela();
  expect([fora.pediu.length, botao()!.getAttribute("aria-label")]).toEqual([2, "Assinado: vale conferir"]);
  fora.arquivo = noDisco(3);
  responder("outra ainda", "duas");
  await voltarParaAJanela();
  expect(botao()!.getAttribute("aria-label")).toBe("2 assinaturas");
});

it("o que está na tela não estava certo: um arquivo bom no lugar dele não o conserta", async () => {
  responder("0", "trocado");
  await abrir();
  fora.arquivo = noDisco(2);
  responder("outra", "govbr");
  await voltarParaAJanela();
  expect(botao()!.getAttribute("aria-label")).toBe("Assinado: vale conferir");
});

it("o arquivo trocado entre abrir e verificar: não se diz “Assinado” do que não se viu", async () => {
  responder("outra", "govbr");
  await abrir();
  expect(botao()).toBeNull();
});

it("o PDF que a pessoa acabou de assinar abre com a janelinha já aberta, uma vez só", async () => {
  mostrarAoAbrir("c:/contrato.pdf");
  await abrir();
  expect(janelinha()).not.toBeNull();
  await clicar(botao()!);
  await abrir();
  expect(janelinha()).toBeNull();
});
