import { describe, expect, it } from "vitest";
import combinado from "../../../testes/contratos/cobrir.json";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { oQueSaiu, paginasComSobra } from "./copia.ts";
import { COMECO, comOutras, desfazer, refazer, type Escolhas } from "./escolhas.ts";
import { folhaDe } from "./para-testes.ts";
import { aindaServem, doTexto, estaoCobertas, mudarArea, mudarPalavras, NENHUMA, por, quantos, textosDe, tirarArea, trechosDe, type Tarjas } from "./tarjas.ts";

const folhas = [folhaDe("Joana Prates, CPF 529.982.247-25.\nRua Itajaí, 70"), folhaDe("Joana Prates mora aqui. joana@exemplo.com")];
const achar = (pagina: number, texto: string) => {
  const de = folhas[pagina]!.texto.indexOf(texto);
  return doTexto(folhas[pagina]!, pagina, { de, ate: de + texto.length });
};
const cobrir = (t: Tarjas, ...quais: ReturnType<typeof achar>[]) => mudarPalavras(t, folhas, quais, true);
const area = { x1: 72, y1: 640.5, x2: 232, y2: 660 };

describe("o que a pessoa cobriu", () => {
  it("palavras seguidas são um trecho; com uma vírgula no meio, só se fazem parte do mesmo dado", () => {
    let t = cobrir(NENHUMA, { pagina: 0, de: 0, ate: 1 });
    expect(quantos(t)).toBe(1);
    t = cobrir(t, { pagina: 0, de: 1, ate: 2 });
    expect(textosDe(t)).toEqual([{ pagina: 0, texto: "Joana Prates" }]);
    // "CPF" vem depois de uma vírgula: é outro trecho.
    t = cobrir(t, { pagina: 0, de: 2, ate: 3 });
    expect(quantos(t)).toBe(2);
    t = cobrir(NENHUMA, achar(0, "Rua Itajaí, 70"));
    expect(textosDe(t)).toEqual([{ pagina: 0, texto: "Rua Itajaí, 70" }]);
  });

  it("um achado está marcado quando todas as palavras dele estão cobertas", () => {
    const [nome, cpf] = [achar(0, "Joana Prates"), achar(0, "529.982.247-25")];
    const t = cobrir(NENHUMA, nome, cpf);
    expect(estaoCobertas(t, [nome, cpf])).toBe(true);
    expect(estaoCobertas(t, [nome, achar(1, "Joana Prates")])).toBe(false);
    const semUma = mudarPalavras(t, folhas, [{ ...nome, ate: nome.de + 1 }], false);
    expect(estaoCobertas(semUma, [nome])).toBe(false);
    expect(mudarPalavras(semUma, folhas, [nome, cpf], false).palavras.size).toBe(0);
  });

  it("pede à oficina do jeito combinado", () => {
    let t = cobrir(NENHUMA, achar(0, "529.982.247-25"));
    t = por(por(t, { pagina: 1, quadro: { ...area, x1: 0 } }), { pagina: 2, quadro: area });
    t = tirarArea(t, 1);
    expect(trechosDe(t)).toEqual([{ pagina: 0, onde: { letras: [18, 32] } }, combinado.trechos[1]]);
    expect(trechosDe(mudarArea(t, 2, { ...area, x1: 1 }))[1]).toEqual({ pagina: 2, onde: { area: { ...area, x1: 1 } } });
  });

  it("não serve mais se as letras da página são outras", () => {
    const t = cobrir(NENHUMA, achar(1, "Joana Prates"));
    expect(aindaServem(t, folhas)).toBe(true);
    expect(aindaServem(t, [folhaDe("outra"), folhas[1]!])).toBe(true);
    expect(aindaServem(t, [folhas[0]!, folhaDe("Joana Prates mora ali. joana@exemplo.com")])).toBe(false);
    expect(aindaServem(t, [folhas[0]!])).toBe(false);
  });
});

it("desfaz e refaz; os passos com que se leva uma área se desfazem de uma vez", () => {
  let e: Escolhas = COMECO;
  const mudar = (parte: Partial<Escolhas>) => (e = { ...e, ...parte });
  mudar(comOutras(e, cobrir(e.tarjas, achar(0, "Joana Prates"))));
  mudar(comOutras(e, por(e.tarjas, { pagina: 0, quadro: area })));
  for (const x1 of [71, 70, 69]) mudar(comOutras(e, mudarArea(e.tarjas, 1, { ...area, x1 }), "area 1"));
  expect(comOutras(e, e.tarjas)).toEqual({});
  mudar(desfazer(e));
  expect(e.tarjas.areas[0]!.quadro).toEqual(area);
  mudar(desfazer(e));
  expect(quantos(e.tarjas)).toBe(1);
  mudar(refazer(e));
  mudar(refazer(e));
  expect(e.tarjas.areas[0]!.quadro.x1).toBe(69);
  expect(refazer(e)).toEqual({});
  mudar(desfazer(e));
  // Quem muda outra coisa não refaz mais a de antes.
  mudar(comOutras(e, tirarArea(e.tarjas, 1)));
  expect(refazer(e)).toEqual({});
  for (let i = 0; i < 9; i++) mudar(desfazer(e));
  expect(e.tarjas).toBe(NENHUMA);
});

describe("a cópia, no PDF.js", () => {
  const copia = (...paginas: string[]) => ({ texto: async (n: number) => paginas[n - 1]!.split(" ").map((texto) => ({ texto })) }) as unknown as PdfAberto;
  const cobertas = cobrir(NENHUMA, achar(0, "Joana Prates"), achar(0, "529.982.247-25"));

  it("aponta a página em que ainda se lê o que se cobriu, ainda que partido", async () => {
    const saiu = oQueSaiu(cobertas, folhas);
    expect(await paginasComSobra(copia(", CPF . Rua Itajaí, 70", folhas[1]!.texto), saiu)).toEqual([]);
    expect(await paginasComSobra(copia("CPF 529. 982 .247 -25", ""), saiu)).toEqual([1]);
    expect(await paginasComSobra(copia("JOANA", ""), saiu)).toEqual([1]);
  });

  it("o que a própria página ainda diz em outro lugar não é sobra", () => {
    const folha = folhaDe("Joana Prates e Joana Lima");
    const saiu = oQueSaiu(mudarPalavras(NENHUMA, [folha], [{ pagina: 0, de: 0, ate: 2 }], true), [folha]);
    expect([...saiu.get(0)!]).toEqual(["joanaprates", "prates"]);
  });
});
