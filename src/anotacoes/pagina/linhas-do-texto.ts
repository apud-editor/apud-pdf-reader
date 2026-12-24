// ONDE CADA LINHA DO TEXTO ESCRITO NA PÁGINA ACABA. É a mesma conta da oficina, que põe no arquivo o desenho pronto
// (src-tauri/caixas/oficina/src/aparencia.rs): o que se vê aqui é o que se vê nos outros leitores. Os dois lados leem os
// mesmos exemplos (testes/contratos/texto-na-pagina.json). Tudo em pontos.
import medidas from "../../../src-tauri/caixas/oficina/letra/medidas.json";
import { regua } from "../../leitura/texto/regua.ts";

export const LETRA = 14;
const MENOR = 4;
export const ENTRELINHA = 1.4;
/** Entre a caixa e o texto. */
export const MARGEM = 2;
/** Do meio da linha até o pé da letra, no tamanho 1. O navegador centra a letra na linha. */
export const PE_DA_LETRA = (medidas.alto + medidas.pe) / 2000;

const daArchivo: Record<string, readonly number[]> = medidas.letras;

/** Em milésimos do tamanho. O que a Archivo não tem (grego, emoji) se mede com a letra do computador. */
function milesimos(letra: string): number {
  let soma = 0;
  for (const c of letra) {
    const largura = daArchivo[c === "\t" ? " " : c]?.[1];
    if (largura === undefined) return regua(letra, "sans-serif") * 10;
    soma += largura;
  }
  return soma;
}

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
