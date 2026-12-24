// A ESTRUTURA QUE O PDF TRAZ POR DENTRO (títulos, listas, tabelas, o texto das figuras), passada para o contrato. O PDF.js a
// dá como uma árvore, e cada folha dela é uma marca que também aparece no meio do texto: é por ela que se sabe o que é de quem.
import type { Estrutura, Marcado } from "../../contratos/pdf.ts";
import { viraTrecho, type Pedaco } from "./trechos.ts";

/** O que se usa de um nó da árvore do PDF.js, e da folha dela. */
export interface No {
  role: string;
  alt?: string;
  scope?: string;
  children: readonly (No | { type: string; id: string })[];
}
/** O que vem no meio dos pedaços de texto quando se pede com as marcas. */
export type ComMarcas = Pedaco | { type: string; id?: string | null };

/** De que trecho até que trecho vai cada marca. A marca que abre dentro de outra não tira os trechos dela. */
function trechosDasMarcas(pedacos: readonly ComMarcas[]) {
  const marcas = new Map<string, [number, number]>();
  const abertas: (string | null)[] = [];
  let trechos = 0;
  for (const p of pedacos) {
    if ("str" in p) {
      if (!viraTrecho(p)) continue;
      const dela = abertas.findLast((id) => id !== null);
      if (dela) marcas.set(dela, [marcas.get(dela)?.[0] ?? trechos, trechos + 1]);
      trechos++;
    } else if (p.type === "endMarkedContent") abertas.pop();
    else abertas.push(p.id ?? null);
  }
  return { marcas, trechos };
}

export function emEstrutura(raiz: No, pedacos: readonly ComMarcas[]): Estrutura {
  const { marcas, trechos } = trechosDasMarcas(pedacos);
  const passa = (no: No): Marcado => ({
    papel: no.role,
    ...(no.alt?.trim() ? { descricao: no.alt.trim() } : {}),
    ...(no.scope === "Row" ? { tituloDe: "linha" as const } : no.scope ? { tituloDe: "coluna" as const } : {}),
    filhos: no.children.flatMap((f): Marcado["filhos"] => {
      if ("role" in f) return [passa(f)];
      const dela = f.type === "content" ? marcas.get(f.id) : undefined;
      return dela ? [{ trechos: dela }] : [];
    }),
  });
  return { raiz: passa(raiz), trechos };
}
