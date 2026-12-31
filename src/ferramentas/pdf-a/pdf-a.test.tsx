// Converter em PDF/A como a pessoa faz, com uma oficina de mentira que responde como a de verdade.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { esvaziarAbas } from "../../moldura/abas.ts";
import { abrirArrastados } from "../../moldura/abrir.ts";
import { achar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { SEM_NADA_A_DIZER, type Convertido, type ConverterEmPdfA } from "../../ponte/pdf-a.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, escolhido, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { aConferir } from "../montagem.ts";
import { valeConferir } from "./frases.ts";
import { pdfA } from "./pdf-a.ts";

const janela = vi.hoisted(() => ({ escolher: vi.fn<() => Promise<{ caminho: string; nome: string }[]>>() }));
vi.mock("../../ponte/escolher.ts", async (original) => ({ ...(await original<object>()), escolherArquivos: janela.escolher }));

const [TESE, ATA, EDITAL] = ["C:\\Casa\\Tese.pdf", "C:\\Casa\\Ata.pdf", "C:\\Casa\\Edital.pdf"];
let apoio: ApoioDeMentira;
let responder: (caminho: string) => Partial<Convertido> | Promise<Partial<Convertido>>;
let pedidos: { caminho: string; senha: string; parar: AbortSignal }[];
/** O PDF que a oficina devolve; sem isto, um com as mesmas páginas. */
let saiu: string | null;

beforeEach(() => {
  apoio = apoioDeMentira({ [TESE]: "12", [ATA]: "3", [EDITAL]: "5" });
  pedidos = [];
  responder = () => ({});
  saiu = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const converter: ConverterEmPdfA = async (caminho, senha, aoAndar, parar) => {
  pedidos.push({ caminho, senha, parar });
  aoAndar(0.5);
  const convertido = { ...SEM_NADA_A_DIZER, ...(await responder(caminho)) };
  return { convertido, pdf: convertido.jaEra ? new Uint8Array() : bytes(saiu ?? `0${apoio.disco.get(caminho)}`), comAnotacoes: true };
};
const espera = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));
const texto = () => document.querySelector("main")!.textContent!.replaceAll("\u00a0", " ");
const titulo = () => document.querySelector("h2")!.textContent!.replaceAll("\u00a0", " ");
const salvos = () => [...apoio.salvador.arquivos.keys()];

async function entrar(caminho: string, ...outros: string[]) {
  const f = ferramenta(FICHAS["pdf-a"], pdfA(converter, motorDeMentira), apoio);
  mostrar(<f.Componente arquivo={caminho} />);
  await espera();
  if (outros.length) {
    act(() => abrirArrastados(outros.map(escolhido)));
    await espera();
  }
}
async function mandar() {
  clicar(achar("button", "Converter em PDF/A"));
  await espera();
}

it("sai uma cópia com outro nome, e a tela diz que ela foi conferida", async () => {
  const antes = new Map(apoio.disco);
  await entrar(TESE);
  expect(texto()).toContain("Tese (PDF-A).pdf");
  await mandar();
  expect(titulo()).toBe("Conferido: segue o PDF/A-2b.");
  expect(texto()).toContain("Tese (PDF-A).pdf");
  expect(texto()).not.toContain("Vale conferir");
  expect(salvos()).toEqual(["Tese (PDF-A).pdf"]);
  expect(apoio.disco).toEqual(antes);
  clicar(achar("button", "Abrir o PDF"));
  expect(apoio.abertosAqui).toEqual(["Tese (PDF-A).pdf"]);
});

it("diz as páginas que viraram imagem e o que não foi", async () => {
  responder = () => ({ imagens: [2, 5], midia: [3], links: [4, 4], papel: true, anexos: ["regas.csv"], assinatura: true, senha: true });
  await entrar(TESE);
  await mandar();
  const conferir = texto().slice(texto().indexOf("Vale conferir"));
  for (const frase of ["As páginas viraram imagem", "p. 2 e 5", "O PDF novo não tem a assinatura digital", "O PDF novo abre sem senha", "O som ou o vídeo não toca mais", "Alguns links não funcionam maisp. 4", "O anexo “regas.csv” não foi para o PDF novo", "A impressão pode sair diferente do original"]) expect(conferir).toContain(frase);
});

it("do link que estava no sumário, não diz página", async () => {
  responder = () => ({ links: [0] });
  await entrar(TESE);
  await mandar();
  expect(texto()).toContain("Um link não funciona mais");
  expect(texto()).not.toContain("p. 0");
});

it("o que já é PDF/A não ganha arquivo, e se abre o próprio", async () => {
  responder = () => ({ jaEra: true });
  await entrar(TESE);
  await mandar();
  expect(titulo()).toBe("Este PDF já é PDF/A.");
  expect(texto()).not.toContain("Salvo em");
  expect(salvos()).toEqual([]);
  clicar(achar("button", "Abrir o PDF"));
  expect(apoio.abertosAqui).toEqual(["Tese.pdf"]);
});

it("vários: um PDF/A de cada um, com o que já era indo igual", async () => {
  responder = (caminho) => (caminho === ATA ? { jaEra: true } : caminho === EDITAL ? { imagens: [1] } : {});
  await entrar(TESE, ATA, EDITAL);
  await mandar();
  expect(titulo()).toBe("Conferidos: seguem o PDF/A-2b.");
  expect(texto()).toContain("3 PDFs");
  expect(salvos()).toEqual(["Tese (PDF-A).pdf", "Ata (PDF-A).pdf", "Edital (PDF-A).pdf"]);
  expect(await Promise.all([...apoio.salvador.arquivos.values()].map((b) => b.text()))).toEqual(["012", "3", "05"]);
  const conferir = texto().slice(texto().indexOf("Vale conferir"));
  expect(conferir).toMatch(/Ata.*Já era PDF\/A, e a cópia é igual.*Edital.*A página virou imagem/);
});

it("vários que já eram: nenhum arquivo", async () => {
  responder = () => ({ jaEra: true });
  await entrar(TESE, ATA);
  await mandar();
  expect(titulo()).toBe("Estes PDFs já são PDF/A.");
  expect(salvos()).toEqual([]);
});

it("o que não tem jeito não vira arquivo nenhum, nem com aviso", async () => {
  responder = () => Promise.reject(new ErroDaOficina("nao-vira-pdf-a", "6.1.13-11"));
  await entrar(TESE);
  await mandar();
  expect(texto()).toContain("Não deu para converter em PDF/A");
  expect(texto()).not.toContain("6.1.13");
  expect(texto()).not.toContain("Conferido");
  // Repetir daria no mesmo: só se oferece escolher outro.
  expect(procurar("button", "Tentar de novo")).toBeUndefined();
  expect(texto()).not.toContain("Vai se chamar");
  expect(salvos()).toEqual([]);
});

it("entre vários, diz qual não deu e volta para a lista", async () => {
  responder = (caminho) => (caminho === ATA ? Promise.reject(new ErroDaOficina("nao-vira-pdf-a")) : {});
  await entrar(TESE, ATA);
  await mandar();
  expect(texto()).toContain("O PDF “Ata” não passou na conferência. Tire esse PDF da lista e tente de novo.");
  expect(salvos()).toEqual([]);
  clicar(achar("button", "Tentar de novo"));
  await espera();
  expect(achar("button", "Converter em PDF/A")).toBeTruthy();
});

it("a folha grande demais, sozinha: diz o motivo", async () => {
  responder = (caminho) => (caminho === TESE ? Promise.reject(new ErroDaOficina("folha-enorme")) : {});
  await entrar(TESE);
  await mandar();
  expect(texto()).toContain("O PDF tem uma folha com mais de 5 metros, e o PDF/A não aceita.");
  expect(procurar("button", "Tentar de novo")).toBeUndefined();
  expect(salvos()).toEqual([]);
});

it("a folha grande demais, entre outros: diz de qual PDF é", async () => {
  responder = (caminho) => (caminho === TESE ? Promise.reject(new ErroDaOficina("folha-enorme")) : {});
  await entrar(TESE, ATA);
  await mandar();
  expect(texto()).toContain("O PDF “Tese” tem uma folha com mais de 5 metros, e o PDF/A não aceita. Tire esse PDF da lista e tente de novo.");
  expect(salvos()).toEqual([]);
});

it("recusado sozinho, o PDF dá lugar aos que vêm depois, e não os trava", async () => {
  responder = (caminho) => (caminho === TESE ? Promise.reject(new ErroDaOficina("folha-enorme")) : {});
  await entrar(TESE);
  await mandar();
  janela.escolher.mockResolvedValueOnce([]).mockResolvedValueOnce([ATA, EDITAL].map(escolhido));
  // Fechar a janela sem escolher nada não tira o que estava na lista.
  clicar(achar("button", "Escolher PDF…"));
  await espera();
  expect(texto()).toContain("Tese");
  clicar(achar("button", "Adicionar"));
  await espera();
  expect(texto()).not.toContain("Tese");
  await mandar();
  expect(texto()).toContain("Conferidos: seguem o PDF/A-2b.");
  expect(salvos()).toEqual(["Ata (PDF-A).pdf", "Edital (PDF-A).pdf"]);
});

it("a cópia que não abre com todas as páginas não se salva", async () => {
  saiu = "11";
  await entrar(TESE);
  await mandar();
  expect(texto()).toContain("Não deu para converter em PDF/A");
  expect(salvos()).toEqual([]);
});

it("cancelar para a oficina e volta às escolhas, sem deixar arquivo", async () => {
  responder = () => new Promise(() => {});
  await entrar(TESE);
  await mandar();
  expect(texto()).toContain("Convertendo em PDF/A…");
  expect(texto()).toMatch(/Página \d+ de 12/);
  clicar(achar("button", "Cancelar"));
  await espera();
  expect(pedidos[0]!.parar.aborted).toBe(true);
  expect(procurar("button", "Converter em PDF/A")).toBeTruthy();
  expect(salvos()).toEqual([]);
});

it("as frases do que ficou diferente", () => {
  const ditas = (c: Partial<Convertido>, arquivo?: string) => valeConferir({ convertido: { ...SEM_NADA_A_DIZER, ...c }, comAnotacoes: true }, arquivo).map((l) => l.texto);
  expect(ditas({})).toEqual([]);
  expect(ditas({ emBranco: [4] })).toEqual(["A página já estava estragada e ficou em branco"]);
  expect(ditas({ parecidas: [1, 3] })).toEqual(["A letra foi trocada por uma parecida"]);
  expect(ditas({ anexos: ["a.csv", "b.mp3"] })).toEqual(["Os anexos “a.csv” e “b.mp3” não foram para o PDF novo"]);
  expect(ditas({ anexos: ["1", "2", "3", "4"] })).toEqual(["4 anexos não foram para o PDF novo"]);
  expect(ditas({ anexos: [""] })).toEqual(["O anexo não foi para o PDF novo"]);
  expect(ditas({ semLetra: [2] })).toEqual(["Um texto saiu em branco, porque falta a letra dele"]);
  expect(ditas({ escondidas: [0], camposEscondidos: [0, 1] })).toEqual(["Uma anotação escondida não foi para o PDF novo", "Os campos escondidos do formulário saíram das páginas"]);
  expect(ditas({ comandos: true })).toEqual(["Os comandos automáticos do PDF não foram para o PDF novo"]);
  // Num formulário, as contas já são os comandos.
  expect(ditas({ contas: true, comandos: true })).toHaveLength(1);
  expect(ditas({ contas: true })).toEqual(["O formulário não faz mais contas sozinho, e os botões dele não funcionam"]);
  expect(valeConferir({ convertido: SEM_NADA_A_DIZER, comAnotacoes: false })).toEqual([{ texto: "As anotações que faltava gravar não foram para o PDF novo" }]);
});

it("numerar, juntar e as outras dizem quando o PDF novo deixou de ser PDF/A", () => {
  expect(aConferir([{ aviso: "sem-pdf-a", fonte: 0 }])).toEqual([{ texto: "O PDF novo não é PDF/A" }]);
  expect(aConferir([{ aviso: "sem-pdf-a", fonte: 0 }, { aviso: "sem-pdf-a", fonte: 0 }], 2)).toEqual([{ texto: "Os PDFs novos não são PDF/A" }]);
});
