// ONDE UMA PÁGINA ACABA: parte uma coluna cheia em duas, na linha certa, sem deixar uma linha sozinha nem um título no pé.
import { PT, type Info } from "./tipos.ts";

export type Infos = WeakMap<Element, Info>;

const PARAGRAFO = /^(P|H[1-6])$/;
export const eParagrafo = (e: Element) => PARAGRAFO.test(e.tagName);
const recheio = (e: Element, qual: "paddingTop" | "paddingBottom") => parseFloat(getComputedStyle(e)[qual]) || 0;

/** O fim do que se vê: o espaço depois de um parágrafo pode passar da margem. */
export const fimDe = (e: Element): number => e.getBoundingClientRect().bottom - (eParagrafo(e) ? recheio(e, "paddingBottom") : 0);

export interface Linha {
  topo: number;
  base: number;
}

/** As linhas de um parágrafo, como ficaram. */
export function linhasDe(p: Element, info: Info | undefined): Linha[] {
  const caixa = p.getBoundingClientRect();
  const [cima, baixo] = [caixa.top + recheio(p, "paddingTop"), caixa.bottom - recheio(p, "paddingBottom")];
  const regra = info?.p?.linha;
  if (regra?.regra === "exact") {
    const v = regra.valor * PT;
    const n = Math.max(1, Math.round((baixo - cima) / v));
    return Array.from({ length: n }, (_, i) => ({ topo: cima + i * v, base: cima + (i + 1) * v }));
  }
  const alcance = new Range();
  alcance.selectNodeContents(p);
  const rs = [...alcance.getClientRects()].filter((r) => r.height > 1).sort((a, b) => a.top - b.top || a.bottom - b.bottom);
  const linhas: Linha[] = [];
  for (const r of rs) {
    const l = linhas.at(-1);
    // Encostada na de antes não é a mesma: é preciso que uma entre na outra.
    if (l && Math.min(l.base, r.bottom) - r.top > Math.min(r.height, l.base - l.topo) * 0.4) l.base = Math.max(l.base, r.bottom);
    else linhas.push({ topo: r.top, base: r.bottom });
  }
  if (!linhas.length) return [{ topo: cima, base: baixo }];
  linhas[0]!.topo = cima;
  linhas.at(-1)!.base = baixo;
  return linhas;
}

/** Onde o texto da linha acaba. O que o espaço entre linhas põe embaixo dela pode passar da margem. */
function fimDoTexto({ topo, base }: Linha, info: Info | undefined): number {
  const regra = info?.p?.linha;
  return regra?.regra === "auto" && regra.valor > 1 ? topo + (base - topo) / regra.valor : base;
}
/** Onde acaba o texto da linha em que está o número de uma nota. */
export function fimDaLinhaDe(marca: Element, infos: Infos): number {
  const r = marca.getBoundingClientRect();
  const p = marca.closest("p,h1,h2,h3,h4,h5,h6");
  const linha = p && linhasDe(p, infos.get(p)).find((l) => (r.top + r.bottom) / 2 < l.base);
  return linha ? fimDoTexto(linha, infos.get(p)) : r.bottom;
}
const passaDe = (e: HTMLElement, limite: number, infos: Infos) => {
  // Um desenho preso à página não empurra ninguém; dos outros conta o desenho, e não o respiro em volta dele.
  if (e.classList.contains("flut")) return e.dataset.fixo === undefined && Math.max(...[...e.children].map((x) => x.getBoundingClientRect().bottom)) > limite + 1;
  return fimDe(e) > limite + 1 && (!eParagrafo(e) || fimDoTexto(linhasDe(e, infos.get(e)).at(-1)!, infos.get(e)) > limite + 1);
};

/** O ponto do texto em que começa a primeira linha abaixo de `y`. */
function comecoDaLinha(p: Element, y: number): [Node, number] | null {
  const anda = document.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => {
    if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
    const e = n as Element;
    return e.matches(".naLinha,.t,math,.rotulo,.solto") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  });
  const alcance = new Range();
  let dentro: Element | null = null;
  for (let n = anda.nextNode(); n; n = anda.nextNode()) {
    // O que há dentro de uma figura ou de um número de lista vai inteiro com ela.
    if (dentro?.contains(n)) continue;
    if (n.nodeType !== Node.TEXT_NODE) {
      dentro = n as Element;
      const r = dentro.getBoundingClientRect();
      if ((r.top + r.bottom) / 2 >= y && !(r.height === 0 && r.top <= y + 1)) return [n.parentNode!, [...n.parentNode!.childNodes].indexOf(n as ChildNode)];
      continue;
    }
    const tamanho = n.nodeValue!.length;
    if (!tamanho) continue;
    alcance.selectNodeContents(n);
    const rs = alcance.getClientRects();
    const ultimo = rs[rs.length - 1];
    if (!ultimo || (ultimo.top + ultimo.bottom) / 2 < y) continue;
    let [a, b] = [0, tamanho];
    // O primeiro caractere que já está embaixo.
    while (a < b) {
      const meio = (a + b) >> 1;
      // Um acento que se junta à letra não tem lugar próprio: vale o da próxima que tiver.
      let r: DOMRect | undefined;
      for (let q = meio; q < b && !r; q++) {
        alcance.setStart(n, meio);
        alcance.setEnd(n, q + 1);
        r = [...alcance.getClientRects()].at(-1);
      }
      if (r && (r.top + r.bottom) / 2 >= y) b = meio;
      else a = meio + 1;
    }
    if (a < tamanho) return [n, a];
  }
  return null;
}

/** Leva daí em diante para um parágrafo novo, que continua o primeiro. */
function partir(p: HTMLElement, y: number, infos: Infos): HTMLElement | null {
  const ponto = comecoDaLinha(p, y);
  if (!ponto) return null;
  const alcance = new Range();
  alcance.setStart(...ponto);
  alcance.setEndAfter(p.lastChild!);
  const resto = alcance.extractContents();
  // O índice do PDF não repete um título partido.
  const novo = p.ownerDocument.createElement("p");
  novo.className = p.className;
  novo.style.cssText = p.style.cssText;
  novo.append(resto);
  novo.style.textIndent = "0";
  novo.style.paddingTop = "0";
  p.style.paddingBottom = "0";
  if (getComputedStyle(p).textAlign === "justify") {
    novo.style.textAlignLast = p.style.textAlignLast;
    p.style.textAlignLast = "justify";
  }
  for (const caixa of [p, novo].map((e) => (e.firstElementChild instanceof HTMLElement && e.childNodes.length === 1 && e.firstElementChild.style.display === "block" ? e.firstElementChild : null))) {
    if (!caixa) continue;
    if (caixa.parentElement === p) Object.assign(caixa.style, { borderBottom: "none", paddingBottom: "0" });
    else Object.assign(caixa.style, { borderTop: "none", paddingTop: "0", textIndent: "0" });
  }
  infos.set(novo, { ...infos.get(p), quebraAntes: false, continua: true });
  return novo;
}

/** A última linha de um parágrafo justificado não se estica nem se aperta: os espaços dela são os de sempre. */
export function soltarAsUltimas(blocos: Element[], infos: Infos) {
  const todos = blocos.flatMap((b) => [...(b.matches(".aperta") ? [b as HTMLElement] : []), ...b.querySelectorAll<HTMLElement>(".aperta")]);
  const onde = todos.map((p) => {
    const linhas = linhasDe(p, infos.get(p));
    const u = linhas.at(-1)!;
    return linhas.length < 2 ? null : comecoDaLinha(p, u.topo + (u.base - u.topo) * 0.3);
  });
  for (const [i, p] of todos.entries()) {
    const ponto = onde[i];
    const antes = p.getBoundingClientRect().height;
    if (ponto) {
      const alcance = new Range();
      alcance.setStart(...ponto);
      alcance.setEndAfter(p.lastChild!);
      const fim = p.ownerDocument.createElement("span");
      fim.className = "fim-da-linha";
      fim.append(alcance.extractContents());
      p.append(fim);
      if (p.getBoundingClientRect().height > antes + 1) fim.classList.remove("fim-da-linha");
    } else {
      p.classList.remove("aperta");
      if (p.getBoundingClientRect().height > antes + 1) p.classList.add("aperta");
    }
  }
}

export interface Corte {
  /** Nada mais coube antes: leva ao menos uma linha, senão nunca se sai do lugar. */
  forca?: boolean;
  /** A linha já foi escolhida: nada de juntar viúvas ou títulos. */
  exato?: boolean;
}

/** Tira da caixa o que passa de `limite` (na tela), e devolve. `null` se tudo coube. */
export function cortar(caixa: HTMLElement, limite: number, infos: Infos, { forca, exato }: Corte = {}): DocumentFragment | null {
  const filhos = [...caixa.children] as HTMLElement[];
  let i = filhos.findIndex((e) => passaDe(e, limite, infos));
  if (i < 0) return null;
  const e = filhos[i]!;
  const primeiro = !filhos.slice(0, i).some((x) => !x.classList.contains("flut"));
  let resto: HTMLElement | null = null;
  if (eParagrafo(e) && !e.classList.contains("ancora")) {
    const info = infos.get(e);
    const linhas = linhasDe(e, info);
    let n = linhas.filter((l) => fimDoTexto(l, info) <= limite + 1).length;
    if (!exato) {
      if (info?.junto && n < linhas.length) n = 0;
      if (info?.semViuva !== false) {
        if (linhas.length - n === 1) n--;
        if (n === 1 && !info?.continua) n = 0;
      }
    }
    if (n <= 0 && forca && primeiro) n = Math.max(1, linhas.filter((l) => fimDoTexto(l, info) <= limite + 1).length);
    if (n > 0 && n < linhas.length) resto = partir(e, linhas[n]!.topo + 0.3 * (linhas[n]!.base - linhas[n]!.topo), infos);
    // Não se achou onde partir: vai inteiro para a outra página, a não ser que já esteja no alto desta.
    if (n >= linhas.length || (n > 0 && !resto && forca && primeiro)) i++;
  } else if (e.tagName === "TABLE") {
    resto = cortarTabela(e as HTMLTableElement, limite, infos, { forca: forca && primeiro, exato });
    if (!resto && forca && primeiro) i++;
  } else if (forca && primeiro) i++;
  if (resto) i++;
  else if (!exato) {
    // Um título não fica no pé da página, longe do que ele anuncia.
    let j = i;
    while (j > 0 && (filhos[j - 1]!.classList.contains("flut") || infos.get(filhos[j - 1]!)?.comOProximo || infos.get(filhos[j - 1]!.tagName === "TABLE" ? ((filhos[j - 1] as HTMLTableElement).rows[0] ?? filhos[j - 1]!) : filhos[j - 1]!)?.comOProximo)) j--;
    if (j > 0 || !forca) i = j;
  } else while (i > 0 && filhos[i - 1]!.classList.contains("flut")) i--;
  const fora = caixa.ownerDocument.createDocumentFragment();
  if (resto) fora.append(resto);
  fora.append(...filhos.slice(i));
  return fora.childNodes.length ? fora : null;
}

const dentroDa = (td: Element) => td.querySelector<HTMLElement>(":scope > .bloco");

function cortarTabela(t: HTMLTableElement, limite: number, infos: Infos, { forca, exato }: Corte): HTMLElement | null {
  const linhas = [...t.tBodies[0]!.rows];
  let i = linhas.findIndex((l) => l.getBoundingClientRect().bottom > limite + 1);
  if (i < 0) return null;
  const { tabela } = infos.get(t) ?? {};
  const cabecas = linhas.filter((l) => l.dataset.cabeca !== undefined).length;
  const linha = linhas[i]!;
  const parte = i >= cabecas && !exato && (!infos.get(linha)?.inteira || (forca && i === cabecas)) ? partirLinha(linha, limite, infos) : null;
  if (!parte) {
    if (!exato) while (i > cabecas && infos.get(linhas[i - 1]!)?.comOProximo) i--;
    if (i <= cabecas) {
      if (!forca) return null;
      i = Math.max(i, cabecas) + 1;
    }
    if (i >= linhas.length) return null;
  }
  const nova = t.cloneNode(false) as HTMLTableElement;
  nova.append(t.querySelector("colgroup")!.cloneNode(true));
  const corpo = t.ownerDocument.createElement("tbody");
  nova.append(corpo);
  infos.set(nova, { ...infos.get(t), continua: true });
  for (const c of tabela?.cabeca ?? []) {
    const outra = c.cloneNode(true) as HTMLElement;
    // A nota chamada no título fica na página em que ele aparece primeiro.
    for (const n of outra.querySelectorAll("[data-nota]")) n.removeAttribute("data-nota");
    corpo.append(outra);
  }
  const primeira = parte ?? (linhas[i]!);
  // Uma casa que atravessa várias linhas também se parte.
  for (const [q, l] of linhas.slice(0, i + (parte ? 1 : 0)).entries()) {
    for (const td of l.cells) {
      const ficam = i - q + (parte ? 1 : 0);
      if (td.rowSpan <= ficam && !(parte && q === i && td.rowSpan > 1)) continue;
      const passam = td.rowSpan - (i - q);
      if (parte && q === i) {
        td.rowSpan = 1;
        continue;
      }
      const outra = td.cloneNode(false) as HTMLTableCellElement;
      outra.rowSpan = Math.max(1, passam);
      const dentro = dentroDa(td);
      const levada = dentro?.cloneNode(false) as HTMLElement | undefined;
      if (dentro && levada) {
        const resto = cortar(dentro, parte ? limite : linhas[i - 1]!.getBoundingClientRect().bottom, infos, { exato: true });
        if (resto) levada.append(resto);
        outra.append(levada);
      }
      td.rowSpan = Math.max(1, ficam);
      const depois = [...primeira.cells].find((x) => Number(x.dataset.g) > Number(td.dataset.g));
      primeira.insertBefore(outra, depois ?? null);
    }
  }
  if (parte) corpo.append(parte);
  corpo.append(...linhas.slice(i + (parte ? 1 : 0)));
  return nova;
}

const abaixoDe = (td: Element) => parseFloat(getComputedStyle(td).paddingBottom) + parseFloat(getComputedStyle(td).borderBottomWidth);

/** Cada casa tem ao menos o começo do lado de cá: duas linhas de texto, ou a linha de uma tabela de dentro. */
function podePartir(l: HTMLTableRowElement, limite: number, infos: Infos): boolean {
  const cheias = [...l.cells].filter((td) => td.rowSpan === 1 && dentroDa(td)?.children.length);
  if (!cheias.length || cheias.some((td) => dentroDa(td)!.style.writingMode)) return false;
  return cheias.every((td) => {
    const ate = limite - abaixoDe(td);
    const [p] = dentroDa(td)!.children as unknown as [HTMLElement];
    if (p.tagName === "TABLE") {
      const primeira = (p as HTMLTableElement).rows[0];
      return !primeira || primeira.getBoundingClientRect().bottom <= ate + 1 || (!infos.get(primeira)?.inteira && podePartir(primeira, ate, infos));
    }
    if (!eParagrafo(p)) return fimDe(p) <= ate;
    const linhas = linhasDe(p, infos.get(p));
    const n = linhas.filter((x) => fimDoTexto(x, infos.get(p)) <= ate + 1).length;
    return n >= Math.min(linhas.length, infos.get(p)?.semViuva === false ? 1 : 2);
  });
}

/** Uma linha alta continua na outra página, casa por casa. `null` se nem uma linha de texto coube em cada uma. */
function partirLinha(l: HTMLTableRowElement, limite: number, infos: Infos): HTMLTableRowElement | null {
  const casas = [...l.cells];
  // O que está no meio ou embaixo da casa se conta do alto: no meio de uma linha comprida, nunca caberia deste lado.
  const alinhadas = casas.map((td) => td.style.verticalAlign);
  for (const td of casas) td.style.verticalAlign = "top";
  if (!podePartir(l, limite, infos)) {
    for (const [i, td] of casas.entries()) td.style.verticalAlign = alinhadas[i]!;
    return null;
  }
  const nova = l.cloneNode(false) as HTMLTableRowElement;
  infos.set(nova, { ...infos.get(l) });
  const topo = l.getBoundingClientRect().top;
  let levou = false;
  const pares = casas.map((td) => {
    const outra = td.cloneNode(false) as HTMLTableCellElement;
    const dentro = dentroDa(td);
    const levada = dentro?.cloneNode(false) as HTMLElement | undefined;
    return { td, outra, dentro, levada, ate: limite - abaixoDe(td) };
  });
  for (const { outra, dentro, levada, ate } of pares) {
    if (dentro && levada) {
      const resto = cortar(dentro, ate, infos);
      if (resto) {
        levada.append(resto);
        levou = true;
      }
      outra.append(levada);
    }
    nova.append(outra);
  }
  const alta = parseFloat(l.style.height) || 0;
  if (!levou) return null;
  if (alta) {
    l.style.height = "";
    nova.style.height = `${Math.max(0, alta - (limite - topo))}px`;
  }
  for (const { outra } of pares) if (!outra.textContent && !outra.querySelector("img,svg")) outra.dataset.vazia = "";
  return nova;
}
