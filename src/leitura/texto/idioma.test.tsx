import { act, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { PdfAberto, Trecho } from "../../contratos/pdf.ts";
import { mostrar } from "../../pecas/para-testes.tsx";
import { usarIdioma } from "./idioma.ts";

const LINHA = "O condomínio avisa os moradores de que a água não vai faltar na segunda, mas o elevador da garagem ainda está em obras.";
const trecho = (texto: string, y: number): Trecho => ({ texto, quadro: { x1: 50, y1: y, x2: 450, y2: y + 12 }, fimDaLinha: true });
const pdf = (idioma: string | null, linhas: number) =>
  ({
    paginas: 1,
    texto: vi.fn(async () => Array.from({ length: linhas }, (_, i) => trecho(LINHA, 700 - i * 20))),
    informacoes: async () => ({ idioma }),
  }) as unknown as PdfAberto;

const Texto = ({ de, tem = true }: { de: PdfAberto; tem?: boolean }) => <p lang={usarIdioma(de, tem)}>{LINHA}</p>;
const lang = async (peca: ReactNode) => {
  mostrar(<div id="tela">{peca}</div>);
  await act(() => new Promise((r) => setTimeout(r, 600)));
  return [...document.querySelectorAll("#tela p")].at(-1)!.getAttribute("lang");
};

it("um PDF em português que se diz em inglês é lido com a voz de português", async () => {
  expect(await lang(<Texto de={pdf("en-US", 6)} />)).toBe("pt-BR");
});

it("com pouco texto, vale o que o PDF diz, se tem forma de idioma", async () => {
  expect(await lang(<Texto de={pdf("fr-CA", 0)} />)).toBe("fr-CA");
  expect(await lang(<Texto de={pdf("<script>", 0)} />)).toBe(null);
});

it("enquanto não há texto na tela, ninguém lê o PDF atrás do idioma", async () => {
  const de = pdf("en-US", 6);
  await lang(<Texto de={de} tem={false} />);
  expect(de.texto).not.toHaveBeenCalled();
});
