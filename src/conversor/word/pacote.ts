// O ARQUIVO DO WORD ABERTO: um zip com partes em XML e as figuras, e as relações que ligam umas às outras. O arquivo é de fora e
// pode ser malicioso: nada dele roda, o que está noutro endereço não se busca, e um zip que cresce sem parar não se abre.
import { unzipSync } from "fflate";

export class NaoEDoWord extends Error {
  constructor(readonly porque: "nao-serve" | "estragado" | "grande-demais") {
    super(porque);
    this.name = "NaoEDoWord";
  }
}

export interface Relacao {
  tipo: string;
  /** O nome da parte, ou o endereço de fora. */
  alvo: string;
  deFora: boolean;
}

/** Aberto, o arquivo inteiro não pode passar disto. */
const MAIOR = 1 << 30;

const PREFIXOS: [RegExp, string][] = [
  [/wordprocessingml(\/2006)?\/main$/, "w"],
  [/drawingml(\/2006)?\/main$/, "a"],
  [/wordprocessingDrawing$/, "wp"],
  [/drawingml(\/2006)?\/picture$/, "pic"],
  [/drawingml(\/2006)?\/chart$/, "c"],
  [/drawingml(\/2006)?\/diagram$/, "dgm"],
  [/officeDocument(\/2006)?\/math$/, "m"],
  [/officeDocument(\/2006)?\/relationships$/, "r"],
  [/package\/2006\/relationships$/, "rel"],
  [/markup-compatibility\/2006$/, "mc"],
  [/word\/2010\/wordprocessingShape$/, "wps"],
  [/word\/2010\/wordprocessingGroup$/, "wpg"],
  [/word\/2010\/wordprocessingCanvas$/, "wpc"],
  [/word\/2010\/wordml$/, "w14"],
  [/drawing\/2008\/diagram$/, "dsp"],
  [/schemas-microsoft-com:vml$/, "v"],
  [/schemas-microsoft-com:office:office$/, "o"],
  [/schemas-microsoft-com:office:word$/, "w10"],
];
const conhecidos = new Map<string, string>();
function prefixoDe(espaco: string): string {
  let p = conhecidos.get(espaco);
  if (p === undefined) conhecidos.set(espaco, (p = PREFIXOS.find(([r]) => r.test(espaco))?.[1] ?? "?"));
  return p;
}

/** "w:p", qualquer que seja o prefixo que o programa que fez o arquivo escolheu. */
export const nome = (e: Element): string => `${prefixoDe(e.namespaceURI ?? "")}:${e.localName}`;

export function filho(e: Element | null | undefined, qual: string): Element | null {
  for (let f = e?.firstElementChild ?? null; f; f = f.nextElementSibling) if (nome(f) === qual) return f;
  return null;
}
export const filhos = (e: Element | null | undefined, qual?: string): Element[] => (e ? [...e.children].filter((f) => qual === undefined || nome(f) === qual) : []);
/** Desce pelos filhos, um nome de cada vez. */
export const desce = (e: Element | null | undefined, ...caminho: string[]): Element | null => caminho.reduce<Element | null>((d, n) => filho(d, n), e ?? null);
export function dentro(e: Element | Document | null | undefined, qual: string): Element[] {
  const local = qual.slice(qual.indexOf(":") + 1);
  return e ? [...e.getElementsByTagNameNS("*", local)].filter((x) => nome(x) === qual) : [];
}

/** Um atributo, com o mesmo espaço do elemento ou sem nenhum. */
export const atr = (e: Element | null | undefined, qual: string): string | null => (e ? (e.getAttributeNS(e.namespaceURI, qual) ?? e.getAttribute(qual)) : null);
export const valor = (e: Element | null | undefined): string | null => atr(e, "val");
/** De outro espaço: "r:embed". */
export function atrDe(e: Element | null | undefined, qual: string): string | null {
  const [prefixo, local] = qual.split(":") as [string, string];
  for (const a of e?.attributes ?? []) if (a.localName === local && a.namespaceURI && prefixoDe(a.namespaceURI) === prefixo) return a.value;
  return null;
}
export function numero(texto: string | null | undefined): number | null {
  if (texto === null || texto === undefined || texto === "") return null;
  const n = parseFloat(texto);
  return Number.isFinite(n) ? n : null;
}
/** Uma medida em pontos: vem em vigésimos, ou com a unidade escrita ("1.5cm"). */
export function pontos(texto: string | null | undefined): number | null {
  const n = numero(texto);
  if (n === null) return null;
  const unidade = /[a-z]+$/i.exec(texto!)?.[0].toLowerCase();
  return n * ({ pt: 1, cm: 72 / 2.54, mm: 72 / 25.4, in: 72, pc: 12, pi: 12, px: 0.75 }[unidade ?? ""] ?? 1 / 20);
}
/** `<w:b/>` liga; `<w:b w:val="0"/>` desliga; sem o elemento, não se sabe. */
export function ligado(e: Element | null | undefined): boolean | undefined {
  if (!e) return undefined;
  const v = valor(e);
  return v === null || !/^(0|false|off|none)$/i.test(v);
}

const semBarra = (s: string) => s.replace(/^\/+/, "");
function juntar(base: string, alvo: string): string {
  if (alvo.startsWith("/")) return semBarra(alvo);
  const partes = base.split("/").slice(0, -1);
  for (const p of alvo.split("/")) {
    if (p === "..") partes.pop();
    else if (p && p !== ".") partes.push(p);
  }
  return partes.join("/");
}

export class Pacote {
  #partes: Map<string, Uint8Array>;
  #xml = new Map<string, Document | null>();
  #relacoes = new Map<string, Map<string, Relacao>>();
  readonly principal: string;

  constructor(bytes: Uint8Array) {
    let soma = 0;
    try {
      const partes = unzipSync(bytes, {
        filter: ({ originalSize }) => {
          if ((soma += originalSize) > MAIOR) throw new NaoEDoWord("grande-demais");
          return true;
        },
      });
      // O nome de uma parte não distingue maiúscula, e alguns programas escrevem com a barra ao contrário.
      this.#partes = new Map(Object.entries(partes).map(([n, b]) => [this.#chave(n), b]));
    } catch (erro) {
      throw erro instanceof NaoEDoWord ? erro : new NaoEDoWord("estragado");
    }
    const documento = [...this.relacoes("").values()].find((r) => r.tipo === "officeDocument" && !r.deFora);
    const principal = documento?.alvo ?? "word/document.xml";
    const raiz = this.xml(principal)?.documentElement;
    if (!raiz) throw new NaoEDoWord(this.#partes.has(this.#chave(principal)) ? "estragado" : "nao-serve");
    if (nome(raiz) !== "w:document") throw new NaoEDoWord("nao-serve");
    this.principal = principal;
  }

  #chave(nome: string) {
    return semBarra(nome.replaceAll("\\", "/")).toLowerCase();
  }

  bytes(parte: string): Uint8Array | null {
    return this.#partes.get(this.#chave(parte)) ?? null;
  }

  xml(parte: string): Document | null {
    const chave = this.#chave(parte);
    if (!this.#xml.has(chave)) {
      const bytes = this.#partes.get(chave);
      this.#xml.set(chave, bytes ? lerXml(bytes) : null);
    }
    return this.#xml.get(chave)!;
  }

  relacoes(parte: string): Map<string, Relacao> {
    let r = this.#relacoes.get(parte);
    if (r) return r;
    this.#relacoes.set(parte, (r = new Map()));
    const barra = parte.lastIndexOf("/") + 1;
    const doc = this.xml(`${parte.slice(0, barra)}_rels/${parte.slice(barra)}.rels`);
    for (const e of filhos(doc?.documentElement, "rel:Relationship")) {
      const deFora = e.getAttribute("TargetMode") === "External";
      const alvo = e.getAttribute("Target") ?? "";
      r.set(e.getAttribute("Id") ?? "", { tipo: (e.getAttribute("Type") ?? "").split("/").at(-1)!, alvo: deFora ? alvo : juntar(parte, alvo), deFora });
    }
    return r;
  }

  /** A parte de um tipo ("styles") que o documento usa. */
  ligada(tipo: string): string | null {
    return [...this.relacoes(this.principal).values()].find((r) => r.tipo === tipo && !r.deFora)?.alvo ?? null;
  }
}

function lerXml(bytes: Uint8Array): Document | null {
  const deDois = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  // Uma entidade só se declara num DOCTYPE, que o Word nunca escreve: sem ele não há bomba de entidades.
  const texto = new TextDecoder(deDois).decode(bytes).replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?[^>]*>/i, "");
  const doc = new DOMParser().parseFromString(texto, "application/xml");
  return doc.documentElement && !doc.getElementsByTagName("parsererror").length ? doc : null;
}
