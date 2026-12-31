// A NUMERAÇÃO QUE SÓ ANDOU. Cada par de números que se correspondem e não são iguais é uma de duas coisas: consequência de uma
// cláusula que entrou ou saiu antes, ou uma troca de verdade. É consequência quando, em cada um dos documentos, o número é o
// que se segue ao de antes dele. Um número fora da sequência é mudança, e aparece como as outras.
import type { Palavra } from "./palavras.ts";

/** Para cada palavra com rótulo: ela segue a contagem do próprio documento? */
export function seguemAContagem(palavras: readonly Palavra[]): Uint8Array {
  const seguem = new Uint8Array(palavras.length);
  /** O último número de cada família, e o último de cada tamanho: o "22" de quem o "22.1" é filho. */
  const ultimo = new Map<string, number[]>();
  const pai = new Map<number, number>();
  palavras.forEach((p, i) => {
    const r = p.rotulo;
    if (!r || r.papel === "cita") return;
    const antes = ultimo.get(r.familia);
    const n = r.valor.at(-1)!;
    const prefixo = r.valor.slice(0, -1);
    const irmao = !!antes && antes.length === r.valor.length && prefixo.every((v, k) => v === antes[k]);
    // A primeira chamada é a da nota 1: sem ela, o "²" de "mc²" é uma conta.
    const seguinte = irmao ? n === antes.at(-1)! + 1 : n === 1 || (!antes && r.papel !== "chama");
    // O filho tem de ser do pai em que está: "22.1" dentro da cláusula 22.
    const doPai = prefixo.every((v, k) => (k === prefixo.length - 1 && pai.has(prefixo.length) ? v === pai.get(prefixo.length) : true));
    if (seguinte && doPai) seguem[i] = 1;
    ultimo.set(r.familia, r.valor);
    if (r.papel === "abre") pai.set(r.valor.length, n);
  });
  return seguem;
}

const igual = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Famílias que se confundem: "o item 4" e "a cláusula 4" podem falar do parágrafo que só diz "4.". As de uma lei, não. */
const SO_DE_UMA = /^(?:art|§|inc|ali|fig|tab|qua|gra|not)/;

export interface Numeracao {
  /** Pares em que o número é outro só porque a contagem andou. */
  andou: [antigo: number, novo: number][];
  /** Pares casados cujo número mudou de verdade: descasam. */
  trocou: [antigo: number, novo: number][];
  /** O número `n` do antigo é o `m` do novo? Para as frases que citam. */
  mesma(antiga: Palavra, nova: Palavra): boolean;
}

export function conferirNumeracao(a: readonly Palavra[], b: readonly Palavra[], par: Int32Array): Numeracao {
  const [sa, sb] = [seguemAContagem(a), seguemAContagem(b)];
  const saida: Numeracao = { andou: [], trocou: [], mesma: () => false };
  const mapa = new Map<string, { familia: string; para: number[] }[]>();
  a.forEach((p, i) => {
    const j = par[i]!;
    const q = j >= 0 ? b[j]! : undefined;
    if (!p.rotulo || !q?.rotulo || p.rotulo.papel === "cita" || q.rotulo.papel === "cita") return;
    const k = p.rotulo.valor.join(".");
    if (p.rotulo.papel === "abre") mapa.set(k, [...(mapa.get(k) ?? []), { familia: p.rotulo.familia, para: q.rotulo.valor }]);
    if (igual(p.rotulo.valor, q.rotulo.valor)) return;
    (sa[i] && sb[j] ? saida.andou : saida.trocou).push([i, j]);
  });
  const nome = (familia: string) => familia.split(" ")[0]!;
  saida.mesma = (p, q) => {
    if (p.rotulo?.papel !== "cita" || q.rotulo?.papel !== "cita" || p.rotulo.valor.length !== q.rotulo.valor.length || p.rotulo.familia !== q.rotulo.familia) return false;
    const { familia, valor } = p.rotulo;
    const serve = (f: string) => nome(f) === familia || (!nome(f) && !SO_DE_UMA.test(familia));
    const achar = (v: number[]) => mapa.get(v.join("."))?.filter((m) => serve(m.familia) || (v.length > 1 && !nome(m.familia))) ?? [];
    const certo = achar(valor);
    if (certo.length) return certo.some((m) => igual(m.para, q.rotulo!.valor));
    // "22.1" citado, quando só o "22" abre um parágrafo.
    return valor.length > 1 && igual(valor.slice(1), q.rotulo.valor.slice(1)) && achar(valor.slice(0, 1)).some((m) => m.para[0] === q.rotulo!.valor[0]);
  };
  return saida;
}
