// Colocar e tirar a senha como a pessoa faz, com o programa de mentira.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { esvaziarAbas } from "../moldura/abas.ts";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco } from "../pecas/para-testes.tsx";
import { ErroDaOficina } from "../ponte/oficina.ts";
import type { Senhas } from "../ponte/senhas.ts";
import { colocarSenha } from "./colocar-senha/colocar-senha.tsx";
import { FICHAS } from "./fichas.ts";
import { ferramenta } from "./ferramenta.tsx";
import { apoioDeMentira, bytes, motorDeMentira, type ApoioDeMentira } from "./para-testes.ts";
import { tirarSenha } from "./tirar-senha/tirar-senha.tsx";

vi.mock("../leitura/motor/index.ts", () => ({ motorDeTela: {} }));

const CASA = "C:\\Casa\\";
const SEGREDO = "Pé de maçã 7";
let apoio: ApoioDeMentira;
const senhas = { colocar: vi.fn<Senhas["colocar"]>(), tirar: vi.fn<Senhas["tirar"]>() };
const feita = (conteudo: string, comAnotacoes = true) => ({ pdf: bytes(conteudo), comAnotacoes });
/** Tudo o que foi para o registro do programa. */
let registro: unknown[];

beforeEach(() => {
  apoio = apoioDeMentira({ [`${CASA}Horta.pdf`]: "6", [`${CASA}Banco.pdf`]: `senha:${SEGREDO}:3`, [`${CASA}Livre.pdf`]: "2" });
  senhas.colocar.mockReset().mockImplementation(async (_c, _s, nova) => feita(`senha:${nova}:6`));
  senhas.tirar.mockReset().mockResolvedValue(feita("3"));
  registro = [];
  for (const jeito of ["error", "warn", "log", "info", "debug"] as const) vi.spyOn(console, jeito).mockImplementation((...x) => void registro.push(...x));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const texto = () => document.querySelector("main")!.textContent!;
const campo = (rotulo: string) => {
  const achado = [...document.querySelectorAll("label")].find((l) => l.textContent === rotulo)!;
  return document.getElementById(achado.htmlFor) as HTMLInputElement;
};
const escrever = (rotulo: string, oque: string) =>
  fazer(() => {
    const alvo = campo(rotulo);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(alvo, oque);
    alvo.dispatchEvent(new Event("input", { bubbles: true }));
  });
const botao = (nome: string) => achar("button", nome) as HTMLButtonElement;
const alerta = () => document.querySelector("[role=alert]")?.textContent;

async function entrar(id: "colocar-senha" | "tirar-senha", arquivo: string) {
  const f = id === "colocar-senha" ? ferramenta(FICHAS[id], colocarSenha(senhas, motorDeMentira), apoio) : ferramenta(FICHAS[id], tirarSenha(senhas, motorDeMentira), apoio);
  mostrar(<f.Componente arquivo={CASA + arquivo} />);
  await espera();
}

function semSegredo() {
  const escrito = registro.map((x) => (x instanceof Error ? `${x.message} ${x.stack} ${JSON.stringify(x)}` : typeof x === "string" ? x : JSON.stringify(x))).join("\n");
  expect(escrito).not.toContain(SEGREDO);
  expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain(SEGREDO);
  expect(texto()).not.toContain(SEGREDO);
}

it("colocar: só liga com as duas iguais, e a cópia pede a senha", async () => {
  await entrar("colocar-senha", "Horta.pdf");
  expect(document.activeElement).toBe(campo("Senha"));
  expect(texto()).toContain("Horta (com senha).pdf");
  escrever("Senha", SEGREDO);
  escrever("Repita a senha", "Pé de");
  expect([botao("Colocar senha").disabled, alerta()]).toEqual([true, undefined]);
  escrever("Repita a senha", "Pé da");
  expect([botao("Colocar senha").disabled, alerta()]).toEqual([true, "As duas estão diferentes"]);
  escrever("Repita a senha", SEGREDO);
  expect([botao("Colocar senha").disabled, alerta()]).toEqual([false, undefined]);
  campo("Repita a senha").focus();
  apertar("Enter");
  await espera();
  expect(senhas.colocar).toHaveBeenCalledWith(`${CASA}Horta.pdf`, "", SEGREDO, expect.anything());
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Horta (com senha).pdf"]);
  expect(texto()).toContain("O original continua sem senha");
  // Outro arquivo começa com os campos vazios.
  semSegredo();
});

it("a senha só se mostra quando a pessoa pede", async () => {
  await entrar("colocar-senha", "Horta.pdf");
  expect([campo("Senha").type, campo("Repita a senha").type]).toEqual(["password", "password"]);
  clicar(document.querySelector<HTMLElement>("input[type=checkbox]")!);
  expect([campo("Senha").type, campo("Repita a senha").type]).toEqual(["text", "text"]);
});

it("uma cópia que o outro leitor não abre não sai", async () => {
  senhas.colocar.mockResolvedValue(feita("senha:outra:6"));
  await entrar("colocar-senha", "Horta.pdf");
  escrever("Senha", SEGREDO);
  escrever("Repita a senha", SEGREDO);
  clicar(botao("Colocar senha"));
  await espera();
  expect(alerta()).toContain("saiu com defeito");
  expect(apoio.salvador.arquivos.size).toBe(0);
  semSegredo();
});

it("tirar: a errada avisa no campo, e a certa faz a cópia", async () => {
  await entrar("tirar-senha", "Banco.pdf");
  expect(document.activeElement).toBe(campo("Senha do PDF"));
  expect(texto()).toContain("Banco (sem senha).pdf");
  expect(botao("Tirar a senha").disabled).toBe(true);
  escrever("Senha do PDF", "pé de maçã 7");
  apertar("Enter");
  await espera();
  expect(alerta()).toBe("Senha errada. Confira as maiúsculas.");
  expect(document.activeElement).toBe(campo("Senha do PDF"));
  escrever("Senha do PDF", SEGREDO);
  expect(alerta()).toBeUndefined();
  apertar("Enter");
  await espera();
  expect(senhas.tirar).toHaveBeenCalledWith(`${CASA}Banco.pdf`, SEGREDO, expect.anything());
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Banco (sem senha).pdf"]);
  semSegredo();
});

it("tirar: com o PDF aberto numa aba, a senha já vem escrita", async () => {
  apoio.senhaDe = () => SEGREDO;
  await entrar("tirar-senha", "Banco.pdf");
  expect(campo("Senha do PDF").value).toBe(SEGREDO);
  expect(botao("Tirar a senha").disabled).toBe(false);
  clicar(botao("Tirar a senha"));
  await espera();
  expect(texto()).toContain("Salvo em");
  semSegredo();
});

it("tirar: o que abre sem senha não pede nada; se não há mesmo o que tirar, diz", async () => {
  senhas.tirar.mockRejectedValue(new ErroDaOficina("sem-senha"));
  await entrar("tirar-senha", "Livre.pdf");
  expect(document.querySelector("input")).toBeNull();
  expect(nomeDoFoco()).toBe("Tirar a senha");
  clicar(botao("Tirar a senha"));
  await espera();
  expect(alerta()).toContain("O PDF não tem senha.");
});

it("num PDF estragado, a cópia tem de ter todas as páginas que a oficina achou, e não só as que o PDF.js viu", async () => {
  apoio.oficina = { ler: async () => ({ paginas: 3 }) as never, remontar: async () => ({ pdf: bytes("3"), perdidas: [] }) };
  await entrar("tirar-senha", "Livre.pdf");
  senhas.tirar.mockResolvedValueOnce(feita("2"));
  clicar(botao("Tirar a senha"));
  await espera();
  expect(alerta()).toContain("saiu com defeito");
  clicar(botao("Tentar de novo"));
  await espera();
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Livre (sem senha).pdf"]);
});
