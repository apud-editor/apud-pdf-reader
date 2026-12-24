// ONDE CADA LINHA DO TEXTO ESCRITO NA PÁGINA ACABA. É a mesma conta da oficina, que põe no arquivo o desenho pronto
// (src-tauri/caixas/oficina/src/aparencia.rs): o que se vê aqui é o que se vê nos outros leitores. Os dois lados leem os
// mesmos exemplos (testes/contratos/texto-na-pagina.json). Tudo em pontos.
import { regua } from "../../leitura/texto/regua.ts";

export const LETRA = 14;
const MENOR = 4;
export const ENTRELINHA = 1.4;
/** Entre a caixa e o texto. */
export const MARGEM = 2;
/** A Arial tem as mesmas larguras da Helvetica, que o Windows não traz. */
export const FAMILIA = "Helvetica, Arial, sans-serif";

/** A largura de cada letra da Helvetica, do espaço em diante, em milésimos do tamanho. São medidas públicas da Adobe. */
// prettier-ignore
export const LARGURAS: readonly number[] = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584, 350, 556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350, 350, 222, 222,
  333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667, 278, 333, 556, 556, 556, 556, 260, 556, 333, 737,
  370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667,
  667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584,
  778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];

const daTabela = new Map(LARGURAS.map((l, i) => [new TextDecoder("windows-1252").decode(new Uint8Array([i + 32])), l]));

/** Em milésimos. O que a Helvetica dos leitores não tem (grego, emoji) se mede com a do computador. */
const milesimos = (letra: string) => daTabela.get(letra === "\t" ? " " : letra) ?? regua(letra, "sans-serif") * 10;

const letras = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });
const espaco = (letra: string | undefined) => letra === " " || letra === "\t";
const deNumero = (letra: string | undefined) => !!letra && /^\p{N}/u.test(letra);

/** Se a linha pode acabar antes da letra `i`, como numa caixa de texto do navegador. */
function podeAcabar(ls: readonly string[], i: number): boolean {
  if (espaco(ls[i])) return false;
  const antes = ls[i - 1]!;
  if (espaco(antes)) return true;
  if (!/^[-–—?…]$/.test(antes) || !/^[\p{L}\p{N}]/u.test(ls[i]!)) return false;
  // "-5" é um número, e não duas partes de uma palavra.
  return !(antes === "-" && deNumero(ls[i]) && (i === 1 || espaco(ls[i - 2])));
}

/** O texto partido em linhas que cabem em `largura`. A palavra maior que a linha se parte onde a linha acaba. */
export function partir(texto: string, largura: number, letra = LETRA): string[] {
  const saida: string[] = [];
  for (const paragrafo of texto.split("\n")) {
    const ls = [...letras.segment(paragrafo)].map((s) => s.segment);
    const poe = (de: number, ate: number) => saida.push(ls.slice(de, ate).join("").replace(/[ \t]+$/, ""));
    let comeco = 0;
    let quebra = 0;
    let soma = 0;
    for (let i = 0; i < ls.length; i++) {
      if (i > comeco && podeAcabar(ls, i)) quebra = i;
      soma += milesimos(ls[i]!);
      // O espaço do fim da linha não conta: ele não se vê.
      while (!espaco(ls[i]) && (soma * letra) / 1000 > largura && i > comeco) {
        const ate = quebra > comeco ? quebra : i;
        poe(comeco, ate);
        comeco = ate;
        soma = 0;
        for (let j = comeco; j <= i; j++) soma += milesimos(ls[j]!);
      }
    }
    poe(comeco, ls.length);
  }
  return saida;
}

export const larguraDe = (linha: string, letra = LETRA) => ([...letras.segment(linha)].reduce((s, l) => s + milesimos(l.segment), 0) * letra) / 1000;

export interface Arrumado {
  linhas: string[];
  letra: number;
}

/** Numa caixa pequena demais a letra diminui até caber: texto cortado seria texto perdido. */
export function arrumar(texto: string, largura: number, altura: number): Arrumado {
  let letra = LETRA;
  let linhas = partir(texto, largura - 2 * MARGEM, letra);
  while (letra > MENOR && linhas.length * letra * ENTRELINHA > altura + letra * (ENTRELINHA - 1)) {
    letra -= 0.5;
    linhas = partir(texto, largura - 2 * MARGEM, letra);
  }
  return { linhas, letra };
}
