// @vitest-environment node
// A prova do que não pode acontecer: dizer que é igual quando não é. Troca-se uma palavra ao acaso, 200 vezes, em PDFs
// diferentes (contratos, colunas, tabelas, notas, fórmulas, formulários, escaneados com texto…), e todas têm de aparecer.
import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { documentoDe, type Folha } from "./documento.ts";
import { separar } from "../conversor/entender/separar.ts";
import type { PaginaLida } from "../conversor/ler/tipos.ts";
import { compararDocumentos } from "./mudancas.ts";
import { curta, lerFolhas } from "./para-testes.ts";

/** Sempre o mesmo acaso: um teste que falha hoje e passa amanhã não prova nada. */
let semente = 2026;
const acaso = (n: number) => (semente = (semente * 48271) % 2147483647) % n;

const PALAVRA = /(?<![\p{L}\p{N}])\p{L}{2,}(?![\p{L}\p{N}])/gu;
const MUDANCAS: Record<string, { onde: RegExp; faz: (p: string) => string }> = {
  "trocar uma palavra": { onde: PALAVRA, faz: () => "zebra" },
  "tirar uma palavra": { onde: PALAVRA, faz: () => "" },
  "pôr uma palavra": { onde: PALAVRA, faz: (p) => `${p} não` },
  "trocar um algarismo": { onde: /\p{N}/gu, faz: (p) => String((Number(p) + 1 + acaso(8)) % 10) },
  "uma maiúscula": { onde: /(?<!\p{L})\p{Ll}\p{L}{2,}/gu, faz: (p) => p[0]!.toUpperCase() + p.slice(1) },
  "trocar um sinal": { onde: /[,;.:]/gu, faz: (p) => (p === "," ? ";" : ",") },
};

type Inteira = Folha & { lida: PaginaLida };
const pastas = ["", "comparar/", "dia-a-dia/", "planilhas/"];
// Com senha, cortado ou estragado, não se lê nada; o tabela-comprida é grande e igual a outros.
const pdfs = pastas.flatMap((p) => readdirSync(`testes/pdfs/${p}`).filter((f) => f.endsWith(".pdf") && !/senha|^estragado|^cortado|^comprida|escanead/.test(f)).map((f) => p + f));

const copia = (fs: readonly Inteira[]): Inteira[] => fs.map((f) => ({ ...f, lida: { ...f.lida, textos: f.lida.textos.map((t) => ({ ...t, xs: [...t.xs] })) } }));
const documento = (fs: readonly Inteira[]) => documentoDe(fs.map((f) => ({ ...f, separada: separar(f.lida) })));

/** O número da própria página não conta: "4", "Página 4 de 9". */
const soDaPagina = (t: string) => /^\s*(?:(?:página|pág\.?|p\.)\s*)?\d+\s*(?:(?:de|\/)\s*\d+)?\s*$/i.test(t);

function mudar(folhas: Inteira[], { onde, faz }: (typeof MUDANCAS)[string]): string | null {
  const f = folhas[acaso(folhas.length)]!;
  if (f.fora) return null;
  const lugares = f.lida.textos.flatMap((t) => (t.invisivel || soDaPagina(t.texto) ? [] : [...t.texto.matchAll(onde)].map((m) => ({ t, i: m.index, p: m[0] }))));
  if (!lugares.length) return null;
  const { t, i, p } = lugares[acaso(lugares.length)]!;
  const para = faz(p);
  if (para === p) return null;
  const antes = t.texto;
  const [x1, x2] = [t.xs[i]!, t.xs[i + p.length]!];
  t.texto = antes.slice(0, i) + para + antes.slice(i + p.length);
  t.xs = [...t.xs.slice(0, i), ...Array.from(para, (_, k) => x1 + ((x2 - x1) * k) / para.length), ...t.xs.slice(i + p.length)];
  return `p. ${f.lida.numero}: "${p}" virou "${para}" em "${antes}"`;
}

/** Os textos sem o que o trabalhador não recebe, mas com o que `separar` pede. */
async function inteiras(pdf: string): Promise<Inteira[]> {
  const folhas = await lerFolhas(`testes/pdfs/${pdf}`);
  return folhas.map((f) => ({ ...f, lida: { tracos: f.separada.tracosDaPagina, fundos: [], desenhos: [], imagens: [], estrutura: null, comentarios: [], rabiscos: [], estragada: false, largura: f.separada.largura, altura: f.separada.altura, ...f.lida } }));
}

it("200 palavras trocadas ao acaso aparecem todas, e também o que se tira, se põe, e o que muda num algarismo", async () => {
  const lidos = await Promise.all(pdfs.map(async (pdf) => ({ pdf, folhas: await inteiras(pdf) })));
  expect(lidos.length).toBeGreaterThan(50);
  const antigos = lidos.map(({ folhas }) => documento(copia(folhas)));
  const sumiram: string[] = [];
  const feitas: Record<string, number> = {};
  let muitas = 0;
  for (const [nome, mudanca] of Object.entries(MUDANCAS)) {
    const quantas = nome === "trocar uma palavra" ? 200 : 60;
    for (let n = 0, vez = acaso(lidos.length); n < quantas; vez++) {
      const { pdf, folhas } = lidos[vez % lidos.length]!;
      const novas = copia(folhas);
      const feita = mudar(novas, mudanca);
      if (!feita) continue;
      n++;
      feitas[nome] = n;
      const r = compararDocumentos(antigos[vez % lidos.length]!, documento(novas));
      const achadas = [...r.mudancas, ...r.conferir].map(curta);
      if (!achadas.length || (nome === "trocar uma palavra" && !achadas.some(([, , novo]) => novo.includes("zebra")))) sumiram.push(`${pdf} ${feita}`);
      if (achadas.length > 1) muitas++;
    }
  }
  expect(sumiram).toEqual([]);
  expect(feitas).toEqual({ "trocar uma palavra": 200, "tirar uma palavra": 60, "pôr uma palavra": 60, "trocar um algarismo": 60, "uma maiúscula": 60, "trocar um sinal": 60 });
  // E cada uma aparece sozinha: quase nunca arrasta outra.
  expect(muitas).toBeLessThan(10);
}, 120_000);
