// Só para os testes: ler um PDF de prova no Node, e montar documentos à mão.
import { readFileSync } from "node:fs";
import { separar } from "../conversor/entender/separar.ts";
import type { PaginaLida, Pedaco } from "../conversor/ler/tipos.ts";
import { motorDeTeste } from "../conversor/motor-de-teste.ts";
import { corrido, escrita, pagina } from "../conversor/para-testes.ts";
import { documentoDe, type Documento, type Folha } from "./documento.ts";
import { lerParaComparar, type ParaLer } from "./ler.ts";
import { compararDocumentos } from "./mudancas.ts";
import type { Mudanca, Resultado } from "./tipos.ts";
import type { PdfLido } from "./trabalho.ts";

export async function lerPdf(caminho: string, mais: Omit<ParaLer, "pdf"> = {}): Promise<PdfLido> {
  const folhas: Folha[] = [];
  const { anexos } = await lerParaComparar(motorDeTeste, { pdf: new Uint8Array(readFileSync(caminho)).buffer, ...mais }, { receber: (f) => void folhas.push(f) });
  return { folhas, anexos };
}

/** O PDF tem o alto das páginas em cima; a leitura, o zero no canto de cima. */
export const folha = (lida: PaginaLida, mais: Partial<Folha> = {}): Folha => ({ lida, separada: separar(lida), naPagina: [1, 0, 0, -1, 0, lida.altura], ...mais });

export const documento = (...paginas: Pedaco[][]): Documento => documentoDe(paginas.map((textos, i) => folha(pagina(i + 1, { textos }))));

/** Parágrafos de uma linha ou mais, um embaixo do outro; cada página é uma lista deles. */
export const texto = (...paginas: string[][]): Documento =>
  documento(
    ...paginas.map((ps) => {
      let y = 80;
      return ps.flatMap((p) => {
        const linhas = p.split("\n");
        const saida = linhas.length > 1 ? corrido(linhas, y) : [escrita(p, 72, y)];
        y += linhas.length * 13 + 14;
        return saida;
      });
    }),
  );

export const curta = ({ tipo, antigo, novo }: Mudanca): [string, string, string] => [tipo, antigo.texto, novo.texto];
export const mudancas = (a: Documento, b: Documento): [string, string, string][] => compararDocumentos(a, b).mudancas.map(curta);
export const todas = (r: Resultado) => [...r.mudancas, ...r.conferir].map(curta);

export type Esperada = [tipo: string, antigo: string, novo: string];
export interface Par {
  /** Os dois PDFs, a partir de testes/pdfs/comparar e sem o ".pdf". */
  antigo: string;
  novo: string;
  mudancas: Esperada[] & { 0?: Esperada | "nada-em-comum" };
  conferir?: Esperada[];
  /** O que tem de estar em "Ficou fora da comparação". */
  declara?: string[];
  /** Só se vê pela imagem da página. */
  navegador?: boolean;
}
/** Os pares de uma pasta de testes/pdfs/comparar, com o que tem de aparecer em cada um. */
export const paresDe = (pasta: "" | "disfarces/") =>
  Object.entries(JSON.parse(readFileSync(`testes/pdfs/comparar/${pasta}pares.json`, "utf8")) as Record<string, Par>).map(([nome, p]): [string, Par] => [
    nome,
    { ...p, antigo: pasta + (p.antigo ?? `${nome}-antigo`).replace(".pdf", ""), novo: pasta + (p.novo ?? `${nome}-novo`).replace(".pdf", "") },
  ]);

/** Um trecho comprido vem na lista só com o começo. */
export const confere = (achadas: Esperada[], esperadas: readonly (Esperada | string)[]) =>
  achadas.map(([tipo, a, n], i): Esperada => {
    const [, ea = "", en = ""] = esperadas[i] ?? [];
    const curto = (t: string, e: string) => (e.length > 12 && t.startsWith(e) ? e : t);
    return [tipo, tipo === "mudou-de-lugar" && a.includes(ea) ? ea : curto(a, ea), tipo === "mudou-de-lugar" && n.includes(en) ? en : curto(n, en)];
  });

/** O que a tela diz que ficou fora, uma vez cada. */
export const declaradas = (r: Resultado) => [...new Set([...r.fora.map((f) => f.motivo), ...r.naoComparados])].sort();
