// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { textoDo } from "../../conversor/entender/documento.ts";
import { motorDeTeste } from "../../conversor/motor-de-teste.ts";
import { pdfDeProva } from "../motor/para-testes.ts";
import { pdfGrande } from "../pdf-grande.ts";
import type { Lida } from "./lido.ts";
import { JUNTAS, LeitorDeTexto, type PaginaEmTexto, type Peca } from "./ler-texto.ts";

const abertos: LeitorDeTexto[] = [];
afterEach(() => abertos.splice(0).forEach((l) => l.fechar()));

/** `chegou` guarda os grupos de páginas, na ordem em que vieram. */
function leitor(dados: () => Promise<ArrayBuffer>, paginas: number, senha?: string, lido?: (numero: number) => Promise<Lida | null>) {
  const chegou: number[][] = [];
  const falhou = vi.fn();
  const l = new LeitorDeTexto(motorDeTeste, dados, senha, paginas, (ps: readonly PaginaEmTexto[]) => void chegou.push(ps.map((p) => p.numero)), falhou, lido);
  abertos.push(l);
  return { l, chegou, falhou, ate: (n: number) => vi.waitUntil(() => chegou.length >= n, { timeout: 20_000 }) };
}

async function ler(nome: string, paginas: number, senha?: string) {
  const { l, ate } = leitor(async () => pdfDeProva(nome), paginas, senha);
  l.pedir([1]);
  await ate(1);
  return Array.from({ length: Math.min(paginas, JUNTAS) }, (_, i) => l.pagina(i + 1)!);
}

const escrito = (p: Peca) => (p.tipo === "bloco" && p.bloco.tipo === "paragrafo" ? textoDo(p.bloco) : "");
const papel = (p: Peca) => (p.tipo === "nota" ? "nota" : p.bloco.tipo === "paragrafo" ? p.bloco.papel : p.bloco.tipo);

describe("um PDF comum", () => {
  let horta: PaginaEmTexto[];
  beforeAll(async () => void (horta = await ler("horta.pdf", 6)));

  it("cada página começa pelo título dela, com os parágrafos inteiros", () => {
    expect(horta.map((p) => escrito(p.pecas[0]!))).toEqual(["Horta em vasos", "Antes de plantar", "O vaso", "O que plantar", "A rega", "Quando algo dá errado"]);
    expect(horta.every((p) => papel(p.pecas[0]!) === "titulo")).toBe(true);
    expect(escrito(horta[1]!.pecas[1]!)).toBe("Uma horta em casa começa pela luz, e não pela planta. Antes de comprar mudas, observe a janela ou a varanda por um dia inteiro e anote a que horas o sol entra e a que horas ele sai.");
  });

  it("a figura fica entre os parágrafos dela, com a legenda, e a tabela é tabela", () => {
    expect(horta[2]!.pecas.map(papel)).toEqual(["titulo", "texto", "texto", "figura", "legenda", "texto"]);
    expect(horta[3]!.pecas.map(papel)).toEqual(["titulo", "texto", "legenda", "tabela", "texto"]);
  });

  it("os números da lista são os que estavam escritos", () => {
    expect(horta[5]!.pecas.flatMap((p) => (p.tipo === "bloco" && p.marcador ? [p.marcador] : []))).toEqual(["1.", "2.", "3."]);
  });
});

it("a foto fica como é, e o desenho muda de cor com a página", async () => {
  const { l, ate } = leitor(async () => pdfDeProva("cores.pdf"), 5);
  l.pedir([1]);
  await ate(1);
  const figura = (n: number) => l.pagina(n)!.pecas.flatMap((p) => (p.tipo === "bloco" && p.bloco.tipo === "figura" ? [p.bloco] : []))[0]!;
  expect(l.ehDesenho(figura(1).imagem)).toBe(false);
  expect(l.ehDesenho(figura(5).imagem)).toBe(true);
});

it("a fórmula é uma imagem, na linha ou sozinha, e muda de cor com a página, porque é texto", async () => {
  const { l, ate } = leitor(async () => pdfDeProva("formulas.pdf"), 2);
  l.pedir([1]);
  await ate(1);
  const blocos = l.pagina(1)!.pecas.flatMap((p) => (p.tipo === "bloco" ? [p.bloco] : []));
  const frase = blocos.find((b) => b.tipo === "paragrafo" && textoDo(b).startsWith("Cada canteiro"))!;
  const naLinha = frase.tipo === "paragrafo" ? frase.trechos.flatMap((t) => (t.tipo === "formula" ? [t] : [])) : [];
  expect(naLinha).toMatchObject([{ alt: "√aMM" }]);
  // Na altura da letra: passa dela um pouco, para cima e para baixo.
  expect(naLinha[0]!.altura / naLinha[0]!.estilo.tamanho).toBeCloseTo(1, 0);
  const sozinhas = blocos.flatMap((b) => (b.tipo === "figura" ? [b] : []));
  expect(sozinhas.map((f) => f.numero?.trechos.map((t) => (t.tipo === "texto" ? t.texto : "")).join(""))).toEqual(["(1.1)", "(1.2)", "(1.3)"]);
  for (const f of [...naLinha, ...sozinhas]) expect(l.ehDesenho(f.imagem!)).toBe(true);
});

it("a fração sai inteira na imagem, sem deixar um “1” ou um “2” solto, e cada conta tem o número dela uma vez", async () => {
  const blocos = (await ler("fracoes.pdf", 6)).flatMap((p) => p.pecas.flatMap((q) => (q.tipo === "bloco" ? [q.bloco] : [])));
  expect(blocos.filter((b) => b.tipo === "paragrafo" && /^\s*[12]\s*$/.test(textoDo(b)))).toEqual([]);
  expect(blocos.flatMap((b) => (b.tipo === "figura" && b.numero ? [textoDo(b.numero)] : []))).toEqual(["(1.1)", "(1.2)", "(1.3)", "(1.4)", "(1.5)", "(1.6)"]);
});

it("abre também o PDF com senha", async () => {
  expect(escrito((await ler("senha.pdf", 6, "vaso"))[0]!.pecas[0]!)).not.toBe("");
});

describe("um PDF comprido", () => {
  it("lê só as páginas de perto, as pedidas primeiro, e o pedido novo toma o lugar do velho", async () => {
    const { l, chegou, ate } = leitor(async () => pdfGrande({ paginas: 700 }), 700);
    l.pedir([400, 401, 1, 2]);
    l.pedir([650]);
    await ate(2);
    await new Promise((r) => setTimeout(r, 200));
    expect(chegou.map((g) => g.includes(400) || g.includes(650))).toEqual([true, true]);
    expect(l.pagina(1)).toBeNull();
    expect(l.pagina(650)!.pecas.map(escrito)).toContain("Página 650");
    // O que já se leu não se lê de novo.
    l.pedir([400]);
    await new Promise((r) => setTimeout(r, 200));
    expect(chegou).toHaveLength(2);
  });

  it("fechado no meio, para", async () => {
    const { l, chegou, falhou } = leitor(async () => pdfGrande({ paginas: 60 }), 60);
    l.pedir([1, 20, 40]);
    l.fechar();
    await new Promise((r) => setTimeout(r, 400));
    expect([chegou, falhou.mock.calls]).toEqual([[], []]);
  });
});

it("se o arquivo sumiu, avisa, e um pedido novo tenta outra vez", async () => {
  let sumiu = true;
  const { l, falhou, ate } = leitor(async () => {
    if (sumiu) throw new Error("sumiu");
    return pdfDeProva("horta.pdf");
  }, 6);
  l.pedir([1]);
  await vi.waitUntil(() => falhou.mock.calls.length);
  sumiu = false;
  l.pedir([1]);
  await ate(1);
});

it("o escaneado: a página é a imagem dela até ser lida, e então vira texto, também se foi lida no meio do trabalho", async () => {
  const lidas = new Map<number, Lida>();
  const pagina = (numero: number) => ({ numero, largura: 595, altura: 842, giro: 0 as const });
  const linha = (texto: string) => ({ x: 72, y: 700, angulo: 0, tamanho: 12, palavras: texto.split(" ").map((t, i): [string, number, number] => [t, i * 40, 36]) });
  let aoPedir = () => {};
  const { l, ate } = leitor(async () => pdfDeProva("escaneado.pdf"), 2, undefined, async (n) => {
    const lida = lidas.get(n) ?? null;
    aoPedir();
    return lida;
  });
  l.pedir([1]);
  await ate(1);
  expect(l.pagina(1)!.pecas.map(papel)).toEqual(["figura"]);

  lidas.set(1, { pagina: pagina(1), linhas: [linha("Uma horta em casa.")] });
  // Enquanto se refaz por causa da primeira, a segunda fica pronta.
  aoPedir = () => {
    aoPedir = () => {};
    lidas.set(2, { pagina: pagina(2), linhas: [linha("A rega de manhã.")] });
    l.refazer(2);
  };
  l.refazer(1);
  await vi.waitUntil(() => l.pagina(2)?.pecas.some((p) => escrito(p)), { timeout: 20_000 });
  expect([1, 2].map((n) => l.pagina(n)!.pecas.map(escrito))).toEqual([["Uma horta em casa."], ["A rega de manhã."]]);
});
