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

export async function lerFolhas(caminho: string, mais: Omit<ParaLer, "pdf"> = {}): Promise<Folha[]> {
  const b = readFileSync(caminho);
  const folhas: Folha[] = [];
  await lerParaComparar(motorDeTeste, { pdf: new Uint8Array(b).buffer, ...mais }, { receber: (f) => void folhas.push(f) });
  return folhas;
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
