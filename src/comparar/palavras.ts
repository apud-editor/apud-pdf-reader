// DAS LINHAS ÀS PALAVRAS. Cada uma guarda o que está escrito (para mostrar), o lugar na página (para marcar) e a chave, que é
// o que se compara: duas palavras são a mesma quando têm a mesma chave.
//
// Aspas, travessão e espaço de outro tipo dão a mesma chave. Maiúscula, número e pontuação, não. A pontuação é uma palavra à
// parte, e o espaço junto dela não conta: "R$ 10" e "R$10" saem iguais. Entre duas palavras ele conta: "se não" não é "senão".
import { emendar, Vocabulario } from "../conversor/entender/trechos.ts";
import type { Caixa } from "../conversor/ler/tipos.ts";
import type { LinhaDaPagina, Paragrafo } from "./em-ordem.ts";
import { porRotulos, type Rotulo } from "./rotulos.ts";

export interface Palavra {
  chave: string;
  texto: string;
  /** A posição da página na lista. */
  pagina: number;
  /** Uma palavra partida no fim da linha tem duas, e a segunda pode estar em outra página. */
  caixas: NaPagina[];
  /** Sem espaço entre ela e a de antes. */
  colada: boolean;
  /** Começa um parágrafo, ou uma casa de tabela. */
  abre: boolean;
  /** É de letras ou números, e não um sinal. */
  letras: boolean;
  casa?: Paragrafo["casa"];
  /** Partida no fim da linha com um hífen: pode ser "guarda-chuva" ou "guardachuva". */
  partida?: [string, string];
  /** O número no fim de uma linha de sumário, com ou sem os pontinhos. */
  dePagina?: string;
  /** O número que abre um parágrafo ("22.1", "b)"), que cita uma cláusula ("a cláusula 22") ou que chama uma nota. */
  rotulo?: Rotulo;
}

/** A chave do número de uma página: ele não conta. */
export const DE_PAGINA = "\u0001página";

export type NaPagina = Caixa & { pagina: number };

const ASPAS: Record<string, string> = {};
for (const c of "“”„‟«»″〝〞＂") ASPAS[c] = '"';
for (const c of "‘’‚‛‹›′´`ʼ＇") ASPAS[c] = "'";
for (const c of "\u2010\u2011\u2012\u2013\u2014\u2015\u2212\u2043\ufe58\ufe63\uff0d") ASPAS[c] = "-";
Object.assign(ASPAS, { "…": "...", "\u00ad": "-", "№": "nº", "℃": "°C", "⁄": "/", "∕": "/", "\u037e": ";" });
/** O número pequeno no alto pode ser uma letra própria ("²") ou um 2 menor, erguido: é o mesmo. */
const NO_ALTO: Record<string, string> = { "¹": "1", "²": "2", "³": "3", "⁰": "0", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", ª: "a", º: "o", "°": "o" };
/** As bolinhas das listas: cada programa desenha a sua. As que servem para marcar ("●", "■", "✓") ficam. */
const BOLINHA = /^[•◦▪▫·∙‣⁃⁌⁍➢➤►▸❖◆⬧⬥]$/u;
/** Letras que se escrevem sem espaço entre as palavras: cada uma é uma. */
const SEM_ESPACO = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const LETRA = /[\p{L}\p{M}]/u;
const NUMERO = /\p{N}/u;

interface Letra {
  /** O que está escrito. */
  c: string;
  /** Como se compara. Vazio: não conta. */
  n: string;
  linha: number;
  caixa: NaPagina;
  alto: boolean;
  /** O hífen que parte a palavra no fim da linha. */
  parte?: boolean;
  dentroDoPdf?: boolean;
}

const caixaDaLetra = (l: LinhaDaPagina, p: LinhaDaPagina["pedacos"][number], i: number): NaPagina => ({ pagina: l.pagina, x1: p.xs[i]!, y1: p.base - p.tamanho * 0.75, x2: p.xs[i + 1]!, y2: p.base + p.tamanho * 0.22 });

function letrasDe(linhas: readonly LinhaDaPagina[]): Letra[] {
  const saida: Letra[] = [];
  const espaco = (linha: number, caixa: NaPagina) => {
    if (saida.length && saida.at(-1)!.n !== " ") saida.push({ c: " ", n: " ", linha, caixa, alto: false });
  };
  linhas.forEach((l, linha) => {
    let fim: number | null = null;
    l.pedacos.forEach((p, k) => {
      const sobe = p.tamanho <= l.tamanho * 0.85 && p.base < l.base - l.tamanho * 0.1;
      if (k === 0 && linha > 0) {
        const u = saida.at(-1);
        const a = saida.at(-2);
        const hifen = u && a && /^[-\u2010\u00ad]$/.test(u.c) && LETRA.test(a.c) && /^[\p{L}\d]/u.test(p.texto);
        if (hifen) u.parte = true;
        else espaco(linha, caixaDaLetra(l, p, 0));
      } else if (fim !== null && p.xs[0]! - fim > Math.max(p.tamanho, l.tamanho * 0.7) * 0.15) espaco(linha, caixaDaLetra(l, p, 0));
      for (let i = 0; i < p.texto.length; ) {
        // Uma letra pode ocupar dois lugares no texto do JavaScript; e o acento solto é da letra de antes.
        let c = String.fromCodePoint(p.texto.codePointAt(i)!);
        const de = i;
        i += c.length;
        while (i < p.texto.length && /\p{M}/u.test(p.texto[i]!)) c += p.texto[i++]!;
        const caixa = { ...caixaDaLetra(l, p, de), x2: p.xs[i]! };
        if (/^\s$/u.test(c)) {
          espaco(linha, caixa);
          continue;
        }
        const noAlto = NO_ALTO[c];
        const letra: Letra = { c, n: noAlto ?? ASPAS[c] ?? c.normalize("NFC").replace(/[\u200b-\u200f\u2060\ufeff]/g, ""), linha, caixa, alto: noAlto !== undefined || (sobe && /[\p{L}\p{N}*†‡§]/u.test(c)) };
        if (p.link && "dentro" in p.link) letra.dentroDoPdf = true;
        saida.push(letra);
      }
      fim = p.xs[p.xs.length - 1]!;
    });
  });
  while (saida.at(-1)?.n === " ") saida.pop();
  return saida;
}

type Classe = "letra" | "numero" | "sinal" | "espaco";
const classeDe = (l: Letra): Classe => (l.n === " " ? "espaco" : LETRA.test(l.n) ? "letra" : NUMERO.test(l.n) ? "numero" : "sinal");

/** As caixas de umas letras: uma para cada linha. */
function caixasDe(letras: Letra[]): NaPagina[] {
  const saida: { linha: number; c: NaPagina }[] = [];
  for (const l of letras) {
    const u = saida.at(-1);
    if (u?.linha === l.linha) u.c = { pagina: u.c.pagina, x1: Math.min(u.c.x1, l.caixa.x1), y1: Math.min(u.c.y1, l.caixa.y1), x2: Math.max(u.c.x2, l.caixa.x2), y2: Math.max(u.c.y2, l.caixa.y2) };
    else saida.push({ linha: l.linha, c: { ...l.caixa } });
  }
  return saida.map((s) => s.c);
}

/** `continua`: é o meio de um parágrafo, e o número com que começa não é o dele. */
export function palavrasDe({ linhas, casa, nota }: Paragrafo, continua = false): Palavra[] {
  const letras = letrasDe(linhas);
  const saida: Palavra[] = [];
  let espaco = true;
  const por = (ls: Letra[], chave: string, mais: Partial<Palavra> = {}) => {
    if (!chave) return;
    saida.push({ chave, texto: ls.map((l) => l.c).join(""), pagina: ls[0]!.caixa.pagina, caixas: caixasDe(ls), colada: !espaco, abre: false, letras: false, ...(casa ? { casa } : {}), ...mais });
    espaco = false;
  };
  /** Seguidos, com ou sem espaço entre eles: "....", ". . . .". */
  const fila = (i: number, sinal: RegExp) => {
    let j = i;
    let quantos = 0;
    let fim = i;
    while (j < letras.length && (sinal.test(letras[j]!.c) || letras[j]!.n === " ")) {
      if (letras[j]!.n !== " ") {
        quantos += letras[j]!.n.length;
        fim = j + 1;
      }
      j++;
    }
    return { quantos, fim };
  };
  for (let i = 0; i < letras.length; ) {
    const l = letras[i]!;
    const classe = classeDe(l);
    if (classe === "espaco") {
      espaco = true;
      i++;
      continue;
    }
    if (classe === "sinal") {
      // Os pontinhos do sumário, e a linha de assinar ou de preencher, têm o tamanho que coube.
      const pontos = fila(i, /^[.·…]$/);
      if (pontos.quantos >= 4) {
        const daLinha = letras.slice(pontos.fim).filter((o) => o.n !== " ");
        const numero = daLinha.length && daLinha.length <= 6 && daLinha.every((o) => /^[\dIVXLCivxlc]$/.test(o.n));
        espaco = true;
        i = pontos.fim;
        if (numero) {
          const n = daLinha.map((o) => o.n).join("");
          por(daLinha, n, { letras: true, dePagina: n });
          break;
        }
        continue;
      }
      const risco = fila(i, /^[_]$/);
      if (risco.quantos >= 3) {
        por(letras.slice(i, risco.fim), "___");
        i = risco.fim;
        continue;
      }
      const tracos = fila(i, /^[-–—]$/);
      if (tracos.quantos >= 2 && letras.slice(i, tracos.fim).every((o) => o.n !== " ")) {
        por(letras.slice(i, tracos.fim), "-");
        i = tracos.fim;
        continue;
      }
      const seguinte = letras[i + 1];
      const abre = !saida.length && seguinte?.n === " ";
      if (BOLINHA.test(l.c) && (abre || !saida.length || espaco)) {
        espaco = true;
        i++;
        continue;
      }
      // "- item": o traço de uma lista. "- 5,00" é um valor negativo, e fica.
      if (abre && l.n === "-" && letras[i + 2] && classeDe(letras[i + 2]!) === "letra") {
        i++;
        continue;
      }
      // "10,5" é um número; "10, 5" são dois.
      const numeros = /^[,.:/]$/.test(l.n) && i > 0 && NUMERO.test(letras[i - 1]!.n) && seguinte?.n === " " && !!letras[i + 2] && NUMERO.test(letras[i + 2]!.n);
      if (l.n.length > 1) for (const c of l.n) por([l], c);
      else por([l], numeros ? `${l.n} ` : l.n);
      i++;
      continue;
    }
    let j = i + 1;
    if (!SEM_ESPACO.test(l.n)) {
      while (j < letras.length) {
        const o = letras[j]!;
        if (o.parte && letras[j + 1] && classeDe(letras[j + 1]!) === "letra" && classe === "letra") {
          j += 2;
          continue;
        }
        if (classeDe(o) !== classe || o.alto !== l.alto || SEM_ESPACO.test(o.n)) break;
        j++;
      }
    }
    const ls = letras.slice(i, j);
    const corte = ls.findIndex((o) => o.parte);
    const texto = (os: Letra[]) => os.map((o) => (o.parte ? "" : o.n)).join("");
    por(ls, (l.alto ? "^" : "") + texto(ls), { letras: true, ...(corte > 0 ? { partida: [texto(ls.slice(0, corte)), texto(ls.slice(corte))] as [string, string] } : {}) });
    i = j;
  }
  if (!saida.length) return saida;
  saida[0]!.abre = true;
  // Num sumário sem pontinhos, o número no fim da linha é o da página: a linha inteira é um link para dentro do PDF.
  const u = saida.at(-1)!;
  if (saida.length > 2 && /^\d{1,4}$/.test(u.chave) && !u.colada && letras.every((o) => o.n === " " || o.dentroDoPdf)) u.dePagina = u.chave;
  return porRotulos(saida, { nota: !!nota, continua });
}

/** As palavras que um documento usa: decidem se a que se partiu no fim da linha leva hífen. */
export function vocabularioDe(palavras: readonly Palavra[]): Vocabulario {
  const v = new Vocabulario();
  palavras.forEach((p, i) => {
    if (p.partida || !p.letras) return;
    v.juntar(p.chave);
    const [h, b] = [palavras[i + 1], palavras[i + 2]];
    if (h?.chave === "-" && h.colada && b?.colada && b.letras && !b.partida) v.juntar(`${p.chave}-${b.chave}`);
  });
  return v;
}

/** Decide as palavras partidas: primeiro pelo que o outro documento usa, depois pelo que este usa. */
export function emendarPartidas(palavras: readonly Palavra[], daqui: Vocabulario, dela: Vocabulario): Palavra[] {
  return palavras.flatMap((p) => {
    if (!p.partida) return [p];
    const [a, b] = p.partida;
    const [sem, com] = [a + b, `${a}-${b}`];
    const diz = (v: Vocabulario) => (v.tem(sem) === v.tem(com) ? null : v.tem(com));
    const hifen = diz(dela) ?? diz(daqui) ?? emendar(`${a}-`, b, daqui).endsWith("-");
    if (!hifen) return [{ ...p, chave: sem }];
    const n = p.texto.search(/[-\u2010\u00ad]/);
    const [primeira, segunda] = [p.caixas.slice(0, 1), p.caixas.slice(1)];
    const { partida: _, ...resto } = p;
    return [
      { ...resto, chave: a, texto: p.texto.slice(0, n), caixas: primeira },
      { ...resto, chave: "-", texto: "-", caixas: primeira, colada: true, abre: false, letras: false },
      { ...resto, chave: b, texto: p.texto.slice(n + 1), caixas: segunda.length ? segunda : primeira, colada: true, abre: false },
    ];
  });
}
