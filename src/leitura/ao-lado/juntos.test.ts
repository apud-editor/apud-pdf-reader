// Rolar juntos, com duas mesas de verdade: cada lado anda a mesma parte da própria página.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { Mesa } from "../mesa.ts";
import { Juntos, type Pares } from "./juntos.ts";

const pdf = (paginas: number, largura: number, altura: number) =>
  ({ paginas, pagina: async (numero: number) => ({ numero, largura, altura, giro: 0 }), desenhar: async () => {} }) as unknown as PdfAberto;

const observados = new Map<Element, (vistos: { contentRect: { width: number; height: number } }[]) => void>();
const espera = () => new Promise((r) => setTimeout(r, 25));

/** Uma mesa numa janela de 700 × 900, como a de um lado. */
async function mesa(paginas: number, largura = 600, altura = 800) {
  const m = new Mesa(pdf(paginas, largura, altura));
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { get: () => 700 });
  Object.defineProperty(el, "clientHeight", { get: () => 900 });
  const desligar = m.ligar(el);
  await vi.waitFor(() => expect(m.cena().montadas.length).toBeGreaterThan(0));
  await espera();
  /** A pessoa rola com a roda até aquela altura. */
  const rola = (y: number) => ((el.scrollTop = y), el.dispatchEvent(new Event("scroll")));
  /** O divisor andou: a janela deste lado ficou com esta largura. */
  const alarga = (width: number) => observados.get(el)!([{ contentRect: { width, height: 900 } }]);
  return Object.assign(m, { rola, alarga, desligar, y: () => el.scrollTop });
}

async function ligados(a: Awaited<ReturnType<typeof mesa>>, b: Awaited<ReturnType<typeof mesa>>, pares?: Pares) {
  const juntos = new Juntos(pares);
  juntos.ligar(0, a);
  juntos.ligar(1, b);
  await espera();
  return juntos;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly avisa: () => void) {}
    observe(el: Element) {
      observados.set(el, this.avisa);
    }
    disconnect() {}
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe("o lugar em folhas", () => {
  it("ir e voltar dá o mesmo ponto, e sem janela não há lugar", async () => {
    const m = await mesa(20);
    expect(m.posicao()).toBe(0);
    m.porNaPosicao(7.25);
    expect(m.posicao()).toBeCloseTo(7.25, 3);
    expect(m.vista().pagina).toBe(8);
    m.desligar();
    expect(m.posicao()).toBeNull();
  });
});

describe("rolar juntos", () => {
  it("folhas de tamanhos diferentes continuam alinhadas: a mesma parte da própria página", async () => {
    const a = await mesa(10, 600, 800);
    const b = await mesa(10, 800, 500);
    await ligados(a, b);
    a.porNaPosicao(3.5);
    a.rola(a.y() + 1);
    expect(a.posicao()).toBeCloseTo(3.5, 2);
    expect(b.posicao()).toBeCloseTo(a.posicao()!, 2);
    expect(Math.abs(a.y() - b.y())).toBeGreaterThan(500);
    b.rola(b.y() + 600);
    expect(a.posicao()).toBeCloseTo(b.posicao()!, 2);
  });

  it("um acaba antes do outro: ele fica no fim, e na volta os dois se reencontram", async () => {
    const a = await mesa(10);
    const b = await mesa(3);
    await ligados(a, b);
    a.porNaPosicao(7);
    const fim = b.posicao()!;
    expect(fim).toBeLessThan(3);
    expect(a.posicao()).toBeCloseTo(7, 2);
    a.porNaPosicao(1.5);
    expect(b.posicao()).toBeCloseTo(1.5, 2);
  });

  it("puxar o divisor não é rolar: o curto, parado no fim, não leva o outro junto", async () => {
    const a = await mesa(6);
    const b = await mesa(2);
    const juntos = await ligados(a, b);
    a.porNaPosicao(3.4);
    for (const largura of [650, 500, 420, 350, 500, 700, 900, 1050, 700]) {
      a.alarga(largura);
      b.alarga(1400 - largura);
      await espera();
      expect(Math.floor(a.posicao()!), `com ${largura}`).toBe(3);
    }
    // E, rolando, os dois continuam juntos.
    a.porNaPosicao(0.5);
    expect(b.posicao()).toBeCloseTo(0.5, 2);
    b.porNaPosicao(0.8);
    expect(a.posicao()).toBeCloseTo(0.8, 2);
    a.alarga(500);
    b.alarga(900);
    await espera();
    expect(a.posicao()).toBeCloseTo(b.posicao()!, 2);
    // Desligado, cada um fica no seu lugar.
    juntos.mudar(false);
    a.porNaPosicao(4);
    b.alarga(600);
    await espera();
    expect(a.posicao()).toBeCloseTo(4, 2);
  });

  it("desligado, acerta-se um lado à mão; ligado de novo, a diferença fica", async () => {
    const a = await mesa(20, 600, 800);
    const b = await mesa(20, 800, 500);
    const juntos = await ligados(a, b);
    juntos.mudar(false);
    b.porNaPosicao(1.5);
    expect(a.posicao()).toBe(0);
    juntos.mudar(true);
    a.porNaPosicao(4);
    expect(b.posicao()).toBeCloseTo(5.5, 2);
    b.porNaPosicao(3);
    expect(a.posicao()).toBeCloseTo(1.5, 2);
  });

  it("ao abrir, o segundo vai para onde o primeiro está, depois de o primeiro voltar ao lugar guardado", async () => {
    const a = await mesa(20);
    const b = await mesa(20);
    b.porNaPosicao(9);
    const juntos = new Juntos();
    juntos.ligar(0, a);
    juntos.ligar(1, b);
    queueMicrotask(() => a.porNaPosicao(6));
    await espera();
    expect(a.posicao()).toBeCloseTo(6, 2);
    expect(b.posicao()).toBeCloseTo(6, 2);
  });
});

describe("quando se sabe o que corresponde ao quê", () => {
  // Na versão nova entraram duas páginas depois da terceira, e da oitava em diante ela tem uma página a menos.
  const PARES: Pares = [
    [0, 0],
    [3, 3],
    [3.01, 5],
    [8, 10],
    [10, 11],
  ];

  it("um lado segue o outro por ali, nos dois sentidos, e depois do último ponto continuam iguais", async () => {
    const a = await mesa(20);
    const b = await mesa(20);
    await ligados(a, b, PARES);
    for (const [deA, deB] of [
      [2, 2],
      [5.5, 7.5],
      [9, 10.5],
      [12, 13],
    ] as const) {
      a.porNaPosicao(deA);
      expect(b.posicao(), `antigo em ${deA}`).toBeCloseTo(deB, 1);
      a.porNaPosicao(0);
      b.porNaPosicao(deB);
      expect(a.posicao(), `novo em ${deB}`).toBeCloseTo(deA, 1);
      b.porNaPosicao(0);
    }
  });

  it("uma lista com um ponto só, ou com pontos repetidos, não quebra a conta", async () => {
    for (const pares of [[], [[2, 4]], [[2, 4], [2, 6]]] as Pares[]) {
      const a = await mesa(20);
      const b = await mesa(20);
      await ligados(a, b, pares);
      a.porNaPosicao(5);
      expect(b.posicao()).toBeGreaterThanOrEqual(5);
      expect(b.posicao()).toBeLessThanOrEqual(9.01);
    }
  });

  it("cada um vai para um lugar seu sem puxar o outro; depois, andam juntos de novo", async () => {
    const a = await mesa(20);
    const b = await mesa(20);
    const juntos = await ligados(a, b, PARES);
    juntos.cadaUm(() => (a.porNaPosicao(7), b.porNaPosicao(2)), true);
    expect(a.posicao()).toBeCloseTo(7, 2);
    expect(b.posicao()).toBeCloseTo(2, 2);
    await new Promise((r) => setTimeout(r, 130));
    a.porNaPosicao(7.5);
    expect(b.posicao()).toBeCloseTo(2.5, 1);
    // Sem pedir que fiquem assim, valem os pontos que se correspondem.
    juntos.cadaUm(() => (a.porNaPosicao(5.2), b.porNaPosicao(7)), false);
    await new Promise((r) => setTimeout(r, 130));
    a.porNaPosicao(5.5);
    expect(b.posicao()).toBeCloseTo(7.5, 1);
  });

  it("a primeira vez dos dois no lugar é avisada uma vez só", async () => {
    const [a, b] = [await mesa(5), await mesa(5)];
    const juntos = new Juntos();
    const avisa = vi.fn();
    juntos.quandoAlinhar(avisa);
    juntos.ligar(0, a);
    await espera();
    expect(avisa).not.toHaveBeenCalled();
    const sai = juntos.ligar(1, b);
    await espera();
    expect(avisa).toHaveBeenCalledTimes(1);
    sai();
    juntos.ligar(1, b);
    await espera();
    expect(avisa).toHaveBeenCalledTimes(1);
  });
});
