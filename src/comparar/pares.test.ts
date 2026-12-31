// @vitest-environment node
// Os pares inventados de testes/pdfs/comparar, com a lista do que mudou ao lado (pares.json).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { documentoDe } from "./documento.ts";
import { emOrdem } from "./em-ordem.ts";
import { compararDocumentos } from "./mudancas.ts";
import { curta, lerFolhas } from "./para-testes.ts";

const PASTA = "testes/pdfs/comparar/";
type Esperada = [tipo: string, antigo: string, novo: string];
const pares = JSON.parse(readFileSync(`${PASTA}pares.json`, "utf8")) as Record<string, { antigo: string; novo: string; mudancas: (Esperada | "nada-em-comum")[] }>;
// As figuras e o escaneado precisam de um navegador: comparar.chrome.test.ts.
const daqui = Object.entries(pares).filter(([nome]) => !/^(?:figura|escaneado)/.test(nome));

const lidos = new Map<string, ReturnType<typeof lerFolhas>>();
const ler = async (nome: string) => {
  if (!lidos.has(nome)) lidos.set(nome, lerFolhas(PASTA + nome));
  // `documentoDe` tira do texto o alto e o pé das páginas: cada comparação recebe a sua cópia.
  return structuredClone(await lidos.get(nome)!);
};

/** Um trecho comprido vem na lista só com o começo. */
const confere = (achadas: Esperada[], esperadas: Esperada[]) =>
  achadas.map(([tipo, a, n], i): Esperada => {
    const [, ea = "", en = ""] = esperadas[i] ?? [];
    const curto = (t: string, e: string) => (e.length > 12 && t.startsWith(e) ? e : t);
    return [tipo, tipo === "mudou-de-lugar" && a.includes(ea) ? ea : curto(a, ea), tipo === "mudou-de-lugar" && n.includes(en) ? en : curto(n, en)];
  });

it.each(daqui)("%s: a lista é a que está ao lado", async (_nome, { antigo, novo, mudancas }) => {
  const r = compararDocumentos(documentoDe(await ler(antigo)), documentoDe(await ler(novo)));
  expect(r.fora).toEqual([]);
  expect(r.conferir).toEqual([]);
  expect(r.nadaEmComum).toBe(mudancas[0] === "nada-em-comum");
  const esperadas = mudancas.filter((m): m is Esperada => m !== "nada-em-comum");
  expect(confere(r.mudancas.map(curta), esperadas)).toEqual(esperadas);
});

it("ao contrário, o que entrou é o que saiu", async () => {
  for (const nome of ["clausula-nova", "nao", "tabela"]) {
    const { antigo, novo } = pares[nome]!;
    const ida = compararDocumentos(documentoDe(await ler(antigo)), documentoDe(await ler(novo))).mudancas;
    const volta = compararDocumentos(documentoDe(await ler(novo)), documentoDe(await ler(antigo))).mudancas;
    const virada = { entrou: "saiu", saiu: "entrou" } as Record<string, string>;
    expect(volta.map(curta)).toEqual(ida.map(curta).map(([t, a, n]) => [virada[t] ?? t, n, a]));
  }
});

it("um escaneado que ninguém reconheceu fica de fora, página por página, e não vira mil mudanças", async () => {
  const { antigo, novo } = pares.escaneado!;
  const r = compararDocumentos(documentoDe(await ler(antigo)), documentoDe(await ler(novo)));
  expect(r.fora).toEqual([
    { qual: "novo", pagina: 1, motivo: "imagem" },
    { qual: "novo", pagina: 2, motivo: "imagem" },
  ]);
  expect([r.mudancas, r.conferir, r.nadaEmComum]).toEqual([[], [], false]);
});

it("anotado por alguém: o texto é o mesmo, e diz que as anotações não se compararam", async () => {
  const r = compararDocumentos(documentoDe(await ler("../horta.pdf")), documentoDe(await ler("../anotado-em-outro.pdf")));
  expect([r.mudancas, r.conferir, r.fora, r.naoComparados]).toEqual([[], [], [], ["figuras", "anotacoes"]]);
  // Um link com o texto sublinhado é da própria página.
  expect(compararDocumentos(documentoDe(await ler("../horta.pdf")), documentoDe(await ler("../giradas.pdf"))).naoComparados).not.toContain("anotacoes");
});

it("as marcas caem em cima das palavras, nas medidas do PDF", async () => {
  const r = compararDocumentos(documentoDe(await ler("contrato.pdf")), documentoDe(await ler("valor.pdf")));
  const dez = r.mudancas[1]!;
  expect(dez.antigo.texto).toBe("dez");
  expect(dez.antigo.marcas).toHaveLength(1);
  const { pagina, quadro } = dez.antigo.marcas[0]!;
  const p = (await ler("contrato.pdf"))[pagina - 1]!;
  const linha = p.lida.textos.find((t) => t.texto.includes("dia dez"))!;
  const i = linha.texto.indexOf("dez");
  // A folha destes PDFs começa no zero e não está girada: basta virar a altura.
  const altura = p.separada.altura;
  expect(quadro.x1).toBeCloseTo(linha.xs[i]!, 0);
  expect(quadro.x2).toBeCloseTo(linha.xs[i + 3]!, 0);
  expect(quadro.y1).toBeLessThan(altura - linha.base);
  expect(quadro.y2).toBeGreaterThan(altura - linha.base + linha.tamanho * 0.5);
  expect(dez.antigo.lugar).toEqual({ pagina, x: quadro.x1, y: quadro.y2 });
});

describe("nenhuma letra se perde", () => {
  it.each(["comparar/tabela-antiga", "comparar/colunas-novo", "comparar/nota-nova", "comparar/figura-antiga", "comparar/prova-nova", "comparar/comprida-nova", "formulas", "fracoes", "giradas", "horta", "formulario", "ficha", "dia-a-dia/nota-fiscal", "dia-a-dia/folheto", "planilhas/fatura", "planilhas/lado-a-lado", "planilhas/titulos", "livro-antigo"])("%s", async (nome) => {
    for (const [i, f] of (await lerFolhas(`testes/pdfs/${nome}.pdf`)).entries()) {
      if (f.fora) continue;
      const { corrido, notas } = emOrdem(f.lida, f.separada, i, 11);
      // O conversor põe uma bolinha no texto onde o PDF a desenhou: essa sobra não conta.
      const contar = (ts: string[]) => {
        const n = new Map<string, number>();
        for (const c of ts.join("").replace(/[\s•]/g, "")) n.set(c, (n.get(c) ?? 0) + 1);
        return [...n].sort();
      };
      const daPagina = f.lida.textos.filter((t) => !t.invisivel).map((t) => t.texto);
      const lidas = [...corrido, ...notas].flatMap((p) => p.linhas.flatMap((l) => l.pedacos.map((t) => t.texto)));
      expect(contar(lidas)).toEqual(contar(daPagina));
    }
  });
});
