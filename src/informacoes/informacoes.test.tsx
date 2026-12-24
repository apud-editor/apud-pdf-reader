import { act } from "react";
import { expect, it, vi } from "vitest";
import { LojaNaMemoria } from "../anotacoes/loja-na-memoria.ts";
import exemplo from "../../testes/contratos/anotacoes.json";
import type { Anotacao } from "../contratos/anotacoes.ts";
import type { Pagina, PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { clicar, achar, mostrar } from "../pecas/para-testes.tsx";
import { ponte } from "../ponte/index.ts";
import { abrirInformacoes } from "./abertas.ts";
import { dizerGrifos, ondeEsta, papelDoPdf, quando, seusGrifos, tamanhoDoArquivo } from "./dizer.ts";
import { JanelaDeInformacoes } from "./Informacoes.tsx";

const doExemplo = exemplo as unknown as Anotacao[];
const pdfDe = (paginas: (Partial<Pagina> | null)[]) =>
  ({
    paginas: paginas.length,
    temSenha: false,
    pagina: async (n: number) => paginas[n - 1] && { numero: n, giro: 0, ...paginas[n - 1] },
    desenhar: async () => {},
    informacoes: async () => ({ titulo: "Horta em vasos", autor: null, criado: null, mudado: null }),
  }) as unknown as PdfAberto;
const A4 = { largura: 595.28, altura: 841.89 };

it("o tamanho, como o Windows conta", () => {
  expect([1, 800, 60_000, 1_048_000, 19_293_798, 1_620_000_000].map(tamanhoDoArquivo)).toEqual(["1 byte", "800 bytes", "59 KB", "1 MB", "18,4 MB", "1,5 GB"]);
});

it("a data, perto e longe", () => {
  const agora = new Date(2026, 11, 24, 0, 30);
  const em = (...d: [number, number, number, number, number]) => quando(new Date(...d), agora);
  expect(em(2026, 11, 24, 0, 5)).toBe("Hoje, às 0h05");
  expect(em(2026, 11, 23, 23, 0)).toBe("Ontem, às 23h");
  expect(em(2026, 11, 23, 1, 40)).toBe("Ontem, à 1h40");
  expect(em(2026, 11, 22, 9, 0)).toBe("22 de dezembro de 2026");
  expect(em(2026, 11, 25, 9, 0)).toBe("25 de dezembro de 2026");
});

it("a pasta, com os nomes que a pessoa conhece", () => {
  expect(ondeEsta("C:\\Users\\Ana\\Documents\\Casa\\Horta.pdf")).toBe("Documentos › Casa");
  expect(ondeEsta("C:\\Users\\Ana\\OneDrive\\Desktop\\Horta.pdf")).toBe("OneDrive › Área de Trabalho");
  expect(ondeEsta("C:\\Users\\Ana\\Casa\\Documents\\Horta.pdf")).toBe("Casa › Documents");
  expect(ondeEsta("C:\\Users\\Ana\\Horta.pdf")).toBe("C: › Users › Ana");
  expect(ondeEsta("D:\\Horta.pdf")).toBe("D:");
  expect(ondeEsta("\\\\servidor\\casa\\Horta.pdf")).toBe("servidor › casa");
});

it("o papel", async () => {
  expect(await papelDoPdf(pdfDe([A4, { ...A4, giro: 90 }, null, { largura: 842, altura: 595 }]))).toBe("em A4");
  expect(await papelDoPdf(pdfDe([{ largura: 612, altura: 792 }]))).toBe("em Carta");
  expect(await papelDoPdf(pdfDe([A4, { largura: 612, altura: 792 }]))).toBe("de tamanhos diferentes");
  expect(await papelDoPdf(pdfDe([{ largura: 425.2, altura: 595.3, giro: 90 }]))).toBe("de 21 × 15 cm");
  expect(await papelDoPdf(pdfDe([null]))).toBeNull();
});

it("os grifos: só os da pessoa, e só diz gravado quando está", () => {
  expect(seusGrifos([])).toBe(0);
  expect(seusGrifos([...doExemplo.map((a) => ({ ...a, deFora: true }))])).toBe(0);
  expect(seusGrifos(doExemplo)).toBe(doExemplo.filter((a) => !a.deFora && ["grifo", "sublinhado", "area"].includes(a.tipo) && (!("cor" in a) || a.cor)).length);
  expect(dizerGrifos(0, "gravado")).toBe("Nenhum");
  expect(dizerGrifos(3, "gravado")).toBe("3, gravados neste PDF");
  expect(dizerGrifos(1, "gravado")).toBe("1, gravado neste PDF");
  expect(dizerGrifos(3, "gravando")).toBe("3");
  expect(dizerGrifos(3, "erro")).toBe("3, ainda não gravados neste PDF");
});

it("a janela inteira", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const mostrarNaPasta = vi.spyOn(ponte, "mostrarNaPasta").mockResolvedValue();
  const leitura: Leitura = { caminho: "C:\\Users\\Ana\\Documents\\Casa\\Horta em vasos.pdf", nome: "Horta em vasos.pdf", pdf: pdfDe([A4, A4]), anotacoes: new LojaNaMemoria(), escaneado: false };
  const pedirDados = vi.fn(async () => ({ bytes: 19_293_798, criado: new Date(2026, 2, 12).getTime(), mudado: null }));
  mostrar(<JanelaDeInformacoes leitura={leitura} pedirDados={pedirDados} />);
  expect(document.querySelector("[role=dialog]")).toBeNull();
  await act(async () => (abrirInformacoes(leitura), await new Promise((r) => setTimeout(r, 5))));
  const linhas = Object.fromEntries([...document.querySelectorAll("dl > div")].map((d) => [d.children[0]!.textContent, d.children[1]!.textContent]));
  expect(linhas).toEqual({
    Título: "Horta em vasos",
    Autor: "Não informado",
    Páginas: "2, em A4",
    Tamanho: "18,4 MB",
    "Onde está": "Documentos › Casa",
    Criado: "12 de março de 2026",
    Mudado: "Não informado",
    Senha: "Não tem",
    "Seus grifos": "Nenhum",
  });
  clicar(achar("button", "Mostrar na pasta"));
  expect(mostrarNaPasta).toHaveBeenCalledWith(leitura.caminho);
  clicar(achar("button", "Fechar"));
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
