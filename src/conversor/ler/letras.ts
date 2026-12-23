// As letras que o PDF traz escritas de um jeito e que no Word precisam de outro: marcadores de lista feitos com letras
// de símbolo, "fi" numa letra só, e o acento que o LaTeX desenha separado da vogal.
import type { LetraLida } from "./tipos.ts";

// Symbol e Wingdings põem os sinais em lugares que não são de letra nenhuma: sem isto, saem como caixinhas.
const SYMBOL: Record<number, string> = { 0xb7: "•", 0xa7: "♣", 0xa8: "♦", 0xae: "→", 0xac: "←", 0xb0: "°", 0xb1: "±", 0xb3: "≥", 0xa3: "≤", 0xb9: "≠", 0xbb: "≈", 0xb4: "×", 0xb8: "÷", 0xa5: "∞", 0xd6: "√", 0xe5: "∑", 0x2d: "−" };
const WINGDINGS: Record<number, string> = {
  0x6c: "●", 0x6d: "❍", 0x6e: "■", 0x6f: "□", 0x70: "❐", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥",
  0x9e: "•", 0x9f: "•", 0xa0: "▪", 0xa1: "○", 0xa7: "▪", 0xa8: "◻", 0xd8: "➢", 0xe0: "→", 0xe8: "➔", 0xf0: "⇨", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑", 0x9d: "◦", 0x4a: "☺", 0x28: "☎", 0x2a: "✉",
};

const DESCONHECIDA = /[\p{Co}\p{Cn}\uFFFD]/u;

/** O PDF desenha a letra, mas não diz qual é. */
export const semNome = (texto: string) => DESCONHECIDA.test(texto);

export function traduzir(unicode: string, letra: LetraLida): string {
  const codigo = unicode.codePointAt(0) ?? 0;
  const daTabela = codigo >= 0xf000 && codigo <= 0xf0ff ? codigo - 0xf000 : null;
  const nome = letra.nome.toLowerCase();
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
  return unicode.replace(/[\p{Cc}\u200b-\u200f\u2028-\u202e\u2060\ufeff]/gu, "");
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

export function letraDoPdf(f: { name?: string; bold?: boolean; black?: boolean; italic?: boolean; isMonospace?: boolean; isSerifFont?: boolean; fallbackName?: string } | null): LetraLida {
  const nome = (f?.name ?? "").replace(/^[A-Z]{6}\+/, "");
  return {
    nome,
    negrito: !!(f?.bold || f?.black) || /bold|black|heavy|semibold|demi(?!lune)|negrit|^cmb|^cmssb|(?:^|[-,_])bd/i.test(nome),
    italico: !!f?.italic || /ital|obliq|^cm(ti|sl|mi|bxti)|[-,_]it$/i.test(nome),
    serifa: !!f?.isSerifFont || f?.fallbackName === "serif",
    mono: !!f?.isMonospace || f?.fallbackName === "monospace" || /mono|courier|consol|typewriter|^cmtt/i.test(nome),
  };
}
