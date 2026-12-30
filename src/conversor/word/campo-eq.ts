// AS FÓRMULAS ESCRITAS NUM CAMPO ("EQ \f(1;2)"), de antes do editor de equações: o Word as desenha na hora, e o arquivo não
// guarda o desenho. O que não se sabe fazer aqui marca `falhou`, e a tela avisa.
import type { Formulas } from "./formulas.ts";

/** Cada letra do que está escrito, com o jeito dela. */
export interface Escrita {
  texto: string;
  letra: Element | null;
}
interface Pronto {
  nos: Node[];
  /** Só texto, sem sinal nenhum: pode ficar por cima de outro. */
  texto: HTMLElement[] | null;
}
interface Casa {
  formulas: Formulas;
  /** O que separa as partes no computador de quem escreveu. */
  separa: string | null;
  escrever: (texto: string, letra: Element | null) => HTMLElement;
}

const NOVO = (doc: Document, estilo: string, ...dentro: Node[]) => {
  const e = doc.createElement("span");
  e.style.cssText = estilo;
  e.append(...dentro);
  return e;
};
const pt = (n: number) => `${n * 10}px`;

export function campoEq(pedacos: Escrita[], { formulas: f, separa, escrever }: Casa): Node[] {
  const letras = pedacos.flatMap(({ texto, letra }) => [...texto].map((c) => ({ c, letra })));
  const inteiro = letras.map((l) => l.c);
  const doc = f.doc;
  let i = 0;
  const palavra = (r: RegExp) => {
    const achou = r.exec(inteiro.slice(i, i + 40).join(""))?.[0] ?? "";
    i += achou.length;
    return achou;
  };

  /** Lê até o fim, ou até o parêntese que fecha. */
  const sequencia = (para: (c: string, fundo: number) => boolean): Pronto => {
    const nos: Node[] = [];
    let texto: HTMLElement[] | null = [];
    let corrido = "";
    let letra: Element | null = null;
    const soltar = () => {
      if (corrido) {
        const e = escrever(corrido.replace(/^ +| +$/g, (s) => "\u00a0".repeat(s.length)), letra);
        nos.push(f.e("mtext", [e]));
        texto?.push(e.cloneNode(true) as HTMLElement);
      }
      corrido = "";
    };
    for (let fundo = 0; i < letras.length && !para(inteiro[i]!, fundo); ) {
      let c = inteiro[i]!;
      if (c === "\\" && /[a-z]/i.test(inteiro[i + 1] ?? "")) {
        i++;
        soltar();
        nos.push(...comando(palavra(/^[a-z]+/i).toLowerCase()));
        texto = null;
        continue;
      }
      if (c === "\\" && i + 1 < letras.length) c = inteiro[++i]!;
      else if (c === "(") fundo++;
      else if (c === ")") fundo--;
      if (letras[i]!.letra !== letra) soltar();
      letra = letras[i]!.letra;
      corrido += c;
      i++;
    }
    soltar();
    return { nos, texto };
  };

  const partes = (varias: boolean): Pronto[] => {
    if (inteiro[i] !== "(") {
      f.falhou = true;
      return [];
    }
    // Aqui se separa com ponto e vírgula, porque a vírgula é dos números; em outros países, com vírgula.
    const ha = new Set<string>();
    for (let j = i + 1, fundo = 0; j < inteiro.length && !(inteiro[j] === ")" && !fundo); j++) {
      if (inteiro[j] === "\\") j++;
      else if (inteiro[j] === "(") fundo++;
      else if (inteiro[j] === ")") fundo--;
      else if (!fundo && /[;,]/.test(inteiro[j]!)) ha.add(inteiro[j]!);
    }
    const qual = separa && ha.has(separa) ? separa : ha.has(";") ? ";" : separa !== ";" || varias ? "," : ";";
    const todas: Pronto[] = [];
    do {
      i++;
      todas.push(sequencia((c, fundo) => !fundo && (c === qual || c === ")")));
    } while (inteiro[i] === qual);
    i++;
    return todas;
  };

  const comando = (qual: string): Node[] => {
    const opcoes = new Map<string, string>();
    for (palavra(/^ +/); inteiro[i] === "\\"; palavra(/^ +/)) {
      i++;
      const o = palavra(/^[a-z]+/i).toLowerCase();
      if (!o) {
        f.falhou = true;
        break;
      }
      if (/^([lrb]c|[fv]c)$/.test(o) && qual !== "a") {
        palavra(/^ *\\/);
        opcoes.set(o, inteiro[i++] ?? "");
      } else opcoes.set(o, palavra(/^ *-?\d+/).trim());
    }
    const n = (o: string, padrao: number) => (opcoes.get(o) ? Number(opcoes.get(o)) : padrao);
    const ps = partes(qual !== "r" && qual !== "b" && qual !== "x" && qual !== "d");
    const linha = (p: Pronto | undefined) => f.e("mrow", p?.nos ?? []);
    const texto = (p: Pronto) => p.texto ?? ((f.falhou = true), []);
    const lado = opcoes.has("ar") ? "right" : opcoes.has("ac") ? "center" : "left";
    switch (qual) {
      case "f":
        return [f.e("mfrac", [linha(ps[0]), linha(ps[1])])];
      case "r":
        return [ps.length > 1 && ps[0]!.nos.length ? f.e("mroot", [linha(ps[1]), f.e("mstyle", [linha(ps[0])])]) : f.e("msqrt", [linha(ps.at(-1))])];
      case "b": {
        const abre = opcoes.get("bc") ?? opcoes.get("lc") ?? (opcoes.has("rc") ? "" : "(");
        const fecha = opcoes.has("bc") ? ({ "(": ")", "[": "]", "{": "}", "<": ">" }[abre] ?? abre) : (opcoes.get("rc") ?? (opcoes.has("lc") ? "" : ")"));
        const sinal = (s: string, form: string) => (s ? [f.e("mo", [s], { stretchy: "true", form })] : []);
        return [f.e("mrow", [...sinal(abre, "prefix"), linha(ps[0]), ...sinal(fecha, "postfix")])];
      }
      case "s": {
        const sobe = opcoes.has("do") ? -n("do", 2) : opcoes.has("up") ? n("up", 2) : 0;
        const dentro = ps.length === 1 ? linha(ps[0]) : tabela(ps, 1, "left");
        // Subir não aumenta a linha: o espaço de cima, ou de baixo, se abre à parte.
        const alto = ps.length === 1 && ps[0]!.texto ? 0.95 : 1.9;
        return sobe ? [f.e("mspace", [], { [sobe > 0 ? "height" : "depth"]: `calc(${sobe > 0 ? alto : alto - 0.7}em + ${pt(Math.abs(sobe))})` }), f.e("mpadded", [dentro], { voffset: pt(sobe) })] : [dentro];
      }
      case "a":
        return [tabela(ps, Math.max(1, n("co", 1)), lado, n("hs", 6), n("vs", 0))];
      case "i": {
        const sinal = f.e("mo", [opcoes.get("fc") || opcoes.get("vc") || (opcoes.has("su") ? "∑" : opcoes.has("pr") ? "∏" : "∫")], { largeop: "true", movablelimits: "false" });
        return [f.e("mrow", [f.e(opcoes.has("in") ? "msubsup" : "munderover", [sinal, linha(ps[0]), linha(ps[1])]), linha(ps[2])])];
      }
      case "l":
        return ps.flatMap((p, q) => [...(q ? [f.e("mtext", [escrever(separa ?? ";", null)])] : []), ...p.nos]);
      case "o":
        return [f.e("mtext", [NOVO(doc, `display:inline-grid;align-items:baseline;justify-items:${opcoes.has("al") ? "start" : opcoes.has("ar") ? "end" : "center"}`, ...ps.map((p) => NOVO(doc, "grid-area:1/1", ...texto(p))))])];
      case "x": {
        const lados = { to: "top", bo: "bottom", le: "left", ri: "right" };
        const quais = Object.entries(lados).filter(([o]) => opcoes.has(o));
        return [f.e("mrow", [linha(ps[0])], { style: `padding:10px 20px;${(quais.length ? quais : Object.entries(lados)).map(([, l]) => `border-${l}:5px solid`).join(";")}` })];
      }
      case "d":
        if (opcoes.has("ba")) f.falhou = true;
        return [f.e("mspace", [], { width: pt(n("fo", 0)), ...(opcoes.has("li") && { style: "border-bottom:5px solid" }) })];
      default:
        f.falhou = true;
        return ps.flatMap((p) => p.nos);
    }
  };
  const tabela = (ps: Pronto[], colunas: number, lado: string, entre = 0, linhas = 0) =>
    f.e("mtable", Array.from({ length: Math.ceil(ps.length / colunas) }, (_, l) =>
      f.e("mtr", ps.slice(l * colunas, (l + 1) * colunas).map((p, c) => f.e("mtd", p.nos, { style: `text-align:${lado};padding:${pt(l ? linhas : 0)} 0 0 ${pt(c ? entre : 0)}` })))));

  const tudo = sequencia(() => false);
  return tudo.nos;
}
