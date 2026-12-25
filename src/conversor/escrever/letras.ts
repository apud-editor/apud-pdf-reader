// Que letra usar no Word para cada letra do PDF. O Word troca sozinho, e sem avisar, a que o computador não tem; por isso
// só vão as que todo Windows ou Word traz, e a troca vira um "Vale conferir".
import { deMatematica } from "../ler/letras.ts";
import type { LetraLida } from "../ler/tipos.ts";

/** Nome no Word e a altura de uma linha simples, em relação ao tamanho da letra. */
const CONHECIDAS: [string, number][] = [
  ["Arial", 1.15], ["Arial Black", 1.41], ["Arial Narrow", 1.15], ["Times New Roman", 1.15], ["Courier New", 1.133], ["Calibri", 1.22], ["Calibri Light", 1.22], ["Cambria", 1.172],
  ["Candara", 1.22], ["Consolas", 1.17], ["Constantia", 1.22], ["Corbel", 1.22], ["Georgia", 1.136], ["Verdana", 1.215], ["Tahoma", 1.207], ["Trebuchet MS", 1.161], ["Segoe UI", 1.33],
  ["Segoe UI Light", 1.33], ["Segoe UI Semibold", 1.33], ["Comic Sans MS", 1.394], ["Impact", 1.22], ["Garamond", 1.125], ["Book Antiqua", 1.245], ["Bookman Old Style", 1.172], ["Century Gothic", 1.226],
  ["Century Schoolbook", 1.2], ["Century", 1.2], ["Franklin Gothic Medium", 1.133], ["Franklin Gothic Book", 1.133], ["Gill Sans MT", 1.158], ["Palatino Linotype", 1.35], ["Rockwell", 1.172], ["Tw Cen MT", 1.09],
  ["Lucida Console", 1], ["Lucida Sans Unicode", 1.54], ["Microsoft Sans Serif", 1.132], ["Perpetua", 1.147], ["Aptos", 1.28], ["Aptos Display", 1.28], ["Bodoni MT", 1.2], ["Ebrima", 1.33], ["Sylfaen", 1.32], ["Symbol", 1.225], ["Wingdings", 1.11],
];

/** Letras livres feitas com as mesmas larguras das do Windows, e os outros nomes das de sempre: trocar não muda nada. */
const IGUAIS: [RegExp, string][] = [
  [/^(helvetica|arialmt|liberationsans|arimo|nimbussans?|freesans|swiss721)/, "Arial"],
  [/^(times|timesnewroman|liberationserif|tinos|nimbusrom|freeserif|dutch801)/, "Times New Roman"],
  [/^(courier|liberationmono|cousine|nimbusmono|freemono)/, "Courier New"],
  [/^carlito/, "Calibri"],
  [/^caladea/, "Cambria"],
  [/^gelasio/, "Georgia"],
  [/^(urwpalladio|palatino|pplx|texgyrepagella)/, "Palatino Linotype"],
  [/^segoeui$/, "Segoe UI"],
];

const limpar = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const ESTILO = /[-,_ ]?(bold ?italic|bold ?oblique|semi ?bold|demi ?bold|extra ?bold|bold|italic|oblique|regular|roman|medium|book|black|heavy|light|thin|normal|negrito|it|bd|rg|ps|mt|psmt)$/i;

export interface LetraNoWord {
  nome: string;
  linha: number;
  /** Não havia uma igual: foi a mais parecida. */
  trocada: boolean;
}

export function letraNoWord(l: LetraLida): LetraNoWord {
  if (!l.nome) return { nome: "Calibri", linha: 1.22, trocada: false };
  let nome = l.nome;
  for (let i = 0; i < 4; i++) {
    const c = limpar(nome);
    const certa = CONHECIDAS.find(([n]) => limpar(n) === c || limpar(n) === c.replace(/(psmt|mt|ps)$/, ""));
    if (certa) return { nome: certa[0], linha: certa[1], trocada: false };
    const curto = nome.replace(ESTILO, "");
    if (curto === nome || !curto) break;
    nome = curto;
  }
  const c = limpar(l.nome);
  const igual = IGUAIS.find(([r]) => r.test(c));
  if (igual) return { nome: igual[1], linha: CONHECIDAS.find(([n]) => n === igual[1])![1], trocada: false };
  // Os nomes que o PDF inventa quando não sabe o da letra não dizem nada a ninguém: não é troca que se perceba pelo nome.
  if (l.mono) return { nome: "Courier New", linha: 1.133, trocada: true };
  const serifa = l.serifa || deMatematica(l) || /serif(?!.*sans)|roman|garamond|minion|caslon|baskerville|merriweather|lora|playfair|noto ?serif|^cm(r|b|ti|sl)|^lm(roman|r)|^sfr/i.test(l.nome) && !/sans/i.test(l.nome);
  return serifa ? { nome: "Cambria", linha: 1.172, trocada: true } : { nome: "Calibri", linha: 1.22, trocada: true };
}
