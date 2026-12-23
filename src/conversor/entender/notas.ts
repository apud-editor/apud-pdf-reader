// As notas de rodapé: o texto pequeno no pé da página, chamado por um número no alto da linha, vira nota do Word.
import type { Pedaco } from "../ler/tipos.ts";
import type { PaginaEmBlocos, TextoColocado } from "./blocos.ts";
import { linhasNaOrdem, type Linha } from "./linhas.ts";
import { textoDaLinha } from "./paragrafos.ts";

export interface NotaAchada {
  numero: number;
  pagina: number;
  textos: TextoColocado[];
  chamada: Pedaco;
}

const noAlto = (p: Pedaco, l: Linha) => p.tamanho <= l.tamanho * 0.85 && p.base < l.base - l.tamanho * 0.1;

export interface Notas {
  achadas: NotaAchada[];
  inicio: number;
  porPagina: boolean;
}

const NENHUMA: Notas = { achadas: [], inicio: 1, porPagina: false };

/** Acha as notas e as tira do texto. Na dúvida, deixa tudo como estava. */
export function acharNotas(paginas: PaginaEmBlocos[], corpo: number): Notas {
  const achadas: NotaAchada[] = [];
  const tirar = new Map<PaginaEmBlocos, Set<TextoColocado>>();
  for (const pg of paginas) {
    const textos = pg.colocados.filter((c): c is TextoColocado => c.tipo === "texto");
    const doPe: TextoColocado[] = [];
    for (let i = textos.length - 1; i >= 0; i--) {
      const t = textos[i]!;
      if (t.papel !== "nota" && (t.cru.linhas[0]!.tamanho > corpo * 0.93 || t.quadro || t.papel === "titulo")) break;
      doPe.unshift(t);
    }
    const chamadas = new Map<string, Pedaco>();
    for (const t of textos) if (!doPe.includes(t)) for (const l of t.cru.linhas) for (const p of l.pedacos) if (/^\d{1,3}$/.test(p.texto.trim()) && noAlto(p, l) && !chamadas.has(p.texto.trim())) chamadas.set(p.texto.trim(), p);
    let aberta: NotaAchada | null = null;
    for (const t of doPe) {
      const m = (t.rotulo ? `${t.rotulo} ` : "").concat(textoDaLinha(t.cru.linhas[0]!)).match(/^(\d{1,3})(?=[\s.)\p{L}"“«(])/u);
      const chamada = m ? chamadas.get(m[1]!) : undefined;
      if (chamada) {
        achadas.push((aberta = { numero: Number(m![1]), pagina: t.pagina, textos: [t], chamada }));
        chamadas.delete(m![1]!);
      } else if (aberta) aberta.textos.push(t);
      else continue;
      if (!tirar.has(pg)) tirar.set(pg, new Set());
      tirar.get(pg)!.add(t);
    }
  }
  if (!achadas.length) return NENHUMA;
  const seguidas = achadas.every((n, i) => i === 0 || n.numero === achadas[i - 1]!.numero + 1);
  const porPagina = !seguidas && achadas.every((n, i) => (i === 0 || achadas[i - 1]!.pagina !== n.pagina ? n.numero === 1 : n.numero === achadas[i - 1]!.numero + 1));
  if (!seguidas && !porPagina) return NENHUMA;
  achadas.forEach((n, i) => (n.chamada.nota = i));
  for (const [pg, fora] of tirar) pg.colocados = pg.colocados.filter((c) => c.tipo !== "texto" || !fora.has(c));
  for (const n of achadas) limparNumero(n.textos[0]!);
  return { achadas, inicio: porPagina ? 1 : achadas[0]!.numero, porPagina };
}

function limparNumero(t: TextoColocado): void {
  t.cru.marcador = null;
  if (t.rotulo && /^\d/.test(t.rotulo)) {
    t.rotulo = null;
    return;
  }
  const l = t.cru.linhas[0]!;
  const p = l.pedacos[0]!;
  const n = p.texto.match(/^\s*\d{1,3}[.)]?\s*/)?.[0].length ?? 0;
  if (n >= p.texto.length) l.pedacos = l.pedacos.slice(1);
  else l.pedacos = [{ ...p, texto: p.texto.slice(n), xs: p.xs.slice(n) }, ...l.pedacos.slice(1)];
  if (l.pedacos[0]) t.cru.linhas[0] = linhasNaOrdem(l.pedacos)[0] ?? l;
}
