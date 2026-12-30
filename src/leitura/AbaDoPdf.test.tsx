// A aba de um PDF, com o motor e o programa de mentira: abrir, pedir a senha, dizer o que deu errado, soltar a memória.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { recebeTestes } from "../atualizacao/index.ts";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import { ErroAoAbrir, type MotorDeTela, type PdfAberto } from "../contratos/pdf.ts";
import { abas, abrirPdf, ativarAba, esvaziarAbas, fecharAba, INICIO } from "../moldura/abas.ts";
import { abrirArrastados, abrirTodos } from "../moldura/abrir.ts";
import { achar, apertar, clicar, mostrar, procurar } from "../pecas/para-testes.tsx";
import { ponte } from "../ponte/index.ts";
import { ErroDaOficina, oficina } from "../ponte/oficina.ts";
import { paradas } from "./onde-parou.ts";
import { senhaDe } from "./senhas.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("./motor/index.ts", () => ({ motorDeTela: motor }));

const fechados: string[] = [];
const pdfDeMentira = (nome: string) =>
  ({
    paginas: 3,
    temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async () => [],
    sumario: async () => [],
    links: async () => [],
    fechar: async () => void fechados.push(nome),
  }) as unknown as PdfAberto;

/** Espera o que está a caminho: os bytes, o motor, as páginas. */
const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));
const naFrente = () => document.querySelector<HTMLElement>("[role=tabpanel]:not([inert])")!;
const todas = () => document.querySelectorAll("[role=region][aria-label^=Páginas]").length;
async function abrir(nome: string) {
  act(() => abrirPdf(`C:\\${nome}`, nome));
  await assenta();
}

beforeEach(() => {
  mudarEscolhas({ salvar: "perguntar" });
  esvaziarAbas();
  paradas.mudar(() => []);
  fechados.length = 0;
  motor.abrir.mockReset();
  motor.abrir.mockImplementation(async (dados) => pdfDeMentira(new TextDecoder().decode(dados)));
  vi.spyOn(ponte, "lerArquivo").mockImplementation(async (caminho) => new TextEncoder().encode(caminho.slice(3)).buffer as ArrayBuffer);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("abre o PDF na aba, com a página e o tamanho no meio da barra", async () => {
  mostrar(<App />);
  await abrir("um.pdf");
  expect(naFrente().querySelector("[role=region][aria-label^=Páginas]")?.getAttribute("aria-label")).toBe("Páginas de um.pdf");
  expect(naFrente().querySelector<HTMLInputElement>("input[aria-label='Página, de 3']")?.value).toBe("1");
  clicar(achar("button", "Aumentar"));
  expect(naFrente().querySelector("[aria-label$='Ajustar à largura']")?.textContent).toBe("110%");
});

it("as setas e o PageDown valem assim que o PDF abre", async () => {
  mostrar(<App />);
  await abrir("um.pdf");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Páginas de um.pdf");
});

it("o PDF que termina de abrir numa aba de trás recebe o foco nas folhas quando a pessoa volta", async () => {
  mostrar(<App />);
  act(() => abrirPdf("C:\\um.pdf", "um.pdf"));
  act(() => ativarAba(INICIO));
  await assenta();
  act(() => ativarAba(abas().pdfs[0]!.id));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Páginas de um.pdf");
});

it("o mesmo PDF duas vezes é a mesma aba, e não se lê de novo", async () => {
  mostrar(<App />);
  await abrir("um.pdf");
  await abrir("dois.pdf");
  await abrir("um.pdf");
  expect(abas().pdfs).toHaveLength(2);
  expect(motor.abrir).toHaveBeenCalledTimes(2);
});

it("só se abre o PDF quando a aba vem para a frente, e o foco vai para as folhas", async () => {
  mostrar(<App />);
  act(() => abrirTodos([{ caminho: "C:\\um.pdf", nome: "um.pdf" }, { caminho: "C:\\dois.pdf", nome: "dois.pdf" }]));
  await assenta();
  expect(motor.abrir).toHaveBeenCalledTimes(1);
  act(() => ativarAba(abas().pdfs[0]!.id));
  await assenta();
  expect(motor.abrir).toHaveBeenCalledTimes(2);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Páginas de um.pdf");
});

it("só os três últimos vistos guardam as imagens; os outros voltam quando a pessoa volta", async () => {
  mostrar(<App />);
  for (const n of ["a.pdf", "b.pdf", "c.pdf", "d.pdf"]) await abrir(n);
  expect(todas()).toBe(3);
  act(() => ativarAba(abas().pdfs[0]!.id));
  await assenta();
  expect(todas()).toBe(3);
  expect(naFrente().querySelector("[aria-label='Páginas de a.pdf']")).toBeTruthy();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Páginas de a.pdf");
  expect(motor.abrir).toHaveBeenCalledTimes(4);
});

it("fechar a aba fecha o PDF", async () => {
  mostrar(<App />);
  await abrir("um.pdf");
  act(() => fecharAba(abas().ativa));
  expect(fechados).toEqual(["um.pdf"]);
});

it("pede a senha, recusa a errada e abre com a certa, lendo o arquivo uma vez só", async () => {
  motor.abrir.mockImplementation(async (_dados, senha) => {
    if (senha === "vaso") return { ...pdfDeMentira("senha"), temSenha: true };
    throw new ErroAoAbrir(senha ? "senha-errada" : "pede-senha");
  });
  mostrar(<App />);
  await abrir("senha.pdf");
  const campo = document.querySelector<HTMLInputElement>("input[aria-label=Senha]")!;
  const abre = () => achar("button", "Abrir") as HTMLButtonElement;
  expect(document.activeElement).toBe(campo);
  expect(abre().disabled).toBe(true);
  const escreve = (v: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, v);
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
  escreve("balde");
  clicar(abre());
  await assenta();
  expect(naFrente().querySelector("[role=alert]")?.textContent).toBe("Senha errada. Confira as maiúsculas.");
  escreve("vaso");
  expect(naFrente().querySelector("[role=alert]")).toBeNull();
  clicar(abre());
  await assenta();
  expect(naFrente().querySelector("[role=region][aria-label^=Páginas]")).toBeTruthy();
  expect(ponte.lerArquivo).toHaveBeenCalledTimes(1);
  // A ferramenta que vier a seguir não pede de novo; fechada a aba, ninguém mais sabe a senha.
  const { caminho } = abas().pdfs[0]!;
  expect(senhaDe(caminho)).toBe("vaso");
  act(() => fecharAba(abas().ativa));
  expect(senhaDe(caminho)).toBeUndefined();
});

it.each([
  ["estragado", "um está estragado"],
  ["outro", "Não deu para abrir um"],
] as const)("quando o motor diz %s, a aba diz o que houve", async (motivo, frase) => {
  motor.abrir.mockRejectedValue(new ErroAoAbrir(motivo));
  mostrar(<App />);
  await abrir("um.pdf");
  expect(naFrente().querySelector("h1")?.textContent).toBe(frase);
  expect(document.activeElement?.textContent).toBe("Abrir outro PDF…");
});

it("arquivo que sumiu: diz qual e tenta de novo quando a pessoa pede", async () => {
  vi.mocked(ponte.lerArquivo).mockRejectedValueOnce("sumiu");
  mostrar(<App />);
  await abrir("um.pdf");
  expect(naFrente().querySelector("h1")?.textContent).toBe("Não encontrei um.pdf");
  expect(procurar("button", "Mostrar na pasta")).toBeUndefined();
  clicar(achar("button", "Tentar de novo"));
  await assenta();
  expect(naFrente().querySelector("[role=region][aria-label^=Páginas]")).toBeTruthy();
});

it("o que se solta na janela: os PDFs abrem; um arquivo de outro tipo, sozinho, é avisado na aba dele", async () => {
  mostrar(<App />);
  act(() => abrirArrastados([{ caminho: "C:\\a.PDF", nome: "a.PDF" }, { caminho: "C:\\foto.png", nome: "foto.png" }]));
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["a.PDF"]);
  vi.mocked(ponte.lerArquivo).mockRejectedValueOnce("nao-e-pdf");
  act(() => abrirArrastados([{ caminho: "C:\\foto.png", nome: "foto.png" }]));
  await assenta();
  expect(naFrente().querySelector("h1")?.textContent).toBe("foto.png não é um PDF");
});

it("o Mais tem o medidor, só para quem recebe versões de teste", async () => {
  mostrar(<App />);
  await abrir("um.pdf");
  clicar(achar("button", "Mais"));
  expect(procurar("menuitem", "Medir este PDF")).toBeUndefined();
  act(() => recebeTestes.mudar(() => true));
  clicar(achar("menuitem", "Medir este PDF"));
  expect(naFrente().textContent).toContain("Abrindo…");
  clicar(achar("button", "Parar"));
  expect(naFrente().querySelector("[role=region][aria-label^=Páginas]")).toBeTruthy();
  apertar("Ctrl+W");
  await assenta();
});

/** Uma anotação solta, pelo painel. */
async function anotar(texto: string) {
  // O jsdom não sabe rolar.
  HTMLElement.prototype.scrollTo = () => {};
  clicar(naFrente().querySelector<HTMLElement>("button[aria-label^=Anotações]") ?? achar("button", "Anotações"));
  clicar([...naFrente().querySelectorAll("button")].find((b) => b.textContent === "Anotar")!);
  const campo = document.activeElement as HTMLTextAreaElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(campo, texto);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  clicar(achar("button", "Salvar"));
  await assenta();
}

it("em 'Sempre', as anotações vêm do arquivo e voltam para ele: fechar a aba espera gravar", async () => {
  mudarEscolhas({ salvar: "sempre" });
  const gravar = vi.spyOn(oficina, "gravar");
  mostrar(<App />);
  await abrir("grava.pdf");
  await anotar("Comprar terra");
  expect(gravar).not.toHaveBeenCalled();
  act(() => fecharAba(abas().ativa));
  await assenta();
  expect([abas().pdfs.length, fechados]).toEqual([0, ["grava.pdf"]]);
  expect(gravar.mock.lastCall![3]).toMatchObject([{ fazer: "por", anotacao: { texto: "Comprar terra", autor: "" } }]);
  await abrir("grava.pdf");
  expect(naFrente().querySelector("button[aria-label^=Anotações]")?.textContent ?? naFrente().textContent).toContain("Anotações 1");
});

it("em 'Sempre', se não gravou, fechar a aba pergunta antes; o Enter não joga nada fora", async () => {
  mudarEscolhas({ salvar: "sempre" });
  const gravar = vi.spyOn(oficina, "gravar").mockRejectedValue(new ErroDaOficina("caiu"));
  mostrar(<App />);
  await abrir("falha.pdf");
  await anotar("Comprar terra");
  apertar("Ctrl+W");
  await assenta();
  const janela = () => document.querySelector("[role=dialog][aria-modal]");
  expect(janela()?.textContent).toContain("Fechar “falha”?");
  expect(document.activeElement?.textContent).toBe("Tentar de novo");
  apertar("Escape");
  expect([janela(), abas().pdfs.length]).toEqual([null, 1]);
  apertar("Ctrl+W");
  await assenta();
  clicar(achar("button", "Fechar sem gravar"));
  await assenta();
  expect([abas().pdfs.length, fechados]).toEqual([0, ["falha.pdf"]]);
  gravar.mockRestore();
  await abrir("falha.pdf");
  expect(naFrente().textContent).not.toContain("Anotações 1");
});

it("se as anotações não abrem, o PDF abre assim mesmo, e a pessoa fica sabendo", async () => {
  vi.spyOn(oficina, "ler").mockRejectedValueOnce(new ErroDaOficina("caiu"));
  mostrar(<App />);
  await abrir("semler.pdf");
  expect(naFrente().querySelector("[aria-label^=Páginas]")).toBeTruthy();
  expect(document.body.textContent).toContain("Não deu para abrir as anotações deste PDF.");
  clicar(achar("button", "Tentar de novo"));
  await assenta();
  expect(document.body.textContent).not.toContain("Não deu para abrir as anotações");
});
