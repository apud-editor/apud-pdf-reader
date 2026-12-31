// O ALTO E O PÉ DAS PÁGINAS. O que se repete em todas conta uma vez só, e o número da página não conta: ele muda quando o texto
// anda. Mas um número só é o da página quando a linha o diz ("Página 4", um "4" sozinho), ou quando ele anda junto com as páginas.
// "Anexo 4", na página 4, é o anexo. E um cabeçalho que falta numa página, ou é outro só nela, também é mudança.
import { emLinhas, segmentar, type Linha } from "../conversor/entender/linhas.ts";
import { lerRomano } from "../conversor/entender/margens.ts";
import { textoDaLinha } from "../conversor/entender/paragrafos.ts";
import type { PaginaSeparada } from "../conversor/entender/separar.ts";
import type { Pedaco } from "../conversor/ler/tipos.ts";
import { DA_PAGINA, DE_PAGINA, palavrasDe, type Palavra } from "./palavras.ts";
import { linhasTortas } from "./tortas.ts";

const NOME = /^(?:p[áa]ginas?|p[áa]gs?|pg|pp?|pages?|fls?|folhas?|hojas?)$/i;
const DE = /^(?:de|of|\/)$/i;
const chaveDe = (l: readonly Palavra[]) => l.map((p) => p.chave).join(" ");
const valor = (p: Palavra | undefined) => (!p ? null : /^\d{1,5}$/.test(p.chave) ? Number(p.chave) : /^[ivxlc]{1,7}$/i.test(p.chave) ? lerRomano(p.chave) : null);

/**
 * "29/03 Padaria 34,00" abre uma página, "05/04 Farmácia 12,50" abre a seguinte: para quem só olha o molde, é uma linha que se repete, e
 * portanto um cabeçalho. É a lista que continua. A linha colada às do texto, com a mesma letra e na mesma margem, volta para ele, a não
 * ser que esteja, igualzinha, em quase todas as páginas.
 */
export function devolverAsDaLista(paginas: PaginaSeparada[], daMargem: Pedaco[][]): void {
  const linhas = daMargem.map((ps) => emLinhas(segmentar(ps.filter((p) => !p.torto))));
  const vezes = new Map<string, number>();
  for (const ls of linhas) for (const t of new Set(ls.map(textoDaLinha))) vezes.set(t, (vezes.get(t) ?? 0) + 1);
  const deTodas = (l: Linha) => vezes.get(textoDaLinha(l))! > Math.max(1, paginas.length * 0.6);
  paginas.forEach((pg, i) => {
    const doTexto = emLinhas(segmentar(pg.textos.filter((p) => !p.torto)));
    if (!linhas[i]!.length || doTexto.length < 3) return;
    const passos = doTexto.slice(1).map((l, k) => l.base - doTexto[k]!.base).sort((x, y) => x - y);
    const passo = passos[Math.floor(passos.length / 2)]!;
    const volta = (perto: Linha, daBeirada: Linha[]) => {
      for (const l of daBeirada) {
        if (Math.abs(l.base - perto.base) > passo * 1.2 || Math.abs(l.tamanho - perto.tamanho) > 0.5 || Math.abs(l.x1 - perto.x1) > 3 || deTodas(l)) return;
        const dela = daMargem[i]!.filter((p) => !p.torto && Math.abs(p.base - l.base) < l.tamanho / 2);
        pg.textos.push(...dela);
        daMargem[i] = daMargem[i]!.filter((p) => !dela.includes(p));
        perto = l;
      }
    };
    volta(doTexto[0]!, linhas[i]!.filter((l) => l.base < doTexto[0]!.base).reverse());
    volta(doTexto.at(-1)!, linhas[i]!.filter((l) => l.base > doTexto.at(-1)!.base));
  });
}

/**
 * "Nada a declarar." abre duas páginas, e passaria por cabeçalho. Mas se está também no meio das páginas, igualzinha, é do texto: fora
 * dele, não se veria que uma saiu, ou que trocou de lugar. Uma vez só não basta: o título do documento costuma ser igual ao cabeçalho.
 * A não ser que o outro PDF só a tenha uma vez, onde estiver: quebraram as páginas em outro ponto, e ela é a mesma linha.
 */
export function repetidasNoTexto(...dois: readonly (readonly PaginaSeparada[])[]): Set<string> {
  const contas = dois.map(contarLinhas);
  return new Set(contas.flatMap(({ noMeio }, d) => [...noMeio].flatMap(([t, n]) => (n > 1 || contas.some(({ todas }, o) => o !== d && todas.get(t) === 1) ? [t] : []))));
}
function contarLinhas(paginas: readonly PaginaSeparada[]): { noMeio: Map<string, number>; todas: Map<string, number> } {
  const [noMeio, todas] = [new Map<string, number>(), new Map<string, number>()];
  const alturas = new Map<string, number[]>();
  for (const pg of paginas) {
    const noAlto = new Set<string>();
    for (const l of emLinhas(segmentar(pg.textos.filter((p) => !p.torto)))) {
      const t = textoDaLinha(l);
      todas.set(t, (todas.get(t) ?? 0) + 1);
      const zona = l.base < pg.altura * 0.14 ? "alto " : l.base > pg.altura * 0.86 ? "pé " : "";
      // Um cabeçalho fica sempre na mesma altura, ou em duas, se há páginas deitadas.
      const dela = alturas.get(zona + t) ?? [];
      const outra = !!zona && !dela.some((y) => Math.abs(y - l.base) < 5);
      if (outra) alturas.set(zona + t, [...dela, l.base]);
      if (zona && !noAlto.has(zona + t) && !(outra && dela.length)) noAlto.add(zona + t);
      else noMeio.set(t, (noMeio.get(t) ?? 0) + 1);
    }
  }
  return { noMeio, todas };
}
export function devolverAsDoTexto(paginas: PaginaSeparada[], daMargem: Pedaco[][], doTexto: ReadonlySet<string>): void {
  if (!doTexto.size) return;
  paginas.forEach((pg, i) => {
    const linhas = emLinhas(segmentar(daMargem[i]!.filter((p) => !p.torto)));
    const delas = linhas.filter((l) => doTexto.has(textoDaLinha(l)));
    // O que está entre ela e o resto do texto volta com ela.
    const alto = Math.min(...delas.filter((l) => l.base < pg.altura / 2).map((l) => l.base));
    const pe = Math.max(...delas.filter((l) => l.base >= pg.altura / 2).map((l) => l.base));
    const volta = (p: Pedaco) => !p.torto && (p.base < pg.altura / 2 ? p.base > alto - p.tamanho / 2 : p.base < pe + p.tamanho / 2);
    if (!delas.length) return;
    pg.textos = [...pg.textos, ...daMargem[i]!.filter(volta)];
    daMargem[i] = daMargem[i]!.filter((p) => !volta(p));
  });
}

/** As linhas do alto e do pé de cada página, com o número dela já reconhecido. `numeros`: o que o conversor achou, quando achou. */
export function linhasDasMargens(daMargem: readonly Pedaco[][], numeros: readonly (number | null)[]): { linhas: Palavra[][][]; numeros: (NumeroEscrito | null)[] } {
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
  return { linhas: porPagina.map((linhas) => linhas.filter((l) => !soNumero(l))), numeros: porPagina.map((linhas) => linhas.filter(soNumero).map(numeroEscrito).find((n) => n !== null) ?? null) };
}

/** O número da página, como está impresso nela. */
export interface NumeroEscrito {
  valor: number;
  /** "Página 3 de 4". */
  total: number | null;
  palavras: Palavra[];
}

function numeroEscrito(l: Palavra[]): NumeroEscrito | null {
  const ditos = l.map((p) => (/^\d{1,5}$/.test(p.texto) ? Number(p.texto) : lerRomano(p.texto)));
  const k = ditos.findIndex((n) => n !== null);
  return k < 0 ? null : { valor: ditos[k]!, total: DE.test(l[k + 1]?.texto ?? "") ? (ditos[k + 2] ?? null) : null, palavras: l };
}

/** Uma página que está em `p` num e em `q` no outro: o número impresso nela tem de estar tão adiante quanto antes. */
export function mesmoNumero(a: NumeroEscrito, b: NumeroEscrito, p: number, q: number, deA: number, deB: number): boolean {
  if (a.valor === b.valor && a.total === b.total) return true;
  return a.valor - p === b.valor - q && (a.total === null || b.total === null || a.total - deA === b.total - deB);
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

/**
 * "Contrato nº 12" nas duas páginas do antigo, e no novo "nº 12" na primeira e "nº 13" na segunda: olhando só para o novo, é um número que
 * anda com as páginas. Página por página, vê-se que ele mudou. Cada linha diz-se uma vez. `ditas`: as linhas em que isso aconteceu, dos dois.
 * `noTexto`: as palavras que já apareceram como mudança do texto.
 */
export function numerosTrocados(antigas: readonly Palavra[][][], novas: readonly Palavra[][][], paginas: readonly (readonly number[])[], noTexto: ReadonlySet<Palavra>): { trocados: [antiga: Palavra, nova: Palavra][]; ditas: ReadonlySet<Palavra[]> } {
  const saida = new Map<string, [Palavra, Palavra]>();
  const ditas = new Set<Palavra[]>();
  const anda = (p: Palavra) => p.chave.startsWith(DA_PAGINA);
  paginas.forEach(([p], q) => {
    for (const b of p === undefined ? [] : novas[q]!) for (const a of antigas[p!]!) {
      if (a.length !== b.length) continue;
      const outras = b.flatMap((o, k) => (o.chave === a[k]!.chave ? [] : [k]));
      const [k] = outras;
      if (outras.length !== 1 || anda(a[k!]!) === anda(b[k!]!) || a[k!]!.texto === b[k!]!.texto || !/^\d+$/.test(a[k!]!.texto + b[k!]!.texto)) continue;
      if (noTexto.has(a[k!]!) || noTexto.has(b[k!]!)) continue;
      const linha = chaveDe(b.filter((_, n) => n !== k));
      if (!saida.has(linha)) saida.set(linha, [a[k!]!, b[k!]!]);
      ditas.add(a).add(b);
    }
  });
  return { trocados: [...saida.values()], ditas };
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
