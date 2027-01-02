// A SELEÇÃO DE TEXTO. A verdade é a seleção do próprio navegador (serve ao teclado e ao leitor de tela); aqui se
// decide onde ela começa e acaba quando a pessoa arrasta o mouse. O navegador, sozinho, faz a seleção saltar cada vez
// que o mouse passa pelo branco entre os pedaços de texto.
import type { PdfAberto, Quadro } from "../../contratos/pdf.ts";
import { pontoNaPagina, type Ponto } from "../medidas.ts";
import { mesaDe, type Mesa } from "../mesa.ts";
import { copiarPagina, emendar, outroParagrafo } from "./copiar.ts";
import { arrumar, emVolta, faixas, letraNoPonto, type Faixa, type TextoDaPagina } from "./linhas.ts";
import { regua } from "./regua.ts";

/** Uma divisa entre duas letras: a página, e quantas letras vêm antes dela no texto da página. */
export interface Posicao {
  pagina: number;
  letra: number;
}

export interface Selecionado {
  de: Posicao;
  ate: Posicao;
}

/** O que se guarda de uma seleção, por página: serve para grifar. */
export interface TrechoSelecionado {
  pagina: number;
  texto: string;
  /** Um por linha. */
  quadros: Quadro[];
}

/** Negativo se `a` vem antes de `b` na leitura. */
export const antes = (a: Posicao, b: Posicao) => a.pagina - b.pagina || a.letra - b.letra;
/** Perto da borda da janela, arrastar rola as folhas. */
const BORDA = 28;
const DE_CLICAR = "a, button, input, textarea, select, [contenteditable], [role=button]";

type Medida = "letra" | "palavra" | "paragrafo";

export class Selecao {
  #textos = new Map<number, TextoDaPagina>();
  #pedidos = new Map<number, Promise<TextoDaPagina>>();
  /** Quantas vezes o texto de cada página mudou. */
  #versoes = new Map<number, number>();
  #ouvintesDoTexto = new Set<(numero: number) => void>();
  #camadas = new Map<number, HTMLElement>();
  #atual: Selecionado | null = null;
  #ouvintes = new Set<() => void>();
  #el: HTMLElement | null = null;
  /** Onde a pessoa estava olhando: o último achado de "Procurar". A seleção pelo teclado começa ali, se ainda está à vista. */
  olhava: Posicao | null = null;

  constructor(
    private readonly pdf: PdfAberto,
    private readonly mesa: Mesa,
  ) {
    pdf.aoMudarTexto?.((numero) => this.#outroTexto(numero));
  }

  /** O que está selecionado agora, na ordem do texto. */
  atual = () => this.#atual;
  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };

  /** Avisa quando o texto de uma página passa a ser outro. Quem o pedir de novo já recebe o novo. */
  aoMudarTexto = (aviso: (numero: number) => void) => {
    this.#ouvintesDoTexto.add(aviso);
    return () => void this.#ouvintesDoTexto.delete(aviso);
  };
  /** Muda quando o texto da página muda. */
  versao = (numero: number) => this.#versoes.get(numero) ?? 0;

  #outroTexto(numero: number) {
    // As letras não são mais as mesmas: a seleção que passa por ali apontaria para outras.
    if (this.#atual && this.#atual.de.pagina <= numero && this.#atual.ate.pagina >= numero && this.#textos.get(numero)?.tamanho) this.limpar();
    this.#textos.delete(numero);
    this.#pedidos.delete(numero);
    this.#versoes.set(numero, this.versao(numero) + 1);
    for (const f of [...this.#ouvintesDoTexto]) f(numero);
  }

  texto(numero: number): Promise<TextoDaPagina> {
    let pedido = this.#pedidos.get(numero);
    if (!pedido) {
      pedido = this.pdf.texto(numero).then((trechos) => {
        const texto = arrumar(trechos);
        // O que se pediu antes de a página mudar não vale mais.
        if (this.#pedidos.get(numero) === pedido) this.#textos.set(numero, texto);
        return texto;
      });
      this.#pedidos.set(numero, pedido);
    }
    return pedido;
  }

  /** De onde até onde vai a seleção dentro de uma página. */
  naPagina(numero: number): [number, number] | null {
    const s = this.#atual;
    const t = this.#textos.get(numero);
    if (!s || !t || numero < s.de.pagina || numero > s.ate.pagina) return null;
    return [numero === s.de.pagina ? s.de.letra : 0, numero === s.ate.pagina ? s.ate.letra : t.tamanho];
  }

  faixas(numero: number): Faixa[] {
    const trecho = this.naPagina(numero);
    return trecho ? faixas(this.#textos.get(numero)!, ...trecho, regua) : [];
  }

  /** O texto selecionado, pronto para colar. */
  async copiar(): Promise<string> {
    const s = this.#atual;
    if (!s) return "";
    await this.#traz(s);
    return this.#monta(s);
  }

  /** O que foi selecionado em cada página, com os quadros de cada linha. */
  async trechos(): Promise<TrechoSelecionado[]> {
    const s = this.#atual;
    if (!s) return [];
    await this.#traz(s);
    const saida: TrechoSelecionado[] = [];
    for (let n = s.de.pagina; n <= s.ate.pagina; n++) {
      const t = this.#textos.get(n);
      const [de, ate] = [n === s.de.pagina ? s.de.letra : 0, n === s.ate.pagina ? s.ate.letra : (t?.tamanho ?? 0)];
      if (t && ate > de) saida.push({ pagina: n, texto: copiarPagina(t, de, ate), quadros: faixas(t, de, ate, regua).map(emVolta) });
    }
    return saida;
  }

  limpar() {
    if (this.#atual) getSelection()?.removeAllRanges();
  }

  // ── A ligação com a tela ──

  /** A camada de texto de uma página entrou na tela. */
  registrar(numero: number, camada: HTMLElement): () => void {
    this.#camadas.set(numero, camada);
    return () => {
      if (this.#camadas.get(numero) === camada) this.#camadas.delete(numero);
    };
  }

  ligar(el: HTMLElement): () => void {
    this.#el = el;
    const parar = new AbortController();
    const { signal } = parar;
    document.addEventListener("selectionchange", () => this.#mudou(), { signal });
    document.addEventListener("copy", (e) => this.#aoCopiar(e), { signal });
    el.addEventListener("mousedown", (e) => this.#desceu(e), { signal });
    el.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a" && !(e.target as Element).closest?.("input, textarea, [contenteditable]")) {
        e.preventDefault();
        void this.tudo();
      }
    }, { signal });
    return () => {
      parar.abort();
      this.#soltou?.();
      this.#el = null;
    };
  }

  /** Seleciona o texto do PDF inteiro. */
  async tudo() {
    const acha = async (de: number, passo: 1 | -1) => {
      for (let n = de; n >= 1 && n <= this.pdf.paginas; n += passo) {
        const t = await this.texto(n).catch(() => null);
        if (t?.tamanho) return { pagina: n, letra: passo > 0 ? 0 : t.tamanho };
      }
      return null;
    };
    const de = await acha(1, 1);
    const ate = de && (await acha(this.pdf.paginas, -1));
    if (!de || !ate) return;
    this.mesa.segurar("tudo", [de.pagina, ate.pagina]);
    // As duas pontas precisam estar na tela para o navegador as segurar.
    for (let i = 0; i < 60 && !(this.#noDom(de) && this.#noDom(ate)); i++) await new Promise((r) => setTimeout(r, 16));
    this.#poe(de, ate);
    this.mesa.segurar("tudo", []);
  }

  /** Seleciona de uma posição até outra, em páginas que estão na tela. `ate` é a ponta que anda (pode vir antes). */
  selecionar(de: Posicao, ate: Posicao) {
    this.#poe(de, ate);
  }

  #mudou() {
    const s = getSelection();
    let novo: Selecionado | null = null;
    if (s && !s.isCollapsed && s.anchorNode && s.focusNode) {
      const [a, b] = [this.#doDom(s.anchorNode, s.anchorOffset), this.#doDom(s.focusNode, s.focusOffset)];
      if (a && b && antes(a, b) !== 0) novo = antes(a, b) < 0 ? { de: a, ate: b } : { de: b, ate: a };
    }
    const velho = this.#atual;
    if (velho === novo || (velho && novo && !antes(velho.de, novo.de) && !antes(velho.ate, novo.ate))) return;
    this.#atual = novo;
    this.mesa.segurar("selecao", novo ? [novo.de.pagina, novo.ate.pagina] : []);
    for (const f of [...this.#ouvintes]) f();
  }

  #doDom(no: Node, i: number): Posicao | null {
    const el = no instanceof HTMLElement ? no : no.parentElement;
    const camada = el?.closest<HTMLElement>("[data-texto-da-pagina]");
    const pagina = Number(camada?.dataset.textoDaPagina);
    if (!camada || this.#camadas.get(pagina) !== camada) return null;
    if (no.nodeType === Node.TEXT_NODE) return { pagina, letra: Number(el!.dataset.desvio ?? 0) + i };
    const proximo = no.childNodes[i];
    const trecho = proximo instanceof HTMLElement ? (proximo.dataset.desvio ? proximo : proximo.querySelector<HTMLElement>("[data-desvio]")) : null;
    if (trecho) return { pagina, letra: Number(trecho.dataset.desvio) };
    return { pagina, letra: el!.dataset.desvio && i === 0 ? Number(el!.dataset.desvio) : (this.#textos.get(pagina)?.tamanho ?? 0) };
  }

  #noDom({ pagina, letra }: Posicao): [Node, number] | null {
    const trechos = this.#camadas.get(pagina)?.querySelectorAll<HTMLElement>("[data-desvio]");
    if (!trechos?.length) return null;
    let [de, ate] = [0, trechos.length - 1];
    while (de < ate) {
      const meio = (de + ate + 1) >> 1;
      if (Number(trechos[meio]!.dataset.desvio) <= letra) de = meio;
      else ate = meio - 1;
    }
    const no = trechos[de]!.firstChild!;
    return [no, Math.min(letra - Number(trechos[de]!.dataset.desvio), no.textContent!.length)];
  }

  #poe(ancora: Posicao, foco: Posicao) {
    const [a, f] = [this.#noDom(ancora), this.#noDom(foco)];
    if (!a || !f) return;
    getSelection()?.setBaseAndExtent(...a, ...f);
    // O navegador só avisa um pouco depois; quem perguntar agora já recebe a certa.
    this.#mudou();
  }

  // ── O mouse ──

  #soltou: (() => void) | null = null;

  #desceu(e: MouseEvent) {
    const alvo = e.target as Element;
    if (e.button !== 0 || e.defaultPrevented || alvo.closest(DE_CLICAR) || !alvo.closest("[data-folha]")) return;
    const el = this.#el!;
    const onde = this.posicaoEm(e);
    // Página sem texto (ou que ainda não chegou): não há o que selecionar, e o clique só desfaz a seleção.
    e.preventDefault();
    el.focus({ preventScroll: true });
    if (!onde) return this.limpar();

    const medida: Medida = e.detail >= 3 ? "paragrafo" : e.detail === 2 ? "palavra" : "letra";
    const atual = getSelection();
    const daqui = e.shiftKey && this.#atual && atual?.anchorNode ? this.#doDom(atual.anchorNode, atual.anchorOffset) : null;
    const base = this.#inteiro(daqui ?? onde, daqui ? "letra" : medida);
    const leva = (ate: Posicao) => {
      const foco = this.#inteiro(ate, medida);
      if (antes(foco.de, base.de) < 0) this.#poe(base.ate, foco.de);
      else this.#poe(base.de, foco.ate);
    };
    leva(onde);

    this.#soltou?.();
    let ultimo: MouseEvent = e;
    let quadro = 0;
    const segue = () => {
      const ate = this.posicaoEm(ultimo);
      if (ate) leva(ate);
    };
    const rola = () => {
      const r = el.getBoundingClientRect();
      const passou = (v: number, de: number, ate: number) => (v < de + BORDA ? v - de - BORDA : v > ate - BORDA ? v - ate + BORDA : 0);
      const [dx, dy] = [passou(ultimo.clientX, r.left, r.left + el.clientWidth), passou(ultimo.clientY, r.top, r.top + el.clientHeight)];
      quadro = 0;
      if (!dx && !dy) return;
      const passo = (d: number) => Math.sign(d) * Math.min(40, Math.abs(d) * 0.35);
      this.mesa.rolarPor(el.scrollWidth > el.clientWidth ? passo(dx) : 0, passo(dy));
      segue();
      quadro = requestAnimationFrame(rola);
    };
    const parar = new AbortController();
    const fim = () => {
      parar.abort();
      cancelAnimationFrame(quadro);
      this.#soltou = null;
    };
    this.#soltou = fim;
    window.addEventListener("mousemove", (m) => {
      if (!(m.buttons & 1)) return fim();
      ultimo = m;
      segue();
      quadro ||= requestAnimationFrame(rola);
    }, { signal: parar.signal });
    window.addEventListener("mouseup", fim, { signal: parar.signal });
    window.addEventListener("blur", fim, { signal: parar.signal });
  }

  /** A divisa entre duas letras mais perto de um ponto da janela. Nulo se ali não há texto, ou se ele ainda não chegou. */
  posicaoEm(e: Pick<MouseEvent, "clientX" | "clientY">): Posicao | null {
    const r = this.#el!.getBoundingClientRect();
    const f = this.mesa.folhaNoPonto({ x: e.clientX - r.left, y: e.clientY - r.top });
    const t = f && this.#textos.get(f.pagina.numero);
    if (!f || !t) return null;
    const ponto = pontoNaPagina(f.pagina, f.escala, f.dentro);
    const passou = this.#passouDoTexto(t, ponto);
    const letra = passou ?? letraNoPonto(t, ponto, regua);
    return letra === null ? null : { pagina: f.pagina.numero, letra };
  }

  /** Acima de todo o texto da página, vale o começo dela; abaixo, o fim: é o que se espera ao passar para outra folha. */
  #passouDoTexto(t: TextoDaPagina, p: Ponto): number | null {
    const retos = t.blocos.filter((b) => !b.angulo);
    if (!retos.length) return null;
    if (p.y > Math.max(...retos.map((b) => b.alto))) return 0;
    if (p.y < Math.min(...retos.map((b) => b.baixo))) return t.tamanho;
    return null;
  }

  /** Dois cliques pegam a palavra; três, o parágrafo. */
  #inteiro(p: Posicao, medida: Medida): Selecionado {
    const t = this.#textos.get(p.pagina);
    const linha = t?.linhas.findLast((l) => l.desvio <= p.letra);
    if (medida === "letra" || !t || !linha) return { de: p, ate: p };
    const em = (de: number, ate: number) => ({ de: { pagina: p.pagina, letra: de }, ate: { pagina: p.pagina, letra: ate } });
    if (medida === "paragrafo") {
      const [de, ate] = paragrafoDe(t, linha);
      return em(de, ate);
    }
    const i = Math.min(p.letra - linha.desvio, linha.tamanho - 1);
    const palavra = new Intl.Segmenter("pt-BR", { granularity: "word" }).segment(linha.texto).containing(i);
    return palavra ? em(linha.desvio + palavra.index, linha.desvio + palavra.index + palavra.segment.length) : { de: p, ate: p };
  }

  // ── Copiar ──

  async #traz(s: Selecionado) {
    const faltam: Promise<unknown>[] = [];
    for (let n = s.de.pagina; n <= s.ate.pagina; n++) if (!this.#textos.has(n)) faltam.push(this.texto(n).catch(() => {}));
    await Promise.all(faltam);
  }

  #monta(s: Selecionado): string {
    let saida = "";
    for (let n = s.de.pagina; n <= s.ate.pagina; n++) {
      const t = this.#textos.get(n);
      if (!t) continue;
      const daqui = copiarPagina(t, n === s.de.pagina ? s.de.letra : 0, n === s.ate.pagina ? s.ate.letra : t.tamanho);
      if (!daqui) continue;
      // A frase que passou de uma página para a outra continua; o resto começa em outra linha.
      const continua = saida && !/[.!?:;…]["'”’»)\]]*$/.test(saida) && /^[-\u2010]?\p{Ll}/u.test(daqui);
      saida = !saida ? daqui : continua ? emendar(saida, daqui) : `${saida}\n${daqui}`;
    }
    return saida;
  }

  #aoCopiar(e: ClipboardEvent) {
    this.#mudou();
    const s = this.#atual;
    if (!s || e.defaultPrevented || (e.target as Element | null)?.closest?.("input, textarea, [contenteditable]")) return;
    e.preventDefault();
    let falta = false;
    for (let n = s.de.pagina; n <= s.ate.pagina; n++) falta ||= !this.#textos.has(n);
    if (!falta) e.clipboardData?.setData("text/plain", this.#monta(s));
    // Uma seleção comprida passa por páginas que ainda não foram lidas.
    else void this.copiar().then((texto) => navigator.clipboard.writeText(texto));
  }
}

/** De que letra até que letra vai o parágrafo de uma linha. */
export function paragrafoDe(t: TextoDaPagina, linha: TextoDaPagina["linhas"][number]): [number, number] {
  const i = t.linhas.indexOf(linha);
  let [de, ate] = [i, i];
  while (de > 0 && t.linhas[de - 1]!.bloco === linha.bloco && !outroParagrafo(t.linhas[de - 1]!, t.linhas[de]!, t.blocos)) de--;
  while (ate < t.linhas.length - 1 && t.linhas[ate + 1]!.bloco === linha.bloco && !outroParagrafo(t.linhas[ate]!, t.linhas[ate + 1]!, t.blocos)) ate++;
  return [t.linhas[de]!.desvio, t.linhas[ate]!.desvio + t.linhas[ate]!.tamanho];
}

const selecoes = new WeakMap<PdfAberto, Selecao>();

/** A seleção de cada PDF aberto. */
export function selecaoDe(pdf: PdfAberto): Selecao {
  let s = selecoes.get(pdf);
  if (!s) selecoes.set(pdf, (s = new Selecao(pdf, mesaDe(pdf))));
  return s;
}
