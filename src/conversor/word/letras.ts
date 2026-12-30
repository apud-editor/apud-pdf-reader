// AS LETRAS: qual o computador tem, a parecida quando falta, e a altura de linha que cada uma pede. O Word multiplica essa
// altura (1,22 na Calibri), e não o tamanho da letra; por isso cada uma entra na página com a altura dela dita por extenso.
import { filho, filhos, atr, atrDe, valor, type Pacote } from "./pacote.ts";

type Classe = "reta" | "serifa" | "fixa" | "mao" | "sinais";
/** O nome, a altura de uma linha simples e a largura média num texto em português, em relação ao tamanho da letra. */
const CONHECIDAS: [nome: string, altura: number, largura: number, classe: Classe][] = [
  ["Arial", 1.15, 0.4598, "reta"], ["Arial Black", 1.41, 0.57, "reta"], ["Arial Narrow", 1.15, 0.377, "reta"], ["Times New Roman", 1.15, 0.406, "serifa"], ["Courier New", 1.133, 0.6, "fixa"], ["Calibri", 1.221, 0.4146, "reta"], ["Calibri Light", 1.221, 0.413, "reta"],
  ["Cambria", 1.172, 0.4084, "serifa"], ["Candara", 1.221, 0.43, "reta"], ["Consolas", 1.171, 0.55, "fixa"], ["Constantia", 1.221, 0.445, "serifa"], ["Corbel", 1.221, 0.43, "reta"], ["Georgia", 1.136, 0.4454, "serifa"], ["Verdana", 1.215, 0.519, "reta"],
  ["Tahoma", 1.207, 0.461, "reta"], ["Trebuchet MS", 1.161, 0.461, "reta"], ["Segoe UI", 1.33, 0.473, "reta"], ["Aptos", 1.28, 0.446, "reta"], ["Aptos Display", 1.28, 0.43, "reta"], ["Garamond", 1.125, 0.379, "serifa"], ["EB Garamond", 1.305, 0.379, "serifa"],
  ["Book Antiqua", 1.245, 0.449, "serifa"], ["Palatino Linotype", 1.35, 0.449, "serifa"], ["Bookman Old Style", 1.172, 0.5016, "serifa"], ["Century Gothic", 1.226, 0.5092, "reta"], ["Century Schoolbook", 1.2, 0.4697, "serifa"], ["Century", 1.2, 0.4697, "serifa"],
  ["Franklin Gothic Book", 1.133, 0.45, "reta"], ["Franklin Gothic Medium", 1.133, 0.46, "reta"], ["Gill Sans MT", 1.158, 0.42, "reta"], ["Tw Cen MT", 1.09, 0.41, "reta"], ["Rockwell", 1.172, 0.47, "serifa"], ["Comic Sans MS", 1.394, 0.487, "mao"], ["Barlow", 1.2, 0.4364, "reta"],
  ["Bebas Neue", 1.2, 0.3406, "reta"], ["DM Sans", 1.302, 0.4733, "reta"], ["Inter", 1.21, 0.49, "reta"], ["Josefin Sans", 1, 0.4667, "reta"], ["Lato", 1.2, 0.444, "reta"], ["Libre Baskerville", 1.24, 0.515, "serifa"], ["Libre Franklin", 1.212, 0.4691, "reta"], ["Lora", 1.28, 0.4692, "serifa"],
  ["Merriweather", 1.257, 0.4798, "serifa"], ["Montserrat", 1.219, 0.5073, "reta"], ["Noto Sans", 1.362, 0.4816, "reta"], ["Noto Serif", 1.362, 0.4838, "serifa"], ["Nunito", 1.364, 0.4565, "reta"], ["Nunito Sans", 1.364, 0.4563, "reta"], ["Open Sans", 1.362, 0.4771, "reta"],
  ["Oswald", 1.482, 0.3655, "reta"], ["Playfair Display", 1.333, 0.4529, "serifa"], ["Poppins", 1.5, 0.5194, "reta"], ["PT Sans", 1.294, 0.4347, "reta"], ["PT Serif", 1.325, 0.4481, "serifa"], ["Quicksand", 1.25, 0.4794, "reta"], ["Raleway", 1.174, 0.4711, "reta"],
  ["Roboto", 1.172, 0.4561, "reta"], ["Roboto Slab", 1.319, 0.4734, "serifa"], ["Rubik", 1.185, 0.4724, "reta"], ["Source Sans Pro", 1.257, 0.4239, "reta"], ["Source Sans 3", 1.257, 0.4239, "reta"], ["Ubuntu", 1.149, 0.4577, "reta"], ["Work Sans", 1.173, 0.5056, "reta"],
];

/** Feitas com as mesmas larguras, ou outro nome da mesma: trocar não muda onde cada linha acaba. */
const IGUAIS: [RegExp, string[]][] = [
  [/^(arial|arialmt|helvetica|helveticaneue|liberationsans|arimo|nimbussans?l?)$/, ["Arial", "Liberation Sans", "Arimo", "Helvetica"]],
  [/^(times|timesroman|timesnewroman|timesnewromanps|timesnewromanpsmt|liberationserif|tinos|thorndale|nimbusroman(no9l)?)$/, ["Times New Roman", "Liberation Serif", "Tinos"]],
  [/^(courier|couriernew|couriernewpsmt|liberationmono|cousine|cumberland|nimbusmono(psl?)?)$/, ["Courier New", "Liberation Mono", "Cousine"]],
  [/^(calibri|carlito)$/, ["Calibri", "Carlito"]],
  [/^(cambria|caladea)$/, ["Cambria", "Caladea"]],
  [/^(georgia|gelasio)$/, ["Georgia", "Gelasio"]],
  [/^(bookantiqua|palatino|palatinolinotype|urwpalladiol|p052)$/, ["Palatino Linotype", "Book Antiqua", "P052"]],
  [/^(sourcesans(pro|3)?)$/, ["Source Sans 3", "Source Sans Pro"]],
  [/^(verdana|dejavusans|bitstreamverasans)$/, ["Verdana", "DejaVu Sans"]],
];
const PARECIDAS: Record<Classe, string[]> = {
  reta: ["Calibri", "Carlito", "Arial", "Liberation Sans"],
  serifa: ["Times New Roman", "Liberation Serif", "Cambria", "Caladea"],
  fixa: ["Courier New", "Liberation Mono", "Consolas"],
  mao: ["Comic Sans MS", "Segoe Print", "Calibri", "Carlito"],
  sinais: ["Segoe UI Symbol", "Arial", "DejaVu Sans"],
};
const AMOSTRA = "O regulamento da associação dos moradores vale para todas as pessoas que usam o salão, a quadra e a horta.";

const limpar = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const aspas = (s: string) => `"${s.replace(/["\\\n]/g, "")}"`;

interface Medida {
  /** Os nomes que o computador conhece, do mais certo ao menos. */
  nomes: string[];
  sobe: number;
  desce: number;
  ajuste: number;
  trocada: boolean;
  /** Só para a que veio dentro do arquivo. */
  dentro?: { peso: string; estilo: string; endereco: string }[];
}

export interface Embutida {
  nome: string;
  peso: string;
  estilo: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export class Letras {
  /** As que faltam no computador, com o nome da que entrou no lugar. */
  readonly trocadas = new Map<string, string>();
  readonly recursos: { endereco: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
  #medidas = new Map<string, Medida>();
  #feitas = new Map<string, string>();
  #doc: Document;
  #regras: CSSStyleSheet;
  #pincel: CanvasRenderingContext2D;
  #dicas = new Map<string, { classe?: Classe; outra?: string }>();
  #embutidas = new Map<string, Medida["dentro"]>();
  texto = "";

  constructor(doc: Document, pacote: Pacote) {
    this.#doc = doc;
    const folha = doc.createElement("style");
    doc.head.append(folha);
    this.#regras = folha.sheet!;
    this.#pincel = doc.createElement("canvas").getContext("2d")!;
    const tabela = pacote.ligada("fontTable");
    for (const f of filhos(tabela ? pacote.xml(tabela)?.documentElement : null, "w:font")) {
      const nome = atr(f, "name") ?? "";
      const familia = valor(filho(f, "w:family"));
      const fixa = valor(filho(f, "w:pitch")) === "fixed";
      const classe: Classe | undefined = fixa || familia === "modern" ? "fixa" : familia === "roman" ? "serifa" : familia === "swiss" ? "reta" : familia === "script" ? "mao" : undefined;
      this.#dicas.set(limpar(nome), { classe, outra: valor(filho(f, "w:altName"))?.split(/[;,]/)[0] });
      for (const [qual, peso, estilo] of [["embedRegular", "400", "normal"], ["embedBold", "700", "normal"], ["embedItalic", "400", "italic"], ["embedBoldItalic", "700", "italic"]] as const) {
        const e = filho(f, `w:${qual}`);
        const parte = e && pacote.relacoes(tabela!).get(atrDe(e, "r:id") ?? "");
        const bytes = parte && !parte.deFora ? pacote.bytes(parte.alvo) : null;
        if (!bytes) continue;
        const clara = desembaralhar(bytes, atr(e, "fontKey"));
        if (!clara) continue;
        const endereco = URL.createObjectURL(new Blob([clara], { type: "font/ttf" }));
        this.recursos.push({ endereco, bytes: clara });
        this.#embutidas.set(limpar(nome), [...(this.#embutidas.get(limpar(nome)) ?? []), { peso, estilo, endereco }]);
      }
    }
  }

  soltar() {
    for (const r of this.recursos) URL.revokeObjectURL(r.endereco);
  }

  #largura(fonte: string): number {
    this.#pincel.font = `200px ${fonte}`;
    return this.#pincel.measureText(AMOSTRA).width;
  }
  /** Com a letra que não existe, o navegador desenha a de reserva: a largura sai a mesma dela. */
  tem(nome: string): boolean {
    return ["monospace", "serif"].some((reserva) => Math.abs(this.#largura(`${aspas(nome)}, ${reserva}`) - this.#largura(reserva)) > 0.5);
  }
  #natural(familia: string): { sobe: number; desce: number; largura: number } {
    const e = this.#doc.createElement("div");
    e.style.cssText = `position:absolute;visibility:hidden;font:1000px ${familia};line-height:normal;white-space:nowrap`;
    e.textContent = "x";
    this.#doc.body.append(e);
    const altura = e.getBoundingClientRect().height / 1000;
    e.remove();
    this.#pincel.font = `1000px ${familia}`;
    const m = this.#pincel.measureText("x");
    const desce = m.fontBoundingBoxDescent / 1000;
    return { sobe: altura - desce, desce, largura: this.#largura(familia) / AMOSTRA.length / 200 };
  }

  #medir(nome: string): Medida {
    const chave = limpar(nome);
    let m = this.#medidas.get(chave);
    if (m) return m;
    const dentro = this.#embutidas.get(chave);
    const conhecida = CONHECIDAS.find(([n]) => limpar(n) === chave);
    const iguais = IGUAIS.find(([r]) => r.test(chave))?.[1] ?? [];
    const daqui = [nome, ...iguais].filter((n, i, todas) => todas.indexOf(n) === i && this.tem(n));
    if (dentro || daqui.length) {
      const familia = dentro ? `${aspas(this.#registrar(nome, dentro))}, ${daqui.map(aspas).join(", ") || "serif"}` : daqui.map(aspas).join(", ");
      const { sobe, desce } = this.#natural(familia);
      m = { nomes: [...new Set([...daqui, ...iguais])], sobe, desce, ajuste: 1, trocada: false, dentro };
    } else {
      const { classe = conhecida?.[3], outra } = this.#dicas.get(chave) ?? {};
      const qual = classe ?? (/mono|code|consol|courier|typewriter/i.test(nome) ? "fixa" : /serif(?!.*sans)|roman|garamond|times|book|baskerv|caslon|playfair|merriw|lora|bodoni|didot|century/i.test(nome) && !/sans|gothic/i.test(nome) ? "serifa" : /script|hand|brush|cursive/i.test(nome) ? "mao" : "reta");
      const nomes = [...(outra ? [outra] : []), ...PARECIDAS[conhecida?.[3] ?? qual]].filter((n) => this.tem(n));
      const familia = nomes.map(aspas).join(", ") || "serif";
      const { sobe, desce, largura } = this.#natural(familia);
      const ajuste = conhecida ? conhecida[2] / largura : 1;
      const cresce = conhecida ? conhecida[1] / ((sobe + desce) * ajuste) : 1;
      m = { nomes, sobe: sobe * ajuste * cresce, desce: desce * ajuste * cresce, ajuste, trocada: true };
      // As de sinais não contam: cada sinal delas vira o mesmo, de outra letra (`sinal`).
      if (nome && !deSinais(nome)) this.trocadas.set(nome, nomes[0] ?? "");
    }
    this.#medidas.set(chave, m);
    return m;
  }

  #registrar(nome: string, dentro: NonNullable<Medida["dentro"]>, propriedades = ""): string {
    const familia = `w${this.#feitas.size}-${limpar(nome)}`;
    this.#feitas.set(`${familia}|dentro`, familia);
    for (const d of dentro) this.#regra(`@font-face{font-family:"${familia}";font-weight:${d.peso};font-style:${d.estilo};src:url("${d.endereco}");${propriedades}}`);
    return familia;
  }
  /** Há letra nova, que ainda não se pode medir. */
  faltaCarregar = false;
  #regra(texto: string) {
    this.faltaCarregar = true;
    this.#regras.insertRule(texto, this.#regras.cssRules.length);
    this.texto += `${texto}\n`;
  }

  /** A altura de uma linha simples, em relação ao tamanho da letra. */
  altura(nome: string): number {
    const m = this.#medir(nome);
    return m.sobe + m.desce;
  }
  desce(nome: string): number {
    return this.#medir(nome).desce;
  }

  #espacos = new Map<string, number>();
  /** A largura de um espaço, em relação ao tamanho da letra. */
  espaco(nome: string): number {
    let e = this.#espacos.get(nome);
    if (e === undefined) {
      const m = this.#medir(nome);
      this.#pincel.font = `1000px ${m.nomes.map(aspas).join(",") || "serif"}`;
      this.#espacos.set(nome, (e = (this.#pincel.measureText(" ").width / 1000) * m.ajuste));
    }
    return e;
  }

  /** O `font-family` que faz a linha ter `sobe` acima e `desce` abaixo da linha de base. Sem eles, a altura natural. */
  familia(nome: string, medidas?: { sobe: number; desce: number }): string {
    const m = this.#medir(nome);
    const { sobe, desce } = medidas ?? m;
    const chave = `${limpar(nome)}|${sobe.toFixed(3)}|${desce.toFixed(3)}`;
    let feita = this.#feitas.get(chave);
    if (!feita) {
      const cento = (v: number) => `${(Math.max(0, v) * 100).toFixed(2)}%`;
      // O que se diz aqui é multiplicado pelo ajuste do tamanho.
      const como = `ascent-override:${cento(sobe / m.ajuste)};descent-override:${cento(desce / m.ajuste)};line-gap-override:0%;${m.ajuste === 1 ? "" : `size-adjust:${cento(m.ajuste)};`}`;
      let familia: string;
      if (m.dentro) familia = this.#registrar(nome, m.dentro, como);
      else {
        familia = `w${this.#feitas.size}-${limpar(nome)}`;
        for (const [peso, estilo, finais] of VARIANTES) {
          const src = m.nomes.flatMap((n) => finais.map((f) => `local(${aspas(n + f)})`)).join(",");
          if (src) this.#regra(`@font-face{font-family:"${familia}";font-weight:${peso};font-style:${estilo};src:${src};${como}}`);
        }
      }
      feita = [familia, ...m.nomes, m.dentro || !m.trocada ? "" : "sans-serif"].filter(Boolean).map((n) => (n === "sans-serif" ? n : aspas(n))).join(",");
      this.#feitas.set(chave, feita);
    }
    return feita;
  }

  /** Antes de medir a página, as letras têm de estar prontas. */
  async prontas(): Promise<void> {
    this.faltaCarregar = false;
    const faces = [...this.#doc.fonts];
    await Promise.all(faces.map((f) => (f.status === "unloaded" ? f.load().catch(() => undefined) : f.loaded.catch(() => undefined))));
  }
}

const VARIANTES: [string, string, string[]][] = [
  ["400", "normal", ["", " Regular", "-Regular", "-Roman"]],
  ["700", "normal", [" Bold", "-Bold", " Negrito"]],
  ["400", "italic", [" Italic", "-Italic", " Oblique", "-Oblique", " Itálico"]],
  ["700", "italic", [" Bold Italic", "-BoldItalic", " Bold Oblique", "-BoldOblique", " Negrito Itálico"]],
];

/** As letras de dentro vêm com os primeiros 32 bytes embaralhados pela chave escrita ao lado. */
function desembaralhar(bytes: Uint8Array, chave: string | null): Uint8Array<ArrayBuffer> | null {
  const saida = new Uint8Array(bytes);
  const hexa = chave?.replace(/[^0-9a-f]/gi, "") ?? "";
  if (hexa.length === 32) {
    const k = Array.from({ length: 16 }, (_, i) => parseInt(hexa.slice(30 - i * 2, 32 - i * 2), 16));
    for (let i = 0; i < 32 && i < saida.length; i++) saida[i]! ^= k[i % 16]!;
  }
  const comeco = String.fromCharCode(...saida.subarray(0, 4));
  return comeco === "\0\x01\0\0" || comeco === "OTTO" || comeco === "true" || comeco === "ttcf" ? saida : null;
}

const SYMBOL: Record<number, string> = {
  0x22: "∀", 0x24: "∃", 0x27: "∋", 0x2d: "−", 0x40: "≅", 0x41: "Α", 0x42: "Β", 0x43: "Χ", 0x44: "Δ", 0x45: "Ε", 0x46: "Φ", 0x47: "Γ", 0x48: "Η", 0x49: "Ι", 0x4a: "ϑ", 0x4b: "Κ", 0x4c: "Λ", 0x4d: "Μ", 0x4e: "Ν", 0x4f: "Ο", 0x50: "Π", 0x51: "Θ", 0x52: "Ρ", 0x53: "Σ", 0x54: "Τ", 0x55: "Υ",
  0x56: "ς", 0x57: "Ω", 0x58: "Ξ", 0x59: "Ψ", 0x5a: "Ζ", 0x5c: "∴", 0x5e: "⊥", 0x61: "α", 0x62: "β", 0x63: "χ", 0x64: "δ", 0x65: "ε", 0x66: "φ", 0x67: "γ", 0x68: "η", 0x69: "ι", 0x6a: "ϕ", 0x6b: "κ", 0x6c: "λ", 0x6d: "μ", 0x6e: "ν", 0x6f: "ο", 0x70: "π", 0x71: "θ", 0x72: "ρ", 0x73: "σ",
  0x74: "τ", 0x75: "υ", 0x76: "ϖ", 0x77: "ω", 0x78: "ξ", 0x79: "ψ", 0x7a: "ζ", 0x7e: "∼", 0xa2: "′", 0xa3: "≤", 0xa5: "∞", 0xa6: "ƒ", 0xa7: "♣", 0xa8: "♦", 0xa9: "♥", 0xaa: "♠", 0xab: "↔", 0xac: "←", 0xad: "↑", 0xae: "→", 0xaf: "↓", 0xb0: "°", 0xb1: "±", 0xb2: "″", 0xb3: "≥", 0xb4: "×",
  0xb5: "∝", 0xb6: "∂", 0xb7: "•", 0xb8: "÷", 0xb9: "≠", 0xba: "≡", 0xbb: "≈", 0xbc: "…", 0xc0: "ℵ", 0xc5: "⊕", 0xc6: "∅", 0xc7: "∩", 0xc8: "∪", 0xc9: "⊃", 0xca: "⊇", 0xcc: "⊂", 0xcd: "⊆", 0xce: "∈", 0xcf: "∉", 0xd0: "∠", 0xd1: "∇", 0xd2: "®", 0xd3: "©", 0xd4: "™", 0xd5: "∏", 0xd6: "√",
  0xd7: "⋅", 0xd8: "¬", 0xd9: "∧", 0xda: "∨", 0xdb: "⇔", 0xdc: "⇐", 0xdd: "⇑", 0xde: "⇒", 0xdf: "⇓", 0xe0: "◊", 0xe2: "®", 0xe3: "©", 0xe4: "™", 0xe5: "∑", 0xf2: "∫",
};
const WINGDINGS: Record<number, string> = {
  0x21: "✏", 0x22: "✂", 0x28: "☎", 0x29: "✆", 0x2a: "✉", 0x2b: "✉", 0x34: "⌛", 0x36: "⌛", 0x41: "✌", 0x43: "👍", 0x44: "👎", 0x45: "☜", 0x46: "☞", 0x47: "☝", 0x48: "☟", 0x4a: "☺", 0x4b: "😐", 0x4c: "☹", 0x4e: "☠", 0x52: "☼", 0x54: "❄", 0x58: "✠", 0x59: "✡", 0x5a: "☪", 0x5b: "☯",
  0x6c: "●", 0x6d: "❍", 0x6e: "■", 0x6f: "□", 0x70: "❐", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥", 0x78: "⌧", 0x7b: "❀", 0x7c: "✿", 0x7d: "❝", 0x7e: "❞", 0x80: "⓪", 0x81: "①", 0x82: "②", 0x83: "③", 0x84: "④", 0x85: "⑤", 0x86: "⑥", 0x87: "⑦", 0x88: "⑧",
  0x89: "⑨", 0x8a: "⑩", 0x8c: "❶", 0x8d: "❷", 0x8e: "❸", 0x8f: "❹", 0x90: "❺", 0x91: "❻", 0x92: "❼", 0x93: "❽", 0x94: "❾", 0x95: "❿", 0x9d: "◦", 0x9e: "·", 0x9f: "•", 0xa0: "▪", 0xa1: "○", 0xa4: "◉", 0xa5: "◎", 0xa7: "▪", 0xa8: "◻", 0xaa: "✦", 0xab: "★", 0xac: "✶", 0xad: "✴", 0xae: "✹",
  0xb1: "⌖", 0xd5: "⌫", 0xd6: "⌦", 0xd8: "➢", 0xdc: "➲", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe7: "⬅", 0xe8: "➔", 0xe9: "⬆", 0xea: "⬇", 0xef: "⇦", 0xf0: "⇨", 0xf1: "⇧", 0xf2: "⇩", 0xf3: "⬄", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑",
};
const WINGDINGS2: Record<number, string> = { 0x4f: "✗", 0x50: "✓", 0x51: "☒", 0x52: "☑", 0x53: "☒", 0x54: "☒", 0x97: "●", 0x98: "●", 0x99: "◉", 0x9a: "◎", 0xa0: "■", 0xa3: "□", 0xae: "◆" };
const WINGDINGS3: Record<number, string> = { 0x70: "▲", 0x71: "▼", 0x72: "△", 0x73: "▽", 0x74: "◀", 0x75: "▶", 0x76: "◁", 0x77: "▷", 0x7d: "▶", 0x80: "▲", 0x81: "▼" };

export const deSinais = (fonte: string | undefined) => !!fonte && /^(symbol|wingdings( [23])?|webdings)$/i.test(fonte.trim());
/** Nas letras de sinais, cada código é um desenho: vira o sinal de verdade, que se copia e se lê. `null` é o que não se conhece. */
export function sinal(codigo: number, fonte: string | undefined): string | null {
  const c = codigo >= 0xf000 && codigo <= 0xf0ff ? codigo - 0xf000 : codigo;
  const f = fonte?.trim().toLowerCase() ?? "";
  const tabela = f === "wingdings" ? WINGDINGS : f === "wingdings 2" ? WINGDINGS2 : f === "wingdings 3" ? WINGDINGS3 : f === "symbol" ? SYMBOL : null;
  if (tabela) return tabela[c] ?? (c === 0x20 ? " " : tabela === SYMBOL && c > 0x20 && c < 0x7f ? String.fromCharCode(c) : null);
  // Um código de sinal sem dizer de qual letra: quase sempre é de uma das duas.
  if (codigo >= 0xf000 && codigo <= 0xf0ff) return f === "webdings" ? null : (SYMBOL[c] ?? WINGDINGS[c] ?? null);
  return String.fromCodePoint(codigo);
}
