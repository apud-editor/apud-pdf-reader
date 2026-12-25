// A MESA: onde estão as folhas, em que zoom, e o que a pessoa vê. É dela que as outras partes recebem os comandos
// (ver comandos.ts). Não conhece o React: as folhas ouvem a cena e se redesenham quando ela muda.
import { ErroDaPagina, type Lugar, type Pagina, type PdfAberto, type Quadro } from "../contratos/pdf.ts";
import { amostraDe, cortar, Medidor } from "./aparencia/margens.ts";
import { Desenhista, MEDIDAS } from "./desenhista.ts";
import { dispor, EM_CIMA, ENTRE, folhaDaLinha, folhaEm, linhaDaFolha, linhaEm, noLimite, prender, proximoZoom, quantoCabe, soltar, type Disposicao, type Jeito, type Preso } from "./disposicao.ts";
import { PIXELS_POR_PONTO, pontoNaPagina, pontoNaTela, quadroNaPagina, tamanhoNaTela, type Caixa, type Ponto } from "./medidas.ts";

export type Ajuste = "livre" | "largura" | "pagina";

export interface Vista {
  /** A página que a pessoa está lendo. */
  pagina: number;
  /** Com duas lado a lado, a última da linha que ela está lendo. Com uma, a mesma. */
  ate: number;
  /** O ponto do PDF que está no alto da janela. Para voltar exatamente a ele: `irPara(lugar, { folga: 0 })`. */
  lugar: Lugar;
  /** 1 é o tamanho de verdade da folha (100%). */
  zoom: number;
  ajuste: Ajuste;
  /** As páginas que não abriram, das que já se tentou. */
  falhas: readonly number[];
  /** Só no "Só o texto": o tamanho da letra, em pixels, que a barra mostra no lugar do zoom ("Letra 22"). */
  letra?: number;
}

export interface Ida {
  /** Pixels entre o alto da janela e o lugar. Sem isto: 28 para o começo de uma página, 90 para um ponto dentro dela. */
  folga?: number;
  /** Rola até lá, em vez de pular. Só quando é perto, e nunca com o movimento reduzido. */
  manso?: boolean;
}

/** O jeito de ver as folhas, que a pessoa escolhe em "Aa". */
export interface Arranjo {
  margens: "inteiras" | "cortadas";
  juntas: 1 | 2;
  /** Em tela cheia, só a folha: ela cresce um pouco, e volta ao que era na saída. */
  cheia: boolean;
}

/** O que as folhas precisam saber para se pôr na tela. */
export interface Cena {
  escala: number;
  largura: number;
  altura: number;
  /**
   * `pagina` é a que se vê; `inteira`, a mesma sem o corte das margens. `presa`: está aqui a pedido de alguém (ver
   * `segurar`), e não por estar perto da vista.
   */
  montadas: readonly { pagina: Pagina; inteira: Pagina; caixa: Caixa; presa: boolean }[];
}

const FOLHA_A4: Omit<Pagina, "numero"> = { largura: 595.28, altura: 841.89, giro: 0 };
/** A linha que não sai do lugar quando a janela muda: um pouco abaixo do alto. */
const LINHA_QUE_LIA = 60;
/** A página que se lê é a que passou desta altura da janela. */
const ONDE_SE_LE = 0.4;
const ZOOM_PAROU = 140;
/** Janelas que se desenham antes, no rumo em que a pessoa rola. Para o outro lado, uma. */
const ADIANTA = 3;
/** O zoom da tela cheia, quando a pessoa lia em menos que isto e a folha cabe. */
const ZOOM_DA_CHEIA = 1.2;
const deitada = (p: Pagina) => p.giro === 90 || p.giro === 270;
const quieto = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Mesa {
  /** As páginas como se veem: sem as margens, se a pessoa as cortou. */
  #paginas: Pagina[] = [];
  #inteiras: Pagina[] = [];
  #arranjo: Arranjo = { margens: "inteiras", juntas: 1, cheia: false };
  #jeito: Jeito = { juntas: 1, primeiraSozinha: false };
  #medidor: Medidor;
  /** Quanto o zoom cresceu com o corte das margens. Nulo: a folha está inteira. */
  #cresceu: number | null = null;
  #antesDaCheia: { era: { zoom: number; cabia: boolean }; ficou: { zoom: number; cabia: boolean } } | null = null;
  #conhecidas = new Set<number>();
  #falhas: readonly number[] = [];
  #janela = { largura: 0, altura: 0 };
  #nitidez = 1;
  #ajuste: Ajuste = "livre";
  /** O zoom que a pessoa escolheu. Se a folha cabia na largura, continua cabendo quando a janela estreita. */
  #escolhido = { zoom: 1, cabia: true };
  #zoom = 1;
  #disposicao: Disposicao = { largura: 0, altura: 0, folhas: [], linhas: [] };
  #rolagem: Ponto = { x: 0, y: 0 };
  #sentido: 1 | -1 = 1;
  /** O ponto do papel que não pode se mexer, e onde ele está na janela. Vale até a pessoa rolar. */
  #preso: { ponto: Ponto; papel: Preso } | null = null;
  #presas = new Map<string, readonly number[]>();
  #ida: { lugar: Lugar; ida: Ida } | null = null;
  #comecou = false;
  #el: HTMLElement | null = null;
  #desenhista: Desenhista | null = null;
  #zoomParou: ReturnType<typeof setTimeout> | undefined;
  #cena: Cena = { escala: 0, largura: 0, altura: 0, montadas: [] };
  #escondidas: ReadonlyMap<number, readonly string[]> = new Map();
  #vista: Vista = { pagina: 1, ate: 1, lugar: { pagina: 1 }, zoom: 1, ajuste: "livre", falhas: [] };
  #ouvemACena = new Set<() => void>();
  #ouvemAVista = new Set<() => void>();
  #ouvemAFolha = new Map<number, Set<() => void>>();
  #ouvemARolagem = new Set<() => void>();
  /** Entre quantos PDFs à vista se divide o limite das imagens. */
  #partes = 1;

  constructor(readonly pdf: PdfAberto) {
    this.#medidor = new Medidor(pdf, () => this.#recorta());
  }

  // ── O que as outras partes usam ──

  vista = () => this.#vista;
  ouvir = (aviso: () => void) => {
    this.#ouvemAVista.add(aviso);
    return () => void this.#ouvemAVista.delete(aviso);
  };

  irPara = (lugar: Lugar, ida: Ida = {}) => {
    const numero = Math.min(this.pdf.paginas, Math.max(1, Math.round(lugar.pagina)));
    const pedido = { lugar: { ...lugar, pagina: numero }, ida };
    this.#ida = pedido;
    if (!this.#temJanela()) return;
    if (this.#conhecidas.has(numero)) return this.#vai();
    // A página pode ter outro tamanho: só depois de saber qual é que se vai até ela.
    void this.#conhece([numero]).then(() => this.#ida === pedido && this.#temJanela() && this.#vai());
  };

  /** `ponto` é o que fica parado, em pixels da janela das folhas. Sem ele, a linha que a pessoa lia. */
  mudarZoom = (zoom: number, ponto?: Ponto) => {
    if (!Number.isFinite(zoom)) return;
    this.#poeZoom("livre", noLimite(zoom), ponto);
  };
  aumentar = () => this.mudarZoom(proximoZoom(this.#zoom, 1));
  diminuir = () => this.mudarZoom(proximoZoom(this.#zoom, -1));
  ajustarLargura = () => this.#poeZoom("largura", this.#zoom);
  paginaInteira = () => {
    this.#poeZoom("pagina", this.#zoom);
    if (this.#temJanela()) this.irPara({ pagina: this.#vista.pagina });
  };

  /** À página seguinte ou à anterior. Com duas na tela, anda de duas em duas. Devolve aquela a que foi. */
  virar = (sentido: 1 | -1, de = this.#vista.pagina) => {
    const [primeira, ultima] = this.#linha(de - 1);
    const vizinha = sentido > 0 ? Math.min(this.pdf.paginas - 1, ultima + 1) : Math.max(0, primeira - 1);
    const para = this.#linha(vizinha)[0] + 1;
    this.irPara({ pagina: para });
    return para;
  };

  /** Muda o jeito de ver as folhas sem tirar a pessoa da linha que ela lia. */
  arranjar = (novo: Partial<Arranjo>) => {
    const antes = this.#arranjo;
    const agora = (this.#arranjo = { ...antes, ...novo });
    if (agora.juntas !== antes.juntas) {
      this.#jeito = { ...this.#jeito, juntas: agora.juntas };
      // Duas folhas têm de caber juntas, mesmo que uma, no zoom de antes, não coubesse.
      this.#rearruma(() => (this.#escolhido = { ...this.#escolhido, cabia: this.#escolhido.cabia || agora.juntas === 2 }));
      if (agora.juntas === 2) void this.#perguntaDaPrimeira();
    }
    if (agora.cheia !== antes.cheia) this.#rearruma(() => this.#entraOuSaiDaCheia(agora.cheia));
    if (agora.margens !== antes.margens) {
      if (agora.margens === "inteiras") this.#recorta();
      else if (this.#comecou) void this.#comecaOCorte();
    }
  };

  // ── O lado a lado ──

  /** Com dois PDFs na tela, cada um fica com metade do limite das imagens. Vale da próxima vez que se ligar. */
  repartir = (partes: number) => void (this.#partes = partes);

  /**
   * Em que ponto do PDF está o alto da janela, contado em folhas: 2,5 é a meio caminho da terceira para a quarta. Serve
   * para duas mesas andarem a mesma parte da própria página. Nulo enquanto não há janela.
   */
  posicao = (): number | null => {
    if (!this.#el || !this.#temJanela()) return null;
    const d = this.#disposicao;
    const y = this.#rolagem.y + EM_CIMA;
    const { de, ate, top, altura } = d.linhas[linhaEm(d, y)]!;
    return de + (Math.max(0, y - top) / (altura + ENTRE)) * (ate - de + 1);
  };

  porNaPosicao = (posicao: number) => {
    if (!this.#el || !this.#temJanela()) return;
    const linhas = this.#disposicao.linhas;
    const { de, ate, top, altura } = linhas.findLast((l) => l.de <= posicao) ?? linhas[0]!;
    const y = top + ((Math.max(0, posicao) - de) / (ate - de + 1)) * (altura + ENTRE) - EM_CIMA;
    this.#ida = null;
    this.#preso = null;
    if (y !== this.#rolagem.y) this.#sentido = y > this.#rolagem.y ? 1 : -1;
    this.#poeRolagem(this.#rolagem.x, y);
    this.aplicaRolagem();
  };

  /** Outro a cada vez que as folhas mudam de tamanho (a janela, o zoom): é como se sabe que ninguém rolou. */
  desenho = (): unknown => this.#disposicao;

  /** Avisa sempre que o que está à vista pode ter mudado, também dentro de uma folha deitada, em que a vista não muda. */
  aoRolar = (aviso: () => void) => {
    this.#ouvemARolagem.add(aviso);
    return () => void this.#ouvemARolagem.delete(aviso);
  };

  // ── O que as folhas usam ──

  cena = () => this.#cena;
  ouvirCena = (aviso: () => void) => {
    this.#ouvemACena.add(aviso);
    return () => void this.#ouvemACena.delete(aviso);
  };
  folha = (numero: number) => this.#desenhista?.folha(numero) ?? null;
  ouvirFolha = (numero: number, aviso: () => void) => {
    const lista = this.#ouvemAFolha.get(numero) ?? new Set();
    this.#ouvemAFolha.set(numero, lista.add(aviso));
    return () => void lista.delete(aviso);
  };
  memoria = () => this.#desenhista?.memoria() ?? 0;

  /** Mantém páginas montadas mesmo longe da vista (é o que segura as duas pontas de uma seleção). */
  segurar(quem: string, paginas: readonly number[]) {
    if ((this.#presas.get(quem) ?? []).join() === paginas.join()) return;
    this.#presas.set(quem, paginas);
    // A janela pode ter acabado de rolar, com o aviso dela ainda por vir: publicar a rolagem de antes a puxaria de volta.
    if (this.#el) this.#rolou(this.#el.scrollLeft, this.#el.scrollTop);
    this.#publica();
  }

  /** Que anotações do arquivo ficam fora da imagem de cada página, porque a tela as desenha por cima (parte 3a). */
  esconder(porPagina: ReadonlyMap<number, readonly string[]>) {
    this.#escondidas = porPagina;
    this.#mira();
  }

  /** Põe a mesa numa janela rolável. Devolve como tirá-la: as imagens saem da memória, o lugar e o zoom ficam. */
  ligar(el: HTMLElement): () => void {
    this.#el = el;
    const medidas = { ...MEDIDAS, limite: MEDIDAS.limite / this.#partes, teto: MEDIDAS.teto / this.#partes };
    this.#desenhista = new Desenhista(this.pdf, (numero) => this.#mudouAFolha(numero), medidas);
    this.#medidor.pausar(false);
    // `clientWidth` arredonda: numa mesa de 1518,7 ele diz 1519, e um papel dessa largura já rolaria para o lado. Quem diz a
    // medida exata é o observador.
    let dentro = { width: el.clientWidth, height: el.clientHeight };
    const mediu = () => this.#mediu(Math.floor(dentro.width), Math.floor(dentro.height), devicePixelRatio || 1);
    const observador = new ResizeObserver(([visto]) => {
      dentro = visto!.contentRect;
      mediu();
    });
    observador.observe(el);
    const rolou = () => this.#rolou(el.scrollLeft, el.scrollTop);
    el.addEventListener("scroll", rolou, { passive: true });
    // Levar a janela para um monitor de outra nitidez não muda o tamanho dela.
    let nitidez: MediaQueryList | null = null;
    const vigiaNitidez = () => {
      nitidez = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      nitidez.addEventListener("change", mudouNitidez, { once: true });
    };
    const mudouNitidez = () => {
      mediu();
      vigiaNitidez();
    };
    vigiaNitidez();
    mediu();
    void this.#comeca();
    return () => {
      observador.disconnect();
      el.removeEventListener("scroll", rolou);
      nitidez?.removeEventListener("change", mudouNitidez);
      clearTimeout(this.#zoomParou);
      this.#zoomParou = undefined;
      this.#medidor.pausar(true);
      this.#desenhista?.fechar();
      this.#desenhista = null;
      this.#el = null;
    };
  }

  /** Depois de a cena estar na tela, a rolagem vai para onde ela manda. */
  aplicaRolagem() {
    const el = this.#el;
    if (!el || !this.#temJanela()) return;
    if (Math.abs(el.scrollTop - this.#rolagem.y) > 0.5) el.scrollTop = this.#rolagem.y;
    if (Math.abs(el.scrollLeft - this.#rolagem.x) > 0.5) el.scrollLeft = this.#rolagem.x;
  }

  rolarPor(x: number, y: number) {
    this.#el?.scrollBy({ left: x, top: y, behavior: "instant" });
  }

  /** A folha mais perto de um ponto da janela, e o ponto dentro dela, em pixels. */
  folhaNoPonto(ponto: Ponto): { pagina: Pagina; caixa: Caixa; dentro: Ponto; escala: number } | null {
    const d = this.#disposicao;
    if (!d.folhas.length) return null;
    const [x, y] = [ponto.x + this.#rolagem.x, ponto.y + this.#rolagem.y];
    let linha = linhaEm(d, y);
    const [esta, proxima] = [d.linhas[linha]!, d.linhas[linha + 1]];
    if (proxima && y > esta.top + esta.altura && proxima.top - y < y - esta.top - esta.altura) linha++;
    const i = folhaDaLinha(d, linha, x);
    const caixa = d.folhas[i]!;
    return { pagina: this.#paginas[i]!, caixa, dentro: { x: x - caixa.left, y: y - caixa.top }, escala: this.#escala() };
  }

  /** As folhas que passam por uma altura da janela (as duas, quando estão lado a lado), e onde está o alto de cada uma. */
  folhasNaAltura(y: number): { pagina: Pagina; escala: number; alto: number; altura: number }[] {
    const d = this.#disposicao;
    if (!d.linhas.length) return [];
    const { de, ate } = d.linhas[linhaEm(d, y + this.#rolagem.y)]!;
    return d.folhas.slice(de, ate + 1).map((c, i) => ({ pagina: this.#paginas[de + i]!, escala: this.#escala(), alto: c.top - this.#rolagem.y, altura: c.height }));
  }

  // ── O miolo ──

  #escala = () => this.#zoom * PIXELS_POR_PONTO;
  #linha = (i: number) => linhaDaFolha(i, this.pdf.paginas, this.#jeito);
  #temJanela = () => this.#janela.largura > 0 && this.#disposicao.folhas.length > 0;

  async #comeca() {
    if (this.#comecou) return this.#publica();
    this.#comecou = true;
    // Sem saber o tamanho de todas, cada uma começa com o da primeira que abre. As certas chegam logo depois.
    const alvo = this.#ida?.lugar.pagina ?? 1;
    let modelo: Omit<Pagina, "numero"> = FOLHA_A4;
    for (const n of [...new Set([alvo, 1, 2, 3])].filter((n) => n <= this.pdf.paginas)) {
      try {
        modelo = await this.pdf.pagina(n);
        break;
      } catch (erro) {
        this.#falhou(n, erro);
      }
    }
    this.#inteiras = this.#paginas = Array.from({ length: this.pdf.paginas }, (_, i) => ({ ...modelo, numero: i + 1 }));
    if (this.#jeito.juntas === 2) await this.#perguntaDaPrimeira();
    // Todas as da linha: é o tamanho delas que diz o zoom em que cabem.
    const [de, ate] = this.#linha(alvo - 1);
    await this.#conhece(ate > de ? [de + 1, ate + 1] : [alvo]);
    if (this.#arranjo.margens === "cortadas") await this.#comecaOCorte();
    if (this.#janela.largura > 0) this.#primeiraVez();
    const todas = Array.from({ length: this.pdf.paginas }, (_, i) => i + 1).sort((a, b) => Math.abs(a - alvo) - Math.abs(b - alvo));
    for (let i = 0; i < todas.length; i += 50) await this.#conhece(todas.slice(i, i + 50));
  }

  #primeiraVez() {
    this.#calculaZoom();
    this.#dispoe();
    this.#rolagem = { x: (this.#disposicao.largura - this.#janela.largura) / 2, y: 0 };
    if (this.#ida) this.#vai();
    else this.#publica();
  }

  async #conhece(numeros: readonly number[]) {
    const novas = await Promise.all(
      numeros
        .filter((n) => !this.#conhecidas.has(n))
        .map((n) =>
          this.pdf.pagina(n).catch((erro: unknown) => {
            this.#falhou(n, erro);
            return { ...this.#inteiras[n - 1]!, numero: n };
          }),
        ),
    );
    let mudou = false;
    const inteiras = [...this.#inteiras];
    for (const p of novas) {
      this.#conhecidas.add(p.numero);
      const antes = inteiras[p.numero - 1]!;
      inteiras[p.numero - 1] = p;
      mudou ||= JSON.stringify(antes) !== JSON.stringify(p);
    }
    if (!mudou) return;
    this.#poe(this.#cresceu === null ? inteiras : cortar(inteiras, this.#medidor.escrito), () => (this.#inteiras = inteiras));
  }

  /** Troca as páginas que se veem, com a linha que a pessoa lia parada. */
  #poe(paginas: Pagina[], junto?: () => void) {
    // A página que não mudou continua a mesma: a folha dela não se redesenha à toa.
    const iguais = (a: Pagina | undefined, b: Pagina) => a && (a === b || JSON.stringify(a) === JSON.stringify(b));
    const novas = paginas.map((p, i) => (iguais(this.#paginas[i], p) ? this.#paginas[i]! : p));
    const muda = () => {
      this.#paginas = novas;
      junto?.();
    };
    if (!this.#temJanela()) muda();
    else if (junto || novas.some((p, i) => p !== this.#paginas[i])) this.#semSairDoLugar({ x: this.#janela.largura / 2, y: LINHA_QUE_LIA }, muda);
  }

  #rearruma(muda: () => void) {
    if (!this.#temJanela()) return muda();
    this.#mexe();
    this.#semSairDoLugar({ x: this.#janela.largura / 2, y: LINHA_QUE_LIA }, () => {
      muda();
      this.#calculaZoom();
    });
  }

  async #perguntaDaPrimeira() {
    const primeiraSozinha = (await this.pdf.primeiraSozinha?.().catch(() => false)) ?? false;
    if (primeiraSozinha !== this.#jeito.primeiraSozinha) this.#rearruma(() => (this.#jeito = { ...this.#jeito, primeiraSozinha }));
  }

  async #comecaOCorte() {
    const { ja, depois } = amostraDe(this.#inteiras, this.#ida?.lugar.pagina ?? this.#vista.pagina);
    await this.#medidor.medir(ja);
    if (this.#arranjo.margens !== "cortadas") return;
    this.#recorta();
    this.#medidor.pedir(depois);
  }

  /**
   * Põe na tela o corte que as medidas de agora permitem. Ao cortar, o zoom cresce o que a folha estreitou: ela fica da
   * mesma largura, e a letra é que aumenta. Ao voltar, ele desce o mesmo tanto.
   */
  #recorta() {
    const i = this.#vista.pagina - 1;
    const largura = (p: Pagina | undefined) => (p ? tamanhoNaTela(p, 1).largura : 1);
    if (this.#arranjo.margens === "cortadas") {
      const paginas = cortar(this.#inteiras, this.#medidor.escrito);
      if (this.#cresceu !== null) return this.#poe(paginas);
      this.#cresceu = largura(this.#inteiras[i]) / largura(paginas[i]);
      this.#poe(paginas, () => this.#vezesOZoom(this.#cresceu!));
    } else if (this.#cresceu !== null) {
      const volta = 1 / this.#cresceu;
      this.#cresceu = null;
      this.#poe(this.#inteiras, () => this.#vezesOZoom(volta));
    }
  }

  #vezesOZoom(fator: number) {
    this.#escolhido = { ...this.#escolhido, zoom: noLimite(this.#escolhido.zoom * fator) };
    this.#calculaZoom();
  }

  #entraOuSaiDaCheia(cheia: boolean) {
    if (cheia && this.#ajuste === "livre" && this.#escolhido.zoom < ZOOM_DA_CHEIA) {
      const ficou = { zoom: ZOOM_DA_CHEIA, cabia: true };
      this.#antesDaCheia = { era: this.#escolhido, ficou };
      this.#escolhido = ficou;
    } else if (!cheia && this.#antesDaCheia) {
      // Se ela mudou o zoom lá dentro, vale o que ela escolheu.
      if (this.#escolhido === this.#antesDaCheia.ficou) this.#escolhido = this.#antesDaCheia.era;
      this.#antesDaCheia = null;
    }
  }

  #falhou(numero: number, erro: unknown) {
    if (!(erro instanceof ErroDaPagina)) console.error(erro);
    if (this.#falhas.includes(numero)) return;
    this.#falhas = [...this.#falhas, numero].sort((a, b) => a - b);
    this.#atualizaVista();
  }

  #mudouAFolha(numero: number) {
    if (this.#desenhista?.folha(numero).falhou) this.#falhou(numero, new ErroDaPagina(numero));
    for (const f of [...(this.#ouvemAFolha.get(numero) ?? [])]) f();
  }

  #mediu(largura: number, altura: number, nitidez: number) {
    // Escondida (outra aba na frente), a janela mede zero: tudo fica como estava.
    if (!largura || !altura) return;
    if (this.#janela.largura === largura && this.#janela.altura === altura && this.#nitidez === nitidez) return;
    const [antes, primeira] = [this.#janela, this.#janela.largura === 0];
    const muda = () => {
      this.#janela = { largura, altura };
      this.#nitidez = nitidez;
      this.#calculaZoom();
    };
    if (primeira || !this.#paginas.length) {
      muda();
      if (this.#paginas.length) this.#primeiraVez();
      return;
    }
    this.#mexe();
    this.#semSairDoLugar({ x: antes.largura / 2, y: LINHA_QUE_LIA }, muda, { x: largura / 2, y: LINHA_QUE_LIA });
  }

  /** Enquanto o tamanho muda, as imagens que existem servem, esticadas. As novas vêm quando ele para. */
  #mexe() {
    clearTimeout(this.#zoomParou);
    this.#zoomParou = setTimeout(() => {
      this.#zoomParou = undefined;
      this.#mira();
    }, ZOOM_PAROU);
  }

  /** O zoom em que cabe a linha que a pessoa está lendo. */
  #cabe(pagina = this.#vista.pagina) {
    const [de, ate] = this.#linha(pagina - 1);
    const linha = this.#paginas.slice(de, ate + 1);
    return linha.length ? quantoCabe(linha, this.#janela, this.#jeito.juntas) : null;
  }

  #calculaZoom(pagina?: number) {
    const cabe = this.#cabe(pagina);
    if (!cabe) return;
    if (this.#ajuste === "largura") this.#zoom = noLimite(cabe.largura);
    else if (this.#ajuste === "pagina") this.#zoom = noLimite(cabe.inteira);
    else this.#zoom = noLimite(this.#escolhido.cabia ? Math.min(this.#escolhido.zoom, cabe.largura) : this.#escolhido.zoom);
  }

  #poeZoom(ajuste: Ajuste, zoom: number, ponto: Ponto = { x: this.#janela.largura / 2, y: LINHA_QUE_LIA }) {
    const cabe = this.#temJanela() ? this.#cabe() : null;
    this.#ajuste = ajuste;
    this.#escolhido = { zoom, cabia: !cabe || zoom <= cabe.largura + 1e-6 };
    if (!this.#temJanela()) return;
    this.#mexe();
    this.#semSairDoLugar(ponto, () => this.#calculaZoom());
  }

  /** Muda as medidas com um ponto do papel parado na tela: o que estava em `ponto` continua lá (ou vai para `destino`). */
  #semSairDoLugar(ponto: Ponto, muda: () => void, destino = ponto) {
    const p = this.#preso;
    const oMesmo = p && Math.hypot(p.ponto.x - ponto.x, p.ponto.y - ponto.y) < 2;
    let papel = oMesmo ? p.papel : prender(this.#disposicao, ponto.x + this.#rolagem.x, ponto.y + this.#rolagem.y);
    const [pagina, inteira] = [this.#paginas[papel.folha]!, this.#inteiras[papel.folha]!];
    muda();
    // Enquanto não se sabia o tamanho da página, vale a altura dela em que a pessoa estava.
    if (inteira === this.#inteiras[papel.folha]) papel = passarPara(papel, pagina, this.#paginas[papel.folha]!);
    this.#dispoe();
    // O que ficou na margem cortada é a beirada da folha; guarda-se o lugar certo, para quando a margem voltar.
    const agora = soltar(this.#disposicao, { ...papel, y: Math.min(1, Math.max(0, papel.y)) });
    this.#poeRolagem(agora.x - destino.x, agora.y - destino.y);
    this.#preso = { ponto: destino, papel };
  }

  #dispoe() {
    this.#disposicao = dispor(this.#paginas, this.#escala(), this.#janela.largura, this.#nitidez, this.#jeito);
  }

  #poeRolagem(x: number, y: number) {
    const { largura, altura } = this.#disposicao;
    const entre = (v: number, max: number) => Math.min(Math.max(0, v), Math.max(0, max));
    this.#rolagem = { x: entre(x, largura - this.#janela.largura), y: entre(y, altura - this.#janela.altura) };
    this.#publica();
  }

  #rolou(x: number, y: number) {
    if (!this.#temJanela()) return;
    // A janela mudou de tamanho e a mesa ainda não soube: o navegador encurtou a rolagem sozinho, e não foi a pessoa.
    if (this.#el && Math.abs(this.#el.clientWidth - this.#janela.largura) > 1) x = this.#rolagem.x;
    if (this.#el && Math.abs(this.#el.clientHeight - this.#janela.altura) > 1) y = this.#rolagem.y;
    const [dx, dy] = [x - this.#rolagem.x, y - this.#rolagem.y];
    // É só o eco do que a própria mesa mandou.
    if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return;
    if (dy) this.#sentido = dy > 0 ? 1 : -1;
    this.#preso = null;
    this.#rolagem = { x, y };
    this.#publica();
  }

  #vai() {
    const { lugar, ida } = this.#ida!;
    this.#ida = null;
    if (this.#jeito.juntas === 2) {
      // Uma folha deitada ao lado de outra ocupa muito mais: quem vai até elas as vê inteiras.
      this.#calculaZoom(lugar.pagina);
      this.#dispoe();
      this.#rolagem = { ...this.#rolagem, x: Math.max(0, (this.#disposicao.largura - this.#janela.largura) / 2) };
    }
    const pagina = this.#paginas[lugar.pagina - 1]!;
    const caixa = this.#disposicao.folhas[lugar.pagina - 1]!;
    const altura = deitada(pagina) ? lugar.x : lugar.y;
    let dentro = 0;
    if (altura !== undefined) {
      dentro = pontoNaTela(pagina, this.#escala(), { x: lugar.x ?? 0, y: lugar.y ?? 0 }).y;
      // O lugar que ficou na margem cortada é a beirada da folha. (Fora da página inteira, é o vão: fica como veio.)
      const { origem, largura, altura: a } = this.#inteiras[lugar.pagina - 1]!;
      const [de, ate] = deitada(pagina) ? [origem?.x ?? 0, (origem?.x ?? 0) + largura] : [origem?.y ?? 0, (origem?.y ?? 0) + a];
      if (altura >= de && altura <= ate) dentro = Math.min(caixa.height, Math.max(0, dentro));
    }
    const y = caixa.top + dentro - (ida.folga ?? (altura === undefined ? 28 : 90));
    const el = this.#el;
    this.#preso = null;
    if (ida.manso && el && !quieto() && Math.abs(y - this.#rolagem.y) < 3 * this.#janela.altura) {
      el.scrollTo({ top: y, behavior: "smooth" });
      return;
    }
    this.#poeRolagem(this.#rolagem.x, y);
    this.aplicaRolagem();
  }

  /** Da primeira à última folha que aparece na janela, com uma folga em cima e embaixo. */
  #aVista(folga: number): [number, number] {
    const d = this.#disposicao;
    const de = this.#rolagem.y - folga;
    let primeira = linhaEm(d, de);
    if (d.linhas[primeira]!.top + d.linhas[primeira]!.altura < de && primeira < d.linhas.length - 1) primeira++;
    return [d.linhas[primeira]!.de, d.linhas[Math.max(primeira, linhaEm(d, this.#rolagem.y + this.#janela.altura + folga))]!.ate];
  }

  #publica() {
    if (!this.#temJanela()) return;
    const d = this.#disposicao;
    const [de, ate] = this.#aVista(this.#janela.altura);
    const quais = new Set<number>();
    for (let i = de; i <= ate; i++) quais.add(i);
    const presas = new Set([...this.#presas.values()].flat().map((n) => n - 1).filter((i) => d.folhas[i]));
    for (const i of presas) quais.add(i);
    const montadas = [...quais].sort((a, b) => a - b).map((i) => ({ pagina: this.#paginas[i]!, inteira: this.#inteiras[i]!, caixa: d.folhas[i]!, presa: presas.has(i) }));
    const antes = this.#cena;
    const igual =
      antes.escala === this.#escala() &&
      antes.largura === d.largura &&
      antes.altura === d.altura &&
      antes.montadas.length === montadas.length &&
      montadas.every((m, i) => m.pagina === antes.montadas[i]!.pagina && m.inteira === antes.montadas[i]!.inteira && m.caixa === antes.montadas[i]!.caixa && m.presa === antes.montadas[i]!.presa);
    this.#atualizaVista();
    this.#mira();
    if (this.#cresceu !== null) this.#medidor.pedir(montadas.map((m) => m.inteira));
    for (const f of [...this.#ouvemARolagem]) f();
    if (igual) return;
    this.#cena = { escala: this.#escala(), largura: d.largura, altura: d.altura, montadas };
    for (const f of [...this.#ouvemACena]) f();
  }

  #atualizaVista() {
    if (!this.#temJanela()) {
      if (this.#vista.falhas !== this.#falhas) this.#vista = { ...this.#vista, falhas: this.#falhas };
      return;
    }
    const { x, y } = this.#rolagem;
    const d = this.#disposicao;
    const alto = folhaEm(d, y);
    const p = this.#paginas[alto]!;
    const ponto = pontoNaPagina(p, this.#escala(), { x: x + this.#janela.largura / 2 - d.folhas[alto]!.left, y: y - d.folhas[alto]!.top });
    const noFim = y + this.#janela.altura >= d.altura - 1 && y > 0;
    const [de, ate] = this.#linha(noFim ? this.#aVista(0)[1] : folhaEm(d, y + this.#janela.altura * ONDE_SE_LE));
    const pagina = de + 1;
    const lugar: Lugar = deitada(p) ? { pagina: alto + 1, x: ponto.x } : { pagina: alto + 1, y: ponto.y };
    const v = this.#vista;
    if (v.pagina === pagina && v.ate === ate + 1 && v.zoom === this.#zoom && v.ajuste === this.#ajuste && v.falhas === this.#falhas && v.lugar.pagina === lugar.pagina && v.lugar.x === lugar.x && v.lugar.y === lugar.y) return;
    this.#vista = { pagina, ate: ate + 1, lugar, zoom: this.#zoom, ajuste: this.#ajuste, falhas: this.#falhas };
    for (const f of [...this.#ouvemAVista]) f();
  }

  /** Diz ao desenhista o que está à vista e o que vem a seguir. */
  #mira() {
    if (!this.#desenhista || !this.#temJanela()) return;
    const d = this.#disposicao;
    const [de, ate] = this.#aVista(0);
    const meio = this.#rolagem.y + this.#janela.altura * ONDE_SE_LE;
    const longe = (i: number) => Math.max(0, d.folhas[i]!.top - meio, meio - d.folhas[i]!.top - d.folhas[i]!.height);
    const aVista: number[] = [];
    for (let i = de; i <= ate; i++) aVista.push(i);
    aVista.sort((a, b) => longe(a) - longe(b));
    const folga = (sentido: number) => this.#janela.altura * (this.#sentido === sentido ? ADIANTA : 1);
    const antes = this.#aVista(folga(-1))[0];
    const depois = this.#aVista(folga(1))[1];
    const perto: number[] = [];
    for (let i = ate + 1; i <= Math.max(depois, ate + 1); i++) perto.push(i);
    const deTras: number[] = [];
    for (let i = de - 1; i >= Math.min(antes, de - 1); i--) deTras.push(i);
    const vizinhas = this.#sentido > 0 ? [...perto, ...deTras] : [...deTras, ...perto];
    const falhas = new Set(this.#falhas);
    const numero = (i: number) => i + 1;
    this.#desenhista.mirar({
      aVista: aVista.map(numero).filter((n) => !falhas.has(n)),
      perto: vizinhas.filter((i) => i >= 0 && i < d.folhas.length).map(numero).filter((n) => !falhas.has(n)),
      escala: this.#escala() * this.#nitidez,
      area: (n) => {
        const t = tamanhoNaTela(this.#inteiras[n - 1]!, 1);
        return t.largura * t.altura;
      },
      recorte: (n, sobra) => this.#recorte(n - 1, sobra),
      mexendo: this.#zoomParou !== undefined,
      semEstas: (n) => this.#escondidas.get(n) ?? [],
    });
  }

  /** O pedaço à vista de uma folha, com uma sobra em volta (em janelas). */
  #recorte(i: number, sobra: number): Quadro | null {
    const c = this.#disposicao.folhas[i]!;
    const { largura, altura } = this.#janela;
    const [x, y] = [this.#rolagem.x - c.left, this.#rolagem.y - c.top];
    // Começa e acaba num ponto de luz da tela, como a folha: senão o pedaço nítido sairia borrado.
    const certo = (v: number) => Math.round(v * this.#nitidez) / this.#nitidez;
    const de = { x: certo(Math.max(0, x - largura * sobra)), y: certo(Math.max(0, y - altura * sobra)) };
    const ate = { x: certo(Math.min(c.width, x + largura * (1 + sobra))), y: certo(Math.min(c.height, y + altura * (1 + sobra))) };
    return de.x < ate.x && de.y < ate.y ? quadroNaPagina(this.#paginas[i]!, this.#escala(), de, ate) : null;
  }
}

/** O mesmo ponto do que está escrito, quando a folha ganha ou perde as margens. */
function passarPara(papel: Preso, de: Pagina, para: Pagina): Preso {
  if (de === para) return papel;
  const [antes, depois] = [tamanhoNaTela(de, 1), tamanhoNaTela(para, 1)];
  const noPdf = pontoNaPagina(de, 1, { x: (papel.x + 0.5) * antes.largura, y: papel.y * antes.altura });
  const novo = pontoNaTela(para, 1, noPdf);
  return { ...papel, x: novo.x / depois.largura - 0.5, y: novo.y / depois.altura };
}

const mesas = new WeakMap<PdfAberto, Mesa>();

/** Uma mesa para cada PDF aberto, existam ou não as folhas na tela. */
export function mesaDe(pdf: PdfAberto): Mesa {
  let mesa = mesas.get(pdf);
  if (!mesa) mesas.set(pdf, (mesa = new Mesa(pdf)));
  return mesa;
}
