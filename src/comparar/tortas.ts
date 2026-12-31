// O TEXTO ATRAVESSADO: uma marca-d'água, um carimbo. A leitura entrega uma letra de cada vez; aqui elas voltam a ser uma linha.
import type { Linha } from "../conversor/entender/linhas.ts";
import type { Pedaco } from "../conversor/ler/tipos.ts";

/** Em cada linha, os pedaços que seguem um do outro no mesmo rumo. */
export function linhasTortas(pedacos: readonly Pedaco[]): Linha[] {
  const saida: Linha[] = [];
  for (const p of pedacos.filter((o) => o.torto)) {
    const linha = saida.at(-1);
    const antes = linha?.pedacos.at(-1);
    const vao = antes ? longeDoFim(antes, p) : Infinity;
    if (!linha || !antes || vao > p.tamanho * 0.9) {
      saida.push({ x1: p.xs[0]!, x2: p.xs.at(-1)!, y1: p.base - p.tamanho, y2: p.base, base: p.base, tamanho: p.tamanho, pedacos: [p] });
      continue;
    }
    const x = p.xs[0]!;
    if (vao > p.tamanho * 0.15) linha.pedacos.push({ ...p, texto: " ", xs: [x, x] });
    linha.pedacos.push(p);
    Object.assign(linha, { x1: Math.min(linha.x1, x), x2: Math.max(linha.x2, p.xs.at(-1)!), y1: Math.min(linha.y1, p.base - p.tamanho), y2: Math.max(linha.y2, p.base) });
  }
  return saida;
}

/** De onde uma acaba até onde a outra começa. De outro tamanho, ou para outro lado, não é a mesma linha. */
function longeDoFim(antes: Pedaco, p: Pedaco): number {
  const angulo = antes.angulo ?? 0;
  if (Math.abs(angulo - (p.angulo ?? 0)) > 0.01 || Math.abs(antes.tamanho - p.tamanho) > 0.5) return Infinity;
  const anda = antes.xs.at(-1)! - antes.xs[0]!;
  return Math.hypot(antes.xs[0]! + anda * Math.cos(angulo) - p.xs[0]!, antes.base + anda * Math.sin(angulo) - p.base);
}
