// AS FÓRMULAS: do jeito do Word para o MathML, que o navegador desenha.
import { atrDe, filho, filhos, nome, valor } from "./pacote.ts";

const MATHML = "http://www.w3.org/1998/Math/MathML";

const PRIMEIRAS: Record<string, [maiuscula: number, minuscula: number, algarismo: number]> = {
  b: [0x1d400, 0x1d41a, 0x1d7ce], bi: [0x1d468, 0x1d482, 0x1d7ce], script: [0x1d49c, 0x1d4b6, 0], fraktur: [0x1d504, 0x1d51e, 0], "double-struck": [0x1d538, 0x1d552, 0x1d7d8], "sans-serif": [0x1d5a0, 0x1d5ba, 0x1d7e2], monospace: [0x1d670, 0x1d68a, 0x1d7f6],
};
// Estas já existiam antes das outras, noutro lugar da tabela.
const SOLTAS: Record<string, string> = { "double-struckC": "ℂ", "double-struckH": "ℍ", "double-struckN": "ℕ", "double-struckP": "ℙ", "double-struckQ": "ℚ", "double-struckR": "ℝ", "double-struckZ": "ℤ", scriptB: "ℬ", scriptE: "ℰ", scriptF: "ℱ", scriptH: "ℋ", scriptI: "ℐ", scriptL: "ℒ", scriptM: "ℳ", scriptR: "ℛ", scripte: "ℯ", scriptg: "ℊ", scripto: "ℴ", frakturC: "ℭ", frakturH: "ℌ", frakturI: "ℑ", frakturR: "ℜ", frakturZ: "ℨ" };
function vestir(c: string, jeito: string | null): string {
  const p = jeito && PRIMEIRAS[jeito];
  if (!p) return c;
  if (SOLTAS[jeito + c]) return SOLTAS[jeito + c]!;
  const n = c.charCodeAt(0);
  if (n >= 65 && n <= 90) return String.fromCodePoint(p[0] + n - 65);
  if (n >= 97 && n <= 122) return String.fromCodePoint(p[1] + n - 97);
  if (n >= 48 && n <= 57 && p[2]) return String.fromCodePoint(p[2] + n - 48);
  return c;
}

export class Formulas {
  #doc: Document;
  /** Um pedaço que não se sabe desenhar. */
  falhou = false;
  constructor(doc: Document) {
    this.#doc = doc;
  }

  #e(qual: string, dentro: (Node | string)[] = [], atributos: Record<string, string> = {}): Element {
    const e = this.#doc.createElementNS(MATHML, qual);
    for (const [a, v] of Object.entries(atributos)) e.setAttribute(a, v);
    e.append(...dentro);
    return e;
  }
  #linha(pai: Element | null): Element {
    const dentro = this.#dentro(pai);
    return dentro.length === 1 ? (dentro[0] as Element) : this.#e("mrow", dentro);
  }

  formula(oMath: Element, solta: boolean): Element {
    return this.#e("math", this.#dentro(oMath), solta ? { display: "block" } : {});
  }

  #dentro(pai: Element | null): Node[] {
    return filhos(pai).flatMap((e) => this.#peca(e));
  }

  #texto(r: Element): Node[] {
    const rPr = filho(r, "m:rPr");
    const texto = [...r.getElementsByTagNameNS("*", "t")].map((t) => t.textContent ?? "").join("");
    if (!texto) return [];
    if (filho(rPr, "m:nor")) return [this.#e("mtext", [texto.replaceAll(" ", "\u00a0")])];
    const reta = valor(filho(rPr, "m:sty")) === "p";
    const negrito = valor(filho(rPr, "m:sty"));
    const familia = valor(filho(rPr, "m:scr"));
    const jeito = familia && familia !== "roman" ? familia : negrito === "b" || negrito === "bi" ? negrito : null;
    const saida: Node[] = [];
    for (const [pedaco] of texto.matchAll(/\d+(?:[.,]\d+)*|\p{L}\p{M}*|\s+|[\s\S]/gu)) {
      if (/^\d/.test(pedaco)) saida.push(this.#e("mn", [[...pedaco].map((c) => vestir(c, jeito)).join("")]));
      else if (/^\p{L}/u.test(pedaco)) saida.push(this.#e("mi", [vestir(pedaco, jeito)], reta ? { mathvariant: "normal" } : {}));
      else if (/^\s/.test(pedaco)) saida.push(this.#e("mtext", ["\u00a0".repeat(pedaco.length)]));
      else saida.push(this.#e("mo", [pedaco === "-" ? "−" : pedaco === "*" ? "∗" : pedaco], /[|‖]/.test(pedaco) ? { stretchy: "false" } : {}));
    }
    // "sen", "cos", "lim" escritos retos são uma palavra só.
    if (reta && /^\p{L}{2,}$/u.test(texto)) return [this.#e("mi", [texto], { mathvariant: "normal" })];
    return saida;
  }

  #peca(e: Element): Node[] {
    const f = (qual: string) => this.#linha(filho(e, qual));
    const pr = (qual: string) => filho(filho(e, `${nome(e)}Pr`), qual);
    const quer = (qual: string) => {
      const p = pr(qual);
      return !!p && !/^(0|off|false)$/i.test(valor(p) ?? "1");
    };
    switch (nome(e)) {
      case "m:r":
        return this.#texto(e);
      case "m:f": {
        const tipo = valor(pr("m:type"));
        if (tipo === "lin") return [f("m:num"), this.#e("mo", ["/"]), f("m:den")];
        if (tipo === "skw") return [this.#e("msup", [this.#e("mrow"), f("m:num")]), this.#e("mo", ["⁄"]), this.#e("msub", [this.#e("mrow"), f("m:den")])];
        return [this.#e("mfrac", [f("m:num"), f("m:den")], tipo === "noBar" ? { linethickness: "0" } : {})];
      }
      case "m:rad": {
        const grau = filho(e, "m:deg");
        return [quer("m:degHide") || !filhos(grau).length ? this.#e("msqrt", [f("m:e")]) : this.#e("mroot", [f("m:e"), this.#linha(grau)])];
      }
      case "m:sSup":
        return [this.#e("msup", [f("m:e"), f("m:sup")])];
      case "m:sSub":
        return [this.#e("msub", [f("m:e"), f("m:sub")])];
      case "m:sSubSup":
        return [this.#e("msubsup", [f("m:e"), f("m:sub"), f("m:sup")])];
      case "m:sPre":
        return [this.#e("mmultiscripts", [f("m:e"), this.#e("mprescripts"), f("m:sub"), f("m:sup")])];
      case "m:nary": {
        const sinal = valor(pr("m:chr")) ?? "∫";
        const embaixo = valor(pr("m:limLoc")) === "undOvr" || (!pr("m:limLoc") && sinal !== "∫");
        const [semBaixo, semCima] = [quer("m:subHide"), quer("m:supHide")];
        const grande = this.#e("mo", [sinal], { largeop: "true", ...(embaixo && { movablelimits: "false" }) });
        const [baixo, topo] = [f("m:sub"), f("m:sup")];
        // O sinal da integral é inclinado: sem este respiro, o de cima encosta nele.
        const cima = embaixo || semCima ? topo : this.#e("mrow", [this.#e("mspace", [], { width: "0.4em" }), topo]);
        const com = semBaixo && semCima ? grande : semCima ? this.#e(embaixo ? "munder" : "msub", [grande, baixo]) : semBaixo ? this.#e(embaixo ? "mover" : "msup", [grande, cima]) : this.#e(embaixo ? "munderover" : "msubsup", [grande, baixo, cima]);
        return [this.#e("mrow", [com, f("m:e")])];
      }
      case "m:d": {
        const [abre, meio, fecha] = [pr("m:begChr"), pr("m:sepChr"), pr("m:endChr")].map((p, i) => (p ? (valor(p) ?? "") : ["(", "|", ")"][i]!));
        const como = { stretchy: String(!filho(filho(e, "m:dPr"), "m:grow") || quer("m:grow")) };
        const partes = filhos(e, "m:e").flatMap((x, i) => [...(i ? [this.#e("mo", [meio!], { ...como, separator: "true" })] : []), this.#linha(x)]);
        return [this.#e("mrow", [...(abre ? [this.#e("mo", [abre], { ...como, form: "prefix" })] : []), ...partes, ...(fecha ? [this.#e("mo", [fecha], { ...como, form: "postfix" })] : [])])];
      }
      case "m:func":
        return [f("m:fName"), this.#e("mo", ["\u2061"]), f("m:e")];
      case "m:limLow":
        return [this.#e("munder", [f("m:e"), f("m:lim")])];
      case "m:limUpp":
        return [this.#e("mover", [f("m:e"), f("m:lim")])];
      case "m:acc":
        return [this.#e("mover", [f("m:e"), this.#e("mo", [valor(pr("m:chr")) ?? "\u0302"], { stretchy: "false" })], { accent: "true" })];
      case "m:bar":
        return [valor(pr("m:pos")) === "top" ? this.#e("mover", [f("m:e"), this.#e("mo", ["\u00af"], { stretchy: "true" })]) : this.#e("munder", [f("m:e"), this.#e("mo", ["_"], { stretchy: "true" })])];
      case "m:groupChr": {
        const emCima = valor(pr("m:pos")) === "top";
        return [this.#e(emCima ? "mover" : "munder", [f("m:e"), this.#e("mo", [valor(pr("m:chr")) ?? (emCima ? "⏞" : "⏟")], { stretchy: "true" })])];
      }
      case "m:m":
        return [this.#e("mtable", filhos(e, "m:mr").map((l) => this.#e("mtr", filhos(l, "m:e").map((c) => this.#e("mtd", this.#dentro(c))))))];
      case "m:eqArr":
        return [this.#e("mtable", filhos(e, "m:e").map((l) => this.#e("mtr", [this.#e("mtd", this.#dentro(l), { style: "text-align:left" })])))];
      case "m:borderBox":
        return [this.#e("mrow", this.#dentro(filho(e, "m:e")), { style: "border:1px solid" })];
      case "m:box":
        return this.#dentro(filho(e, "m:e"));
      case "m:phant":
        return [this.#e("mphantom", this.#dentro(filho(e, "m:e")))];
      case "m:oMath":
      case "w:ins":
      case "w:hyperlink":
        return this.#dentro(e);
      default:
        // As propriedades de cada peça, o que foi apagado e as marcas não se desenham.
        if (!/^(m:\w+Pr|w:(del|rPr|bookmarkStart|bookmarkEnd|proofErr|commentRange\w+)|m:ctrlPr)$/.test(nome(e))) this.falhou = true;
        return [];
    }
  }
}

/** Uma fórmula antiga, ou de outro programa, vem guardada como objeto: só há a figura dela. */
export const deFormula = (objeto: Element) => /equation|mathtype/i.test(objeto.getAttribute("ProgID") ?? atrDe(objeto, "o:ProgID") ?? "");
