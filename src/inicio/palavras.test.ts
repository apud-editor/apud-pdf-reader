import { expect, it } from "vitest";
import type { PdfNoInicio } from "./estante.ts";
import { andou, emDia, ondeParou } from "./palavras.ts";

it("o dia, como se fala", () => {
  const agora = new Date(2026, 11, 24, 8);
  expect(emDia(new Date(2026, 11, 24, 0, 1).getTime(), agora)).toBe("Hoje");
  expect(emDia(new Date(2026, 11, 23, 23, 59).getTime(), agora)).toBe("Ontem");
  expect(emDia(new Date(2026, 11, 18).getTime(), agora)).toBe("18 de dez.");
  expect(emDia(new Date(2025, 4, 1).getTime(), agora)).toBe("1º de maio de 2025");
  expect(emDia(0, agora)).toBe("");
});

it("onde parou, quantas páginas ou nada", () => {
  const pdf = { parada: { pagina: 2, paginas: 6 } } as PdfNoInicio;
  expect(ondeParou(pdf)).toBe("Parou na p. 2 de 6");
  expect(ondeParou(pdf, undefined, true)).toBe("Parou na página 2 de 6");
  expect(ondeParou({} as PdfNoInicio, 1)).toBe("1 página");
  expect(ondeParou({} as PdfNoInicio)).toBe("");
  expect(andou({ pagina: 2, paginas: 6 })).toBe(0.2);
  expect(andou({ pagina: 1, paginas: 1 })).toBe(1);
});
