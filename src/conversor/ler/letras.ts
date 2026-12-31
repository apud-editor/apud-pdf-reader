// As letras que o PDF traz escritas de um jeito e que no Word precisam de outro: marcadores de lista feitos com letras
// de símbolo, "fi" numa letra só, e o acento que o LaTeX desenha separado da vogal.
import type { LetraLida } from "./tipos.ts";

// Symbol e Wingdings põem os sinais em lugares que não são de letra nenhuma: sem isto, saem como caixinhas.
const SYMBOL: Record<number, string> = { 0xb7: "•", 0xa7: "♣", 0xa8: "♦", 0xae: "→", 0xac: "←", 0xb0: "°", 0xb1: "±", 0xb3: "≥", 0xa3: "≤", 0xb9: "≠", 0xbb: "≈", 0xb4: "×", 0xb8: "÷", 0xa5: "∞", 0xd6: "√", 0xe5: "∑", 0x2d: "−" };
const WINGDINGS: Record<number, string> = {
  0x6c: "●", 0x6d: "❍", 0x6e: "■", 0x6f: "□", 0x70: "❐", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥",
  0x9e: "•", 0x9f: "•", 0xa0: "▪", 0xa1: "○", 0xa7: "▪", 0xa8: "◻", 0xd8: "➢", 0xe0: "→", 0xe8: "➔", 0xf0: "⇨", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑", 0x9d: "◦", 0x4a: "☺", 0x28: "☎", 0x2a: "✉",
};

/** As letras de escrever contas: as do LaTeX, a do Word, a do LibreOffice e as de quem faz fórmula à parte. */
const DE_MATEMATICA = /math|^cm(?:mi|sy|ex|mib|bsy)\d*|^lm(?:mi|sy|ex)\d|^msam|^msbm|^eu(?:fm|fb|sm|rm|ex)|^rsfs|^wasy|^esint|^stmary|^r?(?:tx|px|ntx|npx)(?:mi|sy|ex)|^mt-?extra|^mt2|^standardsym|^symbol|^opensymbol|^katex_(?:size|ams)|^stix(?:size|var|integral|nonuni)/i;
export const deMatematica = (letra: LetraLida) => DE_MATEMATICA.test(letra.nome);

// No LaTeX, os sinais grandes moram numa letra à parte, e ficam pendurados: a linha de base deles é no alto do desenho.
const GRANDES = /^(?:cmex|lmmathextension|lmex|euex|esint\d|r?(?:tx|px|ntx|npx)ex)/i;
export const deSinaisGrandes = (letra: LetraLida) => GRANDES.test(letra.nome);
// A mais comum delas não diz ao PDF que sinal é cada um. A ordem é a do TeXbook.
const DO_CMEX = ["()[]⌊⌋⌈⌉{}⟨⟩|‖/\\", "()()[]⌊⌋⌈⌉{}⟨⟩/\\", "()[]⌊⌋⌈⌉{}⟨⟩/\\/\\", "()[][][]{}{}{}|‖", "()()⟨⟩⊔⊔∮∮⊙⊙⊕⊕⊗⊗", "∑∏∫⋃⋂⨄⋀⋁∑∏∫⋃⋂⨄⋀⋁", "∐∐ˆˆˆ˜˜˜[]⌊⌋⌈⌉{}", "√√√√√√√‖↑↓⏞⏞⏞⏞⇑⇓"].join("");
/** Um pedaço de sinal que não se lê sozinho: a ponta de um parêntese de quatro linhas. */
const PARTE_DE_SINAL = "\uf8ec";

// O LaTeX diz ao PDF que o "³" escrito direto do teclado é um "3". O número dele na fonte continua certo.
const DE_LATEX = /^(?:lm|sf|tc|ec|cm)[a-z]/i;
const PEQUENOS: Record<string, string> = { "1\u00b9": "¹", "2\u00b2": "²", "3\u00b3": "³" };

const DESCONHECIDA = /[\p{Co}\p{Cn}\uFFFD]/u;

/** O PDF desenha a letra, mas não diz qual é. */
export const semNome = (texto: string) => DESCONHECIDA.test(texto);

/** `naFonte`: o número da letra na fonte. Igual ao `unicode`, o PDF não disse que letra é. */
export function traduzir(unicode: string, letra: LetraLida, naFonte?: number): string {
  const codigo = unicode.codePointAt(0) ?? 0;
  const daTabela = codigo >= 0xf000 && codigo <= 0xf0ff ? codigo - 0xf000 : null;
  const nome = letra.nome.toLowerCase();
  if (codigo === naFonte && codigo < 0x80 && nome.startsWith("cmex")) return DO_CMEX[codigo]!;
  if (naFonte !== undefined && DE_LATEX.test(nome)) {
    const pequeno = PEQUENOS[unicode + String.fromCharCode(naFonte)];
    if (pequeno) return pequeno;
  }
  if (nome.includes("wingdings") && !/wingdings\s*[23]/.test(nome)) {
    const s = WINGDINGS[daTabela ?? codigo];
    if (s && codigo !== 0x2022) return s;
  }
  if (daTabela !== null) {
    const s = SYMBOL[daTabela] ?? WINGDINGS[daTabela];
    if (s) return s;
    if (daTabela >= 0x20 && daTabela < 0x7f && !/symbol|dings/.test(nome)) return String.fromCharCode(daTabela);
  }
  // Letras juntas (ﬁ, ﬂ) e formas de apresentação.
  if (codigo >= 0xfb00 && codigo <= 0xfb06) return unicode.normalize("NFKC");
  if (codigo === 0xa0 || (codigo >= 0x2000 && codigo <= 0x200a) || codigo === 0x202f || codigo === 0x3000) return " ";
  const visivel = unicode.replace(/[\p{Cc}\u200b-\u200f\u2028-\u202e\u2060\ufe00-\ufe0d\ufeff]/gu, "");
  // Numa fórmula, o sinal que o PDF desenha sem dizer qual é não pode sumir da imagem dela.
  return visivel || !unicode.trim() || !deMatematica(letra) ? visivel : PARTE_DE_SINAL;
}

const ACENTOS: Record<string, string> = { "´": "\u0301", "`": "\u0300", "^": "\u0302", ˆ: "\u0302", "~": "\u0303", "˜": "\u0303", "¨": "\u0308", "¸": "\u0327", ˇ: "\u030c", "˚": "\u030a", "¯": "\u0304", "˘": "\u0306", "\u0301": "\u0301", "\u0300": "\u0300", "\u0302": "\u0302", "\u0303": "\u0303", "\u0308": "\u0308", "\u0327": "\u0327" };

export const ehAcento = (c: string) => c in ACENTOS;

/** "´" + "a" vira "á". Nulo quando os dois não formam uma letra só. */
export function acentuar(acento: string, letra: string): string | null {
  const base = letra === "ı" ? "i" : letra === "ȷ" ? "j" : letra;
  if (!/^\p{L}$/u.test(base)) return null;
  const junta = (base + ACENTOS[acento]).normalize("NFC");
  return junta.length === 1 ? junta : null;
}

/** As que o leitor de PDF tem de ter: podem faltar no arquivo. A que veio nele quase sempre traz seis letras na frente ("ABCDEF+Arial"). */
const DE_TODOS = /^(?:arial|helvetica|times|courier|symbol|zapf)/i;

export function letraDoPdf(f: { name?: string; bold?: boolean; black?: boolean; italic?: boolean; isMonospace?: boolean; isSerifFont?: boolean; fallbackName?: string; missingFile?: boolean; isType3Font?: boolean } | null): LetraLida {
  const nome = (f?.name ?? "").replace(/^[A-Z]{6}\+/, "");
  return {
    nome,
    negrito: !!(f?.bold || f?.black) || /bold|black|heavy|semibold|demi(?!lune)|negrit|^cmb|^cmssb|(?:^|[-,_])bd/i.test(nome),
    italico: !!f?.italic || /ital|obliq|^cm(ti|sl|mi|bxti)|[-,_]it$/i.test(nome),
    serifa: !!f?.isSerifFont || f?.fallbackName === "serif",
    // Algumas das de contas se dizem de largura fixa, como as de máquina de escrever.
    mono: !DE_MATEMATICA.test(nome) && (!!f?.isMonospace || f?.fallbackName === "monospace" || /mono|courier|consol|typewriter|^cmtt/i.test(nome)),
    ...(f?.missingFile || (!f?.isType3Font && f?.name === nome && DE_TODOS.test(nome)) ? { deReserva: true } : {}),
  };
}
