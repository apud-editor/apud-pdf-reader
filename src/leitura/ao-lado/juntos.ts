// ROLAR JUNTOS: os dois lados andam a mesma parte da própria página, e por isso folhas de tamanhos diferentes continuam
// alinhadas. O lugar de cada lado é contado em folhas (2,5 é a meio caminho da terceira para a quarta). Entre os dois
// fica uma diferença, que começa em zero; quem desliga, acerta um lado à mão e liga de novo passa a ter outra.
//
// Quando se sabe que pontos dos dois se correspondem (duas versões de um contrato, e na nova entrou uma página), é por
// eles que um segue o outro.
import { criarLoja } from "../../pecas/loja.ts";

/** O que se precisa de um lado. A mesa das folhas serve. */
export interface Rolavel {
  /** Nulo enquanto o lado não tem onde ficar. */
  posicao(): number | null;
  porNaPosicao(posicao: number): void;
  aoRolar(aviso: () => void): () => void;
  /** Outro a cada vez que as folhas mudam de tamanho. */
  desenho(): unknown;
}

/** 0 é o lado da aba; 1, o do outro PDF. */
export type Qual = 0 | 1;

/** Menos que isto, em folhas, é o mesmo lugar (um décimo de pixel numa folha de mil). */
const PARADO = 1e-4;
/** O que uma rolagem mandada demora para avisar que rolou, em milésimos. */
const CHEGA = 100;

/** Pontos que se correspondem, em ordem: no primeiro e no segundo. */
export type Pares = readonly (readonly [number, number])[];

export class Juntos {
  /** Se os dois andam juntos: a caixa "Rolar juntos". */
  readonly ligado = criarLoja(true);
  #lados: (Rolavel | null)[] = [null, null];
  #vistos = [0, 0];
  #desenhos: unknown[] = [null, null];
  /** O último que a pessoa rolou. Quando as folhas mudam de tamanho, é ele que diz o lugar. */
  #guia: Qual = 0;
  #acertando = false;
  /** O lugar do segundo menos o do primeiro. */
  #diferenca = 0;
  /** Só depois de os dois estarem no lugar é que um segue o outro. */
  #alinhado = false;
  #relogio: ReturnType<typeof setTimeout> | undefined;
  #mexendo = false;
  /** Cada lado está indo para um lugar seu (`cadaUm`). */
  #indo: ReturnType<typeof setTimeout> | undefined;
  #primeiraVez: (() => void) | undefined;

  constructor(private readonly pares: Pares = []) {}

  /** Onde fica, no outro lado, o que está em `lugar` deste. */
  #noOutro(de: Qual, lugar: number): number {
    const para = de === 0 ? 1 : 0;
    const i = this.pares.findIndex((p) => p[de] > lugar);
    const antes = (i < 0 ? this.pares.at(-1) : this.pares[i - 1]) ?? ([0, 0] as const);
    const depois = this.pares[i];
    if (!depois || depois[de] <= antes[de]) return antes[para] + lugar - antes[de];
    return antes[para] + ((lugar - antes[de]) / (depois[de] - antes[de])) * (depois[para] - antes[para]);
  }
  #doPrimeiro = (a: number) => this.#noOutro(0, a) + this.#diferenca;
  #doSegundo = (b: number) => this.#noOutro(1, Math.max(0, b - this.#diferenca));

  /** Uma vez, quando os dois lados já estiverem na tela e no lugar. */
  quandoAlinhar(faz: () => void) {
    this.#primeiraVez = faz;
  }

  /**
   * Cada lado vai para um lugar seu, e nenhum puxa o outro. Depois, voltam a andar juntos. `daqui`: a partir de onde
   * pararam, porque o que se vê num lado não fica, no outro, no mesmo ponto do texto.
   */
  cadaUm(vao: () => void, daqui: boolean) {
    clearTimeout(this.#indo);
    this.#indo = setTimeout(() => {
      this.#indo = undefined;
      const [a, b] = this.#lugares();
      if (a === null || b === null) return;
      this.#vistos = [a, b];
      this.#diferenca = daqui ? b - this.#noOutro(0, a) : 0;
    }, CHEGA);
    vao();
  }

  /** Um lado entrou na tela. Devolve como tirá-lo. */
  ligar(qual: Qual, lado: Rolavel): () => void {
    this.#lados[qual] = lado;
    this.#alinhado = false;
    const deixa = lado.aoRolar(() => this.#rolou(qual));
    this.#agenda();
    return () => {
      deixa();
      if (this.#lados[qual] !== lado) return;
      this.#lados[qual] = null;
      this.#alinhado = false;
      clearTimeout(this.#relogio);
    };
  }

  mudar(ligado: boolean) {
    if (ligado) {
      const [a, b] = this.#lugares();
      if (a !== null && b !== null) {
        this.#diferenca = b - this.#noOutro(0, a);
        this.#vistos = [a, b];
      }
    }
    this.ligado.mudar(() => ligado);
  }

  #lugares = () => this.#lados.map((l) => l?.posicao() ?? null) as [number | null, number | null];

  /**
   * Quem acabou de abrir ainda volta ao lugar onde a pessoa o deixou, logo depois do primeiro aviso: o acerto espera
   * isso, para o primeiro lado não ser arrastado atrás.
   */
  #agenda() {
    clearTimeout(this.#relogio);
    this.#relogio = setTimeout(() => this.#alinha(), 0);
  }

  /** O segundo vai para onde o primeiro manda. */
  #alinha() {
    const [a, b] = this.#lugares();
    if (a === null || b === null) return;
    if (this.#indo) return this.#agenda();
    this.#vistos = [a, b];
    this.#desenhos = this.#lados.map((l) => l!.desenho());
    this.#alinhado = true;
    if (this.ligado.ler()) this.#poe(1, this.#doPrimeiro(a));
    this.#primeiraVez?.();
    this.#primeiraVez = undefined;
  }

  #poe(qual: Qual, lugar: number) {
    const lado = this.#lados[qual]!;
    // Pôr um lado no lugar também o faz avisar; sem isto, ele puxaria o outro de volta.
    this.#mexendo = true;
    try {
      lado.porNaPosicao(Math.max(0, lugar));
    } finally {
      this.#mexendo = false;
    }
    // No fim de um PDF mais curto, ele para antes: vale onde ficou.
    this.#vistos[qual] = lado.posicao() ?? this.#vistos[qual]!;
  }

  #rolou(qual: Qual) {
    if (this.#mexendo || this.#indo) return;
    if (!this.#alinhado) return this.#agenda();
    const lado = this.#lados[qual];
    const lugar = lado?.posicao() ?? null;
    if (!lado || lugar === null) return;
    const desenho = lado.desenho();
    if (desenho !== this.#desenhos[qual]) {
      this.#desenhos[qual] = desenho;
      this.#vistos[qual] = lugar;
      return this.#acerta();
    }
    if (Math.abs(lugar - this.#vistos[qual]!) < PARADO) return;
    this.#vistos[qual] = lugar;
    this.#guia = qual;
    this.#segue();
  }

  /** O outro vai para onde o guia manda. */
  #segue() {
    const lugar = this.#lados[this.#guia]?.posicao() ?? null;
    const outro = this.#guia === 0 ? 1 : 0;
    if (lugar === null || !this.ligado.ler() || !this.#lados[outro]) return;
    this.#poe(outro, outro === 1 ? this.#doPrimeiro(lugar) : this.#doSegundo(lugar));
  }

  /**
   * O divisor andou, a janela mudou de tamanho, ou o zoom: ninguém rolou. Um PDF curto, parado no fim dele, muda de lugar
   * com isso, e não pode levar o outro junto. Espera os dois se medirem, e ainda acerta antes de a tela se desenhar.
   */
  #acerta() {
    if (this.#acertando) return;
    this.#acertando = true;
    queueMicrotask(() => {
      this.#acertando = false;
      if (this.#alinhado && !this.#indo) this.#segue();
    });
  }
}
