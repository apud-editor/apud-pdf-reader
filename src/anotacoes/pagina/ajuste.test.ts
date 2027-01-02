// @vitest-environment node
// Achar de volta as letras de um trecho marcado, e mudar uma ponta sem mexer na outra.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "../../leitura/motor/para-testes.ts";
import { arrumar, emVolta, faixas, type TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { comAPonta, daTecla, ondeAponta, ondeEsta, type Ponta } from "./ajuste.ts";
import { grifo, pdfDeMentira } from "./para-testes.ts";
import { arredondar } from "./quadros.ts";
import { palavras } from "./teclado.ts";
import { letrasDoTrecho } from "./trecho.ts";

vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} }));
vi.mock("../../leitura/texto/regua.ts", () => ({ regua: (t: string) => t.length }));
const regua = (t: string) => t.length;

describe("as letras de um trecho marcado", () => {
  let motor: MotorDeTela;
  beforeAll(async () => void (motor = await motorDosTestes()));
  const ida = (t: TextoDaPagina, de: number, ate: number) => letrasDoTrecho(t, faixas(t, de, ate, regua).map((f) => arredondar(emVolta(f))));

  it.each(["horta.pdf", "colunas.pdf", "giradas.pdf", "respostas.pdf", "fracoes.pdf", "centrado.pdf"])("%s: cada palavra, e cada uma até a vigésima depois dela", async (nome) => {
    const pdf = await motor.abrir(pdfDeProva(nome));
    for (let n = 1; n <= pdf.paginas; n++) {
      const t = arrumar(await pdf.texto(n));
      const lista = palavras(t);
      for (const [i, [de, ate]] of lista.entries()) {
        expect(ida(t, de, ate)).toEqual([de, ate]);
        const longe = lista[i + 20];
        if (longe) expect(ida(t, de, longe[1])).toEqual([de, longe[1]]);
      }
    }
  });

  it.each([12, 30, 45, 60, 90, 180, 270])("com o texto inclinado em %i graus", (angulo) => {
    const a = (angulo * Math.PI) / 180;
    const linha = (i: number, texto: string) => {
      const [x, y] = [300 + 20 * i * Math.sin(a), 400 - 20 * i * Math.cos(a)];
      return { texto, quadro: { x1: x, y1: y, x2: x, y2: y }, inclinado: { x, y, angulo, comprimento: 6 * texto.length, altura: 12 }, fimDaLinha: true };
    };
    const t = arrumar([linha(0, "A horta começa pela luz."), linha(1, "Observe a janela por um dia.")]);
    for (const [de, ate] of palavras(t)) expect(ida(t, de, ate)).toEqual([de, ate]);
  });

  it("onde não há texto, nenhuma", () => {
    expect(letrasDoTrecho(arrumar([]), [{ x1: 0, y1: 0, x2: 10, y2: 10 }])).toBeNull();
  });
});

describe("mudar uma ponta", () => {
  const leitura = { pdf: pdfDeMentira() };
  /** "janela por" na segunda linha da página 1: "Observe a janela por um dia." começa na letra 24. */
  const onde = { de: { pagina: 1, letra: 34 }, ate: { pagina: 1, letra: 44 } };
  const leva = async (ponta: Ponta, pagina: number, letra: number) => (await comAPonta(leitura, onde, ponta, { pagina, letra })).map((p) => `${p.pagina}: ${p.texto}`);

  it("acha de onde até onde ela vai", async () => {
    const marcada = grifo("a", { quadros: [{ x1: 72 + 60, y1: 680, x2: 72 + 120, y2: 692 }] });
    expect(await ondeEsta(leitura, [marcada])).toEqual(onde);
    expect(await ondeEsta(leitura, [{ ...marcada, deFora: true }])).toBeNull();
  });
  it.each<[string, Ponta, number, number, string[]]>([
    ["para a frente, a palavra inteira", "fim", 1, 46, ["1: janela por um"]],
    ["para trás, encurta", "fim", 1, 40, ["1: janela"]],
    ["o fim antes do começo: sobra a palavra dele", "fim", 1, 2, ["1: janela"]],
    ["o fim na outra página", "fim", 2, 7, ["1: janela por um dia. Anote a hora do sol.", "2: O vento"]],
    ["o começo para trás", "comeco", 1, 26, ["1: Observe a janela por"]],
    ["o começo para a frente, encurta", "comeco", 1, 42, ["1: por"]],
    ["o começo depois do fim: sobra a palavra dele", "comeco", 2, 5, ["1: por"]],
  ])("%s", async (_, ponta, pagina, letra, fica) => expect((await leva(ponta, pagina, letra)).map((p) => p.replace("\n", " "))).toEqual(fica));
});

it("Shift com uma seta muda o fim; com Ctrl, o começo", () => {
  const tecla = (key: string, mais = {}) => daTecla({ key, shiftKey: true, ctrlKey: false, altKey: false, metaKey: false, ...mais });
  expect(tecla("ArrowRight")).toEqual({ seta: "→", ponta: "fim" });
  expect(tecla("ArrowUp", { ctrlKey: true })).toEqual({ seta: "↑", ponta: "comeco" });
  expect([tecla("a"), tecla("ArrowRight", { shiftKey: false }), tecla("ArrowRight", { altKey: true })]).toEqual([null, null, null]);
});

it("pega pela bolinha, a mão que anda de lado fica na linha, e a que desce já vale na de baixo", () => {
  // A linha vai de 100 a 130; a bolinha, pega em 133.
  const em = (x: number, y: number) => ondeAponta({ x: 50, y: 115 }, { x: 52, y: 133 }, { x, y }, 0, 30);
  expect(em(52, 133)).toEqual({ x: 50, y: 115 });
  expect(em(300, 133)).toEqual({ x: 300, y: 115 });
  expect(em(52, 148)).toEqual({ x: 50, y: 148 });
  expect(em(52, 142).y).toBeGreaterThan(130);
  // Subindo de volta, continua na linha.
  for (let y = 133; y > 103; y--) expect(em(52, y).y).toBeGreaterThan(100), expect(em(52, y).y).toBeLessThan(130);
});
