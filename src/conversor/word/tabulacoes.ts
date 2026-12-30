// AS PARADAS DA TECLA TAB: cada uma vai até a próxima parada, e só depois de medir o que há antes dela se sabe onde ela está.
import type { Paragrafo, Parada } from "./estilos.ts";
import { PT, px } from "./tipos.ts";

export interface ComParadas {
  e: HTMLElement;
  p: Paragrafo;
  /** Quanto cabe, em pontos, da margem à margem. */
  largura: number;
}

const GUIAS: Record<string, string> = { dot: ".", middleDot: "·", hyphen: "-", underscore: "_", heavy: "_" };
const larguraDaGuia = new Map<string, number>();

function proxima(x: number, { p, largura }: ComParadas, deSempre: number, primeiraLinha: boolean): Parada {
  const certa = (p.paradas ?? []).filter((t) => t.tipo !== "clear" && t.tipo !== "bar" && t.onde > x + 0.1).sort((a, b) => a.onde - b.onde)[0];
  const esquerda = p.esquerda ?? 0;
  // Num recuo pendurado, o começo do texto é uma parada que ninguém escreveu.
  if (primeiraLinha && (p.primeira ?? 0) < 0 && x < esquerda - 0.1 && (!certa || esquerda < certa.onde)) return { onde: esquerda, tipo: "left" };
  if (certa) return certa;
  const direita = largura - (p.direita ?? 0);
  const onde = (Math.floor((x + 0.1) / deSempre) + 1) * deSempre;
  return { onde: x < direita && onde > direita + 0.5 ? direita : onde, tipo: "left" };
}

export function resolverParadas(todos: ComParadas[], deSempre: number) {
  const com = todos.flatMap((c) => {
    const abas = [...c.e.querySelectorAll<HTMLElement>(".t")].filter((t) => t.closest("p,h1,h2,h3,h4,h5,h6") === c.e);
    return abas.length ? [{ ...c, abas }] : [];
  });
  for (const c of com) for (const t of c.abas) {
    t.style.width = "0";
    t.textContent = "";
  }
  const maximo = Math.max(0, ...com.map((c) => c.abas.length));
  const alcance = new Range();
  for (let n = 0; n < maximo; n++) {
    // Primeiro se lê tudo, depois se escreve: assim a página se mede uma vez só por rodada.
    const contas = com.flatMap((c) => {
      const t = c.abas[n];
      if (!t) return [];
      const caixa = c.e.getBoundingClientRect();
      // O de borda tem o recuo na caixa de dentro.
      const origem = caixa.left - (c.e.style.marginLeft ? 0 : (c.p.esquerda ?? 0) * PT);
      const aqui = t.getBoundingClientRect();
      const x = (aqui.left - origem) / PT;
      const primeiraLinha = aqui.top < caixa.top + parseFloat(getComputedStyle(c.e).paddingTop) + aqui.height * 0.8;
      let parada = t.dataset.propria ? daPagina(t.dataset.propria, c) : proxima(x, c, deSempre, primeiraLinha);
      const direita = c.largura - (c.p.direita ?? 0);
      if (parada.tipo !== "left" && parada.onde > direita && parada.onde < direita + 3) parada = { ...parada, onde: direita };
      let depois = 0;
      if (parada.tipo !== "left") {
        // Quanto mede o que vem depois, até a próxima parada ou o fim.
        alcance.setStartAfter(t);
        const fim = c.abas[n + 1];
        const quebra = [...c.e.querySelectorAll("br")].find((b) => t.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        const limite = fim && quebra ? (fim.compareDocumentPosition(quebra) & Node.DOCUMENT_POSITION_FOLLOWING ? fim : quebra) : (fim ?? quebra);
        if (limite) alcance.setEndBefore(limite);
        else alcance.setEndAfter(c.e.lastChild!);
        if (parada.tipo === "decimal") {
          const virgula = primeiraVirgula(alcance);
          if (virgula) alcance.setEnd(...virgula);
        }
        const rs = [...alcance.getClientRects()].filter((r) => r.width > 0);
        const linha = rs.filter((r) => r.top < aqui.bottom && r.bottom > aqui.top);
        if (linha.length) depois = (Math.max(...linha.map((r) => r.right)) - aqui.right) / PT;
      }
      const largura = Math.max(0, parada.onde - x - (parada.tipo === "right" || parada.tipo === "decimal" ? depois : parada.tipo === "center" ? depois / 2 : 0));
      const passa = parada.tipo !== "left" && parada.onde > direita + 0.05 && caixa.height < aqui.height * 1.9 ? parada.onde - c.largura : 0;
      return [{ t, c, largura: parada.tipo === "left" && x + largura > direita ? Math.max(0, Math.min(largura, direita - x)) : largura, guia: parada.guia, passa }];
    });
    for (const { t, c, largura, guia, passa } of contas) {
      if (passa) c.e.style.marginRight = px(-passa);
      t.style.width = px(largura);
      if (guia && guia !== "none") encherGuia(t, GUIAS[guia] ?? ".", largura);
      else if (t.dataset.risco !== undefined) t.textContent = "\u00a0".repeat(Math.ceil(largura / 2) + 1);
    }
  }
}

/** A de um cabeçalho novo: alinhada à margem, e não a uma medida. */
function daPagina(como: string, c: ComParadas): Parada {
  const [alinhar, , guia] = como.split("|");
  return { onde: alinhar === "center" ? c.largura / 2 : alinhar === "right" ? c.largura : 0, tipo: alinhar === "center" || alinhar === "right" ? alinhar : "left", guia: guia ?? undefined };
}

function primeiraVirgula(alcance: Range): [Node, number] | null {
  const anda = document.createTreeWalker(alcance.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  for (let n = anda.nextNode(); n; n = anda.nextNode()) {
    if (!alcance.intersectsNode(n)) continue;
    const i = (n.nodeValue ?? "").search(/,\d|,$|\.\d+$/);
    if (i >= 0) return [n, i];
  }
  return null;
}

/** Os pontinhos: quantos couberem inteiros, encostados na parada, para ficarem alinhados de uma linha para a outra. */
function encherGuia(t: HTMLElement, qual: string, largura: number) {
  const chave = `${t.className}|${qual}`;
  let cada = larguraDaGuia.get(chave);
  if (!cada) {
    const m = t.ownerDocument.createElement("span");
    m.className = t.className.replace(/^t /, "");
    m.style.cssText = "position:absolute;white-space:pre;visibility:hidden";
    m.textContent = qual.repeat(100);
    t.parentElement!.append(m);
    cada = m.getBoundingClientRect().width / 100 / PT;
    m.remove();
    if (cada > 0) larguraDaGuia.set(chave, cada);
  }
  t.textContent = cada > 0 ? qual.repeat(Math.max(0, Math.floor(largura / cada - 0.3))) : "";
}
export const esquecerGuias = () => larguraDaGuia.clear();
