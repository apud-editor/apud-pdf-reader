// QUEM DESENHA AS MINIATURAS. Uma de cada vez, só as que estão perto da vista, e só quando as folhas não precisam do
// computador: a leitura tem prioridade. O que a folha já desenhou serve, encolhido, e não custa nada ao motor.
import { ErroDaPagina, type PdfAberto } from "../../contratos/pdf.ts";

export interface Tamanho {
  largura: number;
  altura: number;
}

export interface Medidas {
  /** Bytes das miniaturas guardadas. */
  limite: number;
  /** De quanto em quanto tempo se pergunta se a leitura já descansou. */
  espera: number;
}

export const MEDIDAS: Medidas = { limite: 12 * 2 ** 20, espera: 60 };

export interface DaLeitura {
  /** A pessoa está rolando, ou falta desenhar uma folha. */
  ocupada(): boolean;
  /** A imagem da página inteira que está nas folhas, se há. */
  imagem(numero: number): HTMLCanvasElement | null;
}

const bytes = (t: HTMLCanvasElement | null) => (t ? t.width * t.height * 4 : 0);

export class Miniaturas {
  /** Nulo: a página não abriu, e a miniatura fica em branco. */
  #prontas = new Map<number, HTMLCanvasElement | null>();
  #quero: readonly number[] = [];
  #ouvintes = new Set<() => void>();
  #parar: AbortController | null = null;
  #andando = false;
  #fechado = false;

  constructor(
    private readonly pdf: Pick<PdfAberto, "desenhar">,
    private readonly leitura: DaLeitura,
    /** Em pixels da tela, já com a nitidez dela, e a escala em pixels por ponto. */
    private readonly tamanho: (numero: number) => Tamanho & { escala: number },
    private readonly medidas: Medidas = MEDIDAS,
  ) {}

  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };
  tela = (numero: number) => this.#prontas.get(numero) ?? null;
  memoria() {
    let soma = 0;
    for (const t of this.#prontas.values()) soma += bytes(t);
    return soma;
  }

  /** As que devem estar prontas, da mais urgente para a menos. */
  querer(numeros: readonly number[]) {
    this.#quero = numeros;
    void this.#anda();
  }

  /** A leitura precisa do computador agora: a que está no meio espera a vez dela. */
  ceder() {
    this.#parar?.abort();
  }

  fechar() {
    this.#fechado = true;
    this.ceder();
    for (const t of this.#prontas.values()) if (t) t.width = t.height = 0;
    this.#prontas.clear();
  }

  async #anda() {
    if (this.#andando) return;
    this.#andando = true;
    for (;;) {
      const falta = () => (this.#fechado ? undefined : this.#quero.find((n) => !this.#prontas.has(n)));
      if (falta() === undefined) break;
      while (!this.#fechado && this.leitura.ocupada()) await new Promise((r) => setTimeout(r, this.medidas.espera));
      // Enquanto esperava, a pessoa pode ter rolado o painel.
      const numero = falta();
      if (numero !== undefined) await this.#desenha(numero);
    }
    this.#andando = false;
  }

  async #desenha(numero: number) {
    const { largura, altura, escala } = this.tamanho(numero);
    const tela = document.createElement("canvas");
    const daFolha = this.leitura.imagem(numero);
    const parar = (this.#parar = new AbortController());
    let falhou = false;
    if (daFolha && daFolha.width >= largura) {
      // A proporção é a da folha: o tamanho certo da página pode ainda não ter chegado ao painel.
      const cabe = Math.min(largura / daFolha.width, altura / daFolha.height);
      [tela.width, tela.height] = [Math.max(1, Math.round(daFolha.width * cabe)), Math.max(1, Math.round(daFolha.height * cabe))];
      const caneta = tela.getContext("2d");
      if (caneta) {
        caneta.imageSmoothingQuality = "high";
        caneta.drawImage(daFolha, 0, 0, tela.width, tela.height);
      }
    } else {
      try {
        await this.pdf.desenhar(numero, tela, escala, parar.signal);
      } catch (erro) {
        falhou = true;
        if (!(erro instanceof ErroDaPagina)) console.error(erro);
      }
    }
    this.#parar = null;
    if (this.#fechado || (parar.signal.aborted && !falhou)) {
      tela.width = tela.height = 0;
      return;
    }
    this.#prontas.set(numero, falhou ? null : tela);
    this.#faxina();
    for (const f of [...this.#ouvintes]) f();
  }

  /** Passou do limite: saem as mais longe de onde a pessoa está no painel. As que ela quer agora ficam. */
  #faxina() {
    let soma = this.memoria();
    if (soma <= this.medidas.limite) return;
    const meio = this.#quero[0] ?? 1;
    const saem = [...this.#prontas.keys()].filter((n) => !this.#quero.includes(n)).sort((a, b) => Math.abs(b - meio) - Math.abs(a - meio));
    for (const n of saem) {
      if (soma <= this.medidas.limite) return;
      const t = this.#prontas.get(n)!;
      soma -= bytes(t);
      if (t) t.width = t.height = 0;
      this.#prontas.delete(n);
    }
  }
}
