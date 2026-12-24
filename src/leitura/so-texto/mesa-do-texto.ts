// ONDE A PESSOA ESTÁ NO "SÓ O TEXTO", e como se entra nele e se sai sem perder a linha. É para o texto o que a Mesa é para
// as folhas, e responde aos mesmos comandos (ver ../comandos.ts). Não conhece o React.
import type { Lugar, Pagina, PdfAberto } from "../../contratos/pdf.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";
import { aparencia, LETRAS, mudarAparencia, PADRAO } from "../../tema/tema.ts";
import { PIXELS_POR_PONTO, pontoNaPagina, pontoNaTela, tamanhoNaTela } from "../medidas.ts";
import { mesaDe, type Ida, type Mesa, type Vista } from "../mesa.ts";
import { selecaoDe } from "../texto/selecao.ts";
import { acharIgual, emLetras, linhaDaLetra, linhasDesde, soLetras, type LinhaNaTela, type PaginaEmLetras } from "./onde.ts";

/** A linha que não sai do lugar: a mesma das folhas (ver mesa.ts). */
const LINHA_QUE_LIA = 60;
const ONDE_SE_LE = 0.4;
/** Quanto do vão entre duas páginas fica em cima de quem vai ao começo de uma. */
const NO_COMECO = 8;

/** O ponto do papel e, junto, o do texto: quem o guarda e volta por `irPara` cai na mesma linha, em qualquer dos dois modos. */
interface LugarNoTexto extends Lugar {
  noTexto?: Preso;
}

/** Uma letra do texto e a altura da janela em que ela está. Sem letra (uma figura, uma página vazia), a parte da página. */
interface Preso {
  pagina: number;
  letra: number | null;
  parte: number;
  alto: number;
}

/** Aonde ir quando a página chegar. `acha` procura a letra, que só então se pode saber qual é. */
interface Chegada {
  pagina: number;
  acha: (letras: string) => number;
  parte: number;
  alto: number;
  /** Procura-se algo que está escrito na página, e não só o começo dela. */
  escrita?: boolean;
}

interface Letra {
  no: Text;
  i: number;
}

export class MesaDoTexto {
  readonly aberto: Loja<boolean> = criarLoja(false);
  #mesa: Mesa;
  #el: HTMLElement | null = null;
  #pedir: (paginas: readonly number[]) => void = () => {};
  #preso: Preso | null = null;
  #chegada: Chegada | null = null;
  #letras = new WeakMap<HTMLElement, { letras: string; onde: Letra[] }>();
  #daPagina = new Map<number, Promise<PaginaEmLetras>>();
  /** As que já chegaram, com o tamanho da folha: com elas se sabe na hora a que ponto do papel corresponde o do texto. */
  #noPapel = new Map<number, { p: PaginaEmLetras; folha: Pagina }>();
  /** O último ponto em que se trocou de modo: enquanto a pessoa não sai dele, a volta é exata. */
  #troca: { naPagina: Vista["lugar"]; noTexto: Preso | null } | null = null;
  #zoom = aparencia().letra / PADRAO.letra;
  #trocando = false;
  #vista: Vista;
  #ouvintes = new Set<() => void>();

  constructor(readonly pdf: PdfAberto) {
    this.#mesa = mesaDe(pdf);
    this.#vista = this.#nova(1, { pagina: 1 });
    selecaoDe(pdf).aoMudarTexto((numero) => {
      this.#daPagina.delete(numero);
      this.#noPapel.delete(numero);
    });
  }

  // ── O que os comandos usam ──

  vista = () => this.#vista;
  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };

  irPara = (lugar: LugarNoTexto, ida: Ida = {}) => {
    const pagina = Math.min(this.pdf.paginas, Math.max(1, Math.round(lugar.pagina)));
    // Foi para outro lugar: a página, na volta, tem de ir junto.
    this.#troca = null;
    if (lugar.noTexto) return this.#chega(deVolta(lugar.noTexto));
    if (lugar.x === undefined && lugar.y === undefined) return this.#chega({ pagina, acha: () => -1, parte: 0, alto: Math.min(NO_COMECO, ida.folga ?? NO_COMECO) });
    void Promise.all([this.pdf.pagina(pagina), this.#emLetras(pagina)]).then(([folha, p]) => {
      const altura = pontoNaTela(folha, 1, { x: lugar.x ?? 0, y: lugar.y ?? 0 }).y;
      this.#chega({ pagina, ...procura(p, linhasDesde(p, altura)), parte: altura / tamanhoNaTela(folha, 1).altura, alto: ida.folga ?? 90 });
    });
  };
  virar = (sentido: 1 | -1, de = this.#vista.pagina) => {
    const para = Math.min(this.pdf.paginas, Math.max(1, de + sentido));
    this.irPara({ pagina: para });
    return para;
  };
  mudarZoom = (zoom: number) => {
    if (!Number.isFinite(zoom)) return;
    this.#zoom = Math.min(LETRAS.at(-1)! / PADRAO.letra, Math.max(LETRAS[0] / PADRAO.letra, zoom));
    const quer = this.#zoom * PADRAO.letra;
    this.#poeLetra(LETRAS.reduce((a, b) => (Math.abs(b - quer) < Math.abs(a - quer) ? b : a)));
  };
  aumentar = () => this.#passo(1);
  diminuir = () => this.#passo(-1);
  /** O texto já ocupa a largura certa: voltam as letras do tamanho de sempre. */
  ajustarLargura = () => this.mudarZoom(1);
  paginaInteira = () => this.mudarZoom(1);

  #passo(sentido: 1 | -1) {
    const i = LETRAS.indexOf(aparencia().letra as (typeof LETRAS)[number]) + sentido;
    if (LETRAS[i]) this.mudarZoom(LETRAS[i] / PADRAO.letra);
  }
  #poeLetra(letra: number) {
    if (letra !== aparencia().letra) mudarAparencia({ letra });
    this.#publica();
  }

  // ── A troca de modo ──

  /** Da página para o texto, na linha que a pessoa lia. */
  async entrar() {
    if (this.aberto.ler() || this.#trocando) return;
    this.#trocando = true;
    try {
      const { lugar } = this.#mesa.vista();
      const t = this.#troca;
      const aMesma = t?.noTexto && t.naPagina.pagina === lugar.pagina && t.naPagina.x === lugar.x && t.naPagina.y === lugar.y;
      const chegada = aMesma ? deVolta(t.noTexto!) : await this.#daPaginaParaOTexto();
      await this.#carregaAsLetras();
      this.#troca = { naPagina: lugar, noTexto: null };
      this.#chega(chegada);
      this.aberto.mudar(() => true);
    } finally {
      this.#trocando = false;
    }
  }

  /** Do texto para a página, na mesma linha. */
  async sair() {
    if (!this.aberto.ler() || this.#trocando) return;
    this.#trocando = true;
    try {
      const preso = this.#preso ?? { pagina: this.#chegada?.pagina ?? 1, letra: 0, parte: 0, alto: 0 };
      const t = this.#troca;
      const parado = t && (!t.noTexto || Math.abs(this.#alturaDe(t.noTexto) - t.noTexto.alto) < 2);
      // Quem não saiu do lugar o encontra como deixou: as folhas não se mexeram.
      if (!parado) {
        const alvo = await this.#doTextoParaAPagina(preso);
        this.#mesa.irPara(alvo.lugar, { folga: alvo.alto });
      }
      this.aberto.mudar(() => false);
      this.#troca = { naPagina: this.#mesa.vista().lugar, noTexto: preso };
    } finally {
      this.#trocando = false;
    }
  }

  /** Se a letra chegasse com o texto já na tela, as linhas mudariam de lugar debaixo dos olhos da pessoa. */
  async #carregaAsLetras() {
    const familia = getComputedStyle(document.documentElement).getPropertyValue("--letra-leitura");
    if (familia) await Promise.all(["400", "italic 400", "600"].map((peso) => document.fonts?.load(`${peso} 22px ${familia}`))).catch(() => {});
  }

  async #daPaginaParaOTexto(): Promise<Chegada> {
    const janela = (this.#el ?? document.documentElement).clientHeight;
    const naLinha = this.#mesa.folhasNaAltura(LINHA_QUE_LIA);
    // Com duas lado a lado, a da esquerda, a não ser que só a outra tenha o que ler nesta altura.
    let melhor: (Chegada & { longe: number }) | null = null;
    for (const f of [...naLinha, ...this.#mesa.folhasNaAltura(janela * 0.8).filter((f) => !naLinha.some((n) => n.pagina.numero === f.pagina.numero))]) {
      const { numero } = f.pagina;
      const inteira = await this.pdf.pagina(numero);
      const p = await this.#emLetras(numero);
      // A folha pode estar sem as margens e em outro zoom: as alturas se passam pela medida do PDF.
      const naInteira = (y: number) => pontoNaTela(inteira, 1, pontoNaPagina(f.pagina, f.escala, { x: 0, y })).y;
      const naJanela = (y: number) => f.alto + pontoNaTela(f.pagina, f.escala, pontoNaPagina(inteira, 1, { x: 0, y })).y;
      const altura = Math.max(0, naInteira(LINHA_QUE_LIA - f.alto));
      const linhas = linhasDesde(p, altura);
      const alto = linhas[0] ? naJanela(linhas[0].topo) : Infinity;
      if (alto < janela * 0.8 && (!melhor || alto < melhor.longe - 40)) {
        const primeira = f.alto >= 0 && !p.linhas.some((l) => l.topo < linhas[0]!.topo - 1);
        // O começo da folha à vista é o começo da página, e não a primeira linha dela no meio da tela.
        melhor = { pagina: numero, ...(primeira ? { acha: () => -1, alto: NO_COMECO } : { ...procura(p, linhas), alto }), parte: 0, longe: alto };
      }
      // Uma figura do tamanho da tela: vale a linha que ficou logo acima dela.
      const acima: LinhaNaTela | undefined = linhas.length || melhor ? undefined : p.linhas.reduce<LinhaNaTela | undefined>((a, l) => (a && a.topo > l.topo ? a : l), undefined);
      if (acima && f === naLinha[0]) melhor = { pagina: numero, ...procura(p, [acima]), parte: 0, alto: naJanela(acima.topo), longe: Infinity };
    }
    if (melhor) return melhor;
    const f = naLinha[0];
    if (!f) return { pagina: this.#mesa.vista().pagina, acha: () => -1, parte: 0, alto: NO_COMECO };
    // Só imagem, sem uma linha por perto: a mesma parte da página.
    return { pagina: f.pagina.numero, acha: () => -1, parte: Math.min(1, Math.max(0, (LINHA_QUE_LIA - f.alto) / f.altura)), alto: Math.min(LINHA_QUE_LIA, Math.max(f.alto, NO_COMECO)) };
  }

  async #doTextoParaAPagina(preso: Preso): Promise<{ lugar: Lugar; alto: number }> {
    // O começo da página é o começo da folha, com o branco de cima dela.
    if (preso.letra === 0 && preso.alto >= 0) return { lugar: { pagina: preso.pagina }, alto: 28 };
    await Promise.all([preso.pagina, preso.pagina + 1].filter((n) => n <= this.pdf.paginas).map((n) => this.#emLetras(n)));
    const aqui = this.#naFolha(preso);
    return { lugar: aqui ? { pagina: aqui.folha.numero, ...pontoNaPagina(aqui.folha, 1, { x: 0, y: aqui.y }) } : { pagina: preso.pagina }, alto: preso.alto };
  }

  /** A folha em que está um ponto do texto, e a altura dele nela. Nulo enquanto não se sabe. */
  #naFolha({ pagina, letra, parte }: Preso): { folha: Pagina; y: number } | null {
    const aqui = this.#noPapel.get(pagina);
    const secao = this.#secao(pagina);
    if (!aqui) return null;
    if (letra === null || !secao) return { folha: aqui.folha, y: parte * tamanhoNaTela(aqui.folha, 1).altura };
    const { letras } = this.#letrasDe(secao);
    // Um parágrafo pode ter começado numa página e acabar na seguinte.
    for (const nela of [aqui, this.#noPapel.get(pagina + 1)]) {
      const i = nela ? acharIgual(nela.p.letras, letras, letra) : -1;
      const linha = i < 0 ? null : linhaDaLetra(nela!.p, i);
      if (linha) return { folha: nela!.folha, y: linha.topo };
    }
    return { folha: aqui.folha, y: 0 };
  }

  /** O ponto do papel em que se está, para o sumário: a folha e a altura nela, em pixels a 100%. */
  linhaNaFolha(): { pagina: Pagina; y: number; escala: number } | null {
    const aqui = this.#preso && this.#naFolha(this.#preso);
    return aqui && { pagina: aqui.folha, y: aqui.y, escala: 1 };
  }

  #emLetras(numero: number) {
    let p = this.#daPagina.get(numero);
    if (!p) {
      p = Promise.all([this.pdf.pagina(numero), selecaoDe(this.pdf).texto(numero)]).then(
        ([folha, texto]) => {
          const p = emLetras(folha, texto);
          this.#noPapel.set(numero, { p, folha });
          return p;
        },
        () => ({ letras: "", linhas: [] }), // Uma página que não abriu não tem linhas.
      );
      this.#daPagina.set(numero, p);
    }
    return p;
  }

  // ── O que a tela usa ──

  /** Põe o texto numa janela rolável. `pedir` recebe as páginas de que se precisa, das mais urgentes às menos. */
  ligar(el: HTMLElement, pedir: (paginas: readonly number[]) => void): () => void {
    this.#el = el;
    this.#pedir = pedir;
    this.#zoom = aparencia().letra / PADRAO.letra;
    let quadro = 0;
    const rolou = () => (quadro ||= requestAnimationFrame(() => ((quadro = 0), this.#rolou())));
    const mexeu = () => void (this.#chegada = null);
    const mede = new ResizeObserver(() => this.recolocar());
    mede.observe(el);
    el.addEventListener("scroll", rolou, { passive: true });
    for (const tipo of ["wheel", "pointerdown", "keydown"]) el.addEventListener(tipo, mexeu, { passive: true });
    if (!this.#chegada && this.#preso) {
      this.#chegada = deVolta(this.#preso);
    }
    this.recolocar();
    this.#rolou();
    return () => {
      cancelAnimationFrame(quadro);
      mede.disconnect();
      el.removeEventListener("scroll", rolou);
      for (const tipo of ["wheel", "pointerdown", "keydown"]) el.removeEventListener(tipo, mexeu);
      this.#el = null;
      this.#pedir = () => {};
    };
  }

  /** O que está na tela mudou de tamanho (a letra, a janela) ou chegou: a linha que a pessoa lia volta para onde estava. */
  recolocar() {
    const el = this.#el;
    if (!el?.clientHeight) return;
    const c = this.#chegada;
    if (c) {
      // O começo da página pode ser o fim de um parágrafo da anterior, e é nela que ele está escrito.
      const dela = this.#achaNa(c.pagina, c);
      const daOutra = dela === -1 && c.escrita ? this.#achaNa(c.pagina - 1, c) : -1;
      if (typeof daOutra === "number" && daOutra >= 0) this.#poe({ pagina: c.pagina - 1, letra: daOutra, parte: 0, alto: c.alto });
      else this.#poe({ pagina: c.pagina, letra: dela === null || dela < 0 ? null : dela, parte: c.parte, alto: c.alto });
      if (dela !== null && daOutra !== null) {
        this.#chegada = null;
        // Perto do fim o texto não rola tanto: guarda-se a altura em que a linha ficou, e não a que se queria.
        if (this.#troca) this.#troca.noTexto = { ...this.#preso!, alto: this.#alturaDe(this.#preso!) };
      } else this.#pede(dela === null ? c.pagina : c.pagina - 1);
    } else if (this.#preso) this.#poe(this.#preso);
    this.#publica();
  }

  /** Chegaram páginas. Se não se espera nenhuma, o próprio navegador segura a linha que a pessoa lê. */
  chegaram() {
    if (this.#chegada) this.recolocar();
    else this.#publica();
  }

  /** A letra que se procura, -1 se não está nesta página, e nulo se a página ainda não chegou. */
  #achaNa(pagina: number, c: Chegada): number | null {
    if (pagina < 1) return -1;
    const secao = this.#secao(pagina);
    return secao?.dataset.pronta === undefined ? null : c.acha(this.#letrasDe(secao).letras);
  }

  #chega(c: Chegada) {
    this.#chegada = c;
    if (!this.#el) this.#vista = this.#nova(c.pagina, { pagina: c.pagina });
    this.recolocar();
    this.#pede(c.pagina);
  }

  #secao = (pagina: number) => this.#el?.querySelector<HTMLElement>(`[data-pagina-do-texto="${pagina}"]`) ?? null;

  /** As letras de uma página, e em que ponto da tela está cada uma. Os sinais e o "p. 3" não são do texto. */
  #letrasDe(secao: HTMLElement) {
    const corpo = secao.querySelector<HTMLElement>("[data-corpo]") ?? secao;
    let l = this.#letras.get(corpo);
    if (!l) {
      l = { letras: "", onde: [] };
      const nos = document.createTreeWalker(corpo, NodeFilter.SHOW_TEXT, (n) => (n.parentElement!.closest("[data-fora]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
      while (nos.nextNode()) {
        const no = nos.currentNode as Text;
        const { letras, de } = soLetras(no.data);
        l.letras += letras;
        for (const i of de) l.onde.push({ no, i });
      }
      this.#letras.set(corpo, l);
    }
    return l;
  }

  #caixa({ no, i }: Letra) {
    const r = document.createRange();
    r.setStart(no, i);
    r.setEnd(no, i + 1);
    return r.getBoundingClientRect();
  }

  /** A que altura da janela o lugar está agora. */
  #alturaDe(p: Preso): number {
    const secao = this.#secao(p.pagina);
    if (!secao) return p.alto;
    const letra = p.letra === null ? undefined : this.#letrasDe(secao).onde[p.letra];
    const caixa = secao.getBoundingClientRect();
    return (letra ? this.#caixa(letra).top : caixa.top + p.parte * caixa.height) - this.#el!.getBoundingClientRect().top;
  }

  #poe(p: Preso) {
    if (!this.#secao(p.pagina)) return;
    const anda = this.#alturaDe(p) - p.alto;
    if (Math.abs(anda) > 0.5) this.#el!.scrollTop += anda;
    this.#preso = p;
  }

  #rolou() {
    const el = this.#el;
    if (!el?.clientHeight) return;
    if (!this.#chegada) this.#preso = this.#ondeEsta();
    this.#publica();
    this.#pede();
  }

  #noFim() {
    const { scrollTop, clientHeight, scrollHeight } = this.#el!;
    return scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1;
  }

  /** A seção que está numa altura da janela. */
  #secaoEm(altura: number): HTMLElement | null {
    const el = this.#el!;
    const secoes = el.querySelectorAll<HTMLElement>("[data-pagina-do-texto]");
    const alto = el.getBoundingClientRect().top;
    let [de, ate] = [0, secoes.length - 1];
    while (de < ate) {
      const meio = (de + ate + 1) >> 1;
      if (secoes[meio]!.getBoundingClientRect().top - alto <= altura) de = meio;
      else ate = meio - 1;
    }
    return secoes[de] ?? null;
  }

  /** A primeira letra a partir da linha que a pessoa lê. */
  #ondeEsta(): Preso | null {
    const secao = this.#secaoEm(this.#noFim() ? this.#el!.clientHeight * ONDE_SE_LE : LINHA_QUE_LIA);
    if (!secao) return null;
    const alto = this.#el!.getBoundingClientRect().top;
    const caixa = secao.getBoundingClientRect();
    const pagina = Number(secao.dataset.paginaDoTexto);
    const { onde } = this.#letrasDe(secao);
    // No fim do PDF não há mais o que rolar: quem lê já passou da linha de cima.
    const linha = alto + (this.#noFim() ? this.#el!.clientHeight * ONDE_SE_LE : LINHA_QUE_LIA);
    // O começo da página está à vista: é nele que ela está, mesmo que o título passe da linha.
    if (onde[0] && caixa.top >= alto && this.#caixa(onde[0]).top - alto < LINHA_QUE_LIA) return { pagina, letra: 0, parte: 0, alto: this.#caixa(onde[0]).top - alto };
    let [de, ate] = [0, onde.length];
    while (de < ate) {
      const meio = (de + ate) >> 1;
      const c = this.#caixa(onde[meio]!);
      if ((c.top + c.bottom) / 2 < linha) de = meio + 1;
      else ate = meio;
    }
    // Numa figura do tamanho da tela, vale a letra que ficou logo acima dela.
    const embaixo = onde[de] && this.#caixa(onde[de]!).top - alto < this.#el!.clientHeight * 0.8;
    const letra = embaixo ? de : de - 1;
    if (onde[letra]) return { pagina, letra, parte: 0, alto: this.#caixa(onde[letra]!).top - alto };
    return { pagina, letra: null, parte: (linha - caixa.top) / Math.max(1, caixa.height), alto: linha - alto };
  }

  /** As páginas à vista primeiro, depois as que vêm e as que passaram. */
  #pede(centro?: number) {
    const el = this.#el;
    if (!el) return;
    const [a, b] = [this.#secaoEm(0), this.#secaoEm(el.clientHeight)].map((s) => Number(s?.dataset.paginaDoTexto ?? 1));
    const paginas = centro ? [centro] : [];
    for (let n = a!; n <= b!; n++) paginas.push(n);
    paginas.push(b! + 1, b! + 2, b! + 4, a! - 1, a! - 3);
    this.#pedir(paginas);
  }

  #nova(pagina: number, lugar: LugarNoTexto): Vista {
    return { pagina, ate: pagina, lugar, zoom: this.#zoom, ajuste: "livre", falhas: this.#mesa.vista().falhas, letra: aparencia().letra };
  }

  /** O que estaria no alto da janela se ali estivesse a página, com esta linha na mesma altura. */
  #lugar(noTexto: Preso): LugarNoTexto {
    const { pagina, letra, alto } = noTexto;
    if (letra === 0 && alto >= 0) return { pagina, noTexto };
    for (const n of [pagina, pagina + 1]) if (n <= this.pdf.paginas && !this.#daPagina.has(n)) void this.#emLetras(n).then(() => this.#publica());
    const aqui = this.#naFolha(noTexto);
    if (!aqui) return { pagina, noTexto };
    const y = Math.max(0, aqui.y - alto / (this.#mesa.vista().zoom * PIXELS_POR_PONTO));
    return { pagina: aqui.folha.numero, ...pontoNaPagina(aqui.folha, 1, { x: 0, y }), noTexto };
  }

  #publica() {
    if (!this.#el) return;
    const el = this.#el;
    const secao = this.#secaoEm(this.#noFim() ? el.clientHeight : LINHA_QUE_LIA);
    const p = this.#preso;
    const lugar: LugarNoTexto = p ? this.#lugar(p) : { pagina: 1 };
    const nova = this.#nova(this.#chegada?.pagina ?? Number(secao?.dataset.paginaDoTexto ?? 1), lugar);
    if (JSON.stringify(nova) === JSON.stringify(this.#vista)) return;
    this.#vista = nova;
    for (const f of [...this.#ouvintes]) f();
  }
}

const deVolta = ({ pagina, letra, parte, alto }: Preso): Chegada => ({ pagina, acha: () => letra ?? -1, parte, alto });

/** Procura a primeira destas linhas que também esteja no texto corrido: o cabeçalho e o número da página não estão. */
const procura = (p: PaginaEmLetras, linhas: readonly LinhaNaTela[]) => ({
  escrita: linhas.length > 0,
  acha(letras: string) {
    for (const l of linhas.slice(0, 12)) {
      const i = acharIgual(letras, p.letras, l.letra);
      if (i >= 0) return i;
    }
    return -1;
  },
});

const mesas = new WeakMap<PdfAberto, MesaDoTexto>();

export function mesaDoTexto(pdf: PdfAberto): MesaDoTexto {
  let mesa = mesas.get(pdf);
  if (!mesa) mesas.set(pdf, (mesa = new MesaDoTexto(pdf)));
  return mesa;
}
