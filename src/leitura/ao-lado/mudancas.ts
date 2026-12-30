// AS MUDANÇAS DE UM LADO A LADO: a lista delas, em qual a pessoa está, e como os dois lados vão até ela.
import type { DeFora, Lado, Marca, MotivoDeFora, Mudanca, Resultado } from "../../comparar/tipos.ts";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { escreverPaginas } from "../../ferramentas/molde/paginas.ts";
import { falar } from "../../pecas/falar.tsx";
import { criarLoja } from "../../pecas/loja.ts";
import { mesaDe } from "../mesa.ts";
import type { Juntos, Qual } from "./juntos.ts";

export const NOMES = ["O antigo", "O novo"] as const;
export const ladoDe = (m: Mudanca, qual: Qual): Lado => (qual === 0 ? m.antigo : m.novo);

/** O ponto de uma mudança fica a esta distância do alto: um pouco do que vem antes ajuda a entender. */
const FOLGA = 160;

/** Um pedaço de uma mudança numa página. */
export interface NaPagina extends Marca {
  /** Qual da lista. */
  i: number;
  jeito: Jeito;
}
/** `incerta`: pode ser só uma letra lida errado. */
export type Jeito = "saiu" | "entrou" | "mudou-de-lugar" | "figura" | "incerta";

export class Mudancas {
  /** Na ordem do texto; no fim, as que valem conferir. */
  readonly lista: readonly Mudanca[];
  readonly atual = criarLoja(0);
  #pdfs: [PdfAberto | null, PdfAberto | null] = [null, null];
  readonly #marcas: readonly [ReadonlyMap<number, NaPagina[]>, ReadonlyMap<number, NaPagina[]>];

  constructor(
    readonly resultado: Resultado,
    private readonly juntos: Juntos,
    /** Quantas páginas cada um dos dois tinha quando se compararam. */
    private readonly paginas: readonly [antigo: number, novo: number],
  ) {
    this.lista = [...resultado.mudancas, ...resultado.conferir];
    this.#marcas = [this.#porPagina(0), this.#porPagina(1)];
    juntos.quandoAlinhar(() => this.lista.length > 0 && void this.ir(0, false));
  }

  #porPagina(qual: Qual) {
    const mapa = new Map<number, NaPagina[]>();
    this.lista.forEach((m, i) => {
      const jeito = i >= this.resultado.mudancas.length ? "incerta" : m.tipo === "mudou-de-lugar" || m.tipo === "figura" ? m.tipo : qual === 0 ? "saiu" : "entrou";
      for (const marca of ladoDe(m, qual).marcas) mapa.set(marca.pagina, [...(mapa.get(marca.pagina) ?? []), { ...marca, i, jeito }]);
    });
    return mapa;
  }
  naPagina = (qual: Qual, pagina: number): readonly NaPagina[] => this.#marcas[qual].get(pagina) ?? NENHUMA;

  /** O PDF deste lado está na tela. `false`: foi aberto de novo, e pode não ser o que se comparou. */
  ligar(qual: Qual, pdf: PdfAberto): boolean {
    const antes = this.#pdfs[qual];
    // Um PDF estragado pode abrir com as páginas que se acharam logo e, em seguida, de novo, com todas: é o mesmo.
    if (antes && antes !== pdf && antes.paginas >= this.paginas[qual]) return false;
    this.#pdfs[qual] = pdf;
    if (antes && antes !== pdf) this.juntos.quandoAlinhar(() => void this.ir(this.atual.ler(), false));
    return true;
  }

  /** Os dois lados vão ao lugar da mudança. */
  async ir(i: number, dizer = true) {
    const m = this.lista[i];
    if (!m) return;
    this.atual.mudar(() => i);
    if (dizer) falar(`${i + 1} de ${this.lista.length}. ${emPalavras(m)}`);
    const pdfs = [...this.#pdfs];
    // Só se vai a uma página depois de saber o tamanho dela: assim os dois chegam juntos.
    await Promise.all(pdfs.map((pdf, qual) => pdf?.pagina(ladoDe(m, qual as Qual).lugar.pagina).catch(() => null)));
    if (this.atual.ler() !== i) return;
    const vao = () => pdfs.forEach((pdf, qual) => pdf && mesaDe(pdf).irPara(ladoDe(m, qual as Qual).lugar, { folga: FOLGA }));
    this.juntos.cadaUm(vao, m.tipo === "mudou-de-lugar");
  }
  andar(passo: 1 | -1) {
    const para = this.atual.ler() + passo;
    if (para >= 0 && para < this.lista.length) void this.ir(para);
  }
}
const NENHUMA: readonly NaPagina[] = [];

// ─── em palavras ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Mais que isto não se lê numa linha da lista. */
const MAIOR = 120;
export function encurtar(texto: string, maior = MAIOR): string {
  if (texto.length <= maior) return texto;
  const corte = texto.lastIndexOf(" ", maior);
  return `${texto.slice(0, corte > maior / 2 ? corte : maior)}…`;
}

/** O começo da frase, antes do trecho. Em `trocou` e na numeração, a frase é "isto virou aquilo". */
export function comeco({ tipo, antigo, novo }: Mudanca): string {
  switch (tipo) {
    case "entrou":
      return "Entrou: ";
    case "saiu":
      return "Saiu: ";
    case "mudou-de-lugar":
      return "Mudou de lugar: ";
    case "numeracao":
      return "A numeração mudou a partir daqui: ";
    case "figura":
      return antigo.marcas.length && novo.marcas.length ? "Uma figura mudou" : novo.marcas.length ? "Entrou uma figura" : "Saiu uma figura";
    default:
      return "";
  }
}
export const emPalavras = (m: Mudanca) => {
  const [a, b] = [encurtar(m.antigo.texto), encurtar(m.novo.texto)];
  return comeco(m) + (m.tipo === "trocou" || m.tipo === "numeracao" ? `${a} virou ${b}` : m.tipo === "saiu" ? a : b);
};

/** "p. 3" ou, quando não é o mesmo número nos dois, "p. 3 do antigo e p. 4 do novo". */
export const onde = ({ antigo: { lugar: a }, novo: { lugar: b } }: Mudanca) => (a.pagina === b.pagina ? `p. ${b.pagina}` : `p. ${a.pagina} do antigo e p. ${b.pagina} do novo`);

const PORQUE: Record<MotivoDeFora, readonly [uma: string, varias: string]> = {
  "nao-abriu": ["não abriu", "não abriram"],
  imagem: ["é uma imagem", "são imagens"],
  letras: ["tem letras que não se leem", "têm letras que não se leem"],
};

/** "O novo, p. 2 e 3: são imagens". Todas as páginas são ditas: quem assina tem de saber o que não se leu. */
export function deFora(fora: readonly DeFora[]): string[] {
  return (["antigo", "novo"] as const).flatMap((qual, i) =>
    (Object.keys(PORQUE) as MotivoDeFora[]).flatMap((motivo) => {
      const paginas = fora.filter((f) => f.qual === qual && f.motivo === motivo).map((f) => f.pagina);
      return paginas.length ? [`${NOMES[i]}, p. ${escreverPaginas(paginas).replaceAll("-", " a ")}: ${PORQUE[motivo][paginas.length > 1 ? 1 : 0]}`] : [];
    }),
  );
}
