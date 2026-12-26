// O QUE ESTÁ GRIFADO OU COMENTADO, em letras do texto da página: é o que diz a quem ouve onde cada um começa e acaba.
import { NOME_DA_COR, type Anotacao } from "../../contratos/anotacoes.ts";
import type { Quadro } from "../../contratos/pdf.ts";
import { letraNoPonto, type Linha, type Regua, type TextoDaPagina } from "./linhas.ts";

export interface Trechinho {
  de: number;
  ate: number;
  /** Dito antes da primeira letra e depois da última. */
  comeca: string;
  acaba: string;
}

/** Que letras de uma linha estão embaixo de um quadro. Nulo se ele é de outra linha. */
function letrasEmbaixo(t: TextoDaPagina, l: Linha, q: Quadro, regua: Regua): [number, number] | null {
  const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
  const cantos = [q.x1, q.x2].flatMap((x) => [q.y1, q.y2].map((y) => ({ aoLongo: x * cos + y * sen, acima: y * cos - x * sen })));
  const pontas = (v: number[]) => [Math.min(...v), Math.max(...v)] as const;
  const [de, ate] = pontas(cantos.map((c) => c.aoLongo));
  const [baixo, alto] = pontas(cantos.map((c) => c.acima));
  const meio = (l.baixo + l.alto) / 2;
  if (meio < baixo || meio > alto || ate <= l.de || de >= l.ate) return null;
  const letra = (x: number) => letraNoPonto({ ...t, linhas: [l], blocos: [{ ...t.blocos[l.bloco]!, linhas: [l] }] }, { x: x * cos - meio * sen, y: x * sen + meio * cos }, regua)!;
  const [a, b] = [letra(de), letra(ate)];
  return b > a ? [a, b] : null;
}

/** `respondidas`: as que alguém respondeu. Mesmo sem comentário, há o que ler nelas. */
export function marcados(t: TextoDaPagina, anotacoes: readonly Anotacao[], regua: Regua, respondidas: ReadonlySet<string> = new Set()): Trechinho[] {
  return anotacoes.flatMap((a) => {
    if (a.tipo !== "grifo" && a.tipo !== "sublinhado") return [];
    const letras = a.quadros.flatMap((q) => t.linhas.flatMap((l) => letrasEmbaixo(t, l, q, regua) ?? []));
    if (!letras.length) return [];
    const comentado = !!a.comentario.trim() || respondidas.has(a.id);
    const [oque, fim] = a.tipo === "sublinhado" ? ["sublinhado", "fim do sublinhado"] : a.cor ? [`grifo ${NOME_DA_COR[a.cor]}`, "fim do grifo"] : ["comentado", "fim do trecho comentado"];
    return [{ de: Math.min(...letras), ate: Math.max(...letras), comeca: comentado && oque !== "comentado" ? `${oque}, comentado` : oque, acaba: fim }];
  });
}
