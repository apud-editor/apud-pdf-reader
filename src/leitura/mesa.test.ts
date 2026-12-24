import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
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

type Medidas = { width: number; height: number };
let mediu: (dentro: Medidas) => void = () => {};
/** Uma janela rolável que obedece ao tamanho do teste. */
function janela(largura: number, altura: number) {
  const el = document.createElement("div");
  const medida = { largura, altura };
  Object.defineProperty(el, "clientWidth", { get: () => Math.round(medida.largura) });
  Object.defineProperty(el, "clientHeight", { get: () => Math.round(medida.altura) });
  return { el, muda: (l: number, a = altura) => (Object.assign(medida, { largura: l, altura: a }), mediu({ width: l, height: a })), rola: (y: number) => ((el.scrollTop = y), el.dispatchEvent(new Event("scroll"))) };
}
/** Que ponto da página está numa altura da janela. */
const papelEm = (mesa: Mesa, x: number, y: number) => {
  const f = mesa.folhaNoPonto({ x, y })!;
  return { pagina: f.pagina.numero, x: f.dentro.x / f.caixa.width, y: f.dentro.y / f.caixa.height };
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(f: (vistos: { contentRect: Medidas }[]) => void) {
      mediu = (contentRect) => f([{ contentRect }]);
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => void vi.unstubAllGlobals());

/** A mesa se desliga no fim do teste: um zoom à espera ainda ia desenhar depois de a página de mentira sumir. */
function ligar(mesa: Mesa, el: HTMLElement) {
  const desliga = mesa.ligar(el);
  onTestFinished(desliga);
  return desliga;
}

async function posta(pdf = pdfDeMentira(700), largura = 1400) {
  const mesa = new Mesa(pdf);
  const j = janela(largura, 900);
  const desliga = ligar(mesa, j.el);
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

  it("numa mesa de largura quebrada, o papel não passa dela: 1519 não cabe em 1518,7", async () => {
    const { mesa, muda } = await posta(pdfDeMentira(3), 1536);
    muda(1518.67, 900.67);
    expect(mesa.cena().largura).toBe(1518);
    mesa.ajustarLargura();
    expect(mesa.cena().largura).toBe(1518);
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
    ligar(mesa, janela(1400, 900).el);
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
    ligar(mesa, janela(1400, 900).el);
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
    ligar(mesa, janela(1400, 900).el);
    expect(mesa.vista()).toEqual(antes);
  });

  it("segura montada uma página longe da vista, enquanto alguém pedir", async () => {
    const { mesa } = await posta();
    mesa.segurar("teste", [500]);
    expect(mesa.cena().montadas.at(-1)).toMatchObject({ pagina: { numero: 500 }, presa: true });
    mesa.segurar("teste", []);
    expect(mesa.cena().montadas.some((m) => m.pagina.numero === 500)).toBe(false);
  });

  it("segurar uma página logo depois de rolar não desfaz a rolagem", async () => {
    const { mesa, el } = await posta();
    mesa.ouvirCena(() => mesa.aplicaRolagem());
    el.scrollTop = 400;
    mesa.segurar("teste", [500]);
    expect(el.scrollTop).toBe(400);
  });
});

/** Cada página tem 90 pontos de margem em volta, menos o número, a 40 do pé. */
function comMargens(pdf: PdfAberto) {
  pdf.desenhar = async (_n, t) => void ([t.width, t.height] = [345, 460]);
  const vezes = 460 / 800;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      const pinta = (x: number, y: number) => data.fill(0, (Math.round(y * vezes) * width + Math.round(x * vezes)) * 4, (Math.round(y * vezes) * width + Math.round(x * vezes)) * 4 + 3);
      pinta(90, 90), pinta(510, 700), pinta(300, 760);
      return { data, width, height };
    },
  } as never);
  return pdf;
}
const espera = () => new Promise((r) => setTimeout(r, 30));

describe("mudar o jeito de ver não tira a pessoa da linha", () => {
  afterEach(() => void vi.restoreAllMocks());
  /** O ponto do PDF que está na linha que a pessoa lia. */
  const linha = (mesa: Mesa, x = 700) => {
    const f = mesa.folhaNoPonto({ x, y: 60 })!;
    const y = (f.pagina.origem?.y ?? 0) + f.pagina.altura - f.dentro.y / f.escala;
    return { pagina: f.pagina.numero, y };
  };
  const mesma = (a: ReturnType<typeof linha>, b: ReturnType<typeof linha>) => {
    expect(a.pagina).toBe(b.pagina);
    expect(Math.abs(a.y - b.y)).toBeLessThan(1);
  };

  it("cortar as margens e voltar", async () => {
    const { mesa } = await posta(comMargens(pdfDeMentira(60)));
    mesa.irPara({ pagina: 23, y: 431 });
    const [antes, zoom] = [linha(mesa), mesa.vista().zoom];
    mesa.arranjar({ margens: "cortadas" });
    await espera();
    const { pagina } = mesa.cena().montadas[0]!;
    expect(pagina.largura).toBeLessThan(480);
    // A folha fica da largura que tinha: é a letra que cresce.
    expect(mesa.vista().zoom).toBeCloseTo((zoom * 600) / pagina.largura);
    mesma(linha(mesa), antes);
    mesa.arranjar({ margens: "inteiras" });
    expect(mesa.vista().zoom).toBeCloseTo(zoom);
    mesma(linha(mesa), antes);
  });

  it("quem estava no branco do alto da página volta para ele", async () => {
    const { mesa } = await posta(comMargens(pdfDeMentira(60)));
    mesa.irPara({ pagina: 23 });
    const antes = mesa.vista();
    mesa.arranjar({ margens: "cortadas" });
    await espera();
    expect(mesa.vista().pagina).toBe(23);
    mesa.arranjar({ margens: "inteiras" });
    expect(mesa.vista().lugar.y).toBeCloseTo(antes.lugar.y!, 0);
  });

  it("um PDF que abre já com as margens cortadas não salta nem encolhe", async () => {
    const mesa = new Mesa(comMargens(pdfDeMentira(60)));
    mesa.arranjar({ margens: "cortadas" });
    mesa.irPara({ pagina: 12, y: 500 });
    ligar(mesa, janela(1400, 900).el);
    await vi.waitFor(() => expect(mesa.vista().pagina).toBe(12));
    const antes = linha(mesa);
    await espera();
    expect(mesa.cena().montadas[0]!.pagina.largura).toBeLessThan(480);
    mesma(linha(mesa), antes);
  });

  it("duas páginas e de volta a uma", async () => {
    const { mesa } = await posta(pdfDeMentira(60));
    for (const pagina of [23, 24]) {
      mesa.irPara({ pagina, y: 431 });
      const antes = linha(mesa);
      mesa.arranjar({ juntas: 2 });
      await espera();
      expect(mesa.vista()).toMatchObject({ pagina: 23, ate: 24 });
      expect(mesa.vista().zoom).toBeCloseTo((1400 - 72 - 24) / 1600);
      mesma(linha(mesa, pagina === 23 ? 400 : 1000), antes);
      mesa.arranjar({ juntas: 1 });
      mesma(linha(mesa), antes);
      expect(mesa.vista()).toMatchObject({ pagina, ate: pagina, zoom: 1 });
    }
  });

  it("entrar na tela cheia e sair", async () => {
    const { mesa, muda } = await posta(pdfDeMentira(60));
    mesa.irPara({ pagina: 23, y: 431 });
    const antes = linha(mesa);
    mesa.arranjar({ cheia: true });
    muda(1920, 1080);
    expect(mesa.vista().zoom).toBe(1.2);
    mesma(linha(mesa), antes);
    mesa.arranjar({ cheia: false });
    muda(1400, 900);
    expect(mesa.vista().zoom).toBe(1);
    mesma(linha(mesa), antes);
  });

  it("o zoom que ela mudou na tela cheia fica", async () => {
    const { mesa } = await posta(pdfDeMentira(60));
    mesa.arranjar({ cheia: true });
    mesa.mudarZoom(1.6);
    mesa.arranjar({ cheia: false });
    expect(mesa.vista().zoom).toBe(1.6);
  });
});

describe("duas páginas", () => {
  it("virar anda de duas em duas, e de uma em uma quando é uma só", async () => {
    const { mesa } = await posta(pdfDeMentira(7));
    const anda = (...passos: (1 | -1)[]) => passos.map((p) => (mesa.virar(p), mesa.vista().pagina));
    expect(anda(1, 1, -1)).toEqual([2, 3, 2]);
    mesa.irPara({ pagina: 1 });
    mesa.arranjar({ juntas: 2 });
    await espera();
    expect(anda(-1, 1, 1, 1, 1, -1)).toEqual([1, 3, 5, 7, 7, 5]);
  });

  it("a capa sozinha, quando o PDF pede", async () => {
    const pdf = Object.assign(pdfDeMentira(7), { primeiraSozinha: async () => true });
    const { mesa } = await posta(pdf);
    mesa.arranjar({ juntas: 2 });
    await espera();
    expect(mesa.vista()).toMatchObject({ pagina: 1, ate: 1 });
    mesa.virar(1);
    expect(mesa.vista()).toMatchObject({ pagina: 2, ate: 3 });
  });

  it("quem vai até uma folha deitada ao lado de outra vê as duas inteiras", async () => {
    const { mesa } = await posta(pdfDeMentira(8, (n) => (n === 6 ? { giro: 90 } : {})));
    mesa.arranjar({ juntas: 2 });
    await espera();
    const zoom = mesa.vista().zoom;
    mesa.irPara({ pagina: 5 });
    expect(mesa.cena().largura).toBeLessThanOrEqual(1401);
    expect(mesa.vista().zoom).toBeLessThan(zoom);
    mesa.irPara({ pagina: 1 });
    expect(mesa.vista().zoom).toBeCloseTo(zoom);
  });
});
