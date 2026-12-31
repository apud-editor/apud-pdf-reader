// O ALTO E O PÉ DAS PÁGINAS. O que se repete em todas conta uma vez só, e o número da página não conta: ele muda quando o texto
// anda. Mas um número só é o da página quando a linha o diz ("Página 4", um "4" sozinho), ou quando ele anda junto com as páginas.
// "Anexo 4", na página 4, é o anexo. E um cabeçalho que falta numa página, ou é outro só nela, também é mudança.
import { emLinhas, segmentar } from "../conversor/entender/linhas.ts";
import { lerRomano } from "../conversor/entender/margens.ts";
import type { Pedaco } from "../conversor/ler/tipos.ts";
import { DA_PAGINA, DE_PAGINA, palavrasDe, type Palavra } from "./palavras.ts";
import { linhasTortas } from "./tortas.ts";

const NOME = /^(?:p[áa]ginas?|p[áa]gs?|pg|pp?|pages?|fls?|folhas?|hojas?)$/i;
const DE = /^(?:de|of|\/)$/i;
const chaveDe = (l: readonly Palavra[]) => l.map((p) => p.chave).join(" ");
const valor = (p: Palavra | undefined) => (!p ? null : /^\d{1,5}$/.test(p.chave) ? Number(p.chave) : /^[ivxlc]{1,7}$/i.test(p.chave) ? lerRomano(p.chave) : null);

/** As linhas do alto e do pé de cada página, com o número dela já reconhecido. `numeros`: o que o conversor achou, quando achou. */
export function linhasDasMargens(daMargem: readonly Pedaco[][], numeros: readonly (number | null)[]): Palavra[][][] {
  const total = daMargem.length;
  const porPagina = daMargem.map((ps, i) => {
    const deitadas = emLinhas(segmentar(ps.filter((p) => !p.torto)));
    const tortas = linhasTortas(ps);
    return [...deitadas, ...tortas].map((l) => palavrasDe({ linhas: [{ ...l, pagina: i }] }, true)).filter((l) => l.length);
  });
  // O que anda junto com as páginas sem dizer que é a página: "Contrato nº 12, 4". O quanto ele está adiante entra na chave.
  const moldes = new Map<string, { p: Palavra; seguinte: Palavra[]; adiante: number }[]>();
  porPagina.forEach((linhas, i) => {
    const daqui = new Set([i + 1, numeros[i] ?? i + 1]);
    for (const l of linhas) {
      const ditos = new Set<Palavra>();
      l.forEach((p, k) => {
        const n = valor(p);
        if (n === null || !daqui.has(n)) return;
        const antes = l[k - 1]?.chave === "." ? l[k - 2] : l[k - 1];
        const seguinte = DE.test(l[k + 1]?.chave ?? "") ? l[k + 2] : undefined;
        const comTotal = valor(seguinte) === total ? seguinte : undefined;
        const outras = noMesmoTrecho(l, k).filter((o) => o.letras && o !== p && !(comTotal && (o === comTotal || o === l[k + 1])));
        if (!NOME.test(antes?.chave ?? "") && outras.length) return;
        for (const o of [p, comTotal]) if (o) ditos.add(o);
      });
      for (const p of ditos) p.chave = DE_PAGINA;
      l.forEach((p, k) => {
        if (ditos.has(p) || !/^\d{1,5}$/.test(p.chave)) return;
        const molde = `${k} ${chaveDe(l.with(k, { ...p, chave: "#" }).filter((_, n) => n !== k + 2 || !DE.test(l[k + 1]?.chave ?? "")))}`;
        moldes.set(molde, [...(moldes.get(molde) ?? []), { p, seguinte: l.slice(k + 1, k + 3), adiante: Number(p.chave) - (i + 1) }]);
      });
    }
  });
  for (const usos of moldes.values()) {
    const vezes = new Map<number, number>();
    for (const u of usos) vezes.set(u.adiante, (vezes.get(u.adiante) ?? 0) + 1);
    const [adiante, quantas] = [...vezes].reduce((x, y) => (y[1] > x[1] ? y : x));
    if (quantas < 2 || quantas < usos.length * 0.6) continue;
    for (const u of usos) if (u.adiante === adiante) {
      u.p.chave = `${DA_PAGINA}${adiante}`;
      if (DE.test(u.seguinte[0]?.chave ?? "") && valor(u.seguinte[1]) === total) u.seguinte[1]!.chave = DE_PAGINA;
    }
  }
  const soNumero = (l: Palavra[]) => l.every((p) => !p.letras || p.chave === DE_PAGINA || NOME.test(p.chave) || DE.test(p.chave));
  return porPagina.map((linhas) => linhas.filter((l) => !soNumero(l)));
}

/** As palavras do mesmo pedaço de linha: um vão largo separa o número da página do nome do capítulo. */
function noMesmoTrecho(l: readonly Palavra[], k: number): Palavra[] {
  const longe = (a: Palavra, b: Palavra) => b.caixas[0]!.x1 - a.caixas.at(-1)!.x2 > (b.caixas[0]!.y2 - b.caixas[0]!.y1) * 1.5;
  let [de, ate] = [k, k + 1];
  while (de > 0 && !longe(l[de - 1]!, l[de]!)) de--;
  while (ate < l.length && !longe(l[ate - 1]!, l[ate]!)) ate++;
  return l.slice(de, ate);
}

/** Cada linha, só da primeira vez em que aparece. */
export function semRepetir(porPagina: readonly Palavra[][][]): Palavra[] {
  const vistas = new Set<string>();
  return porPagina.flat().flatMap((l) => {
    const chave = chaveDe(l);
    if (vistas.has(chave)) return [];
    vistas.add(chave);
    return l;
  });
}

/** Uma linha que está nas margens dos dois, e numa destas páginas só num deles. */
export interface MargemQueFalta {
  /** Em que PDF ela está. */
  em: "antigo" | "novo";
  linhas: Palavra[][];
  /** A página do outro, em que ela falta: a primeira. */
  falta: number;
}

/** `paginas[q]`: as páginas do antigo que têm o texto da página `q` do novo. */
export function margensQueFaltam(antigas: readonly Palavra[][][], novas: readonly Palavra[][][], paginas: readonly (readonly number[])[]): MargemQueFalta[] {
  const volta = antigas.map((_, p) => paginas.flatMap((ps, q) => (ps.includes(p) ? [q] : [])));
  const buscar = (em: MargemQueFalta["em"], tem: readonly Palavra[][][], naoTem: readonly Palavra[][][], quais: readonly (readonly number[])[]) => {
    const dela = new Set(naoTem.flat().map(chaveDe));
    const achadas = new Map<string, MargemQueFalta>();
    naoTem.forEach((linhas, q) => {
      const minhas = quais[q] ?? [];
      if (!minhas.length) return;
      const daqui = new Set(linhas.map(chaveDe));
      for (const l of tem[minhas[0]!]!) {
        const c = chaveDe(l);
        // A que o outro não tem em página nenhuma já apareceu como mudança do texto.
        if (daqui.has(c) || !dela.has(c) || !minhas.every((p) => tem[p]!.some((o) => chaveDe(o) === c))) continue;
        const a = achadas.get(c);
        if (a) a.linhas.push(l);
        else achadas.set(c, { em, linhas: [l], falta: q });
      }
    });
    return [...achadas.values()];
  };
  return [...buscar("antigo", antigas, novas, paginas), ...buscar("novo", novas, antigas, volta)];
}
