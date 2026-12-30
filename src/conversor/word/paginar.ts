// AS PÁGINAS: põe os pedaços um embaixo do outro e, quando a folha enche, abre outra. É a conta que o Word faz: margens, colunas,
// cabeçalho que muda de página para página, notas no pé, títulos que não ficam sozinhos e desenhos soltos com o texto em volta.
import { cortar, eParagrafo, fimDaLinhaDe, fimDe, soltarAsUltimas, type Infos } from "./cortar.ts";
import type { Montador } from "./montar.ts";
import { escrever } from "./numeracao.ts";
import { atr } from "./pacote.ts";
import { resolverParadas, type ComParadas } from "./tabulacoes.ts";
import { PT, px, type Item, type Posicao, type Secao, type Solto } from "./tipos.ts";

export class Parou extends Error {
  override name = "Parou";
}

export interface Como {
  parar?: AbortSignal;
  /** Para a prévia, basta a primeira. */
  ateAPagina?: number;
  aoAndar?: (paginas: number) => void;
  /** O arquivo é do Word, que anotou onde cada página dele começou. */
  dicas?: boolean;
}

export interface Folha {
  e: HTMLElement;
  papel: HTMLElement;
  secao: Secao;
  numeroDaSecao: number;
  numero: number;
  /** Onde o texto começa e acaba, em pontos medidos (dez por ponto). */
  topo: number;
  base: number;
  notas: HTMLElement;
  /** Quanto as notas das colunas já fechadas ocupam. */
  altura: number;
  fixas: number;
}
interface Faixa {
  secao: Secao;
  topo: number;
  colunas: HTMLElement[];
  atual: number;
}

const naTela = (e: Element) => e.getBoundingClientRect();
const folga = () => new Promise<void>((r) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => {
    c.port1.close();
    r();
  };
  c.port2.postMessage(0);
});

export class Paginador {
  readonly folhas: Folha[] = [];
  #m: Montador;
  #infos: Infos;
  #como: Como;
  #folha!: Folha;
  #faixa!: Faixa;
  #modelos = new Map<string, HTMLElement>();
  #notas = new Map<string, HTMLElement>();
  /** O que não coube da nota da página de antes. */
  #sobras: HTMLElement[] = [];
  #separadores = new Map<string, HTMLElement>();
  #novos: HTMLElement[] = [];
  #letras = 0;
  #proximoNumero = 1;
  #secaoNova = 0;
  #ultimaFolga = 0;
  #largura = 0;

  constructor(m: Montador, como: Como) {
    this.#m = m;
    this.#infos = m.infos;
    this.#como = como;
  }

  async correr(fluxo: Iterator<Item>): Promise<Folha[]> {
    for (let r = fluxo.next(); !r.done; r = fluxo.next()) {
      const item = r.value;
      this.#adiantar(item);
      if (this.#m.letras.faltaCarregar) await this.#m.letras.prontas();
      if (item.tipo === "secao") {
        this.#assentar();
        this.#novaSecao(item.secao, item.numero);
      } else if (item.tipo === "quebra") {
        this.#assentar();
        if (item.onde === "coluna") this.#proximaColuna();
        else this.#novaFolha();
      } else {
        const antes = item.tipo === "bloco" && this.#infos.get(item.e)?.quebraAntes;
        if (antes) {
          this.#assentar();
          if (this.#temAlgo()) this.#novaFolha();
        }
        const ultimo = this.#coluna.lastElementChild;
        this.#m.por(this.#coluna, item);
        if (item.tipo === "bloco") {
          // Do Word 2013 em diante, no alto de uma página que não seja a primeira o espaço de antes não conta.
          if (!ultimo && this.folhas.length > 1 && this.#faixa.topo <= this.#folha.topo + 1 && this.#m.folhaDeRosto.compat >= 15 && eParagrafo(item.e)) item.e.style.paddingTop = "0";
          this.#novos.push(item.e);
          this.#letras += 60 + (item.e.textContent?.length ?? 0);
        } else {
          const t = this.#coluna.lastElementChild as HTMLElement;
          if (t !== ultimo) this.#novos.push(t);
          else this.#novos.push(...item.linhas);
          this.#letras += 120 * item.linhas.length + item.linhas.reduce((s, l) => s + (l.textContent?.length ?? 0), 0);
        }
        if (this.#letras > 900) this.#assentar();
      }
      if (this.#como.ateAPagina && this.folhas.length > this.#como.ateAPagina) break;
      if (performance.now() - this.#ultimaFolga > 12) {
        await folga();
        this.#ultimaFolga = performance.now();
        if (this.#como.parar?.aborted) throw new Parou();
        this.#como.aoAndar?.(this.folhas.length);
      }
    }
    this.#assentar();
    this.#fecharFolha();
    this.#acabarNotas();
    this.#correrPelasCaixas();
    this.#escreverCampos();
    return this.folhas;
  }

  /** Monta antes os cabeçalhos e as notas que o pedaço vai pedir: podem trazer uma letra que ainda não se carregou. */
  #adiantar(item: Item) {
    if (item.tipo === "secao") {
      const { secao } = item;
      const largura = secao.largura - secao.margens.esquerda - secao.margens.direita;
      for (const parte of [...Object.values(secao.cabecas), ...Object.values(secao.pes)]) this.#modelo(parte, largura);
      for (const separa of ["separator", "continuationSeparator"] as const) this.#m.nota({ tipo: "f", separa }, largura);
    } else if (item.tipo !== "quebra") {
      const { secao } = this.#folha;
      const largura = secao.largura - secao.margens.esquerda - secao.margens.direita;
      for (const e of item.tipo === "bloco" ? [item.e] : item.linhas) {
        for (const marca of e.querySelectorAll<HTMLElement>("[data-nota]")) {
          const n = this.#m.notas[Number(marca.dataset.nota)]!;
          if (n.tipo === "f" && !this.#notas.has(marca.dataset.nota!)) this.#notas.set(marca.dataset.nota!, this.#nova(this.#m.nota(n, largura)));
        }
      }
    }
  }
  #modelo(parte: string, largura: number): HTMLElement {
    const chave = `${parte}|${largura}`;
    let modelo = this.#modelos.get(chave);
    if (!modelo) this.#modelos.set(chave, (modelo = this.#m.cabecaOuPe(parte, largura)));
    return modelo;
  }

  get #coluna(): HTMLElement {
    return this.#faixa.colunas[this.#faixa.atual]!;
  }
  #temAlgo(): boolean {
    return this.#faixa.topo > this.#folha.topo + 1 || this.#faixa.atual > 0 || this.#coluna.childElementCount > 0;
  }

  // AS FOLHAS

  #novaSecao(secao: Secao, numero: number) {
    const f = this.folhas.length ? this.#folha : null;
    if (f && secao.tipo === "continuous" && Math.abs(secao.largura - f.secao.largura) < 1 && Math.abs(secao.altura - f.secao.altura) < 1) {
      this.#igualar();
      const topo = Math.max(...this.#faixa.colunas.map((c) => (c.lastElementChild ? naTela(c.lastElementChild).bottom - naTela(f.papel).top : this.#faixa.topo)));
      this.#fecharColuna();
      this.#secaoNova = numero;
      if (topo < f.base - f.altura - 120) {
        this.#abrirFaixa(secao, topo);
        return;
      }
    }
    if (f && (secao.tipo === "evenPage" || secao.tipo === "oddPage")) {
      const proximo = secao.comeca ?? this.#proximoNumero;
      if ((proximo % 2 === 0) !== (secao.tipo === "evenPage")) {
        // Uma folha em branco, para o capítulo começar do lado certo.
        if (secao.comeca === null) {
          this.#novaFolha(this.#faixa.secao, this.#secaoNova);
          this.#folha.papel.dataset.branca = "";
        }
      }
    }
    if (secao.comeca !== null) this.#proximoNumero = secao.comeca;
    this.#secaoNova = numero;
    this.#novaFolha(secao, numero);
  }

  #novaFolha(secao = this.#faixa.secao, numeroDaSecao = this.#secaoNova) {
    if (this.folhas.length) this.#fecharFolha();
    const { doc } = this.#m;
    const e = doc.createElement("div");
    e.className = "folha";
    const papel = doc.createElement("div");
    papel.className = "papel";
    papel.style.cssText = `width:${px(secao.largura)};height:${px(secao.altura)}`;
    e.append(papel);
    doc.body.append(e);
    const notas = doc.createElement("div");
    notas.className = "notas bloco";
    notas.style.cssText = `left:${px(secao.margens.esquerda)};width:${px(secao.largura - secao.margens.esquerda - secao.margens.direita)}`;
    const primeiraDaSecao = this.folhas.at(-1)?.numeroDaSecao !== numeroDaSecao;
    const f: Folha = { e, papel, secao, numeroDaSecao, numero: this.#proximoNumero++, topo: 0, base: 0, notas, altura: 0, fixas: 0 };
    e.id = `f-${this.folhas.length + 1}`;
    this.folhas.push(f);
    this.#folha = f;
    this.#cabecaEPe(f, primeiraDaSecao);
    papel.append(notas);
    this.#abrirFaixa(secao, f.topo);
    if (this.#sobras.length) {
      const sobras = this.#sobras;
      this.#sobras = [];
      this.#porNotas(sobras, true);
      f.fixas = f.altura;
    }
  }

  #cabecaEPe(f: Folha, primeira: boolean) {
    const { secao } = f;
    const { margens: m } = secao;
    const qual = secao.primeiraDiferente && primeira ? "first" : this.#m.folhaDeRosto.paresDiferentes && f.numero % 2 === 0 ? "even" : "default";
    const largura = secao.largura - m.esquerda - m.direita;
    f.topo = m.cima * PT;
    f.base = (secao.altura - m.baixo) * PT;
    for (const [lugar, partes] of [["cabeca", secao.cabecas], ["pe", secao.pes]] as const) {
      const parte = partes[qual];
      if (!parte) continue;
      const caixa = this.#copiar(this.#modelo(parte, largura));
      caixa.className = `${lugar} bloco`;
      caixa.setAttribute("aria-hidden", "true");
      caixa.style.cssText = `left:${px(m.esquerda)};width:${px(largura)};top:${px(m.cabeca)}`;
      f.papel.append(caixa);
      for (const c of caixa.querySelectorAll<HTMLElement>('[data-campo="PAGE"]')) this.#trocar(c, escrever(f.numero, c.dataset.formato || secao.formato));
      this.#parar([...caixa.children] as HTMLElement[], largura);
      if (lugar === "pe") {
        const alto = naTela(caixa).height;
        const topo = (secao.altura - m.pe) * PT - alto;
        caixa.style.top = `${topo}px`;
        if (!m.baixoFixa) f.base = Math.min(f.base, topo);
      }
      this.#cercar([...caixa.children] as HTMLElement[], f);
      if (lugar === "cabeca" && !m.cimaFixa) f.topo = Math.max(f.topo, m.cabeca * PT + naTela(caixa).height);
    }
    if (f.base - f.topo < 500) [f.topo, f.base] = [Math.min(m.cima, secao.altura / 3) * PT, (secao.altura - Math.min(m.baixo, secao.altura / 3)) * PT];
  }

  /** A cópia leva junto o que se sabe de cada parágrafo. */
  #copiar(modelo: HTMLElement): HTMLElement {
    const copia = modelo.cloneNode(true) as HTMLElement;
    const [a, b] = [modelo, copia].map((e) => [...e.querySelectorAll("p,h1,h2,h3,h4,h5,h6,table,tr")]) as [Element[], Element[]];
    for (const [i, e] of a.entries()) {
      const info = this.#infos.get(e);
      if (info) this.#infos.set(b[i]!, info);
    }
    return copia;
  }

  #abrirFaixa(secao: Secao, topo: number) {
    const { doc } = this.#m;
    let x = secao.margens.esquerda;
    const colunas = secao.colunas.map((c) => {
      const e = doc.createElement("div");
      e.className = "coluna bloco";
      e.style.cssText = `left:${px(x)};top:${topo}px;width:${px(c.largura)}`;
      x += c.largura + c.vao;
      this.#folha.papel.append(e);
      return e;
    });
    this.#faixa = { secao, topo, colunas, atual: 0 };
    this.#largura = secao.colunas[0]!.largura;
  }

  #proximaColuna() {
    if (this.#faixa.atual < this.#faixa.colunas.length - 1) {
      this.#fecharColuna();
      this.#faixa.atual++;
      this.#largura = this.#faixa.secao.colunas[this.#faixa.atual]!.largura;
    } else this.#novaFolha();
  }

  #fecharColuna() {
    this.#folha.fixas = this.#folha.altura;
  }

  #fecharFolha() {
    const f = this.#folha;
    this.#fecharColuna();
    const papel = naTela(f.papel);
    const { naAltura } = f.secao;
    if (naAltura === "center" || naAltura === "bottom") {
      const colunas = [...f.papel.querySelectorAll<HTMLElement>(":scope > .coluna")];
      const fim = Math.max(...colunas.map((c) => (c.lastElementChild ? naTela(c.lastElementChild).bottom - papel.top : 0)));
      const sobra = f.base - f.altura - fim;
      if (sobra > 0) for (const c of colunas) c.style.top = `${parseFloat(c.style.top) + (naAltura === "center" ? sobra / 2 : sobra)}px`;
    }
    if (this.#faixa.secao.linhaEntre) this.#riscarEntre();
    f.notas.style.top = `${f.base - f.altura}px`;
    if (!f.notas.childElementCount) f.notas.remove();
    this.#soltar(f);
    this.#cercaDaPagina(f);
  }

  #riscarEntre() {
    const { colunas, secao, topo } = this.#faixa;
    const papel = naTela(this.#folha.papel);
    const fim = Math.max(...colunas.map((c) => naTela(c).bottom - papel.top));
    for (let i = 1; i < colunas.length; i++) {
      if (!colunas[i]!.childElementCount) continue;
      const r = this.#m.doc.createElement("div");
      r.className = "entre";
      r.style.cssText = `left:${naTela(colunas[i]!).left - papel.left - (secao.colunas[i - 1]!.vao * PT) / 2}px;top:${topo}px;height:${fim - topo}px`;
      this.#folha.papel.append(r);
    }
  }

  #cercaDaPagina(f: Folha) {
    const b = f.secao.bordas;
    if (!b) return;
    const quando = atr(b, "display");
    const primeira = this.folhas.findIndex((x) => x.numeroDaSecao === f.numeroDaSecao) === this.folhas.indexOf(f);
    if ((quando === "firstPage" && !primeira) || (quando === "notFirstPage" && primeira)) return;
    const { margens: m, largura, altura } = f.secao;
    const lados = this.#m.estilos.bordas(b, { top: "top", right: "right", bottom: "bottom", left: "left" });
    const daPagina = atr(b, "offsetFrom") === "page";
    const recuo = (l: "top" | "right" | "bottom" | "left", margem: number) => (daPagina ? (lados[l]?.espaco ?? 0) : margem - (lados[l]?.espaco ?? 0) - (lados[l]?.largura ?? 0));
    const [c, d, e, g] = [recuo("top", m.cima), recuo("right", m.direita), recuo("bottom", m.baixo), recuo("left", m.esquerda)];
    const caixa = this.#m.doc.createElement("div");
    caixa.className = "cerca";
    caixa.style.cssText = `left:${px(g)};top:${px(c)};width:${px(largura - g - d)};height:${px(altura - c - e)}`;
    for (const l of ["top", "right", "bottom", "left"] as const) if (lados[l]) caixa.style.setProperty(`border-${l}`, `${px(lados[l].largura)} ${lados[l].estilo} ${lados[l].cor}`);
    f.papel.append(caixa);
  }

  // ENCHER E PARTIR

  #parar(blocos: Element[], largura: number) {
    const comP: ComParadas[] = [];
    const juntar = (e: Element, l: number) => {
      if (eParagrafo(e)) {
        const p = this.#infos.get(e)?.p;
        if (p && e.querySelector(".t")) comP.push({ e: e as HTMLElement, p, largura: l });
      }
    };
    for (const b of blocos) {
      juntar(b, largura);
      for (const p of b.querySelectorAll("p,h1,h2,h3,h4,h5,h6")) juntar(p, (p.closest<HTMLElement>(".bloco")?.clientWidth || largura * PT) / PT);
    }
    if (comP.length) resolverParadas(comP, this.#m.paradaDeSempre);
    for (const b of blocos) for (const m of b.querySelectorAll<HTMLElement>("math")) this.#dobrar(m);
  }

  /** Uma fórmula mais larga que o lugar dela continua na linha de baixo, a partir de um sinal, como no Word. A que ainda não cabe encolhe. */
  #dobrar(m: HTMLElement) {
    const p = m.closest<HTMLElement>("p,h1,h2,h3,h4,h5,h6");
    if (!p) return;
    let lugar = m.parentElement!;
    while (lugar !== p && !lugar.clientWidth) lugar = lugar.parentElement!;
    const { paddingLeft, paddingRight } = getComputedStyle(lugar);
    const cabe = lugar.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    const mede = (es: Element[]) => {
      const rs = es.map(naTela).filter((r) => r.width);
      return rs.length ? Math.max(...rs.map((r) => r.right)) - Math.min(...rs.map((r) => r.left)) : 0;
    };
    if (cabe <= 0 || mede([...m.children]) <= cabe + 1) return;
    const solta = m.getAttribute("display") === "block";
    const pilar = solta ? m.firstElementChild! : null;
    pilar?.remove();
    const partes: Element[][] = [[]];
    for (const e of [...m.children].flatMap((x) => (m.childElementCount === 1 && x.localName === "mrow" ? [...x.children] : [x]))) {
      if (/^(mo|mtext)$/.test(e.localName) && /^[=<>≤≥≠≈≡∼≅∝→⇒⇔+\-−±∓×·⋅÷]$/.test(e.textContent!.trim()) && partes.at(-1)!.length) partes.push([]);
      partes.at(-1)!.push(e);
    }
    const linhas = partes.map((es) => {
      const parte = m.cloneNode(false) as HTMLElement;
      parte.removeAttribute("display");
      if (solta) parte.setAttribute("displaystyle", "true");
      // No começo da linha, o sinal guarda o respiro que tinha no meio.
      if (es[0]!.localName === "mo") es[0]!.setAttribute("form", "infix");
      parte.append(...(pilar ? [pilar.cloneNode()] : []), ...es);
      return parte;
    });
    linhas.slice(1).forEach((l) => delete l.dataset.falta);
    if (solta) {
      const bloco = this.#m.novo("span");
      bloco.style.cssText = `display:block;text-indent:0;text-align:${m.style.textAlign}`;
      bloco.append(...linhas);
      m.replaceWith(bloco);
    } else m.replaceWith(...linhas);
    const maior = Math.max(...linhas.map((l) => mede([...l.children])));
    if (maior > cabe) for (const l of linhas) l.style.zoom = String(cabe / maior);
    if (maior > cabe * 2) linhas[0]!.dataset.falta = "formula";
  }

  /** Mede o que entrou por último e, enquanto passar da folha, leva o resto para a seguinte. */
  #assentar() {
    if (!this.#novos.length) return;
    const novos = this.#novos;
    this.#novos = [];
    this.#letras = 0;
    this.#parar(novos, this.#largura);
    this.#cercar(novos, this.#folha);
    soltarAsUltimas(novos, this.#infos);
    for (let voltas = 0; voltas < 5000; voltas++) {
      const resto = this.#encher();
      if (!resto) return;
      this.#desfazer(resto);
      const daMesma = this.#largura;
      this.#proximaColuna();
      const primeiro = resto.firstElementChild as HTMLElement | null;
      // No alto de uma página que virou sozinha, o espaço de antes não conta.
      if (primeiro && eParagrafo(primeiro) && !this.#infos.get(primeiro)?.continua) primeiro.style.paddingTop = "0";
      primeiro?.querySelector(":scope > .emenda")?.remove();
      const levados = [...resto.children] as HTMLElement[];
      this.#coluna.append(resto);
      if (Math.abs(daMesma - this.#largura) > 0.5) this.#parar(levados, this.#largura);
      this.#cercar(levados, this.#folha);
      if (this.#como.ateAPagina && this.folhas.length > this.#como.ateAPagina) return;
    }
  }

  #encher(): DocumentFragment | null {
    const [f, col] = [this.#folha, this.#coluna];
    const papel = naTela(f.papel).top;
    const forca = this.#faixa.topo <= f.topo + 1 && !f.fixas;
    // As notas se contam de novo a cada vez: uma linha que sai leva a dela.
    f.altura = f.fixas;
    for (const n of f.notas.querySelectorAll("[data-provisoria]")) n.remove();
    this.#sobras = this.#sobras.filter((s) => s.dataset.provisoria === undefined);
    let limite = f.base - f.altura;
    const porAgora: { marca: HTMLElement; nota: HTMLElement; sobra?: HTMLElement }[] = [];
    let altura = 0;
    let cedeu = false;
    for (const marca of col.querySelectorAll<HTMLElement>("[data-nota]")) {
      const n = this.#m.notas[Number(marca.dataset.nota)]!;
      if (n.tipo !== "f") continue;
      const [topo, fim] = [naTela(marca).top - papel, fimDaLinhaDe(marca, this.#infos) - papel];
      if (fim > limite + 1) break;
      const nota = this.#arrumar(this.#notas.get(marca.dataset.nota!)!);
      const separa = f.altura || altura ? 0 : this.#alturaDe(this.#separador("separator"));
      const alta = this.#alturaDe(nota) + separa;
      if (fim <= limite - alta + 1) {
        limite -= alta;
        altura += alta;
        porAgora.push({ marca, nota });
        continue;
      }
      const cabem = limite - fim - separa;
      const partida = cabem > 240 ? this.#partirNota(nota, cabem) : null;
      if (partida) {
        limite = fim;
        porAgora.push({ marca, nota: partida[0], sobra: partida[1] });
      } else {
        limite = Math.min(limite, topo - 1);
        cedeu = true;
      }
      break;
    }
    const dica = this.#como.dicas && !porAgora.length && !cedeu && f.papel.querySelectorAll(".coluna").length === 1 ? this.#dica(col, papel, limite) : null;
    let resto = cortar(col, papel + (dica?.y ?? limite), this.#infos, dica?.exato ? { exato: true } : { forca });
    if (dica && resto && forca && ![...col.children].some((e) => !e.classList.contains("flut"))) {
      // Só com a dica, a folha ficaria vazia, e a seguinte também: vale a nossa conta.
      col.append(resto);
      resto = cortar(col, papel + limite, this.#infos, { forca });
    }
    const ficaram = porAgora.filter((x) => col.contains(x.marca));
    for (const x of ficaram) {
      x.nota.dataset.provisoria = "";
      if (x.sobra) {
        x.sobra.dataset.provisoria = "";
        this.#sobras.push(x.sobra);
      }
    }
    this.#porNotas(ficaram.map((x) => x.nota));
    if (resto) {
      for (const n of f.notas.querySelectorAll<HTMLElement>("[data-provisoria]")) delete n.dataset.provisoria;
      for (const s of this.#sobras) delete s.dataset.provisoria;
    }
    return resto;
  }

  /**
   * O Word anota, ao salvar, onde cada página dele começou. Se a nossa conta quase bate com a dele, vale a dele: umas poucas linhas
   * a menos na página, ou uma ou duas a mais, na margem de baixo.
   */
  #dica(col: HTMLElement, papel: number, limite: number): { y: number; exato: boolean } | null {
    const passa = [...col.children].some((e) => fimDe(e) - papel > limite + 1);
    if (!passa) return null;
    const f = this.#folha;
    const cheia = f.topo + (f.base - f.topo) * 0.6;
    for (const d of col.querySelectorAll(".dica")) {
      const p = d.closest("p,h1,h2,h3,h4,h5,h6");
      const linha = d.closest("tr");
      if (!p) continue;
      const comeca = !textoAntes(p, d);
      const daLinha = !linha || (comeca && linha.querySelector(".dica") === d && !textoAntes(linha, d));
      const topo = (linha && daLinha ? naTela(linha).top : comeca ? naTela(p).top : linhaDe(d)) - papel;
      if (topo < cheia) continue;
      if (topo > limite + 300 || topo < limite - 700) return null;
      // No meio de uma linha de tabela, ela se parte casa por casa, e cada uma tem as suas linhas de texto.
      return { y: topo + 3, exato: daLinha };
    }
    return null;
  }

  /** Junta de novo as colunas e as deixa do mesmo tamanho: é o que o Word faz antes de uma seção que continua na mesma página. */
  #igualar() {
    const { colunas, topo } = this.#faixa;
    if (colunas.length < 2 || this.#folha.altura) return;
    const papel = naTela(this.#folha.papel).top;
    const [primeira] = colunas as [HTMLElement];
    for (const c of colunas.slice(1)) {
      for (const e of [...c.children] as HTMLElement[]) {
        const antes = primeira.lastElementChild as HTMLElement | null;
        if (this.#infos.get(e)?.continua && antes && eParagrafo(antes) && eParagrafo(e)) {
          antes.append(...e.childNodes);
          antes.style.paddingBottom = e.style.paddingBottom;
          antes.style.textAlignLast = e.style.textAlignLast;
          e.remove();
        } else primeira.append(e);
      }
    }
    const inteira = naTela(primeira).bottom - papel - topo;
    let alvo = inteira / colunas.length;
    for (let tentativa = 0; tentativa < 40; tentativa++, alvo += 30) {
      const copias = colunas.map((_, i) => (i ? this.#m.doc.createElement("div") : this.#copiar(primeira)));
      for (const [i, c] of copias.entries()) {
        if (i) c.className = "coluna bloco";
        c.style.cssText = colunas[i]!.style.cssText;
        this.#folha.papel.append(c);
      }
      let coube = true;
      for (let i = 0; i < copias.length; i++) {
        const resto = cortar(copias[i]!, papel + topo + alvo, this.#infos);
        if (!resto) break;
        if (i === copias.length - 1) coube = false;
        else copias[i + 1]!.append(resto);
        if (!copias[i]!.childElementCount) coube = false;
      }
      if (coube || tentativa === 39) {
        for (const c of colunas) c.remove();
        this.#faixa.colunas = copias;
        this.#faixa.atual = copias.length - 1;
        return;
      }
      for (const c of copias) c.remove();
    }
  }

  // AS NOTAS DO PÉ

  #medir(e: HTMLElement): number {
    this.#folha.notas.append(e);
    const h = naTela(e).height;
    e.remove();
    return h;
  }
  #alturas = new WeakMap<HTMLElement, number>();
  #alturaDe(e: HTMLElement): number {
    let h = this.#alturas.get(e);
    if (h === undefined) this.#alturas.set(e, (h = this.#medir(e)));
    return h;
  }
  #nova(itens: Item[]): HTMLElement {
    const e = this.#m.doc.createElement("div");
    e.className = "nota bloco";
    for (const i of itens) this.#m.por(e, i);
    return e;
  }
  #arrumadas = new WeakSet<HTMLElement>();
  /** As paradas da nota só se contam depois que ela está na página. */
  #arrumar(e: HTMLElement): HTMLElement {
    if (this.#arrumadas.has(e)) return e;
    this.#arrumadas.add(e);
    this.#folha.notas.append(e);
    this.#parar([...e.children], this.#folha.notas.clientWidth / PT);
    e.remove();
    return e;
  }
  #separador(qual: "separator" | "continuationSeparator"): HTMLElement {
    let e = this.#separadores.get(qual);
    if (!e) {
      e = this.#arrumar(this.#nova(this.#m.nota({ tipo: "f", separa: qual }, this.#folha.notas.clientWidth / PT)));
      if (!e.childElementCount) {
        const r = this.#m.doc.createElement("div");
        r.className = "separa";
        e.append(r);
      }
      this.#separadores.set(qual, e);
    }
    return e.cloneNode(true) as HTMLElement;
  }
  #partirNota(nota: HTMLElement, cabem: number): [HTMLElement, HTMLElement] | null {
    const parte = this.#copiar(nota);
    this.#folha.notas.append(parte);
    const resto = cortar(parte, naTela(parte).top + cabem, this.#infos);
    parte.remove();
    if (!resto || !parte.childElementCount) return null;
    const sobra = this.#m.doc.createElement("div");
    sobra.className = "nota bloco";
    sobra.append(resto);
    return [parte, sobra];
  }
  #porNotas(notas: HTMLElement[], continua = false) {
    const f = this.#folha;
    if (!notas.length) return;
    if (!f.notas.childElementCount) {
      const s = this.#separador(continua ? "continuationSeparator" : "separator");
      if (!continua) s.dataset.provisoria = "";
      f.notas.append(s);
      f.altura += naTela(s).height;
    }
    const cabe = f.base - f.topo - 400;
    for (const n of notas) {
      f.notas.append(n);
      const h = naTela(n).height;
      if (continua && f.altura + h > cabe) {
        const resto = cortar(n, naTela(n).top + cabe - f.altura, this.#infos, { forca: true });
        if (resto) {
          const sobra = this.#m.doc.createElement("div");
          sobra.className = "nota bloco";
          sobra.append(resto);
          this.#sobras.push(sobra);
        }
        f.altura += naTela(n).height;
      } else f.altura += h;
    }
  }
  /** Uma nota comprida, na última página, pede mais folhas. */
  #acabarNotas() {
    for (let i = 0; this.#sobras.length && i < 200; i++) {
      this.#novaFolha();
      this.#fecharFolha();
    }
  }

  // OS DESENHOS SOLTOS

  #marcas = (es: Element[]) => es.flatMap((e) => [...(e.matches("[data-solto]") ? [e as HTMLElement] : []), ...e.querySelectorAll<HTMLElement>("[data-solto]")]);

  #x(s: Solto, f: Folha, recipiente: Element, marca: Element): number {
    const { largura: l, margens: m } = f.secao;
    const papel = naTela(f.papel).left;
    const r = naTela(recipiente);
    const coluna = [(r.left - papel) / PT, (r.right - papel) / PT];
    const [a, b] = { page: [0, l], margin: [m.esquerda, l - m.direita], leftMargin: [0, m.esquerda], insideMargin: [0, m.esquerda], rightMargin: [l - m.direita, l], outsideMargin: [l - m.direita, l], character: [(naTela(marca).left - papel) / PT, coluna[1]!] }[s.h.de] ?? coluna;
    return this.#lugar(s.h, a!, b!, s.largura);
  }
  #y(s: Solto, f: Folha, p: Element, marca: Element): number {
    const { altura: a, margens: m } = f.secao;
    const papel = naTela(f.papel).top;
    const doTexto = (naTela(p).top - papel + (eParagrafo(p) ? parseFloat(getComputedStyle(p).paddingTop) : 0)) / PT;
    const [c, d] = { page: [0, a], margin: [m.cima, a - m.baixo], topMargin: [0, m.cima], insideMargin: [0, m.cima], bottomMargin: [a - m.baixo, a], outsideMargin: [a - m.baixo, a], line: [(naTela(marca).top - papel) / PT, a] }[s.v.de] ?? [doTexto, a];
    return this.#lugar(s.v, c!, d!, s.altura);
  }
  #lugar(p: Posicao, a: number, b: number, tamanho: number): number {
    switch (p.alinhar) {
      case "left":
      case "top":
      case "inside":
      case "inline":
        return a;
      case "center":
        return (a + b - tamanho) / 2;
      case "right":
      case "bottom":
      case "outside":
        return b - tamanho;
      default:
        return p.parte !== undefined ? a + p.parte * (b - a) : a + (p.onde ?? 0);
    }
  }
  #tamanho(s: Solto) {
    if (s.altura && s.largura) return;
    this.#folha.papel.append(s.e);
    const position = s.e.style.position;
    s.e.style.position = "absolute";
    const r = naTela(s.e);
    s.largura ||= r.width / PT;
    s.altura ||= r.height / PT;
    s.e.style.position = position;
    s.e.remove();
  }

  #degraus = new WeakMap<HTMLElement, { dono: string; de: number; ate: number; largura: number }[]>();
  /** O texto dá a volta nos que pedem: viram uma caixa ao lado, na altura certa. */
  #cercar(novos: Element[], f: Folha) {
    for (const marca of this.#marcas(novos)) {
      const s = this.#m.soltos.get(marca.dataset.solto!);
      if (!s || s.volta === "nada" || marca.dataset.posto !== undefined) continue;
      this.#tamanho(s);
      const recipiente = marca.closest(".bloco");
      if (!recipiente) continue;
      let p: Element = marca;
      while (p.parentElement !== recipiente) p = p.parentElement!;
      const papel = naTela(f.papel);
      const r = naTela(recipiente);
      const [colX, colL] = [(r.left - papel.left) / PT, r.width / PT];
      const x = this.#x(s, f, recipiente, marca) - colX;
      if (x + s.largura <= 1 || x >= colL - 1) continue;
      const livre = [x - s.longe.esquerda, colL - x - s.largura - s.longe.direita];
      // Em menos de uma polegada o Word não põe texto ao lado.
      const lado = s.volta === "embaixo" || Math.max(...livre) < 72 ? "cheio" : livre[1]! >= livre[0]! ? "esquerdo" : "direito";
      let y = this.#y(s, f, p, marca);
      const daPagina = !/^(paragraph|line)$/.test(s.v.de);
      if (!daPagina && f.papel.contains(recipiente) && recipiente.classList.contains("coluna") && s.altura * PT < f.base - f.topo) y = Math.max(y, f.topo / PT);
      let antes: Element = p;
      while (antes.previousElementSibling?.classList.contains("flut")) antes = antes.previousElementSibling;
      let de = (naTela(p).top - papel.top) / PT;
      if (daPagina && y < de - 1 && recipiente.classList.contains("coluna")) {
        antes = recipiente.firstElementChild!;
        de = (r.top - papel.top) / PT;
      }
      const e = f.papel.contains(marca) ? this.#queVai(s, f, marca) : s.e;
      e.style.position = "absolute";
      const largura = lado === "cheio" ? colL : lado === "esquerdo" ? x + s.largura + s.longe.direita : colL - x + s.longe.esquerda;
      // Um que ainda não acabou empurraria este para baixo: os dois viram um só, com um degrau para cada.
      const outro = lado === "direito" ? null : [...recipiente.querySelectorAll<HTMLElement>(":scope > .flut:not(.direito)")].findLast((c) => c.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING && naTela(c).bottom - papel.top > de * PT + 1);
      const caixa = outro ?? this.#m.novo("div");
      const d = y - (outro ? (naTela(outro).top - papel.top) / PT : de);
      this.#degraus.set(caixa, [...(this.#degraus.get(caixa) ?? []), { dono: marca.dataset.solto!, de: Math.max(0, d - s.longe.cima), ate: Math.max(0, d + s.altura + s.longe.baixo), largura }]);
      e.style.left = px(lado === "direito" ? largura - (colL - x) : x);
      e.style.top = px(Math.max(0, d));
      if (!outro) {
        caixa.className = `flut ${lado}`;
        if (d < 0) caixa.style.marginTop = px(d);
        recipiente.insertBefore(caixa, antes);
      }
      this.#escalonar(caixa);
      if (daPagina) caixa.dataset.fixo = "";
      caixa.append(e);
      marca.dataset.posto = "";
    }
  }
  /** De cima para baixo, em cada altura vale o mais largo dos que estão ali. */
  #escalonar(caixa: HTMLElement) {
    const degraus = this.#degraus.get(caixa)!;
    const alturas = [...new Set(degraus.flatMap((g) => [g.de, g.ate]))].sort((a, b) => a - b);
    const pontos = alturas.slice(1).flatMap((ate, i) => {
      const l = Math.max(0, ...degraus.filter((g) => g.de < ate && g.ate > alturas[i]!).map((g) => g.largura));
      return [`${px(l)} ${px(alturas[i]!)}`, `${px(l)} ${px(ate)}`];
    });
    caixa.style.width = px(Math.max(...degraus.map((g) => g.largura)));
    caixa.style.height = px(alturas.at(-1)!);
    caixa.style.shapeOutside = degraus.length > 1 ? `polygon(0 ${px(alturas[0]!)},${pontos.join(",")},0 ${px(alturas.at(-1)!)})` : `inset(${px(alturas[0]!)} 0 0 0)`;
  }

  /** O que mudou de página se põe de novo, na página nova. */
  #desfazer(resto: DocumentFragment) {
    for (const marca of resto.querySelectorAll<HTMLElement>("[data-posto]")) {
      const e = this.#m.soltos.get(marca.dataset.solto!)?.e;
      const caixa = e?.closest<HTMLElement>(".flut");
      if (!e || !caixa) continue;
      delete marca.dataset.posto;
      e.remove();
      const ficam = this.#degraus.get(caixa)!.filter((g) => g.dono !== marca.dataset.solto);
      this.#degraus.set(caixa, ficam);
      if (ficam.length) this.#escalonar(caixa);
      else caixa.remove();
    }
  }

  /** Os que ficam por cima ou por baixo do texto, depois que cada parágrafo achou o lugar dele. */
  #soltar(f: Folha) {
    const camadas = this.#porSoltos(f, f.papel);
    camadas.sort((a, b) => Number(a.doCorpo) - Number(b.doCorpo) || a.s.ordem - b.s.ordem);
    const atras = camadas.filter((c) => c.s.atras || !c.doCorpo).map((c) => c.e);
    f.papel.prepend(...atras);
    f.papel.append(...camadas.filter((c) => !c.s.atras && c.doCorpo).map((c) => c.e));
    // Dentro de uma caixa solta pode haver outra, que só agora tem de onde se contar.
    for (let novas = camadas.map((c) => c.e); novas.length; ) {
      novas = novas.flatMap((dona) => {
        this.#parar([dona], 0);
        this.#cercar([dona], f);
        const dela = this.#porSoltos(f, dona).sort((a, b) => a.s.ordem - b.s.ordem).map((c) => c.e);
        dona.after(...dela);
        return dela;
      });
    }
  }
  /** O de um cabeçalho, ou de um título de tabela que se repete, aparece em cada página: vai uma cópia. */
  #queVai(s: Solto, f: Folha, marca: Element): HTMLElement {
    const noutra = s.e.closest(".folha");
    return marca.closest(".cabeca,.pe") || (noutra && noutra !== f.e) ? (s.e.cloneNode(true) as HTMLElement) : s.e;
  }
  #porSoltos(f: Folha, onde: HTMLElement) {
    const papel = naTela(f.papel);
    const camadas: { s: Solto; e: HTMLElement; doCorpo: boolean }[] = [];
    for (const marca of this.#marcas([onde])) {
      if (marca.dataset.posto !== undefined) continue;
      const s = this.#m.soltos.get(marca.dataset.solto!);
      if (!s) continue;
      this.#tamanho(s);
      const recipiente = marca.closest(".bloco") ?? f.papel;
      let p: Element = marca;
      while (p.parentElement && p.parentElement !== recipiente) p = p.parentElement;
      const daCabeca = !!marca.closest(".cabeca,.pe");
      const e = this.#queVai(s, f, marca);
      const [x, y] = [this.#x(s, f, recipiente, marca), this.#y(s, f, p, marca)];
      e.style.position = "absolute";
      e.style.left = px(x);
      e.style.top = px(Math.max(0, Math.min(y, Math.max(0, papel.height / PT - s.altura))));
      marca.dataset.posto = "";
      camadas.push({ s, e, doCorpo: !daCabeca });
    }
    return camadas;
  }

  /** O texto que não coube numa caixa segue na que está ligada a ela. O que passa da última o Word não mostra. */
  #correrPelasCaixas() {
    const caixas = this.folhas.flatMap((f) => [...f.papel.querySelectorAll<HTMLElement>("[data-caixa]")]);
    const texto = (c: HTMLElement) => c.firstElementChild as HTMLElement;
    for (const primeira of caixas.filter((c) => texto(c).childElementCount)) {
      const vistas = new Set<HTMLElement>();
      for (let aqui = primeira; !vistas.has(aqui); ) {
        vistas.add(aqui);
        const iguais = aqui.dataset.proxima ? caixas.filter((c) => c.dataset.caixa === aqui.dataset.proxima) : [];
        const proxima = iguais.find((c) => c.closest(".folha") === aqui.closest(".folha")) ?? iguais[0];
        const { paddingTop, paddingBottom, paddingLeft, paddingRight } = getComputedStyle(aqui);
        const dePe = !aqui.style.writingMode;
        const cabe = dePe ? aqui.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) : aqui.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
        const passa = (dePe ? texto(aqui).offsetHeight : texto(aqui).offsetWidth) - cabe;
        // Por pouco, pode ser só a diferença de uma letra trocada: nada se corta.
        if (passa <= (proxima ? 1 : aqui.dataset.cresce !== undefined ? Infinity : 30 * PT)) break;
        // Numa caixa virada não se sabe onde partir.
        const virada = !dePe || !!aqui.closest('[style*="transform"]');
        const resto = virada ? null : cortar(texto(aqui), naTela(texto(aqui)).top + cabe, this.#infos, { forca: true });
        if (virada || (!proxima && resto?.querySelector("img,svg,math,[data-falta]"))) aqui.dataset.falta = "desenho";
        if (!resto || !proxima) break;
        if (texto(proxima).textContent) texto(proxima).prepend(resto);
        else texto(proxima).replaceChildren(resto);
        this.#parar([proxima], 0);
        aqui = proxima;
      }
    }
  }

  // OS CAMPOS QUE DEPENDEM DA PÁGINA

  #trocar(campo: HTMLElement, texto: string) {
    const folhas = [...campo.querySelectorAll("*"), campo].filter((e) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue));
    const [primeira, ...outras] = folhas;
    if (!primeira) campo.textContent = texto;
    else primeira.textContent = texto;
    for (const o of outras) o.textContent = "";
  }

  #escreverCampos() {
    const total = this.folhas.length;
    const daSecao = new Map<number, number>();
    for (const f of this.folhas) daSecao.set(f.numeroDaSecao, (daSecao.get(f.numeroDaSecao) ?? 0) + 1);
    const mudaram = new Set<Element>();
    const { doc } = this.#m;
    for (const f of this.folhas) {
      for (const c of f.papel.querySelectorAll<HTMLElement>("[data-campo]")) {
        const formato = c.dataset.formato || null;
        let texto: string | null = null;
        switch (c.dataset.campo) {
          case "PAGE":
            if (!c.closest(".cabeca,.pe")) texto = escrever(f.numero, formato ?? f.secao.formato);
            break;
          case "NUMPAGES":
            texto = escrever(total, formato);
            break;
          case "SECTIONPAGES":
            texto = escrever(daSecao.get(f.numeroDaSecao)!, formato);
            break;
          case "SECTION":
            texto = escrever(f.numeroDaSecao + 1, formato);
            break;
          case "PAGEREF": {
            const alvo = doc.getElementById(`m-${c.dataset.alvo}`)?.closest(".folha");
            const da = alvo && this.folhas.find((x) => x.e === alvo);
            if (da) texto = escrever(da.numero, formato ?? da.secao.formato);
            break;
          }
          case "STYLEREF":
            texto = this.#doEstilo(f, c.dataset.alvo ?? "", c.dataset.ultimo !== undefined);
            break;
        }
        if (texto === null || c.textContent === texto) continue;
        this.#trocar(c, texto);
        const p = c.closest("p,h1,h2,h3,h4,h5,h6");
        if (p?.querySelector(".t")) mudaram.add(p);
      }
    }
    if (mudaram.size) for (const p of mudaram) this.#parar([p], (p.closest(".bloco")?.clientWidth ?? 0) / PT);
  }

  /** O título do capítulo, repetido no alto da página: o primeiro dela ou o último de antes. */
  #doEstilo(f: Folha, nome: string, ultimo: boolean): string | null {
    const { todos } = this.#m.estilos;
    const quero = nome.toLowerCase();
    const ids = new Set([...todos.values()].filter((e) => e.nome.toLowerCase() === quero || e.id.toLowerCase() === quero || (/^\d$/.test(quero) && e.nome.toLowerCase() === `heading ${quero}`)).map((e) => e.id));
    if (!ids.size) return null;
    const textos = (g: Folha) => [...g.papel.querySelectorAll(".coluna p,.coluna h1,.coluna h2,.coluna h3,.coluna h4,.coluna h5,.coluna h6")].filter((p) => ids.has(this.#infos.get(p)?.p?.estilo ?? "") && p.textContent?.trim());
    for (let i = this.folhas.indexOf(f), aqui = true; i >= 0; i--, aqui = false) {
      const t = textos(this.folhas[i]!);
      const e = aqui && !ultimo ? t[0] : t.at(-1);
      if (e) return [...e.childNodes].filter((n) => !(n instanceof Element && n.matches(".rotulo,.t"))).map((n) => n.textContent).join("").trim();
    }
    return null;
  }
}

function textoAntes(p: Element, d: Element): boolean {
  const alcance = new Range();
  alcance.setStart(p, 0);
  alcance.setEndBefore(d);
  return !!alcance.toString().trim() || !!alcance.cloneContents().querySelector(".naLinha,math,.rotulo");
}
/** O alto da linha em que a dica está: ela não tem tamanho, mas o texto depois dela tem. */
function linhaDe(d: Element): number {
  const alcance = new Range();
  alcance.setStartAfter(d);
  alcance.setEndAfter(d.closest("p,h1,h2,h3,h4,h5,h6")!.lastChild!);
  const r = [...alcance.getClientRects()].find((x) => x.height > 1);
  return r ? r.top : naTela(d).top;
}
