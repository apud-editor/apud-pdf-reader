// AS MUDANÇAS DE UM LADO A LADO: a lista delas, em qual a pessoa está, e como os dois lados vão até ela.
import type { DeFora, Duvida, Lado, Marca, MotivoDeFora, Mudanca, NaoComparado, Resultado, TipoDaMudanca } from "../../comparar/tipos.ts";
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
/** `contorno`: o texto é o mesmo, e o que mudou está em volta dele, ou por cima. `incerta`: vale conferir. */
export type Jeito = "saiu" | "entrou" | "mudou-de-lugar" | "contorno" | "figura" | "incerta";

const JEITO: Partial<Record<TipoDaMudanca, Jeito>> = {
  "mudou-de-lugar": "mudou-de-lugar",
  "mudou-de-coluna": "mudou-de-lugar",
  figura: "figura",
  riscado: "contorno",
  coberto: "contorno",
  sinal: "contorno",
  link: "contorno",
  aparencia: "contorno",
};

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
    readonly paginas: readonly [antigo: number, novo: number],
  ) {
    this.lista = [...resultado.mudancas, ...resultado.conferir];
    this.#marcas = [this.#porPagina(0), this.#porPagina(1)];
    juntos.quandoAlinhar(() => this.lista.length > 0 && void this.ir(0, false));
  }

  #porPagina(qual: Qual) {
    const mapa = new Map<number, NaPagina[]>();
    this.lista.forEach((m, i) => {
      const jeito = i >= this.resultado.mudancas.length ? "incerta" : (JEITO[m.tipo] ?? (qual === 0 ? "saiu" : "entrou"));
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

/** As que se dizem como "isto virou aquilo". */
export const virou = (m: Mudanca) => m.tipo === "trocou" || m.tipo === "numeracao" || m.tipo === "link";

/** O começo da frase, antes do trecho. */
export function comeco(m: Mudanca): string {
  const { tipo, antigo, novo } = m;
  const texto = antigo.texto || novo.texto;
  switch (tipo) {
    case "trocou":
      return "";
    case "entrou":
      return "Entrou: ";
    case "saiu":
      return "Saiu: ";
    case "mudou-de-lugar":
      return "Mudou de lugar: ";
    case "mudou-de-coluna":
      return "Mudou de coluna: ";
    case "numeracao":
      return "A numeração mudou a partir daqui: ";
    case "link":
      return "O link mudou: ";
    case "riscado":
      return `Está riscado no ${m.em}: `;
    case "coberto":
      return `Não se vê no ${m.em}: `;
    case "sinal":
      return "Mudou uma marca ao lado de: ";
    case "aparencia":
      return texto ? "Não se vê igual nos dois: " : "Um pedaço da página não se vê igual nos dois";
    case "em-branco":
      return m.em === "novo" ? "Entrou uma página em branco" : "Saiu uma página em branco";
    case "figura":
      if (m.duvida === "lugar") return "Uma figura mudou de lugar ou de tamanho";
      return antigo.marcas.length && novo.marcas.length ? "Uma figura mudou" : novo.marcas.length ? "Entrou uma figura" : "Saiu uma figura";
  }
}
/** O fim da frase. */
export const fim = (m: Mudanca) => (m.tipo === "numeracao" ? " (o texto é o mesmo)" : "");

const PODE_SER: Record<Duvida, string> = {
  leitura: "Pode ser só uma letra lida errado.",
  "ao-lado": "Pode estar na página que não se leu.",
  desenho: "O desenho não é o mesmo. Olhe nas duas páginas.",
  figura: "Pode ser a mesma, salva de outro jeito.",
  lugar: "Pode ser só o jeito de um dos dois.",
};
/** Por que esta vale conferir, em vez de ser certa. */
export const porque = (m: Mudanca) => {
  if (!m.duvida) return "";
  // "3.500,00" e "3.500,00": sem isto, a pessoa lê duas vezes o mesmo número e não entende.
  return (m.duvida === "desenho" && m.tipo === "aparencia" && m.antigo.texto ? "As letras são as mesmas. " : "") + PODE_SER[m.duvida];
};

export const emPalavras = (m: Mudanca) => {
  const [a, b] = [encurtar(m.antigo.texto), encurtar(m.novo.texto)];
  return [comeco(m) + (virou(m) ? `${a} virou ${b}` : m.tipo === "saiu" ? a : b) + fim(m), porque(m)].filter(Boolean).join(". ");
};

/** "p. 3" ou, quando não é o mesmo número nos dois, "p. 3 do antigo e p. 4 do novo". */
export const onde = ({ antigo: { lugar: a }, novo: { lugar: b } }: Mudanca) => (a.pagina === b.pagina ? `p. ${b.pagina}` : `p. ${a.pagina} do antigo e p. ${b.pagina} do novo`);

/** De uma página, de várias, e do PDF inteiro. */
const PORQUE: Record<MotivoDeFora, readonly [uma: string, varias: string, inteiro: string]> = {
  "nao-abriu": ["não abriu", "não abriram", "não abriu"],
  "pela-metade": ["só abriu em parte", "só abriram em parte", "só abriu em parte"],
  imagem: ["é uma imagem, e o texto não foi lido", "são imagens, e o texto não foi lido", "é escaneado, e o texto não foi lido"],
  "em-parte": ["é uma imagem, e só uma parte do texto foi lida", "são imagens, e só uma parte do texto foi lida", "é escaneado, e só uma parte do texto foi lida"],
  reconhecida: ["é uma imagem, e alguma palavra pode ter sido lida errado", "são imagens, e alguma palavra pode ter sido lida errado", "é escaneado, e alguma palavra pode ter sido lida errado"],
  "so-palavras": ["tem outra letra ou outro arranjo, e só as palavras foram comparadas", "têm outra letra ou outro arranjo, e só as palavras foram comparadas", "tem outra letra ou outro arranjo, e só as palavras foram comparadas"],
  letras: ["tem letras que o programa não consegue ler", "têm letras que o programa não consegue ler", "tem letras que o programa não consegue ler"],
};

/** "O novo, p. 2 e 3: são imagens, e o texto não foi lido". Todas as páginas são ditas: quem assina tem de saber o que não se leu. */
export function deFora(fora: readonly DeFora[], total: readonly [antigo: number, novo: number]): string[] {
  return (["antigo", "novo"] as const).flatMap((qual, i) =>
    (Object.keys(PORQUE) as MotivoDeFora[]).flatMap((motivo) => {
      const paginas = fora.filter((f) => f.qual === qual && f.motivo === motivo).map((f) => f.pagina);
      const [uma, varias, inteiro] = PORQUE[motivo];
      if (!paginas.length) return [];
      if (paginas.length === total[i]) return [`${NOMES[i]} ${inteiro}`];
      return [`${NOMES[i]}, p. ${porExtenso(paginas)}: ${paginas.length > 1 ? varias : uma}`];
    }),
  );
}

/** "1 a 3 e 9", "1 e 2". */
const porExtenso = (paginas: number[]) =>
  escreverPaginas(paginas)
    .replace(/(\d+)-(\d+)/g, (_, de: string, ate: string) => `${de} ${Number(ate) === Number(de) + 1 ? "e" : "a"} ${ate}`)
    .replace(/, (\d+(?: a \d+)?)$/, " e $1");

/** O que não é texto. Das figuras não se sabe; do resto, sabe-se que não é o mesmo, mas não o que mudou. */
export const NAO_COMPARADOS: Record<NaoComparado, string> = {
  figuras: "As figuras: não foram comparadas",
  anotacoes: "As anotações: não são as mesmas nos dois",
  links: "Os links: não são os mesmos nos dois",
  anexos: "Os arquivos anexados: não são os mesmos nos dois",
};
