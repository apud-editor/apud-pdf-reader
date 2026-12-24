import { expect, it } from "vitest";
import type { Giro, Pagina } from "../../contratos/pdf.ts";
import type { LinhaLida } from "../../contratos/reconhecer.ts";
import type { PaginaSeparada } from "../../conversor/entender/separar.ts";
import { tamanhoNaTela } from "../medidas.ts";
import { comOTextoLido } from "./lido.ts";

const folha = (giro: Giro = 0): Pagina => ({ numero: 1, largura: 600, altura: 800, giro });
function separada(pagina: Pagina, escala = 1): PaginaSeparada {
  const { largura, altura } = tamanhoNaTela(pagina, escala);
  return { numero: 1, largura, altura, textos: [], grades: [], quadros: [], paineis: [], reguas: [], figuras: [{} as never], figurasDaGrade: [], estrutura: null, tracosDaPagina: [], fundosDaPagina: [], ehImagem: true, reconhecida: false };
}
/** Duas linhas que começam no ponto dado da folha, uma embaixo da outra, no ângulo dado. */
function linhas(x: number, y: number, angulo: number): LinhaLida[] {
  const rad = (angulo * Math.PI) / 180;
  return [0, 20].map((desce) => ({ x: x + desce * Math.sin(rad), y: y - desce * Math.cos(rad), angulo, tamanho: 12, palavras: [["vaso", 0, 30], ["de", 35, 12]] }));
}
const resumo = (p: PaginaSeparada) => p.textos.map((t) => [t.texto, Math.round(t.xs[0]!), Math.round(t.base), t.tamanho]);

it("a palavra vai para o lugar dela, e a figura da página sai", () => {
  const p = comOTextoLido(separada(folha()), { pagina: folha(), linhas: linhas(72, 700, 0) });
  expect(resumo(p)).toEqual([["vaso ", 72, 100, 12], ["de", 107, 100, 12], ["vaso ", 72, 120, 12], ["de", 107, 120, 12]]);
  expect(p).toMatchObject({ ehImagem: false, reconhecida: true, figuras: [] });
  for (const t of p.textos) expect(t.xs).toHaveLength(t.texto.length + 1);
});

it("torta ou escaneada de lado, as linhas ficam em pé e começam na mesma margem", () => {
  for (const [angulo, giro] of [[3, 0], [-5, 0], [90, 0], [-90, 0], [180, 0], [87, 0], [90, 90], [2, 90], [0, 270]] as const) {
    const pagina = folha(giro);
    const p = comOTextoLido(separada(pagina, 0.5), { pagina, linhas: linhas(300, 400, angulo) });
    const [a, , b] = p.textos;
    expect([angulo, giro, Math.round(b!.base - a!.base), Math.round(b!.xs[0]! - a!.xs[0]!), a!.tamanho]).toEqual([angulo, giro, 10, 0, 6]);
    // O meio da folha não sai do meio.
    expect(Math.round(a!.xs[0]!)).toBe(p.largura / 2);
    expect(Math.round(a!.base)).toBe(p.altura / 2);
    const deitou = Math.abs(Math.round((angulo - giro) / 90)) % 2 === 1;
    const { largura, altura } = tamanhoNaTela(pagina, 0.5);
    expect([p.largura, p.altura]).toEqual(deitou ? [altura, largura] : [largura, altura]);
  }
});

it("sem nada lido, a página continua sendo a imagem", () => {
  const p = separada(folha());
  expect(comOTextoLido(p, { pagina: folha(), linhas: [] })).toBe(p);
});
