// Os links de uma página, prontos para a tela: o nome de cada um (o que está escrito embaixo dele) e quais são só a
// continuação do anterior, quando um link quebra a linha.
import type { Link, Quadro } from "../../contratos/pdf.ts";
import { posicao, type Regua, type TextoDaPagina } from "../texto/linhas.ts";

export type LinkNaFolha = Link & { texto: string; continua: boolean };

const mesmoAlvo = (a: Link, b: Link) =>
  a.tipo === "fora" ? b.tipo === "fora" && a.endereco === b.endereco : b.tipo === "dentro" && JSON.stringify(a.lugar) === JSON.stringify(b.lugar);

/** O que está escrito dentro de um quadro. */
export function textoNoQuadro(t: TextoDaPagina, q: Quadro, regua: Regua): string {
  let saida = "";
  for (const l of t.linhas) {
    const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
    const cantos = [[q.x1, q.y1], [q.x2, q.y1], [q.x1, q.y2], [q.x2, q.y2]].map(([x = 0, y = 0]) => ({ x: x * cos + y * sen, y: y * cos - x * sen }));
    const [de, ate] = [Math.min(...cantos.map((c) => c.x)), Math.max(...cantos.map((c) => c.x))];
    const [baixo, alto] = [Math.min(...cantos.map((c) => c.y)), Math.max(...cantos.map((c) => c.y))];
    if (Math.min(alto, l.alto) - Math.max(baixo, l.baixo) < 0.5 * Math.min(alto - baixo, l.alto - l.baixo)) continue;
    let daqui = "";
    for (const p of l.partes) {
      if (p.ate <= de || p.de >= ate) continue;
      for (let i = 0; i < p.texto.length; i++) {
        const meio = (posicao(p, i, regua) + posicao(p, i + 1, regua)) / 2;
        if (meio >= de && meio <= ate) daqui += p.texto[i];
      }
    }
    if (daqui.trim()) saida += `${saida && !/\s$/.test(saida) ? " " : ""}${daqui}`;
  }
  return saida.replace(/\s+/g, " ").trim();
}

export function prepararLinks(links: readonly Link[], texto: TextoDaPagina | null, regua: Regua): LinkNaFolha[] {
  const prontos: LinkNaFolha[] = [];
  let primeiro: LinkNaFolha | null = null;
  for (const [i, l] of links.entries()) {
    const continua = i > 0 && mesmoAlvo(links[i - 1]!, l);
    const pronto: LinkNaFolha = { ...l, continua, texto: texto ? textoNoQuadro(texto, l.quadro, regua) : "" };
    if (continua && primeiro) primeiro.texto = `${primeiro.texto} ${pronto.texto}`.trim();
    else primeiro = pronto;
    prontos.push(pronto);
  }
  return prontos;
}

/** O endereço, se é de um tipo que se pode abrir. */
export function enderecoSeguro(endereco: string): URL | null {
  try {
    const url = new URL(endereco);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}
