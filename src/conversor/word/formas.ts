// O CONTORNO DE CADA DESENHO DO WORD, pelo nome dele: retângulo, elipse, seta, balão… Numa caixa de `l` por `a`.
import { atr, filho, filhos, numero } from "./pacote.ts";

export interface Contorno {
  d: string;
  /** Uma linha não tem dentro que se pinte. */
  aberta?: boolean;
}

type Ajuste = (nome: string, padrao: number) => number;
const poligono = (...p: [number, number][]) => `M${p.map(([x, y]) => `${x} ${y}`).join("L")}Z`;
const cantos = (l: number, a: number, r: number) => `M${r} 0H${l - r}A${r} ${r} 0 0 1 ${l} ${r}V${a - r}A${r} ${r} 0 0 1 ${l - r} ${a}H${r}A${r} ${r} 0 0 1 0 ${a - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
const elipse = (l: number, a: number) => `M0 ${a / 2}A${l / 2} ${a / 2} 0 1 1 ${l} ${a / 2}A${l / 2} ${a / 2} 0 1 1 0 ${a / 2}Z`;
const estrela = (l: number, a: number, pontas: number, dentro: number) =>
  poligono(...Array.from({ length: pontas * 2 }, (_, i): [number, number] => {
    const [r, g] = [i % 2 ? dentro : 0.5, (Math.PI * i) / pontas - Math.PI / 2];
    return [l * (0.5 + r * Math.cos(g)), a * (0.5 + r * Math.sin(g))];
  }));

const FORMAS: Record<string, (l: number, a: number, v: Ajuste) => string | Contorno> = {
  rect: (l, a) => poligono([0, 0], [l, 0], [l, a], [0, a]),
  roundRect: (l, a, v) => cantos(l, a, Math.min(l, a) * Math.min(0.5, v("adj", 0.16667))),
  ellipse: elipse,
  line: (l, a) => ({ d: `M0 0L${l} ${a}`, aberta: true }),
  bentConnector3: (l, a, v) => ({ d: `M0 0H${l * v("adj1", 0.5)}V${a}H${l}`, aberta: true }),
  bentConnector2: (l, a) => ({ d: `M0 0H${l}V${a}`, aberta: true }),
  curvedConnector3: (l, a) => ({ d: `M0 0C${l / 2} 0 ${l / 2} ${a} ${l} ${a}`, aberta: true }),
  arc: (l, a) => ({ d: `M${l / 2} 0A${l / 2} ${a / 2} 0 0 1 ${l} ${a / 2}`, aberta: true }),
  triangle: (l, a, v) => poligono([l * v("adj", 0.5), 0], [l, a], [0, a]),
  rtTriangle: (l, a) => poligono([0, 0], [l, a], [0, a]),
  diamond: (l, a) => poligono([l / 2, 0], [l, a / 2], [l / 2, a], [0, a / 2]),
  parallelogram: (l, a, v) => ((x) => poligono([x, 0], [l, 0], [l - x, a], [0, a]))(Math.min(l, a) * v("adj", 0.25)),
  trapezoid: (l, a, v) => ((x) => poligono([x, 0], [l - x, 0], [l, a], [0, a]))(Math.min(l, a) * v("adj", 0.25)),
  hexagon: (l, a, v) => ((x) => poligono([x, 0], [l - x, 0], [l, a / 2], [l - x, a], [x, a], [0, a / 2]))(Math.min(l, a) * v("adj", 0.25)),
  octagon: (l, a, v) => ((x) => poligono([x, 0], [l - x, 0], [l, x], [l, a - x], [l - x, a], [x, a], [0, a - x], [0, x]))(Math.min(l, a) * v("adj", 0.29289)),
  pentagon: (l, a) => poligono([l / 2, 0], [l, a * 0.382], [l * 0.809, a], [l * 0.191, a], [0, a * 0.382]),
  homePlate: (l, a, v) => ((x) => poligono([0, 0], [l - x, 0], [l, a / 2], [l - x, a], [0, a]))(Math.min(l, a) * v("adj", 0.5)),
  chevron: (l, a, v) => ((x) => poligono([0, 0], [l - x, 0], [l, a / 2], [l - x, a], [0, a], [x, a / 2]))(Math.min(l, a) * v("adj", 0.5)),
  plus: (l, a, v) => ((x) => poligono([x, 0], [l - x, 0], [l - x, x], [l, x], [l, a - x], [l - x, a - x], [l - x, a], [x, a], [x, a - x], [0, a - x], [0, x], [x, x]))(Math.min(l, a) * v("adj", 0.25)),
  rightArrow: (l, a, v) => {
    const [y, x] = [(a * (1 - v("adj1", 0.5))) / 2, l - Math.min(l, a * v("adj2", 0.5))];
    return poligono([0, y], [x, y], [x, 0], [l, a / 2], [x, a], [x, a - y], [0, a - y]);
  },
  leftArrow: (l, a, v) => {
    const [y, x] = [(a * (1 - v("adj1", 0.5))) / 2, Math.min(l, a * v("adj2", 0.5))];
    return poligono([l, y], [x, y], [x, 0], [0, a / 2], [x, a], [x, a - y], [l, a - y]);
  },
  downArrow: (l, a, v) => {
    const [x, y] = [(l * (1 - v("adj1", 0.5))) / 2, a - Math.min(a, l * v("adj2", 0.5))];
    return poligono([x, 0], [l - x, 0], [l - x, y], [l, y], [l / 2, a], [0, y], [x, y]);
  },
  upArrow: (l, a, v) => {
    const [x, y] = [(l * (1 - v("adj1", 0.5))) / 2, Math.min(a, l * v("adj2", 0.5))];
    return poligono([x, a], [l - x, a], [l - x, y], [l, y], [l / 2, 0], [0, y], [x, y]);
  },
  leftRightArrow: (l, a, v) => {
    const [y, x] = [(a * (1 - v("adj1", 0.5))) / 2, Math.min(l / 2, a * v("adj2", 0.5))];
    return poligono([0, a / 2], [x, 0], [x, y], [l - x, y], [l - x, 0], [l, a / 2], [l - x, a], [l - x, a - y], [x, a - y], [x, a]);
  },
  star4: (l, a) => estrela(l, a, 4, 0.19),
  star5: (l, a) => estrela(l, a * 1.1, 5, 0.19),
  star6: (l, a) => estrela(l, a, 6, 0.29),
  star8: (l, a) => estrela(l, a, 8, 0.375),
  can: (l, a, v) => ((y) => `M0 ${y}A${l / 2} ${y} 0 0 1 ${l} ${y}V${a - y}A${l / 2} ${y} 0 0 1 0 ${a - y}ZM0 ${y}A${l / 2} ${y} 0 0 0 ${l} ${y}`)((Math.min(l, a) * v("adj", 0.25)) / 2),
  foldedCorner: (l, a, v) => ((x) => `M0 0H${l}V${a - x}L${l - x} ${a}H0ZM${l} ${a - x}H${l - x}V${a}`)(Math.min(l, a) * v("adj", 0.16667)),
  snip1Rect: (l, a, v) => ((x) => poligono([0, 0], [l - x, 0], [l, x], [l, a], [0, a]))(Math.min(l, a) * v("adj", 0.16667)),
  round2SameRect: (l, a, v) => ((r) => `M${r} 0H${l - r}A${r} ${r} 0 0 1 ${l} ${r}V${a}H0V${r}A${r} ${r} 0 0 1 ${r} 0Z`)(Math.min(l, a) * v("adj1", 0.16667)),
  bracketPair: (l, a, v) => ((r) => ({ d: `M${r} 0A${r} ${r} 0 0 0 0 ${r}V${a - r}A${r} ${r} 0 0 0 ${r} ${a}M${l - r} 0A${r} ${r} 0 0 1 ${l} ${r}V${a - r}A${r} ${r} 0 0 1 ${l - r} ${a}`, aberta: true }))(Math.min(l, a) * v("adj", 0.16667)),
  leftBracket: (l, a) => ({ d: `M${l} 0A${l} ${Math.min(l, a / 2)} 0 0 0 0 ${Math.min(l, a / 2)}V${a - Math.min(l, a / 2)}A${l} ${Math.min(l, a / 2)} 0 0 0 ${l} ${a}`, aberta: true }),
  rightBracket: (l, a) => ({ d: `M0 0A${l} ${Math.min(l, a / 2)} 0 0 1 ${l} ${Math.min(l, a / 2)}V${a - Math.min(l, a / 2)}A${l} ${Math.min(l, a / 2)} 0 0 1 0 ${a}`, aberta: true }),
  leftBrace: (l, a) => ((r) => ({ d: `M${l} 0Q${l / 2} 0 ${l / 2} ${r}V${a / 2 - r}Q${l / 2} ${a / 2} 0 ${a / 2}Q${l / 2} ${a / 2} ${l / 2} ${a / 2 + r}V${a - r}Q${l / 2} ${a} ${l} ${a}`, aberta: true }))(Math.min(l / 2, a / 4)),
  rightBrace: (l, a) => ((r) => ({ d: `M0 0Q${l / 2} 0 ${l / 2} ${r}V${a / 2 - r}Q${l / 2} ${a / 2} ${l} ${a / 2}Q${l / 2} ${a / 2} ${l / 2} ${a / 2 + r}V${a - r}Q${l / 2} ${a} 0 ${a}`, aberta: true }))(Math.min(l / 2, a / 4)),
  wedgeRectCallout: (l, a, v) => balao(l, a, v, 0),
  wedgeRoundRectCallout: (l, a, v) => balao(l, a, v, Math.min(l, a) * 0.16667),
  flowChartDocument: (l, a) => `M0 0H${l}V${a * 0.8}C${l / 2} ${a * 0.8} ${l / 2} ${a * 1.1} 0 ${a * 0.93}Z`,
  donut: (l, a, v) => ((x) => `${elipse(l, a)}M${x} ${a / 2}A${l / 2 - x} ${a / 2 - x} 0 1 0 ${l - x} ${a / 2}A${l / 2 - x} ${a / 2 - x} 0 1 0 ${x} ${a / 2}Z`)(Math.min(l, a) * v("adj", 0.25)),
  frame: (l, a, v) => ((x) => `M0 0H${l}V${a}H0ZM${x} ${x}V${a - x}H${l - x}V${x}Z`)(Math.min(l, a) * v("adj1", 0.125)),
  heart: (l, a) => `M${l / 2} ${a / 4}C${l * 0.7} ${-a / 3} ${l * 1.5} ${a / 4} ${l / 2} ${a}C${-l / 2} ${a / 4} ${l * 0.3} ${-a / 3} ${l / 2} ${a / 4}Z`,
};
const IGUAIS: Record<string, string> = {
  straightConnector1: "line", flowChartProcess: "rect", flowChartAlternateProcess: "roundRect", flowChartDecision: "diamond", flowChartConnector: "ellipse", flowChartInputOutput: "parallelogram", flowChartPreparation: "hexagon", flowChartExtract: "triangle", isosTriangle: "triangle", mathPlus: "plus", flowChartMagneticDisk: "can", cube: "rect", plaque: "roundRect", bevel: "rect", notchedRightArrow: "rightArrow", stripedRightArrow: "rightArrow", textNoShape: "rect", flowChartPredefinedProcess: "rect", flowChartInternalStorage: "rect", flowChartManualOperation: "trapezoid", flowChartOffpageConnector: "homePlate", snip2SameRect: "rect", snip2DiagRect: "rect", snipRoundRect: "rect", round1Rect: "roundRect", round2DiagRect: "roundRect",
};

function balao(l: number, a: number, v: Ajuste, r: number): string {
  const [x, y] = [l * (0.5 + v("adj1", -0.20833)), a * (0.5 + v("adj2", 0.625))];
  const caixa = r ? cantos(l, a, r) : poligono([0, 0], [l, 0], [l, a], [0, a]);
  // A ponta sai do lado mais perto dela.
  const [dx, dy] = [(x - l / 2) / l, (y - a / 2) / a];
  const pe = Math.abs(dy) >= Math.abs(dx) ? ((b: number, m: number) => [[m - l / 12, b], [m + l / 12, b]])(dy > 0 ? a : 0, dx < 0 ? l * 0.29 : l * 0.71) : ((b: number, m: number) => [[b, m - a / 12], [b, m + a / 12]])(dx > 0 ? l : 0, dy < 0 ? a * 0.29 : a * 0.71);
  return `${caixa}${poligono(pe[0] as [number, number], [x, y], pe[1] as [number, number])}`;
}

/** Quanto o texto se afasta da beirada de cada lado, para caber dentro do desenho: em parte da largura e da altura. */
export function miolo(qual: string): [cima: number, direita: number, baixo: number, esquerda: number] {
  const q = IGUAIS[qual] ?? qual;
  if (q === "ellipse" || q === "donut") return [0.1464, 0.1464, 0.1464, 0.1464];
  if (q === "diamond") return [0.25, 0.25, 0.25, 0.25];
  if (q === "triangle") return [0.5, 0.25, 0, 0.25];
  return [0, 0, 0, 0];
}

/** `null`: um desenho cujo contorno não se conhece. */
export function contorno(spPr: Element | null, l: number, a: number): Contorno | null {
  const pronta = filho(spPr, "a:prstGeom");
  if (pronta) {
    const qual = pronta.getAttribute("prst") ?? "rect";
    const ajustes = new Map(filhos(filho(pronta, "a:avLst"), "a:gd").map((g) => [g.getAttribute("name"), (numero(g.getAttribute("fmla")?.replace("val ", "")) ?? 0) / 100_000]));
    const feita = FORMAS[IGUAIS[qual] ?? (qual === "flowChartTerminator" ? "roundRect" : qual)]?.(l, a, (n, padrao) => (qual === "flowChartTerminator" ? 0.5 : (ajustes.get(n) ?? padrao)));
    return feita === undefined ? null : typeof feita === "string" ? { d: feita } : feita;
  }
  const propria = filho(spPr, "a:custGeom");
  if (!propria) return { d: poligono([0, 0], [l, 0], [l, a], [0, a]) };
  return aMao(propria, l, a);
}

/** Um desenho feito à mão: os pontos vêm escritos, ou por contas entre eles. */
function aMao(e: Element, l: number, a: number): Contorno | null {
  let d = "";
  let aberta = true;
  for (const caminho of filhos(filho(e, "a:pathLst"), "a:path")) {
    const [cl, ca] = [numero(caminho.getAttribute("w")) || 1, numero(caminho.getAttribute("h")) || 1];
    const contas = new Map<string, number>([["w", cl], ["h", ca], ["l", 0], ["t", 0], ["r", cl], ["b", ca], ["hc", cl / 2], ["vc", ca / 2], ["ss", Math.min(cl, ca)]]);
    const quanto = (t: string | null): number => (t === null ? 0 : (contas.get(t) ?? numero(t) ?? NaN));
    for (const g of [...filhos(filho(e, "a:avLst"), "a:gd"), ...filhos(filho(e, "a:gdLst"), "a:gd")]) {
      const [op, ...v] = (g.getAttribute("fmla") ?? "").split(/\s+/);
      const [x = 0, y = 0, z = 0] = v.map(quanto);
      const feito = { val: x, "*/": (x * y) / (z || 1), "+-": x + y - z, "+/": (x + y) / (z || 1), "?:": x > 0 ? y : z, abs: Math.abs(x), max: Math.max(x, y), min: Math.min(x, y), sqrt: Math.sqrt(x), pin: Math.max(x, Math.min(y, z)) }[op ?? ""];
      contas.set(g.getAttribute("name") ?? "", feito ?? NaN);
    }
    const ponto = (p: Element) => `${(quanto(p.getAttribute("x")) / cl) * l} ${(quanto(p.getAttribute("y")) / ca) * a}`;
    for (const c of caminho.children) {
      const pontos = filhos(c, "a:pt").map(ponto);
      if (c.localName === "moveTo") d += `M${pontos[0]}`;
      else if (c.localName === "lnTo") d += `L${pontos[0]}`;
      else if (c.localName === "cubicBezTo") d += `C${pontos.join(" ")}`;
      else if (c.localName === "quadBezTo") d += `Q${pontos.join(" ")}`;
      else if (c.localName === "close") {
        d += "Z";
        aberta = false;
      } else return null;
    }
  }
  return !d || d.includes("NaN") ? null : { d, aberta };
}

/** Os desenhos antigos têm um número no lugar do nome ("_x0000_t13" é a seta para a direita). */
const POR_NUMERO: Record<number, string> = {
  1: "rect", 2: "roundRect", 3: "ellipse", 4: "diamond", 5: "triangle", 6: "rtTriangle", 7: "parallelogram", 8: "trapezoid", 9: "hexagon", 10: "octagon", 11: "plus", 12: "star5", 13: "rightArrow", 15: "homePlate", 16: "cube", 19: "arc", 20: "line", 21: "plaque", 22: "can", 23: "donut", 32: "line", 33: "bentConnector2", 34: "bentConnector3", 38: "curvedConnector3", 55: "chevron", 56: "pentagon", 58: "star8", 61: "wedgeRectCallout", 62: "wedgeRoundRectCallout", 65: "foldedCorner", 66: "leftArrow", 67: "downArrow", 68: "upArrow", 69: "leftRightArrow", 74: "heart", 84: "bevel", 85: "leftBracket", 86: "rightBracket", 87: "leftBrace", 88: "rightBrace", 93: "stripedRightArrow", 94: "notchedRightArrow", 109: "rect", 110: "diamond", 111: "parallelogram", 112: "rect", 113: "rect", 114: "flowChartDocument", 116: "flowChartTerminator", 117: "hexagon", 120: "ellipse", 127: "triangle", 132: "can", 176: "roundRect", 177: "homePlate", 185: "bracketPair", 187: "star4", 202: "rect",
};
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";

/** Os que dizem por onde passam, e não o tamanho: o risco, a curva e a linha quebrada. Os pontos se contam do canto da caixa deles. */
export function pontasDe(v: Element, medir: (t: string) => number): { x: number; y: number; largura: number; altura: number; pontos: [number, number][] } | null {
  const escritos = { line: ["from", "to"], curve: ["from", "control1", "control2", "to"], polyline: ["points"] }[v.localName];
  if (!escritos) return null;
  const ns = escritos.flatMap((q) => (v.getAttribute(q) ?? "0,0").trim().split(/[\s,]+/).map(medir));
  const pontos = Array.from({ length: ns.length >> 1 }, (_, i): [number, number] => [ns[2 * i]!, ns[2 * i + 1]!]);
  const [xs, ys] = [pontos.map((p) => p[0]), pontos.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, largura: Math.max(...xs) - x, altura: Math.max(...ys) - y, pontos: pontos.map((p) => [p[0] - x, p[1] - y]) };
}

export function contornoAntigo(v: Element, l: number, a: number): Contorno | null {
  if (v.localName === "curve" || v.localName === "polyline") {
    const p = pontasDe(v, (t) => parseFloat(t) || 0)!;
    const [primeiro, ...outros] = p.pontos.map(([x, y]) => `${(x / (p.largura || 1)) * l} ${(y / (p.altura || 1)) * a}`);
    return outros.length ? { d: `M${primeiro}${v.localName === "curve" ? "C" : "L"}${outros.join(" ")}`, aberta: outros.at(-1) !== primeiro } : null;
  }
  if (v.localName === "arc") {
    // Zero é em cima, e os graus andam como os ponteiros do relógio.
    const grau = (q: string, padrao: number) => ((numero(v.getAttribute(q)) ?? padrao) * Math.PI) / 180;
    const [de, ate] = [grau("startangle", 0), grau("endangle", 90)];
    const curto = (n: number) => Math.round(n * 1000) / 1000;
    const ponto = (g: number) => `${curto((l / 2) * (1 + Math.sin(g)))} ${curto((a / 2) * (1 - Math.cos(g)))}`;
    const anda = (((ate - de) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
    const passos = [0.5, 1].map((x) => `A${l / 2} ${a / 2} 0 0 1 ${ponto(de + anda * x)}`);
    return l && a ? { d: `M${ponto(de)}${passos.join("")}`, aberta: true } : null;
  }
  const qual = v.localName === "shape" ? POR_NUMERO[Number(/_t(\d+)$/.exec(v.getAttribute("type") ?? "")?.[1])] : ({ oval: "ellipse", roundrect: "roundRect", line: "line", rect: "rect" } as Record<string, string>)[v.localName];
  if (qual) {
    const [pai, g] = [document.createElementNS(A, "a:spPr"), document.createElementNS(A, "a:prstGeom")];
    g.setAttribute("prst", qual);
    pai.append(g);
    return contorno(pai, l, a);
  }
  return riscado(v, l, a);
}

/** Um traçado escrito por extenso ("m0,0l100,50xe"), sem contas dentro. */
function riscado(v: Element, l: number, a: number): Contorno | null {
  const [cl = 1000, ca = 1000] = (v.getAttribute("coordsize") ?? "1000,1000").split(",").map(Number);
  const [ox = 0, oy = 0] = (v.getAttribute("coordorigin") ?? "0,0").split(",").map(Number);
  const escrito = v.getAttribute("path") ?? "";
  if (!escrito || /@/.test(escrito) || !cl || !ca) return null;
  let d = "";
  let aberta = true;
  let [x, y] = [0, 0];
  const ponto = (px: number, py: number) => `${((px - ox) / cl) * l} ${((py - oy) / ca) * a}`;
  for (const [, op, resto] of escrito.toLowerCase().matchAll(/([a-z]+)([^a-z]*)/g)) {
    // Entre duas vírgulas sem nada, o número é zero.
    const n = resto!.trim() ? resto!.trim().replace(/\s*,\s*/g, ",").split(/[ ,]/).map((t) => Number(t || 0)) : [];
    const anda = op === "r" || op === "v" || op === "t";
    const passo = op === "c" || op === "v" ? 3 : 1;
    if (op === "m" || op === "t" || op === "l" || op === "r" || op === "c" || op === "v") {
      if (n.length % 2) n.push(0);
      for (let i = 0; i + 2 * passo <= n.length; i += 2 * passo) {
        const ps = Array.from({ length: passo }, (_, k): [number, number] => [n[i + 2 * k]! + (anda ? x : 0), n[i + 2 * k + 1]! + (anda ? y : 0)]);
        [x, y] = ps.at(-1)!;
        d += `${op === "m" || op === "t" ? "M" : passo === 3 ? "C" : "L"}${ps.map((p) => ponto(...p)).join(" ")}`;
      }
    } else if (op === "x" || op === "xe") {
      d += "Z";
      aberta = false;
    } else if (op !== "e" && op !== "nf" && op !== "ns") return null;
  }
  return !d || d.includes("NaN") ? null : { d, aberta };
}

/** O estilo escrito de um desenho antigo (VML): "position:absolute;width:12pt". */
export const estiloEscrito = (e: Element) => new Map((atr(e, "style") ?? "").split(";").map((p) => p.split(":").map((s) => s.trim()) as [string, string]).filter(([n]) => n).map(([n, v]) => [n.toLowerCase(), v ?? ""]));
