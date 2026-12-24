import { describe, expect, it } from "vitest";
import type { Trecho } from "../../contratos/pdf.ts";
import { arrumar } from "../texto/linhas.ts";
import { achar, arrumarPedido, indexar } from "./indice.ts";

const pagina = (...linhas: string[]) =>
  arrumar(linhas.map((texto, i): Trecho => ({ texto, quadro: { x1: 0, y1: 700 - 20 * i, x2: 400, y2: 712 - 20 * i }, fimDaLinha: true })));

/** O que a busca acha, escrito como está no texto da página. */
function acha(linhas: string[], consulta: string) {
  const t = pagina(...linhas);
  const tudo = t.linhas.map((l) => l.texto).join("");
  return achar(indexar(t), arrumarPedido(consulta)).map((a) => tudo.slice(a.de, a.ate));
}

describe("o que se acha", () => {
  it("não liga para maiúscula nem acento", () => {
    expect(acha(["A Água da ÁGUA, agua."], "agua")).toEqual(["Água", "ÁGUA", "agua"]);
    expect(acha(["agua e AGUA"], "Água")).toEqual(["agua", "AGUA"]);
    // acento escrito como uma marca solta, depois da letra
    expect(acha(["a\u0301gua"], "água")).toEqual(["a\u0301gua"]);
  });

  it("acha as letras coladas da tipografia", () => {
    expect(acha(["O \ufb01lme e o \ufb02uxo"], "filme")).toEqual(["\ufb01lme"]);
    expect(acha(["O \ufb01lme e o \ufb02uxo"], "flu")).toEqual(["\ufb02u"]);
  });

  it("emenda a palavra cortada no fim da linha", () => {
    for (const hifen of ["-", "\u2010", "\u00ad"]) expect(acha([`pela ma${hifen}`, "nhã cedo"], "manhã")).toEqual([`ma${hifen}nhã`]);
    expect(acha(["o guarda-", "chuva novo"], "guarda-chuva")).toEqual(["guarda-chuva"]);
    expect(acha(["o guarda-", "-chuva novo"], "guarda-chuva")).toEqual(["guarda--chuva"]);
    expect(acha(["de 2025-", "2026"], "2025-2026")).toEqual(["2025-2026"]);
  });

  it("acha o texto que atravessa a linha, com um espaço só", () => {
    expect(acha(["a terra  ", "  seca depressa"], "terra seca")).toEqual(["terra    seca"]);
    expect(acha(["a terra", "seca"], "terraseca")).toEqual([]);
    expect(acha(["um travessão -", "solto"], "- solto")).toEqual(["-solto"]);
  });

  it("os achados não se cruzam, e nada vazio", () => {
    expect(acha(["aaaaa"], "aa")).toEqual(["aa", "aa"]);
    expect(acha(["abc"], "   ")).toEqual([]);
  });
});
