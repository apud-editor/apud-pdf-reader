// AS CORES DO WORD: escritas por extenso, pelo nome ou pelo tema do documento, mais claras ou mais escuras.
import { atr, filho, filhos, nome, numero, valor, type Pacote } from "./pacote.ts";

/** As quinze do marca-texto. */
const REALCES: Record<string, string> = { yellow: "#ffff00", green: "#00ff00", cyan: "#00ffff", magenta: "#ff00ff", blue: "#0000ff", red: "#ff0000", darkBlue: "#000080", darkCyan: "#008080", darkGreen: "#008000", darkMagenta: "#800080", darkRed: "#800000", darkYellow: "#808000", darkGray: "#808080", lightGray: "#c0c0c0", black: "#000000", white: "#ffffff" };
export const realce = (qual: string | null): string | undefined => (qual ? REALCES[qual] : undefined);

/** Os nomes de cor de um desenho que não dizem o número. */
const PRONTAS: Record<string, string> = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", gray: "#808080", silver: "#c0c0c0", navy: "#000080", teal: "#008080", maroon: "#800000", purple: "#800080", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", fuchsia: "#ff00ff", orange: "#ffa500", dkGray: "#a9a9a9", ltGray: "#d3d3d3" };

type Trio = [number, number, number];
const trio = (cor: string): Trio => [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16) / 255) as Trio;
const escrever = (t: readonly number[]) => `#${t.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;

function emHsl([r, g, b]: Trio): Trio {
  const [maior, menor] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (maior + menor) / 2;
  const d = maior - menor;
  if (!d) return [0, 0, l];
  const h = maior === r ? (g - b) / d + (g < b ? 6 : 0) : maior === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function deHsl([h, s, l]: Trio): Trio {
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  }) as Trio;
}
export function claridade(cor: string, muda: (l: number) => number): string {
  const [h, s, l] = emHsl(trio(cor));
  return escrever(deHsl([h, s, Math.min(1, Math.max(0, muda(l)))]));
}
/** `quanto` de `frente` por cima de `fundo`. */
export const misturar = (frente: string, fundo: string, quanto: number) => {
  const [f, g] = [trio(frente), trio(fundo)];
  return escrever(f.map((v, i) => v * quanto + g[i]! * (1 - quanto)));
};
/** Num fundo escuro, o texto de cor automática fica branco. */
export const escura = (cor: string) => {
  const [r, g, b] = trio(cor);
  return 0.299 * r + 0.587 * g + 0.114 * b < 0.24;
};

export const seis = (texto: string | null | undefined): string | undefined => (texto && /^[0-9a-f]{6}$/i.test(texto) ? `#${texto.toLowerCase()}` : undefined);
/** A de um desenho antigo: "#c00", "red", "#4472c4 [3204]". */
export function solta(texto: string | null): string | undefined {
  const t = texto?.trim().split(/\s+/)[0] ?? "";
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(t)) return `#${[...t.slice(1)].map((c) => c + c).join("")}`.toLowerCase();
  return PRONTAS[t];
}

const DO_TEMA: Record<string, string> = { background1: "lt1", bg1: "lt1", text1: "dk1", tx1: "dk1", background2: "lt2", bg2: "lt2", text2: "dk2", tx2: "dk2", dark1: "dk1", light1: "lt1", dark2: "dk2", light2: "lt2", hyperlink: "hlink", followedHyperlink: "folHlink" };
const DE_FABRICA: Record<string, string> = { dk1: "#000000", lt1: "#ffffff", dk2: "#44546a", lt2: "#e7e6e6", accent1: "#4472c4", accent2: "#ed7d31", accent3: "#a5a5a5", accent4: "#ffc000", accent5: "#5b9bd5", accent6: "#70ad47", hlink: "#0563c1", folHlink: "#954f72" };

export class Tema {
  #cores = new Map<string, string>();
  readonly letras: { titulo?: string; texto?: string };

  constructor(pacote: Pacote) {
    const parte = pacote.ligada("theme");
    const elementos = parte ? filho(pacote.xml(parte)?.documentElement, "a:themeElements") : null;
    for (const e of filhos(filho(elementos, "a:clrScheme"))) {
      const [cor] = [...e.children];
      const c = cor ? seis(atr(cor, nome(cor) === "a:sysClr" ? "lastClr" : "val")) : undefined;
      if (c) this.#cores.set(e.localName, c);
    }
    const letras = filho(elementos, "a:fontScheme");
    const latina = (qual: string) => filho(filho(letras, qual), "a:latin")?.getAttribute("typeface") || undefined;
    this.letras = { titulo: latina("a:majorFont"), texto: latina("a:minorFont") };
  }

  cor(qual: string): string {
    const q = DO_TEMA[qual] ?? qual;
    return this.#cores.get(q) ?? DE_FABRICA[q] ?? "#000000";
  }

  /** De um `w:color`, um `w:shd` ou uma borda. "auto": quem desenha escolhe entre preto e branco. */
  doTexto(e: Element | null, [qual, doTema, clara, escuraDe]: readonly [string, string, string, string] = ["val", "themeColor", "themeTint", "themeShade"]): string | "auto" | undefined {
    if (!e) return undefined;
    const t = atr(e, doTema);
    if (t && t !== "none") {
      const cor = this.cor(t);
      const [mais, menos] = [atr(e, clara), atr(e, escuraDe)].map((x) => (x ? parseInt(x, 16) / 255 : null));
      if (mais !== null) return claridade(cor, (l) => l * mais! + 1 - mais!);
      if (menos !== null) return claridade(cor, (l) => l * menos!);
      return cor;
    }
    const v = atr(e, qual);
    return v === null ? undefined : v === "auto" ? "auto" : seis(v);
  }

  /** O fundo de um parágrafo, uma casa ou uma palavra: um pontilhado vira a mistura das duas cores. */
  fundo(e: Element | null): string | null | undefined {
    if (!e) return undefined;
    const tipo = valor(e) ?? "clear";
    const atras = this.doTexto(e, ["fill", "themeFill", "themeFillTint", "themeFillShade"]);
    if (tipo === "nil") return null;
    const base = atras && atras !== "auto" ? atras : null;
    const quanto = tipo === "solid" ? 1 : /^pct/.test(tipo) ? (numero(tipo.slice(3)) ?? 0) / 100 : /Stripe|Cross/i.test(tipo) ? (/^thin/.test(tipo) ? 0.25 : 0.5) : 0;
    if (!quanto) return base;
    const frente = this.doTexto(e, ["color", "themeColor", "themeTint", "themeShade"]);
    return misturar(frente && frente !== "auto" ? frente : "#000000", base ?? "#ffffff", quanto);
  }

  /** A de um desenho, com quanto ela deixa ver o que está atrás. `propria`: a que o estilo do desenho empresta ("phClr"). */
  doDesenho(pai: Element | null, propria?: string): { cor: string; opaca: number } | undefined {
    const e = pai && [...pai.children].find((f) => /Clr$/.test(f.localName));
    if (!e) return undefined;
    const v = e.getAttribute("val") ?? "";
    let cor: string | undefined;
    if (e.localName === "srgbClr") cor = seis(v);
    else if (e.localName === "schemeClr") cor = v === "phClr" ? (propria ?? "#000000") : this.cor(v);
    else if (e.localName === "sysClr") cor = seis(e.getAttribute("lastClr"));
    else if (e.localName === "prstClr") cor = PRONTAS[v] ?? "#000000";
    else if (e.localName === "scrgbClr") cor = escrever(["r", "g", "b"].map((q) => ((numero(e.getAttribute(q)) ?? 0) / 100_000) ** (1 / 2.2)));
    if (!cor) return undefined;
    let opaca = 1;
    for (const m of e.children) {
      const q = (numero(m.getAttribute("val")) ?? 0) / 100_000;
      if (m.localName === "lumMod") cor = claridade(cor, (l) => l * q);
      else if (m.localName === "lumOff") cor = claridade(cor, (l) => l + q);
      else if (m.localName === "shade") cor = misturar(cor, "#000000", q);
      else if (m.localName === "tint") cor = misturar(cor, "#ffffff", q);
      else if (m.localName === "alpha") opaca = q;
    }
    return { cor, opaca };
  }
}
