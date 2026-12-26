// @vitest-environment node
// O QUE O LEITOR DE TELA LÊ, E EM QUE ORDEM: pela estrutura que o PDF traz, pela ordem do arquivo ou pelas colunas da folha.
import { beforeAll, describe, expect, it } from "vitest";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { MotorDeTela, Trecho } from "../../contratos/pdf.ts";
import { emEstrutura, type ComMarcas } from "../motor/estrutura.ts";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { arrumar, partir, type Regua } from "./linhas.ts";
import { marcados } from "./marcados.ts";
import { ehGrupo, ordemDeLeitura, type Filho, type Grupo } from "./ordem.ts";

const regua: Regua = (t) => t.length;
let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));

const escrito = (f: Filho): string => (ehGrupo(f) ? f.filhos.map(escrito).join("") : f.texto);
const nome = (g: Grupo) => g.papel + (g.nivel ?? "");
async function lida(pdf: string, pagina: number) {
  const aberto = await motor.abrir(pdfDeProva(pdf));
  const { largura } = await aberto.pagina(pagina);
  return ordemDeLeitura(arrumar(await aberto.texto(pagina)), (await aberto.estrutura?.(pagina)) ?? null, largura);
}

/** Um texto de uma linha, com o canto de baixo em (x, y). */
const trecho = (texto: string, x: number, y: number, mais: Partial<Trecho> = {}): Trecho => ({ texto, quadro: { x1: x, y1: y, x2: x + texto.length * 5, y2: y + 10 }, fimDaLinha: true, ...mais });

describe("com a estrutura do PDF", () => {
  it("os títulos com o nível deles, e a figura com o que ela mostra", async () => {
    const pagina = await lida("horta.pdf", 3);
    expect(pagina.filter((g) => g.papel === "titulo").map((g) => [nome(g), escrito(g).trim()])).toEqual([["titulo1", "O vaso"]]);
    expect(pagina.find((g) => g.papel === "figura")!.nome).toMatch(/vaso/i);
  });

  it("a tabela em linhas, com o título de cada coluna", async () => {
    const tabela = (await lida("horta.pdf", 4)).find((g) => g.papel === "tabela")!;
    const linhas = tabela.filhos as Grupo[];
    expect((linhas[0]!.filhos as Grupo[]).map(nome)).toEqual(["titulo-da-coluna", "titulo-da-coluna", "titulo-da-coluna"]);
    expect((linhas[1]!.filhos as Grupo[]).map(nome)).not.toContain("titulo-da-coluna");
  });

  it("cada trecho vai para a marca mais de dentro, e o que está fora delas não se perde de conta", () => {
    const texto = (str: string): ComMarcas => ({ str, transform: [10, 0, 0, 10, 0, 0], width: 5, fontName: "f", hasEOL: false });
    const pedacos: ComMarcas[] = [
      texto("solto"),
      { type: "beginMarkedContentProps", id: "p1" },
      texto("um "),
      { type: "beginMarkedContent" },
      texto("dois "),
      { type: "endMarkedContent" },
      texto(""),
      texto("três"),
      { type: "endMarkedContent" },
    ];
    const e = emEstrutura({ role: "Root", children: [{ role: "P", children: [{ type: "content", id: "p1" }, { type: "content", id: "sumiu" }] }] }, pedacos);
    expect(e).toEqual({ trechos: 4, raiz: { papel: "Root", filhos: [{ papel: "P", filhos: [{ trechos: [1, 4] }] }] } });
  });

  it("uma estrutura que não bate com o texto não vale, e nada do que está escrito deixa de ser lido", () => {
    const t = arrumar([trecho("Um título", 50, 700), trecho("e o texto dele", 50, 600)]);
    const errada = { trechos: 9, raiz: { papel: "Root", filhos: [{ papel: "H1", filhos: [{ trechos: [0, 1] as [number, number] }] }] } };
    expect(ordemDeLeitura(t, errada, 600).map(escrito).join("|")).toBe("Um título|e o texto dele");
  });
});

describe("sem ela", () => {
  const COLUNAS = [0, 1, 2, 3, 4, 5].map((i) => [`Esquerda, linha ${i}, que vai até o vão`, `Direita, linha ${i}, até a margem`] as const);
  const y = (i: number) => 700 - i * 13;

  it("lê a primeira coluna inteira antes da segunda, mesmo que o arquivo pule de uma para a outra a cada linha", () => {
    const t = arrumar(COLUNAS.flatMap(([a, b], i) => [trecho(a, 50, y(i)), trecho(b, 320, y(i))]));
    const ordem = ordemDeLeitura(t, null, 600).map(escrito).join("");
    expect(ordem).toBe(COLUNAS.map(([a]) => a).join("") + COLUNAS.map(([, b]) => b).join(""));
  });

  it("não mexe no que o arquivo já escreveu na ordem", () => {
    const t = arrumar([...COLUNAS.map(([a], i) => trecho(a, 50, y(i))), ...COLUNAS.map(([, b], i) => trecho(b, 320, y(i)))]);
    expect(ordemDeLeitura(t, null, 600).map(escrito).join("")).toBe(t.linhas.map((l) => l.texto).join(""));
  });

  it("em colunas.pdf, vai do parágrafo 1 ao 14", async () => {
    const numeros = (await lida("colunas.pdf", 1)).map((g) => /^(\d+)\. A reunião/.exec(escrito(g))?.[1]).filter(Boolean);
    expect(numeros.map(Number)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  });
});

describe("o que está marcado se diz", () => {
  const t = arrumar([trecho("abcdefghij", 0, 100), trecho("klmnopqrst", 0, 80)]);
  const anotacao = (a: object) => ({ id: "1", pagina: 1, comentario: "", quadros: [{ x1: 10, y1: 98, x2: 30, y2: 112 }], ...a }) as unknown as Anotacao;

  it("a cor pelo nome, e se há comentário", () => {
    const diz = (a: object) => marcados(t, [anotacao(a)], regua).map((m) => [m.comeca, m.acaba]);
    expect(diz({ tipo: "grifo", cor: "verde" })).toEqual([["grifo verde", "fim do grifo"]]);
    expect(diz({ tipo: "grifo", cor: "rosa", comentario: "Ver isto" })).toEqual([["grifo rosa, comentado", "fim do grifo"]]);
    expect(diz({ tipo: "grifo", cor: null, comentario: "Ver isto" })).toEqual([["comentado", "fim do trecho comentado"]]);
    expect(diz({ tipo: "sublinhado" })).toEqual([["sublinhado", "fim do sublinhado"]]);
    expect(diz({ tipo: "nota" })).toEqual([]);
    // Alguém respondeu a um grifo sem comentário: também há o que ler.
    expect(marcados(t, [anotacao({ tipo: "grifo", cor: "verde" })], regua, new Set(["1"]))[0]!.comeca).toBe("grifo verde, comentado");
  });

  it("nas letras certas, também quando passa de uma linha para a outra", () => {
    const [m] = marcados(t, [anotacao({ tipo: "grifo", cor: "azul", quadros: [{ x1: 25, y1: 98, x2: 50, y2: 112 }, { x1: 0, y1: 78, x2: 15, y2: 92 }] })], regua);
    expect([m!.de, m!.ate]).toEqual([5, 13]);
    const [parte] = t.linhas[0]!.partes;
    expect(partir(parte!, [m!.de, m!.ate], regua).map((p) => [p.texto, p.desvio, p.de, p.ate])).toEqual([["abcde", 0, 0, 25], ["fghij", 5, 25, 50]]);
  });
});
