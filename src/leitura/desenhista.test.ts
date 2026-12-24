import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroDaPagina, type PdfAberto, type Quadro } from "../contratos/pdf.ts";
import { Desenhista, MEDIDAS, type Medidas, type Mira } from "./desenhista.ts";

/** Um PDF em que cada desenho só acaba quando o teste manda. */
function pdfDeMentira() {
  const pedidos: { numero: number; escala: number; parte?: Quadro; semEstas?: readonly string[]; parar: AbortSignal; acaba: () => void; falha: (e: Error) => void }[] = [];
  const desenhar: PdfAberto["desenhar"] = (numero, tela, escala, parar, parte, semEstas) =>
    new Promise((acaba, falha) => {
      tela.width = tela.height = Math.round(100 * escala);
      parar!.addEventListener("abort", () => acaba());
      pedidos.push({ numero, escala, parar: parar!, acaba, falha, ...(parte && { parte }), ...(semEstas?.length && { semEstas }) });
    });
  const abertos = () => pedidos.filter((p) => !p.parar.aborted).map((p) => p.numero);
  return { desenhar, pedidos, abertos };
}

const mira = (aVista: number[], perto: number[] = [], mais: Partial<Mira> = {}): Mira => ({ aVista, perto, escala: 2, area: () => 10_000, recorte: () => null, mexendo: false, ...mais });
const espera = () => vi.advanceTimersByTimeAsync(0);

describe("o desenhista", () => {
  let pdf: ReturnType<typeof pdfDeMentira>;
  let mudou: number[];
  const novo = (m: Partial<Medidas> = {}) => new Desenhista(pdf, (n) => mudou.push(n), { ...MEDIDAS, menor: 100, ...m });
  beforeEach(() => {
    vi.useFakeTimers();
    pdf = pdfDeMentira();
    mudou = [];
  });
  afterEach(() => void vi.useRealTimers());

  it("começa pelas que a pessoa vê, e só depois as de perto", async () => {
    const d = novo();
    d.mirar(mira([5, 6], [7, 4]));
    expect(pdf.abertos()).toEqual([5, 6]);
    pdf.pedidos[0]!.acaba();
    await espera();
    expect(pdf.pedidos).toHaveLength(2);
    pdf.pedidos[1]!.acaba();
    await espera();
    expect(pdf.pedidos.map((p) => p.numero)).toEqual([5, 6, 7, 4]);
    expect(d.folha(5).inteira?.escala).toBe(2);
  });

  it("cancela o que saiu da vista e não guarda a imagem pela metade", async () => {
    const d = novo();
    d.mirar(mira([1, 2]));
    d.mirar(mira([300]));
    expect(pdf.pedidos.slice(0, 2).every((p) => p.parar.aborted)).toBe(true);
    expect(pdf.abertos()).toEqual([300]);
    await espera();
    expect(d.folha(1).inteira).toBeNull();
    expect(mudou).toEqual([]);
  });

  it("a página que apareceu tira o lugar de uma que só estava perto", async () => {
    const d = novo();
    d.mirar(mira([1]));
    pdf.pedidos[0]!.acaba();
    await espera();
    d.mirar(mira([1], [2, 3]));
    expect(pdf.abertos()).toContain(3);
    d.mirar(mira([4], [2, 3]));
    expect(pdf.abertos()).toContain(4);
    expect(pdf.pedidos.filter((p) => p.parar.aborted)).toHaveLength(1);
  });

  it("a página pesada mostra uma versão menor, e depois a boa", async () => {
    const d = novo();
    d.mirar(mira([1]));
    await vi.advanceTimersByTimeAsync(MEDIDAS.pesada + 1);
    expect(pdf.pedidos[0]!.parar.aborted).toBe(true);
    expect(pdf.pedidos[1]!.escala).toBeLessThan(2);
    pdf.pedidos[1]!.acaba();
    await espera();
    expect(d.folha(1).inteira).toMatchObject({ previa: true });
    pdf.pedidos[2]!.acaba();
    await espera();
    expect(d.folha(1).inteira).toMatchObject({ previa: false, escala: 2 });
  });

  it("durante o zoom fica a imagem antiga; quando ele para, vem a nova", async () => {
    const d = novo();
    d.mirar(mira([1]));
    pdf.pedidos[0]!.acaba();
    await espera();
    d.mirar(mira([1], [], { escala: 3, mexendo: true }));
    expect(pdf.pedidos).toHaveLength(1);
    expect(d.folha(1).inteira?.escala).toBe(2);
    d.mirar(mira([1], [], { escala: 3 }));
    expect(d.folha(1).inteira?.escala).toBe(2);
    pdf.pedidos[1]!.acaba();
    await espera();
    expect(d.folha(1).inteira?.escala).toBe(3);
  });

  it("passou do limite de memória, saem as mais distantes, e nunca a que está à vista", async () => {
    // Cada imagem tem 200 × 200 pixels: 160 mil bytes. Cabem três.
    const d = novo({ limite: 500_000 });
    for (const n of [1, 2, 3, 4, 5]) {
      d.mirar(mira([n]));
      pdf.pedidos.at(-1)!.acaba();
      await espera();
    }
    expect([1, 2, 3, 4, 5].filter((n) => d.folha(n).inteira)).toEqual([3, 4, 5]);
    expect(d.memoria()).toBeLessThanOrEqual(500_000);
  });

  it("as que vêm a seguir ficam, mesmo mais distantes que as que já passaram", async () => {
    const d = novo({ limite: 500_000 });
    for (const m of [mira([1]), mira([2]), mira([3], [5])]) {
      d.mirar(m);
      for (const p of pdf.pedidos) p.acaba();
      await espera();
      for (const p of pdf.pedidos) p.acaba();
      await espera();
    }
    d.mirar(mira([3], [5]));
    expect([1, 2, 3, 5].filter((n) => d.folha(n).inteira)).toEqual([2, 3, 5]);
    d.mirar(mira([4], [6, 7]));
    for (let i = 0; i < 4; i++) {
      for (const p of pdf.pedidos) p.acaba();
      await espera();
    }
    expect([2, 3, 4, 5, 6, 7].filter((n) => d.folha(n).inteira)).toEqual([4, 6, 7]);
  });

  it("não desenha as de perto que não cabem: uma tiraria a outra, sem fim", async () => {
    const d = novo({ limite: 200_000 });
    d.mirar(mira([1], [2, 3]));
    pdf.pedidos[0]!.acaba();
    await espera();
    expect(pdf.pedidos).toHaveLength(1);
  });

  it("numa página enorme, desenha inteira até o teto e o pedaço à vista na nitidez certa", async () => {
    const olhado = { x1: 0, y1: 0, x2: 50, y2: 50 };
    const d = novo({ teto: 10_000 });
    d.mirar(mira([1], [], { recorte: () => olhado }));
    expect(pdf.pedidos[0]!.escala).toBe(1);
    pdf.pedidos[0]!.acaba();
    await espera();
    expect(pdf.pedidos[1]).toMatchObject({ escala: 2, parte: olhado });
    pdf.pedidos[1]!.acaba();
    await espera();
    expect(d.folha(1).detalhe?.parte).toEqual(olhado);
    expect(pdf.pedidos).toHaveLength(2);
  });

  it("a página que não abre fica marcada e não se tenta de novo", async () => {
    const d = novo();
    d.mirar(mira([1, 2]));
    pdf.pedidos[0]!.falha(new ErroDaPagina(1));
    await espera();
    expect(d.folha(1).falhou).toBe(true);
    d.mirar(mira([1, 2]));
    expect(pdf.pedidos.filter((p) => p.numero === 1)).toHaveLength(1);
  });

  it("quando muda o que fica fora da imagem, desenha de novo só aquela página, e a antiga fica até lá", async () => {
    const d = novo();
    let fora: Record<number, string[]> = {};
    const m = () => mira([1, 2], [], { semEstas: (n) => fora[n] ?? [] });
    d.mirar(m());
    pdf.pedidos[0]!.acaba();
    pdf.pedidos[1]!.acaba();
    await espera();
    fora = { 1: ["5R"] };
    d.mirar(m());
    // Uma lista nova com os mesmos nomes não é mudança.
    fora = { 1: ["5R"] };
    d.mirar(m());
    expect(pdf.pedidos.slice(2)).toMatchObject([{ numero: 1, semEstas: ["5R"] }]);
    expect(d.folha(1).inteira).toMatchObject({ semEstas: [], previa: false });
    pdf.pedidos[2]!.acaba();
    await espera();
    expect(d.folha(1).inteira).toMatchObject({ semEstas: ["5R"] });
    expect(pdf.pedidos).toHaveLength(3);
  });

  it("o desenho que já ia sair com o que não devia para no meio e recomeça", async () => {
    const d = novo();
    d.mirar(mira([1]));
    d.mirar(mira([1], [], { semEstas: () => ["5R"] }));
    expect(pdf.pedidos[0]!.parar.aborted).toBe(true);
    await espera();
    expect(pdf.pedidos[1]).toMatchObject({ numero: 1, semEstas: ["5R"] });
  });

  it("ao fechar, para tudo e devolve a memória", async () => {
    const d = novo();
    d.mirar(mira([1, 2]));
    pdf.pedidos[0]!.acaba();
    await espera();
    const tela = d.folha(1).inteira!.tela;
    d.fechar();
    expect(pdf.pedidos[1]!.parar.aborted).toBe(true);
    expect([tela.width, d.memoria()]).toEqual([0, 0]);
  });
});
