// @vitest-environment node
// A mesma linha, muitas vezes: numa ata, "Nada a declarar."; numa lista de gastos, a mesma compra. Quando uma sai, ou entra, as outras
// ficam no lugar dela, e é fácil dizer que nada mudou. Aqui os textos são sorteados, cheios de linhas repetidas, com uma mudança só.
import { expect, it } from "vitest";
import { escrita, pagina } from "../conversor/para-testes.ts";
import { osDois } from "./documento.ts";
import { compararDocumentos } from "./mudancas.ts";
import { folha } from "./para-testes.ts";

const FRASES = ["O barco sai do porto às sete da manhã.", "Leve água, chapéu e um casaco leve.", "Pão e leite 15,00", "Aluguel 1.500,00", "15,00", "A caixa foi lavada em março, e a próxima lavagem fica para março.", "Sem mais nada a tratar.", "Nada a declarar.", "Assinatura do síndico", "Total 15,00", "3. Do prazo", "Pão e leite 15,00 Pão e leite 15,00", "sim sim não"];
const MUDANCAS = ["sai", "sai, e a página fica menor", "entra", "repete", "perde uma palavra", "dobra uma palavra", "muda de lugar"] as const;

function sortear(semente: number) {
  let s = semente;
  const r = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ate = (n: number) => Math.floor(r() * n);
  const um = <T>(l: readonly T[]) => l[ate(l.length)]!;
  const poucas = Array.from({ length: 2 + ate(5) }, () => um(FRASES));
  const antigo = Array.from({ length: 6 + ate(24) }, () => um(poucas));
  const [comTopo, passo, porFolha] = [r() < 0.6, um([13, 24]), 3 + ate(9)];
  const colunas = r() < 0.3;
  const novo = [...antigo];
  const [mudou, k] = [um(MUDANCAS), ate(antigo.length)];
  const palavras = antigo[k]!.split(" ");
  const x = ate(palavras.length);
  if (mudou.startsWith("sai")) novo.splice(k, 1);
  else if (mudou === "entra") novo.splice(k, 0, um(poucas));
  else if (mudou === "repete") novo.splice(k, 0, antigo[k]!);
  else if (mudou === "muda de lugar") novo.splice(ate(antigo.length), 0, ...novo.splice(k, 1));
  else novo[k] = (mudou === "dobra uma palavra" ? palavras.toSpliced(x, 0, palavras[x]!) : palavras.toSpliced(x, 1)).join(" ");
  const emFolhas = (linhas: readonly string[], menor = -1) => {
    const folhas: string[][] = [];
    for (let i = 0; i < linhas.length; ) i += folhas[folhas.push(linhas.slice(i, i + porFolha - (folhas.length === menor ? 1 : 0))) - 1]!.length;
    return {
      folhas: folhas.map((ls, i) => {
        const textos = ls.filter(Boolean).flatMap((l, n) => {
          const casas = (colunas && l.match(/^(.*?) ([\d.,]+)$/)?.slice(1)) || [l];
          return casas.map((t, c) => escrita(t, c ? 400 : 72, 80 + n * passo));
        });
        return folha(pagina(i + 1, { textos: comTopo ? [escrita("Condomínio Vale Verde", 72, 40), ...textos] : textos }));
      }),
    };
  };
  return { mudou, antigo, novo, dois: osDois(emFolhas(antigo), emFolhas(novo, mudou.includes("menor") ? Math.floor(k / porFolha) : -1)) };
}

it("uma linha igual a muitas outras saiu, entrou, ou mudou de lugar: aparece sempre", () => {
  const caladas: string[] = [];
  for (let semente = 0; semente < 2000; semente++) {
    const { mudou, antigo, novo, dois } = sortear(semente);
    if (antigo.join(" ") === novo.join(" ")) continue;
    const r = compararDocumentos(...dois);
    if (!r.nadaEmComum && !r.mudancas.length && !r.conferir.length) caladas.push(`${semente}: ${mudou}`);
  }
  expect(caladas).toEqual([]);
}, 60_000);
