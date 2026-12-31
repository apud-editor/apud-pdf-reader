// Consertar como a pessoa faz, com uma oficina de mentira que responde como a de verdade.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { esvaziarAbas } from "../../moldura/abas.ts";
import { achar, clicar, fazer, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { INTEIRO as DE_SEIS, type Consertado, type Consertador, type Conserto } from "../../ponte/consertar.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { consertar } from "./consertar.ts";

const [MANUAL, RUIM, BANCO] = ["C:\\Casa\\Manual.pdf", "C:\\Casa\\Ruim.pdf", "C:\\Casa\\Banco.pdf"];
const INTEIRO: Consertado = { ...DE_SEIS, paginas: 12 };
let apoio: ApoioDeMentira;
let responder: (caminho: string, senha: string) => Conserto | Promise<Conserto>;
let pedidos: { caminho: string; senha: string; vistas: number; parar: AbortSignal }[];

beforeEach(() => {
  apoio = apoioDeMentira({ [MANUAL]: "11", [RUIM]: "x", [BANCO]: "x" });
  pedidos = [];
  responder = () => ({ deu: "consertado", ...INTEIRO });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const oficina: Consertador = {
  async consertar(caminho, senha, vistas, parar) {
    pedidos.push({ caminho, senha, vistas, parar });
    const conserto = await responder(caminho, senha);
    return { conserto, pdf: conserto.deu === "consertado" ? bytes(`${conserto.paginas}`) : new Uint8Array(), comAnotacoes: true };
  },
};
const espera = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));
const texto = () => document.querySelector("main")!.textContent!.replaceAll("\u00a0", " ");
/** O selo redondo, com o certo, tem outro tamanho que os das ferramentas. */
const O_CERTO = "0 0 60 60";
const selo = () => document.querySelector("main svg[class*=selo]")?.getAttribute("viewBox");
const salvos = () => [...apoio.salvador.arquivos.keys()];

async function entrar(caminho: string) {
  const f = ferramenta(FICHAS.consertar, consertar(oficina, motorDeMentira), apoio);
  mostrar(<f.Componente arquivo={caminho} />);
  await espera();
}
async function mandar() {
  clicar(achar("button", "Consertar"));
  await espera();
}

it("o que não abre entra assim mesmo, em branco, e sai consertado com outro nome", async () => {
  const antes = new Map(apoio.disco);
  await entrar(RUIM);
  expect(texto()).toContain("Não abre");
  expect(texto()).toContain("Ruim (consertado).pdf");
  responder = () => ({ deu: "consertado", ...INTEIRO, faltas: [{ pagina: 4, emBranco: true, pedaco: true, figura: false, letra: false }] });
  await mandar();
  expect(pedidos).toMatchObject([{ caminho: RUIM, senha: "", vistas: 0 }]);
  expect(document.querySelector("h2")!.textContent!.replaceAll("\u00a0", " ")).toBe("11 de 12 páginas foram recuperadas. A 4 ficou em branco.");
  expect(texto()).toContain("Ruim (consertado).pdf");
  expect(texto()).toContain("Ficou em branco");
  expect(selo()).not.toBe(O_CERTO);
  expect(salvos()).toEqual(["Ruim (consertado).pdf"]);
  expect(apoio.disco).toEqual(antes);
  clicar(achar("button", "Abrir o PDF"));
  expect(apoio.abertosAqui).toEqual(["Ruim (consertado).pdf"]);
});

it("diz à oficina quantas páginas a tela mostra: a que falta não passa por PDF em ordem", async () => {
  await entrar(MANUAL);
  expect(texto()).toContain("11 páginas");
  await mandar();
  expect(pedidos).toMatchObject([{ vistas: 11 }]);
  expect(texto()).toContain("As 12 páginas foram recuperadas.");
  expect(selo()).toBe(O_CERTO);
});

it("o que está em ordem não ganha arquivo, e se abre o próprio", async () => {
  responder = () => ({ deu: "em-ordem", paginas: 11 });
  await entrar(MANUAL);
  await mandar();
  expect(texto()).toContain("Este PDF está em ordem.");
  expect(texto()).toContain("Manual.pdf");
  expect(texto()).not.toContain("Salvo em");
  expect(procurar("button", "Mostrar na pasta")).toBeUndefined();
  expect(salvos()).toEqual([]);
  clicar(achar("button", "Abrir o PDF"));
  expect(apoio.abertosAqui).toEqual(["Manual.pdf"]);
});

it.each<[Conserto, string]>([
  [{ deu: "nao-e-pdf", o_que: "pagina-da-internet" }, "Isto não é um PDF: é uma página da internet. Baixe o arquivo de novo."],
  [{ deu: "nao-e-pdf", o_que: "vazio" }, "O arquivo está vazio. Baixe ou copie de novo."],
  [{ deu: "nada" }, "Não deu para recuperar nenhuma página."],
])("do que não tem conserto só se oferece escolher outro: %o", async (conserto, frase) => {
  responder = () => conserto;
  await entrar(RUIM);
  await mandar();
  expect(texto()).toContain(frase);
  expect(procurar("button", "Tentar de novo")).toBeUndefined();
  expect(texto()).not.toContain("Vai se chamar");
  expect(achar("button", "Escolher PDF…")).toBeTruthy();
  expect(salvos()).toEqual([]);
  // É uma resposta, e não um defeito do programa.
  expect(console.error).not.toHaveBeenCalled();
});

it("a senha de um PDF que não abria só se descobre no conserto, e se escreve no cartão dele", async () => {
  responder = (_c, senha) => {
    if (senha !== "abc") throw new ErroDaOficina(senha ? "senha-errada" : "pede-senha");
    return { deu: "consertado", ...INTEIRO };
  };
  await entrar(BANCO);
  await mandar();
  const campo = document.querySelector<HTMLInputElement>("[aria-label='Senha de Banco']")!;
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "abc");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  clicar(achar("button", "Abrir"));
  await espera();
  expect(texto()).toContain("Não abre");
  await mandar();
  expect(pedidos.map((p) => p.senha)).toEqual(["", "abc"]);
  expect(salvos()).toEqual(["Banco (consertado).pdf"]);
});

it("cancelar para a oficina e volta às escolhas, sem deixar arquivo", async () => {
  responder = () => new Promise(() => {});
  await entrar(MANUAL);
  await mandar();
  expect(texto()).toContain("Consertando…");
  clicar(achar("button", "Cancelar"));
  await espera();
  expect(pedidos[0]!.parar.aborted).toBe(true);
  expect(achar("button", "Consertar")).toBeTruthy();
  expect(salvos()).toEqual([]);
});

it("o conserto que não abre com todas as páginas que ele diz ter não se salva", async () => {
  const mentiroso: Consertador = { consertar: async () => ({ conserto: { deu: "consertado", ...INTEIRO }, pdf: bytes("11"), comAnotacoes: true }) };
  const f = ferramenta(FICHAS.consertar, consertar(mentiroso, motorDeMentira), apoio);
  mostrar(<f.Componente arquivo={RUIM} />);
  await espera();
  await mandar();
  expect(texto()).toContain("Não deu para consertar");
  expect(salvos()).toEqual([]);
});
