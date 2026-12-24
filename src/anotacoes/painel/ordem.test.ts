// @vitest-environment node
// A ordem de leitura e o trecho, com o texto dos PDFs de prova. Os quadros são os que a 3a guarda ao grifar.
import { beforeAll, describe, expect, it } from "vitest";
import type { Anotacao, Area, Grifo, Nota } from "../../contratos/anotacoes.ts";
import type { MotorDeTela, Quadro } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "../../leitura/motor/para-testes.ts";
import { arrumar, emVolta, faixas, type Regua } from "../../leitura/texto/linhas.ts";
import { emOrdem, trechoNosQuadros, type DaPagina } from "./ordem.ts";

const regua: Regua = (t) => t.length;
let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));

async function pagina(nome: string, numero: number): Promise<DaPagina> {
  const pdf = await motor.abrir(pdfDeProva(nome));
  return { pagina: await pdf.pagina(numero), texto: arrumar(await pdf.texto(numero)) };
}
const comum = { autor: "", criadaEm: "2026-12-23T18:00:00Z", mudadaEm: "2026-12-23T18:00:00Z", deFora: false };
const grifo = (id: string, quadros: Quadro[]): Grifo => ({ ...comum, tipo: "grifo", id, pagina: 1, cor: "azul", quadros, trecho: id, comentario: "" });
const area = (id: string, quadro: Quadro): Area => ({ ...comum, tipo: "area", id, pagina: 1, cor: null, quadro, comentario: id });
const nota = (id: string, criadaEm: string): Nota => ({ ...comum, criadaEm, tipo: "nota", id, pagina: 1, texto: id });
/** Um grifo em cada linha, com o número dela no nome. */
const umPorLinha = (da: DaPagina) =>
  da.texto.linhas.filter((l) => l.texto.trim()).map((l, i) => grifo(String(i), faixas(da.texto, l.desvio, l.desvio + l.tamanho, regua).map(emVolta)));
const embaralhar = <T,>(lista: T[]) => lista.map((x, i) => ({ x, i: (i * 37) % 101 })).sort((a, b) => a.i - b.i).map(({ x }) => x);
const ids = (lista: Anotacao[]) => lista.map((a) => a.id);

describe("a ordem de leitura", () => {
  it.each([
    ["colunas.pdf", 1, "em duas colunas, o alto da segunda vem depois do pé da primeira"],
    ["giradas.pdf", 2, "em página girada"],
    ["giradas.pdf", 3, "em página girada para o outro lado"],
    ["horta.pdf", 2, "em página comum"],
  ])("%s, p. %i: %s", async (nome, numero) => {
    const da = await pagina(nome, numero);
    const certos = umPorLinha(da);
    expect(certos.length).toBeGreaterThan(5);
    expect(ids(emOrdem(embaralhar(certos), da, regua))).toEqual(ids(certos));
  });

  it("a figura fica entre a linha de cima e a de baixo", async () => {
    const da = await pagina("horta.pdf", 3);
    const linhas = umPorLinha(da);
    const de = (texto: string) => linhas[da.texto.linhas.filter((l) => l.texto.trim()).findIndex((l) => l.texto.startsWith(texto))]!;
    const [antes, legenda] = [de("impede que"), de("Figura 1.")];
    const figura = area("figura", { x1: 100, x2: 500, y1: legenda.quadros[0]!.y2 + 4, y2: antes.quadros[0]!.y1 - 4 });
    expect(ids(emOrdem([legenda, figura, antes], da, regua))).toEqual([antes.id, "figura", legenda.id]);
  });

  it("as anotações soltas vêm no alto da página, da mais antiga para a mais nova", async () => {
    const da = await pagina("horta.pdf", 2);
    const [primeiro] = umPorLinha(da);
    const [velha, nova] = [nota("velha", "2026-01-02T10:00:00Z"), nota("nova", "2026-03-02T10:00:00Z")];
    expect(ids(emOrdem([primeiro!, nova, velha], da, regua))).toEqual(["velha", "nova", primeiro!.id]);
  });

  it("sem texto na página, vale a altura; sem saber da página, também", async () => {
    const da = await pagina("escaneado.pdf", 1);
    const lista = [area("meio", { x1: 50, x2: 90, y1: 400, y2: 450 }), area("pe", { x1: 50, x2: 90, y1: 80, y2: 100 }), area("alto", { x1: 50, x2: 90, y1: 700, y2: 750 })];
    expect(ids(emOrdem(lista, da, regua))).toEqual(["alto", "meio", "pe"]);
    expect(ids(emOrdem(lista, null, regua))).toEqual(["alto", "meio", "pe"]);
  });
});

it("lê o trecho das anotações de outro programa, que só dizem onde ele está", async () => {
  for (const nome of ["horta.pdf", "giradas.pdf"]) {
    const da = await pagina(nome, 2);
    const l = da.texto.linhas.find((x) => x.texto.startsWith("Uma horta em casa"))!;
    const quadros = faixas(da.texto, l.desvio, l.desvio + l.tamanho, regua).map(emVolta);
    expect(trechoNosQuadros(da.texto, quadros, regua)).toBe(l.texto.trim());
  }
});
