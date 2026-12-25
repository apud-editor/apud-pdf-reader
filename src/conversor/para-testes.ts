// Páginas inventadas, montadas à mão, e o .docx aberto por dentro. Só para os testes.
import { inflateRawSync } from "node:zlib";
import { entender } from "./entender/index.ts";
import { imagensDa, separar } from "./entender/separar.ts";
import { textoDo, type Bloco, type Documento, type Paragrafo, type Tabela } from "./entender/documento.ts";
import type { Comentario, PaginaLida, Pedaco, SobreOPdf, Traco } from "./ler/tipos.ts";

let op = 0;

/** Uma linha de texto; cada letra tem meia altura de largura. `ate` estica os espaços, como no texto justificado. */
export function escrita(texto: string, x: number, base: number, como: Partial<Pedaco> & { negrito?: boolean; ate?: number } = {}): Pedaco {
  const { negrito = false, ate, ...resto } = como;
  const tamanho = como.tamanho ?? 10;
  const largura = ate === undefined ? tamanho * 0.5 : (ate - x) / texto.length;
  return {
    texto,
    xs: Array.from({ length: texto.length + 1 }, (_, i) => x + i * largura),
    base,
    tamanho,
    letra: { nome: negrito ? "Arial-Bold" : "Arial", negrito, italico: false, serifa: false, mono: false },
    cor: "000000",
    marca: null,
    op: op++,
    ...resto,
  };
}

/** Um parágrafo de várias linhas, de 72 até 520, com a última mais curta. */
export function corrido(linhas: string[], base: number, como: { x?: number; ate?: number; passo?: number; tamanho?: number; recuo?: number } = {}): Pedaco[] {
  const { x = 72, ate = 520, passo = 13, recuo = 0, ...resto } = como;
  return linhas.map((l, i) => escrita(l, x + (i === 0 ? recuo : 0), base + i * passo, { ...resto, ...(i < linhas.length - 1 ? { ate } : {}) }));
}

export const deitado = (x1: number, x2: number, y: number, grossura = 0.5): Traco => ({ x1, x2, y1: y, y2: y, grossura, cor: "000000", op: op++, marca: null });
export const emPe = (x: number, y1: number, y2: number, grossura = 0.5): Traco => ({ x1: x, x2: x, y1, y2, grossura, cor: "000000", op: op++, marca: null });

export function pagina(numero: number, partes: Partial<PaginaLida>): PaginaLida {
  return { numero, largura: 595, altura: 842, textos: [], tracos: [], fundos: [], desenhos: [], imagens: [], estrutura: null, comentarios: [], rabiscos: [], estragada: false, ...partes };
}

export function entendidas(lidas: PaginaLida[], sobre: Partial<SobreOPdf> = {}, comentarios: Comentario[] = []): Documento {
  const paginas = lidas.map(separar);
  for (const p of paginas) for (const f of imagensDa(p)) f.imagem = { tipo: "png", dados: new Uint8Array([1]) };
  return entender({ paginas, comentarios, sobre: { titulo: null, autor: null, idioma: null, sumario: [], ...sobre }, totalDoPdf: lidas.length, conferir: [] });
}

export const blocosDe = (d: Documento): Bloco[] => d.secoes.flatMap((s) => s.blocos);
export const paragrafosDe = (d: Documento): Paragrafo[] => blocosDe(d).filter((b): b is Paragrafo => b.tipo === "paragrafo");
export const tabelasDe = (d: Documento): Tabela[] => blocosDe(d).filter((b): b is Tabela => b.tipo === "tabela");
export const textosDe = (d: Documento): string[] => paragrafosDe(d).map(textoDo);
export const celulasDe = (t: Tabela): string[][] => t.linhas.map((l) => l.celulas.map((c) => c.blocos.map((b) => (b.tipo === "paragrafo" ? textoDo(b) : "")).join("\n")));

/** Os arquivos de dentro do .docx, que é um zip. */
export function abrirWord(bytes: Uint8Array): Map<string, Buffer> {
  const b = Buffer.from(bytes);
  const saida = new Map<string, Buffer>();
  let i = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const quantos = b.readUInt16LE(i + 10);
  i = b.readUInt32LE(i + 16);
  for (let k = 0; k < quantos; k++) {
    const [jeito, tamanho, nome, extra, nota, onde] = [b.readUInt16LE(i + 10), b.readUInt32LE(i + 20), b.readUInt16LE(i + 28), b.readUInt16LE(i + 30), b.readUInt16LE(i + 32), b.readUInt32LE(i + 42)];
    const comeco = onde + 30 + b.readUInt16LE(onde + 26) + b.readUInt16LE(onde + 28);
    const dados = b.subarray(comeco, comeco + tamanho);
    saida.set(b.toString("utf8", i + 46, i + 46 + nome), jeito === 8 ? inflateRawSync(dados) : dados);
    i += 46 + nome + extra + nota;
  }
  return saida;
}
