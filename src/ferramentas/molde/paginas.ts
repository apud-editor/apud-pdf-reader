// "SÓ ALGUMAS": as páginas que a pessoa escreve ("1-3, 7") e as que ela marca clicando são a mesma coisa.

export interface Lidas {
  /** Com erro, as que deu para entender: as marcas na mesa não somem enquanto a pessoa corrige. */
  paginas: number[];
  erro?: string;
}

/** Aceita "1-3, 7", "1 a 3; 7", "3-1" e espaços a mais. Vazio é nenhuma. Devolve em ordem e sem repetir. */
export function lerPaginas(texto: string, total: number): Lidas {
  const escolhidas = new Set<number>();
  let erro: string | undefined;
  // "1 - 3" e "1 a 3" viram "1-3" antes de separar, porque o espaço também separa.
  const pedacos = texto.trim().replace(/(\d)(?:\s*[-–—]\s*|\s+(?:a|até)\s+)(?=\d)/gi, "$1-").split(/[\s,;]+(?:e[\s,;]+)?/i);
  for (const pedaco of pedacos) {
    if (!pedaco) continue;
    const [, um, outro = um] = /^(\d+)(?:-(\d+))?$/.exec(pedaco) ?? [];
    if (!um || !outro) {
      erro ??= "Escreva assim: 1-3, 7.";
      continue;
    }
    const de = Math.min(+um, +outro);
    const ate = Math.max(+um, +outro);
    if (ate > total) erro ??= total === 1 ? "Este PDF só tem uma página." : `Este PDF vai até a página ${total}.`;
    if (de < 1) erro ??= "A primeira página é a 1.";
    for (let n = Math.max(1, de); n <= Math.min(ate, total); n++) escolhidas.add(n);
  }
  return { paginas: [...escolhidas].sort((a, b) => a - b), ...(erro && { erro }) };
}

/** [1, 2, 3, 7] vira "1-3, 7". */
export function escreverPaginas(paginas: Iterable<number>): string {
  const emOrdem = [...new Set(paginas)].sort((a, b) => a - b);
  const faixas: [number, number][] = [];
  for (const n of emOrdem) {
    const ultima = faixas.at(-1);
    if (ultima?.[1] === n - 1) ultima[1] = n;
    else faixas.push([n, n]);
  }
  return faixas.map(([de, ate]) => (de === ate ? `${de}` : `${de}-${ate}`)).join(", ");
}

export const todasAsPaginas = (total: number) => Array.from({ length: total }, (_, i) => i + 1);
