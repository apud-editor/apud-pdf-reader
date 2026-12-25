// Os links de uma página, prontos para a tela: o nome de cada um (o que está escrito embaixo dele) e quais são só a
// continuação do anterior, quando um link quebra a linha.
import type { Link, Quadro } from "../../contratos/pdf.ts";
import { posicao, type Linha, type Regua, type TextoDaPagina } from "../texto/linhas.ts";

export type LinkNaFolha = Link & { texto: string; continua: boolean };

const mesmoAlvo = (a: Link, b: Link) =>
  a.tipo === "fora" ? b.tipo === "fora" && a.endereco === b.endereco : b.tipo === "dentro" && JSON.stringify(a.lugar) === JSON.stringify(b.lugar);

/** Um quadro nas medidas de uma linha: de onde até onde vai ao longo dela, e a altura. */
function naLinha(q: Quadro, angulo: number) {
  const [cos, sen] = [Math.cos(angulo), Math.sin(angulo)];
  const cantos = [[q.x1, q.y1], [q.x2, q.y1], [q.x1, q.y2], [q.x2, q.y2]].map(([x = 0, y = 0]) => ({ x: x * cos + y * sen, y: y * cos - x * sen }));
  const [xs, ys] = [cantos.map((c) => c.x), cantos.map((c) => c.y)];
  return { de: Math.min(...xs), ate: Math.max(...xs), baixo: Math.min(...ys), alto: Math.max(...ys) };
}

/** Uma linha que passa por um quadro: o que dela está dentro, e o que vem antes e depois. */
interface Escrito {
  linha: Linha;
  antes: string;
  dentro: string;
  depois: string;
}

function escritoEm(t: TextoDaPagina, q: Quadro, regua: Regua): Escrito[] {
  return t.linhas.flatMap((linha): Escrito[] => {
    const { de, ate, baixo, alto } = naLinha(q, linha.angulo);
    if (Math.min(alto, linha.alto) - Math.max(baixo, linha.baixo) < 0.5 * Math.min(alto - baixo, linha.alto - linha.baixo)) return [];
    const e = { linha, antes: "", dentro: "", depois: "" };
    for (const p of linha.partes) {
      if (p.ate <= de) e.antes += p.texto;
      else if (p.de >= ate) e.depois += p.texto;
      else for (let i = 0; i < p.texto.length; i++) {
        const meio = (posicao(p, i, regua) + posicao(p, i + 1, regua)) / 2;
        e[meio < de ? "antes" : meio > ate ? "depois" : "dentro"] += p.texto[i];
      }
    }
    return e.dentro.trim() ? [e] : [];
  });
}

/** O que está escrito embaixo do link. */
const textoDe = (escritos: readonly Escrito[]) => escritos.reduce((t, { dentro }) => t + (t && !/\s$/.test(t) ? " " : "") + dentro, "").replace(/\s+/g, " ").trim();

/** O primeiro vai até o fim da linha, e o segundo começa a linha seguinte: é um link só, que não coube na linha. */
function continuaNa(t: TextoDaPagina, a: Escrito | undefined, b: Escrito | undefined): boolean {
  if (!a || !b || a.depois.trim() || b.antes.trim()) return false;
  const altura = Math.max(a.linha.alto - a.linha.baixo, b.linha.alto - b.linha.baixo);
  const desceu = a.linha.baixo - b.linha.baixo;
  // A linha seguinte está logo abaixo, ou no alto da outra coluna.
  const seguinte = t.linhas.indexOf(b.linha) === t.linhas.indexOf(a.linha) + 1;
  return seguinte ? Math.abs(desceu) > altura * 0.5 : desceu > altura * 0.5 && desceu < altura * 2.6;
}

export function prepararLinks(links: readonly Link[], texto: TextoDaPagina | null, regua: Regua): LinkNaFolha[] {
  const prontos: LinkNaFolha[] = [];
  let primeiro: LinkNaFolha | null = null;
  let antes: Escrito[] = [];
  for (const [i, l] of links.entries()) {
    const escritos = texto ? escritoEm(texto, l.quadro, regua) : [];
    const continua = i > 0 && !!texto && mesmoAlvo(links[i - 1]!, l) && continuaNa(texto, antes.at(-1), escritos[0]);
    const pronto: LinkNaFolha = { ...l, continua, texto: textoDe(escritos) };
    if (continua && primeiro) primeiro.texto = `${primeiro.texto} ${pronto.texto}`.trim();
    else primeiro = pronto;
    prontos.push(pronto);
    antes = escritos;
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
