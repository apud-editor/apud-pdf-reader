import { describe, expect, it } from "vitest";
import type { Pagina } from "../../contratos/pdf.ts";
import { lugarDoBalao, lugarDoPontinho, separar, type Balao } from "./margem.ts";
import { ondePor } from "./lugar.ts";
import { grifo } from "./para-testes.ts";

const janela = { width: 1000, height: 700 };
const peca = { width: 400, height: 40 };
const linha = (left: number, top: number, width: number) => ({ left, top, width, height: 20 });

describe("a barrinha e o cartão", () => {
  it("ficam embaixo do fim do trecho", () => {
    expect(ondePor([linha(200, 100, 600), linha(200, 120, 300)], peca, janela, 100)).toEqual({ left: 200, top: 148 });
  });

  it("não saem da janela: encostam no lado e, no pé, vão para cima", () => {
    expect(ondePor([linha(20, 100, 60)], peca, janela, 100)).toEqual({ left: 12, top: 128 });
    expect(ondePor([linha(900, 100, 90)], peca, janela, 100)!.left).toBe(1000 - 400 - 12);
    expect(ondePor([linha(200, 640, 300)], peca, janela, 100)!.top).toBe(640 - 8 - 40);
  });

  it("nunca cobrem o trecho, nem quando ele passa de uma coluna para a outra", () => {
    // Começa no pé da primeira coluna e acaba no alto da segunda.
    const linhas = [linha(100, 500, 350), linha(100, 520, 350), linha(550, 60, 350), linha(550, 80, 100)];
    const { left, top } = ondePor(linhas, peca, janela, 100)!;
    expect(linhas.some((l) => l.left < left + 400 && l.left + l.width > left && l.top < top + 40 && l.top + 20 > top)).toBe(false);
    const cheia = Array.from({ length: 35 }, (_, i) => linha(0, i * 20, 1000));
    expect(ondePor(cheia, peca, janela, 100)).toBeNull();
  });
});

describe("os balões e os pontinhos", () => {
  const pagina = (giro: Pagina["giro"]): Pagina => ({ numero: 1, largura: 600, altura: 800, giro });
  const a = grifo("a", { quadros: [{ x1: 100, y1: 700, x2: 300, y2: 712 }], comentario: "x" });

  it("o balão fica na margem da direita, na altura do fim do trecho", () => {
    const b = lugarDoBalao(a, null, pagina(0), 1);
    expect(b.left).toBeGreaterThan(300);
    expect(b.top + 14).toBeCloseTo(800 - 706);
    // O caminho do parágrafo até ele também conta: o balão não some quando o mouse vai buscá-lo.
    expect(b.zona).toMatchObject({ left: 100, width: b.left + 28 - 100 });
  });

  it("dois na mesma altura não se escondem", () => {
    const b = lugarDoBalao(a, null, pagina(0), 1);
    const [um, dois] = separar([b, { ...b, anotacao: grifo("b") }] as Balao[]);
    expect(dois!.top - um!.top).toBeGreaterThanOrEqual(28);
    expect(dois!.zona.top + dois!.zona.height).toBeGreaterThanOrEqual(dois!.top + 28);
  });

  it("o pontinho fica depois da última letra, e gira com a página", () => {
    expect(lugarDoPontinho(a, pagina(0), 1)).toEqual({ left: 305, top: 91 });
    // Deitada para a direita: o texto desce, e o alto dele é a direita.
    expect(lugarDoPontinho(a, pagina(90), 1)).toEqual({ left: 709, top: 305 });
    expect(lugarDoPontinho(a, pagina(180), 1)).toEqual({ left: 295, top: 709 });
  });
});
