// A ORDEM DE LEITURA dentro de uma página. Quem sabe a ordem é o texto da própria página: numa página em duas colunas,
// o alto da segunda vem depois do pé da primeira. Sem texto (PDF escaneado), vale a altura em que a pessoa a vê.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import { quadroNaTela } from "../../leitura/medidas.ts";
import { copiarPagina } from "../../leitura/texto/copiar.ts";
import { letraNoPonto, type Linha, type Regua, type TextoDaPagina } from "../../leitura/texto/linhas.ts";

/** O que se sabe de uma página. Nulo enquanto não se leu, ou quando ela não abriu. */
export interface DaPagina {
  pagina: Pagina;
  texto: TextoDaPagina;
}

export const quadrosDe = (a: Anotacao): readonly Quadro[] => ("quadros" in a ? a.quadros : "quadro" in a ? [a.quadro] : []);

const meio = (q: Quadro) => ({ x: (q.x1 + q.x2) / 2, y: (q.y1 + q.y2) / 2 });

/** O quadro como a linha o vê: deitado, ao longo dela, mesmo numa página girada. */
function noRumoDa(l: Linha, q: Quadro) {
  const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
  const cantos = [
    [q.x1, q.y1],
    [q.x2, q.y1],
    [q.x1, q.y2],
    [q.x2, q.y2],
  ].map(([x = 0, y = 0]) => ({ x: x * cos + y * sen, y: y * cos - x * sen }));
  const [xs, ys] = [cantos.map((c) => c.x), cantos.map((c) => c.y)];
  return { de: Math.min(...xs), ate: Math.max(...xs), baixo: Math.min(...ys), alto: Math.max(...ys) };
}

/** Onde uma figura (ou o que se escreveu no branco) entra no texto: antes do que cobre, ou logo depois da linha de cima. */
function entreAsLinhas(t: TextoDaPagina, q: Quadro, regua: Regua): number {
  let dentro = Infinity;
  let deCima: { vao: number; onde: number } | null = null;
  let deBaixo: { vao: number; onde: number } | null = null;
  for (const l of t.linhas) {
    const r = noRumoDa(l, q);
    if (l.ate <= r.de || l.de >= r.ate) continue;
    const altura = (l.baixo + l.alto) / 2;
    if (altura < r.alto && altura > r.baixo) dentro = Math.min(dentro, l.desvio - 0.5);
    else if (altura >= r.alto && altura - r.alto < (deCima?.vao ?? Infinity)) deCima = { vao: altura - r.alto, onde: l.desvio + l.tamanho - 0.5 };
    else if (altura <= r.baixo && r.baixo - altura < (deBaixo?.vao ?? Infinity)) deBaixo = { vao: r.baixo - altura, onde: l.desvio - 0.5 };
  }
  if (dentro !== Infinity) return dentro;
  return deCima?.onde ?? deBaixo?.onde ?? letraNoPonto(t, meio(q), regua) ?? 0;
}

/** Quem vem antes tem o primeiro número menor; no empate, o segundo. */
function lugarNaLeitura(a: Anotacao, da: DaPagina | null, regua: Regua): [number, number] {
  const quadros = quadrosDe(a);
  // A anotação solta é da página inteira: vem no alto dela.
  if (!quadros.length) return [-Infinity, Date.parse(a.criadaEm) || 0];
  if (!da) return [-Math.max(...quadros.map((q) => q.y2)), quadros[0]!.x1];
  const naTela = quadros.map((q) => quadroNaTela(da.pagina, 1, q));
  const alto = Math.min(...naTela.map((c) => c.top));
  const lado = Math.min(...naTela.map((c) => c.left));
  if (!da.texto.linhas.length) return [alto, lado];
  if (a.tipo === "grifo" || a.tipo === "sublinhado") {
    return [Math.min(...quadros.map((q) => letraNoPonto(da.texto, meio(q), regua) ?? 0)), lado];
  }
  return [entreAsLinhas(da.texto, quadros[0]!, regua), alto];
}

export function emOrdem(anotacoes: readonly Anotacao[], da: DaPagina | null, regua: Regua): Anotacao[] {
  return anotacoes
    .map((a) => ({ a, onde: lugarNaLeitura(a, da, regua) }))
    .sort((x, y) => (x.onde[0] === y.onde[0] ? 0 : x.onde[0] - y.onde[0]) || x.onde[1] - y.onde[1])
    .map((x) => x.a);
}

/**
 * O texto embaixo dos quadros. As anotações de outros programas não trazem o trecho escrito: só dizem onde ele está.
 */
export function trechoNosQuadros(t: TextoDaPagina, quadros: readonly Quadro[], regua: Regua): string {
  const pedacos: [number, number][] = [];
  for (const q of quadros) {
    const centro = meio(q);
    const letra = letraNoPonto(t, centro, regua);
    if (letra === null) continue;
    const linha = t.linhas.findLast((l) => l.desvio <= letra)!;
    const [cos, sen] = [Math.cos(linha.angulo), Math.sin(linha.angulo)];
    const metade = Math.max(0, (Math.abs(cos) * (q.x2 - q.x1) + Math.abs(sen) * (q.y2 - q.y1)) / 2 - 0.5);
    const ponta = (sentido: number) => letraNoPonto(t, { x: centro.x + sentido * metade * cos, y: centro.y + sentido * metade * sen }, regua)!;
    pedacos.push([ponta(-1), ponta(1)]);
  }
  pedacos.sort((a, b) => a[0] - b[0]);
  const seguidos: [number, number][] = [];
  for (const [de, ate] of pedacos) {
    const ultimo = seguidos.at(-1);
    // Entre o fim de uma linha e o começo da outra pode haver um espaço.
    if (ultimo && de - ultimo[1] <= 2) ultimo[1] = Math.max(ultimo[1], ate);
    else seguidos.push([de, ate]);
  }
  return seguidos.map(([de, ate]) => copiarPagina(t, de, ate).trim()).filter(Boolean).join(" ");
}
