import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroDaPagina, type Pagina, type PdfAberto } from "../contratos/pdf.ts";
import { Mesa } from "./mesa.ts";

const FOLHA = { largura: 600, altura: 800, giro: 0 as const };
/** Só o que a mesa usa. `tamanho` muda uma página ou diz que ela não abre. */
function pdfDeMentira(paginas: number, tamanho: (n: number) => Partial<Pagina> | null = () => ({})): PdfAberto {
  return {
    paginas,
    pagina: async (numero: number) => {
      const t = tamanho(numero);
      if (!t) throw new ErroDaPagina(numero);
      return { numero, ...FOLHA, ...t };
    },
    desenhar: async () => {},
  } as unknown as PdfAberto;
}

let mediu: () => void = () => {};
/** Uma janela rolável que obedece ao tamanho do teste. */
function janela(largura: number, altura: number) {
  const el = document.createElement("div");
  const medida = { largura, altura };
  Object.defineProperty(el, "clientWidth", { get: () => medida.largura });
  Object.defineProperty(el, "clientHeight", { get: () => medida.altura });
  return { el, muda: (l: number, a = altura) => (Object.assign(medida, { largura: l, altura: a }), mediu()), rola: (y: number) => ((el.scrollTop = y), el.dispatchEvent(new Event("scroll"))) };
}
/** Que ponto da página está numa altura da janela. */
const papelEm = (mesa: Mesa, x: number, y: number) => {
  const f = mesa.folhaNoPonto({ x, y })!;
  return { pagina: f.pagina.numero, x: f.dentro.x / f.caixa.width, y: f.dentro.y / f.caixa.height };
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(f: () => void) {
      mediu = f;
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => void vi.unstubAllGlobals());

async function posta(pdf = pdfDeMentira(700), largura = 1400) {
  const mesa = new Mesa(pdf);
  const j = janela(largura, 900);
  const desliga = mesa.ligar(j.el);
  await vi.waitFor(() => expect(mesa.cena().montadas.length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 20));
  return { mesa, desliga, ...j };
}

describe("a mesa", () => {
  it("em 700 páginas, só as de perto existem", async () => {
    const { mesa, rola } = await posta();
    expect(mesa.cena().montadas.length).toBeLessThanOrEqual(4);
    rola(300_000);
    const { montadas } = mesa.cena();
    expect(montadas.length).toBeLessThanOrEqual(5);
    expect(montadas.map((m) => m.pagina.numero)).toContain(mesa.vista().pagina);
    expect(mesa.vista().pagina).toBeGreaterThan(200);
  });

  it("o zoom não mexe no ponto que está embaixo do mouse, nem indo e voltando", async () => {
    const { mesa } = await posta();
    mesa.irPara({ pagina: 40, y: 500 });
    const antes = papelEm(mesa, 555, 610);
    for (const z of [1.3, 2.7, 5, 0.4, 0.2, 1]) {
      mesa.mudarZoom(z, { x: 555, y: 610 });
      const agora = papelEm(mesa, 555, 610);
      expect(agora.pagina).toBe(antes.pagina);
      expect(agora.y).toBeCloseTo(antes.y, 2);
      // Mais estreita que a janela, a folha fica no meio: só a altura se mantém.
      if (z >= 2.7) expect(agora.x).toBeCloseTo(antes.x, 2);
    }
  });

  it("estreitar a janela ou abrir um painel não tira a pessoa da linha", async () => {
    const { mesa, muda } = await posta();
    mesa.irPara({ pagina: 9, y: 420 });
    const antes = papelEm(mesa, 700, 60);
    for (const l of [1048, 900, 610, 480, 900, 1400]) {
      muda(l);
      expect(papelEm(mesa, l / 2, 60).y).toBeCloseTo(antes.y, 2);
    }
    expect(mesa.vista().zoom).toBe(1);
  });

  it("a folha que cabia continua cabendo; o zoom que a pessoa escolheu além da largura fica", async () => {
    const { mesa, muda } = await posta();
    muda(700);
    expect(mesa.vista().zoom).toBeCloseTo((700 - 72) / 800);
    muda(1400);
    mesa.mudarZoom(3);
    muda(700);
    expect(mesa.vista().zoom).toBe(3);
  });

  it("ajustar à largura e página inteira acompanham a janela", async () => {
    const { mesa, muda } = await posta();
    mesa.ajustarLargura();
    expect(mesa.vista()).toMatchObject({ ajuste: "largura", zoom: (1400 - 72) / 800 });
    muda(872);
    expect(mesa.vista().zoom).toBeCloseTo(1);
    mesa.paginaInteira();
    expect(mesa.vista().zoom).toBeCloseTo((900 - 56) / (800 * 96 / 72));
  });

  it("ir a um lugar e voltar dá no mesmo lugar", async () => {
    const { mesa, rola } = await posta();
    rola(12_345);
    const { lugar } = mesa.vista();
    mesa.irPara({ pagina: 300 });
    expect(mesa.vista().pagina).toBe(300);
    mesa.irPara(lugar, { folga: 0 });
    expect(mesa.vista().lugar.pagina).toBe(lugar.pagina);
    expect(mesa.vista().lugar.y).toBeCloseTo(lugar.y!, 5);
  });

  it("volta ao lugar também numa página deitada", async () => {
    const { mesa, rola } = await posta(pdfDeMentira(20, (n) => (n === 5 ? { giro: 90 } : {})));
    mesa.irPara({ pagina: 5 }, { folga: -200 });
    const { lugar } = mesa.vista();
    expect(lugar).toEqual({ pagina: 5, x: expect.any(Number) });
    rola(0);
    mesa.irPara(lugar, { folga: 0 });
    expect(mesa.vista().lugar.x).toBeCloseTo(lugar.x!, 5);
  });

  it("um pedido feito antes de a folha estar na tela vale quando ela chega", async () => {
    const mesa = new Mesa(pdfDeMentira(700));
    mesa.irPara({ pagina: 321 });
    mesa.ligar(janela(1400, 900).el);
    await vi.waitFor(() => expect(mesa.vista().pagina).toBe(321));
  });

  it("páginas de outro tamanho, que chegam depois, não empurram a leitura", async () => {
    let solta = () => {};
    const espera = new Promise<void>((r) => (solta = r));
    const pdf = pdfDeMentira(100);
    const certa = pdf.pagina.bind(pdf);
    pdf.pagina = async (n) => (n === 50 ? certa(n) : (await espera, { ...(await certa(n)), altura: 300 }));
    const mesa = new Mesa(pdf);
    mesa.irPara({ pagina: 50, y: 400 });
    mesa.ligar(janela(1400, 900).el);
    await vi.waitFor(() => expect(mesa.vista().pagina).toBe(50));
    const antes = mesa.vista().lugar.y!;
    solta();
    await vi.waitFor(() => expect(mesa.cena().altura).toBeLessThan(60_000));
    expect(mesa.vista().lugar).toMatchObject({ pagina: 50 });
    expect(mesa.vista().lugar.y).toBeCloseTo(antes, 0);
  });

  it("a página que não abre entra nas falhas e guarda o lugar", async () => {
    const { mesa } = await posta(pdfDeMentira(6, (n) => (n === 4 ? null : {})));
    await vi.waitFor(() => expect(mesa.vista().falhas).toEqual([4]));
    mesa.irPara({ pagina: 4 });
    expect(mesa.vista().pagina).toBe(4);
  });

  it("sair da tela e voltar (trocar de aba) mantém o lugar e o zoom", async () => {
    const { mesa, desliga } = await posta();
    mesa.mudarZoom(1.5);
    mesa.irPara({ pagina: 77 });
    const antes = mesa.vista();
    desliga();
    mesa.ligar(janela(1400, 900).el);
    expect(mesa.vista()).toEqual(antes);
  });

  it("segura montada uma página longe da vista, enquanto alguém pedir", async () => {
    const { mesa } = await posta();
    mesa.segurar("teste", [500]);
    expect(mesa.cena().montadas.at(-1)).toMatchObject({ pagina: { numero: 500 }, presa: true });
    mesa.segurar("teste", []);
    expect(mesa.cena().montadas.some((m) => m.pagina.numero === 500)).toBe(false);
  });
});
