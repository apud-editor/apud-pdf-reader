import { describe, expect, it } from "vitest";
import type { Giro, Pagina } from "../../contratos/pdf.ts";
import { alargar, caixaDoQuadro, caixaNova, comOTexto, deitadoEm, folhaEmPontos, giroNoCss, paginaDoTexto, passoDoTexto, quadroDaCaixa } from "./caixa-do-texto.ts";
import { arrumar, LETRA } from "./linhas-do-texto.ts";

const FOLHA = { largura: 600, altura: 800 };
const nova = (x = 100, y = 100) => caixaNova({ x, y }, FOLHA);
const comprido = "Trocar a manta do vaso grande no sábado de manhã, antes da rega. ".repeat(3);
const dentro = (c: { left: number; top: number; width: number; height: number }) => c.left >= 0 && c.top >= 0 && c.left + c.width <= FOLHA.largura + 1e-9 && c.top + c.height <= FOLHA.altura + 1e-9;

it("nasce onde a pessoa clicou, e inteira dentro da folha", () => {
  expect(nova()).toMatchObject({ left: 98, width: 56 });
  for (const [x, y] of [[0, 0], [600, 800], [-50, 900]] as const) expect(dentro(nova(x, y))).toBe(true);
  expect(caixaNova({ x: 10, y: 10 }, { largura: 30, altura: 12 })).toEqual({ left: 0, top: 0, width: 30, height: 12 });
});

describe("cresce com o texto", () => {
  it("para o lado, até um limite, e depois para baixo", () => {
    let c = nova();
    let antes = "";
    const larguras: number[] = [];
    for (let i = 1; i <= comprido.length; i++) {
      const agora = comprido.slice(0, i);
      c = comOTexto(c, antes, agora, FOLHA);
      antes = agora;
      larguras.push(c.width);
      expect(arrumar(agora, c.width, c.height).letra).toBe(LETRA);
    }
    expect(Math.max(...larguras)).toBeLessThanOrEqual(335);
    expect(c.left).toBe(98);
    expect(c.height).toBeGreaterThan(3 * 19);
    // Apagou tudo: volta ao tamanho de quando nasceu.
    expect(comOTexto(c, antes, "", FOLHA)).toMatchObject({ width: 56, height: nova().height });
  });

  it("perto da beirada direita, a linha passa para baixo; no pé, a caixa sobe", () => {
    expect(comOTexto(nova(500, 100), "", comprido, FOLHA)).toMatchObject({ left: 498, width: expect.closeTo(100, 0) });
    for (const [x, y] of [[599, 100], [300, 799], [599, 799]] as const) expect(dentro(comOTexto(nova(x, y), "", comprido, FOLHA))).toBe(true);
  });

  it("maior que a folha, ocupa a altura toda e a letra diminui", () => {
    const enorme = comprido.repeat(20);
    const c = comOTexto(nova(300, 400), "", enorme, FOLHA);
    expect([c.top, c.height]).toEqual([0, 800]);
    const { letra, linhas } = arrumar(enorme, c.width, c.height);
    expect(letra).toBeLessThan(LETRA);
    expect(linhas.length * letra * 1.4).toBeLessThanOrEqual(800 + letra * 0.4);
  });
});

it("a que a pessoa esticou fica da largura que ela deu, e só a altura segue o texto", () => {
  const escrita = comOTexto(nova(), "", comprido, FOLHA);
  const estreita = alargar(escrita, 1, -150, comprido, FOLHA);
  expect(estreita.width).toBeCloseTo(escrita.width - 150);
  expect(estreita.height).toBeGreaterThan(escrita.height);
  const mais = comOTexto(estreita, comprido, `${comprido}${comprido}`, FOLHA);
  expect(mais.width).toBe(estreita.width);
  expect(mais.height).toBeGreaterThan(estreita.height);
  // Pela esquerda, o lado direito não sai do lugar.
  const pelaEsquerda = alargar(escrita, -1, 40, comprido, FOLHA);
  expect(pelaEsquerda.left + pelaEsquerda.width).toBeCloseTo(escrita.left + escrita.width);
  // Nem some nem sai da folha.
  expect(alargar(escrita, 1, -9999, comprido, FOLHA).width).toBe(28);
  expect(alargar(escrita, 1, 9999, comprido, FOLHA).width).toBe(600 - escrita.left);
  expect(alargar(escrita, -1, -9999, comprido, FOLHA).left).toBe(0);
});

it("na página girada, a caixa fica em pé para quem lê, e volta igual", () => {
  for (const giro of [0, 90, 180, 270] as const) {
    const pagina: Pagina = { numero: 1, largura: 600, altura: 800, giro };
    const caixa = { left: 10, top: 20, width: 200, height: 30 };
    const quadro = quadroDaCaixa(pagina, caixa);
    expect(giro % 180 ? quadro.y2 - quadro.y1 : quadro.x2 - quadro.x1).toBeCloseTo(200);
    expect(caixaDoQuadro(pagina, quadro)).toEqual({ left: expect.closeTo(10), top: expect.closeTo(20), width: expect.closeTo(200), height: expect.closeTo(30) });
    expect(folhaEmPontos(pagina)).toEqual(giro % 180 ? { largura: 800, altura: 600 } : FOLHA);
  }
});

describe("a página girou depois de o texto ser escrito", () => {
  const GIROS: Giro[] = [0, 90, 180, 270];
  /** O que o Chrome faz com "translate(…) rotate(…)", com a origem no canto. */
  const levar = (transform: string | undefined, x: number, y: number) => {
    const [tx, ty] = /translate\(/.test(transform ?? "") ? transform!.match(/[\d.]+(?=px)/g)!.map(Number) : [Number(/translateX\(([\d.]+)/.exec(transform ?? "")?.[1] ?? 0), Number(/translateY\(([\d.]+)/.exec(transform ?? "")?.[1] ?? 0)];
    const a = (Number(/rotate\((\d+)/.exec(transform ?? "")?.[1] ?? 0) * Math.PI) / 180;
    return { x: x * Math.cos(a) - y * Math.sin(a) + tx!, y: x * Math.sin(a) + y * Math.cos(a) + ty! };
  };

  it.each(GIROS.flatMap((era) => GIROS.map((e) => [era, e] as const)))("escrito com a folha em %i, e ela agora em %i: a caixa cai no lugar certo", (era, e) => {
    const pagina: Pagina = { numero: 1, largura: 600, altura: 800, giro: e, origem: { x: 10, y: 20 } };
    const quadro = { x1: 100, y1: 500, x2: 130, y2: 640 };
    const texto = { giro: era === e ? undefined : era };
    const emPe = paginaDoTexto(pagina, texto);
    expect(emPe.giro).toBe(era);
    const c = caixaDoQuadro(emPe, quadro);
    const css = giroNoCss(deitadoEm(pagina, texto), folhaEmPontos(emPe));
    const [a, b] = [levar(css, c.left, c.top), levar(css, c.left + c.width, c.top + c.height)];
    const certa = caixaDoQuadro(pagina, quadro);
    expect(Math.min(a.x, b.x)).toBeCloseTo(certa.left);
    expect(Math.min(a.y, b.y)).toBeCloseTo(certa.top);
    expect(Math.abs(a.x - b.x)).toBeCloseTo(certa.width);

    // Um passo para a direita, na tela, é para a direita na folha como ela aparece.
    const p = passoDoTexto(deitadoEm(pagina, texto), { x: 7, y: 3 });
    const depois = levar(css, c.left + p.x, c.top + p.y);
    expect([depois.x - a.x, depois.y - a.y]).toEqual([expect.closeTo(7), expect.closeTo(3)]);
  });
});
