// NENHUMA PALAVRA SOME CALADA: lê de novo o texto do arquivo do Word, por um caminho que não é o de quem monta as páginas, e
// procura cada palavra dele no PDF que saiu. Vale para os dois caminhos: o do Word e o do leitor.
import { Estilos } from "./estilos.ts";
import { atr, atrDe, dentro, filho, filhos, ligado, nome, valor, Pacote } from "./pacote.ts";

/** Os campos cujo resultado muda de uma página, ou de um dia, para outro. */
const MUDA = /^\s*(PAGE|NUMPAGES|SECTION|SECTIONPAGES|PAGEREF|STYLEREF|DATE|TIME|CREATEDATE|SAVEDATE|PRINTDATE|EDITTIME|FILENAME|NUMWORDS|NUMCHARS|FILESIZE|ASK|FILLIN|SET|TC|XE|RD)\b/i;
/** O que não se lê: o que foi apagado, o índice das propriedades e as fórmulas, que têm um aviso próprio. */
const FORA = new Set(["w:del", "w:moveFrom", "w:pPr", "w:rPr", "w:tblPr", "w:trPr", "w:tcPr", "w:sectPr", "w:sdtPr", "m:oMath", "m:oMathPara", "w:commentReference", "w:object"]);
/** O que se escreve da direita para a esquerda sai do PDF noutra ordem: não se compara. */
const COMPARA = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{N}\p{M}]+$/u;

const arrumar = (t: string) => t.normalize("NFKC").replace(/\u00ad/g, "").toLowerCase();
const emPalavras = (t: string): string[] => (arrumar(t).match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).filter((p) => COMPARA.test(p));
const soLetras = (t: string) => arrumar(t).replace(/[^\p{L}\p{N}\p{M}]+/gu, "");

export interface PalavrasDoWord {
  /** Cada uma, e quantas vezes ela tem de aparecer. */
  texto: Map<string, number>;
}

class Leitor {
  readonly pedacos: string[] = [];
  #pacote: Pacote;
  #estilos: Estilos;
  #haOculto: boolean;
  /** Um `true` para cada campo aberto que já chegou ao resultado; e se ele se lê. */
  #campos: { texto: string; resultado: boolean; muda: boolean }[] = [];

  constructor(pacote: Pacote) {
    this.#pacote = pacote;
    this.#estilos = new Estilos(pacote);
    const estilos = pacote.ligada("styles");
    this.#haOculto = !!estilos && dentro(pacote.xml(estilos), "w:vanish").length > 0;
  }

  parte(caminho: string | null | undefined, so?: (e: Element) => boolean) {
    const raiz = caminho ? this.#pacote.xml(caminho)?.documentElement : null;
    if (!raiz) return;
    this.#campos = [];
    if (so) for (const e of filhos(raiz).filter(so)) this.#ler(e, undefined);
    else this.#ler(raiz, undefined);
  }

  #ler(pai: Element, estilo: string | undefined) {
    for (const e of filhos(pai)) this.#um(e, estilo);
  }
  #um(e: Element, estilo: string | undefined) {
    const n = nome(e);
    if (FORA.has(n)) return;
    switch (n) {
      case "w:p":
        this.#ler(e, valor(filho(filho(e, "w:pPr"), "w:pStyle")) ?? undefined);
        this.pedacos.push("\n");
        break;
      case "w:r":
        this.#corrida(e, estilo);
        break;
      case "w:fldSimple":
        if (!MUDA.test(atr(e, "instr") ?? "")) this.#ler(e, estilo);
        break;
      case "mc:AlternateContent": {
        // Os dois dizem a mesma coisa, de dois jeitos: basta um.
        const boa = filhos(e, "mc:Choice").find((c) => c.textContent?.trim()) ?? filho(e, "mc:Fallback");
        if (boa) this.#ler(boa, estilo);
        break;
      }
      default:
        this.#ler(e, estilo);
    }
  }

  #corrida(r: Element, estilo: string | undefined) {
    const rPr = filho(r, "w:rPr");
    const oculta = ligado(filho(rPr, "w:vanish")) || (this.#haOculto && this.#estilos.letra(rPr, estilo).oculto === true);
    for (const e of filhos(r)) {
      const n = nome(e);
      const c = this.#campos.at(-1);
      if (n === "w:fldChar") {
        const tipo = atr(e, "fldCharType");
        if (tipo === "begin") this.#campos.push({ texto: "", resultado: false, muda: false });
        else if (tipo === "separate" && c) Object.assign(c, { resultado: true, muda: MUDA.test(c.texto) });
        else if (tipo === "end") this.#campos.pop();
      } else if (n === "w:instrText") {
        if (c && !c.resultado) c.texto += e.textContent ?? "";
      } else if (!oculta && !this.#campos.some((x) => !x.resultado || x.muda)) {
        if (n === "w:t") this.pedacos.push(e.textContent ?? "");
        else if (n === "w:noBreakHyphen") this.pedacos.push("-");
        else if (n === "w:tab" || n === "w:br" || n === "w:cr" || n === "w:ptab" || n === "w:sym") this.pedacos.push(" ");
        else if (n !== "w:softHyphen" && n !== "w:rPr" && !FORA.has(n)) {
          this.pedacos.push("\n");
          this.#um(e, undefined);
          this.pedacos.push("\n");
        }
      }
    }
  }
}

export function palavrasDoWord(pacote: Pacote): PalavrasDoWord {
  const leitor = new Leitor(pacote);
  leitor.parte(pacote.principal);
  const raiz = pacote.xml(pacote.principal)?.documentElement;
  // Só as notas chamadas no texto: o arquivo pode guardar outras, que ninguém vê.
  for (const [chamada, parte] of [["w:footnoteReference", "footnotes"], ["w:endnoteReference", "endnotes"]] as const) {
    const usadas = new Set(dentro(raiz, chamada).filter((e) => !e.closest("*|del")).map((e) => atr(e, "id")));
    if (usadas.size) leitor.parte(pacote.ligada(parte), (e) => usadas.has(atr(e, "id")));
  }
  // O cabeçalho e o rodapé da primeira seção, que com certeza aparecem: os outros dependem de quantas páginas saem.
  const secao = dentro(raiz, "w:sectPr")[0];
  const ajustes = pacote.ligada("settings");
  const pares = ajustes ? ligado(filho(pacote.xml(ajustes)?.documentElement, "w:evenAndOddHeaders")) : false;
  const qual = ligado(filho(secao, "w:titlePg")) ? "first" : pares ? null : "default";
  for (const r of [...filhos(secao, "w:headerReference"), ...filhos(secao, "w:footerReference")]) {
    const alvo = pacote.relacoes(pacote.principal).get(atrDe(r, "r:id") ?? "");
    if ((atr(r, "type") ?? "default") === qual && alvo && !alvo.deFora) leitor.parte(alvo.alvo);
  }
  const texto = new Map<string, number>();
  for (const p of emPalavras(leitor.pedacos.join(""))) texto.set(p, (texto.get(p) ?? 0) + 1);
  return { texto };
}

/** As que estão no Word e não estão no PDF, sem repetir. `paginas` é o texto de cada página, na ordem em que o PDF o guarda. */
export function palavrasQueFaltam({ texto }: PalavrasDoWord, paginas: string[]): string[] {
  const ha = new Map<string, number>();
  for (const p of paginas) for (const x of emPalavras(p)) ha.set(x, (ha.get(x) ?? 0) + 1);
  const faltam = [...texto].filter(([p, quantas]) => (ha.get(p) ?? 0) < quantas);
  if (!faltam.length) return [];
  // Uma palavra partida entre duas linhas, ou colada na vizinha, ainda está lá.
  const corrido = soLetras(paginas.join(""));
  return faltam.filter(([p, quantas]) => {
    let n = 0;
    for (let i = corrido.indexOf(p); i >= 0 && n < quantas; i = corrido.indexOf(p, i + p.length)) n++;
    return n < quantas;
  }).map(([p]) => p);
}

/** O mesmo, do arquivo ao fim. Sem `cadaVez`, basta que a palavra apareça uma vez. */
export function palavrasSumidas(bytes: Uint8Array, paginas: string[], cadaVez: boolean): string[] {
  const { texto } = palavrasDoWord(new Pacote(bytes));
  return palavrasQueFaltam({ texto: cadaVez ? texto : new Map([...texto.keys()].map((p) => [p, 1])) }, paginas);
}
