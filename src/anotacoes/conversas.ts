// AS CONVERSAS: quem responde a quem. A resposta é uma nota que não tem lugar seu: fica embaixo da anotação que começou a
// conversa, e quem conta, filtra ou desenha as anotações só vê a primeira. A resposta que ficou sem a primeira é uma nota
// como as outras: nenhuma some.
import { irmas, type Anotacao, type Nota } from "../contratos/anotacoes.ts";

export interface Conversas {
  /** Todas, menos as respostas. A própria lista, quando não há nenhuma. */
  comecam: readonly Anotacao[];
  /** As respostas a esta anotação, da mais antiga para a mais nova. */
  respostas(id: string): readonly Nota[];
  /** O mesmo, para o trecho inteiro: num que atravessa páginas, a resposta é a uma das partes. */
  doTrecho(a: Anotacao): readonly Nota[];
  /** A anotação que começou a conversa desta resposta; nula para a que não é uma. */
  comeco(id: string): Anotacao | null;
}

const NENHUMA: readonly Nota[] = [];
const quando = (r: Nota) => Date.parse(r.criadaEm) || 0;
const porData = (a: Nota, b: Nota) => quando(a) - quando(b);

const prontas = new WeakMap<readonly Anotacao[], Conversas>();
/** Pela primeira resposta de cada conversa: enquanto nada muda nela, é a mesma lista, e a tela não se redesenha. */
const iguais = new WeakMap<Nota, readonly Nota[]>();
function aMesma(respostas: readonly Nota[]): readonly Nota[] {
  const primeira = respostas[0];
  if (!primeira) return NENHUMA;
  const antes = iguais.get(primeira);
  if (antes?.length === respostas.length && antes.every((r, i) => r === respostas[i])) return antes;
  iguais.set(primeira, respostas);
  return respostas;
}

export function conversasDe(lista: readonly Anotacao[]): Conversas {
  let c = prontas.get(lista);
  if (!c) prontas.set(lista, (c = juntar(lista)));
  return c;
}

function juntar(lista: readonly Anotacao[]): Conversas {
  const comecos = new Map<string, Anotacao>();
  const de = new Map<string, Nota[]>();
  if (lista.some((a) => a.tipo === "nota" && a.respondeA !== undefined)) {
    const porId = new Map(lista.map((a) => [a.id, a]));
    for (const a of lista) {
      const comeco = primeiraDe(a, porId);
      if (!comeco || a.tipo !== "nota") continue;
      comecos.set(a.id, comeco);
      const dela = de.get(comeco.id);
      if (dela) dela.push(a);
      else de.set(comeco.id, [a]);
    }
  }
  const prontas = new Map([...de].map(([id, r]) => [id, aMesma(r.sort(porData))]));
  const respostas = (id: string) => prontas.get(id) ?? NENHUMA;
  const dosTrechos = new Map<string, readonly Nota[]>();
  return {
    comecam: comecos.size ? lista.filter((a) => !comecos.has(a.id)) : lista,
    respostas,
    doTrecho(a) {
      if (!prontas.size || a.deFora || !a.id.includes("~")) return respostas(a.id);
      let juntas = dosTrechos.get(a.id);
      if (!juntas) {
        const partes = irmas(lista, a);
        const comResposta = partes.map((p) => respostas(p.id)).filter((r) => r.length);
        juntas = comResposta.length > 1 ? comResposta.flat().sort(porData) : (comResposta[0] ?? NENHUMA);
        for (const p of partes) dosTrechos.set(p.id, juntas);
      }
      return juntas;
    },
    comeco: (id) => comecos.get(id) ?? null,
  };
}

/** Sobe até quem não responde a ninguém. Numa volta sem fim, ou sem a primeira na lista, `a` é uma nota solta. */
function primeiraDe(a: Anotacao, porId: ReadonlyMap<string, Anotacao>): Anotacao | null {
  const vistas = new Set([a.id]);
  let aqui = a;
  while (aqui.tipo === "nota" && aqui.respondeA !== undefined) {
    const acima = porId.get(aqui.respondeA);
    if (!acima) break;
    if (vistas.has(acima.id)) return null;
    vistas.add(acima.id);
    aqui = acima;
  }
  return aqui === a ? null : aqui;
}

export const quemEscreveu = (r: Nota) => r.autor.trim() || "Sem nome";

/** Como o leitor de tela a diz. */
export const emVoz = (r: Nota) => `Resposta ${r.autor.trim() ? `de ${r.autor.trim()}` : "sem nome"}: ${r.texto}`;

/** Um nome só para o leitor de tela, com o que há numa anotação: o ponto separa, sem dobrar o que já estava escrito. */
export const emFrases = (partes: readonly string[]) => partes.filter(Boolean).reduce((s, p) => (s ? `${s}${/[.!?…]$/.test(s) ? " " : ". "}${p}` : p), "");

/** Numa linha só, para copiar. */
export const comONome = (r: Nota) => `${quemEscreveu(r)}: ${r.texto.trim()}`;
