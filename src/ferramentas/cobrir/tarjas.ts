// O QUE A PESSOA COBRIU ATÉ AQUI. Nada disto está no PDF: até salvar, tudo se desfaz.
import type { Quadro } from "../../contratos/pdf.ts";
import type { Trecho } from "../../ponte/cobrir.ts";
import { palavrasEm, type Folha } from "./folha.ts";

/** As palavras cobertas de uma página, contadas na folha em que a pessoa as escolheu. */
interface NaFolha {
  folha: Folha;
  quais: ReadonlySet<number>;
}

export interface Area {
  id: number;
  /** A partir de zero. */
  pagina: number;
  quadro: Quadro;
}

export interface Tarjas {
  /** Da página, a partir de zero. */
  palavras: ReadonlyMap<number, NaFolha>;
  areas: readonly Area[];
}

export const NENHUMA: Tarjas = { palavras: new Map(), areas: [] };

/** Algumas palavras de uma página, da primeira à última, que não entra. */
export interface Seguidas {
  pagina: number;
  de: number;
  ate: number;
}

/** As que fazem parte do mesmo dado, ainda que haja uma vírgula entre elas: "Rua Itajaí, 70, Curitiba". */
const emendadas = new WeakMap<Folha, Set<number>>();

/** De um pedaço do texto às palavras dele, que passam a valer como um trecho só. */
export function doTexto(folha: Folha, pagina: number, { de, ate }: { de: number; ate: number }): Seguidas {
  const [a, b] = palavrasEm(folha, de, ate);
  const juntas = emendadas.get(folha) ?? new Set();
  emendadas.set(folha, juntas);
  for (let i = a + 1; i < b; i++) juntas.add(i);
  return { pagina, de: a, ate: b };
}

export const estaCoberta = (t: Tarjas, pagina: number, palavra: number) => t.palavras.get(pagina)?.quais.has(palavra) ?? false;

export function estaoCobertas(t: Tarjas, quais: readonly Seguidas[]): boolean {
  return quais.every(({ pagina, de, ate }) => {
    for (let i = de; i < ate; i++) if (!estaCoberta(t, pagina, i)) return false;
    return true;
  });
}

/** Cobre, ou descobre, todas estas de uma vez. */
export function mudarPalavras(t: Tarjas, folhas: readonly Folha[], quais: readonly Seguidas[], cobrir: boolean): Tarjas {
  const palavras = new Map(t.palavras);
  const mexidas = new Map<number, Set<number>>();
  for (const { pagina, de, ate } of quais) {
    let novas = mexidas.get(pagina);
    if (!novas) mexidas.set(pagina, (novas = new Set(palavras.get(pagina)?.quais)));
    for (let i = de; i < ate; i++) {
      if (cobrir) novas.add(i);
      else novas.delete(i);
    }
  }
  for (const [pagina, novas] of mexidas) {
    if (novas.size) palavras.set(pagina, { folha: folhas[pagina]!, quais: novas });
    else palavras.delete(pagina);
  }
  return { ...t, palavras };
}

export function por(t: Tarjas, area: Omit<Area, "id">): Tarjas {
  return { ...t, areas: [...t.areas, { ...area, id: Math.max(0, ...t.areas.map((a) => a.id)) + 1 }] };
}
export const mudarArea = (t: Tarjas, id: number, quadro: Quadro): Tarjas => ({ ...t, areas: t.areas.map((a) => (a.id === id ? { ...a, quadro } : a)) });
export const tirarArea = (t: Tarjas, id: number): Tarjas => ({ ...t, areas: t.areas.filter((a) => a.id !== id) });

/** Se a palavra continua a anterior, as duas cobertas viram uma tarja só. */
export function continuaAAnterior(folha: Folha, i: number): boolean {
  const [antes, esta] = [folha.palavras[i - 1], folha.palavras[i]];
  if (!antes || !esta) return false;
  return emendadas.get(folha)?.has(i) || (antes.fim === antes.ate && ["", " ", "\n"].includes(esta.vao));
}

/** As palavras cobertas de uma página, em grupos seguidos. */
export function grupos({ folha, quais }: NaFolha): [de: number, ate: number][] {
  const saida: [number, number][] = [];
  for (const i of [...quais].sort((a, b) => a - b)) {
    const ultimo = saida.at(-1);
    if (ultimo && ultimo[1] === i && continuaAAnterior(folha, i)) ultimo[1]++;
    else saida.push([i, i + 1]);
  }
  return saida;
}

export function trechosDe({ palavras, areas }: Tarjas): Trecho[] {
  const escritos = [...palavras].sort(([a], [b]) => a - b).flatMap(([pagina, naFolha]) =>
    grupos(naFolha).map(([de, ate]): Trecho => ({ pagina, onde: { letras: [naFolha.folha.palavras[de]!.de, naFolha.folha.palavras[ate - 1]!.ate] } })),
  );
  return [...escritos, ...areas.map(({ pagina, quadro }): Trecho => ({ pagina, onde: { area: quadro } }))];
}

/** O texto de cada trecho escolhido pelas palavras. */
export function textosDe({ palavras }: Tarjas): { pagina: number; texto: string }[] {
  return [...palavras].flatMap(([pagina, naFolha]) =>
    grupos(naFolha).map(([de, ate]) => {
      const { letras, palavras: p } = naFolha.folha;
      return { pagina, texto: Array.from(letras.sinais.subarray(p[de]!.de, p[ate - 1]!.ate), (s) => String.fromCodePoint(s)).join("") };
    }),
  );
}

export const quantos = (t: Tarjas) => trechosDe(t).length;

/** O PDF pode ter mudado depois que ela escolheu: aí a conta das palavras é outra. */
export function aindaServem({ palavras }: Tarjas, folhas: readonly Folha[]): boolean {
  return [...palavras].every(([pagina, { folha }]) => {
    const [antes, agora] = [folha.letras.sinais, folhas[pagina]?.letras.sinais];
    return agora !== undefined && antes.length === agora.length && antes.every((s, i) => s === agora[i]);
  });
}
