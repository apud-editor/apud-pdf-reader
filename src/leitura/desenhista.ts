// QUEM DECIDE QUE PÁGINA SE DESENHA AGORA. Recebe o que está à vista e o que está perto, e cuida de quatro coisas:
//  - a ordem: primeiro a folha que a pessoa vê sem nada, depois a que ela vê borrada, e só então as de perto;
//  - a página pesada: mostra logo uma versão menor, e a boa em seguida;
//  - o cancelamento: o desenho que não interessa mais para na hora, e o mais importante toma o lugar dele;
//  - a memória: um limite para as imagens guardadas. Quando passa, saem primeiro as mais distantes.
import { ErroDaPagina, type PdfAberto, type Quadro } from "../contratos/pdf.ts";

export interface Imagem {
  tela: HTMLCanvasElement;
  /** Pixels da imagem por ponto da página. */
  escala: number;
  /** Só um pedaço da página, quando o zoom é tanto que ela inteira não cabe na memória. */
  parte: Quadro | null;
  /** A versão menor, enquanto a boa não chega. */
  previa: boolean;
  /** As anotações do arquivo que ficaram fora desta imagem (ver `esconder`, na mesa). */
  semEstas: readonly string[];
}

export interface NaFolha {
  /** A página inteira. */
  inteira: Imagem | null;
  /** O pedaço à vista, mais nítido, por cima dela. */
  detalhe: Imagem | null;
  falhou: boolean;
}

export interface Mira {
  /** As que a pessoa vê, da mais importante para a menos. */
  aVista: readonly number[];
  /** As que ela deve ver em seguida, na mesma ordem. */
  perto: readonly number[];
  /** Pixels por ponto, já com a nitidez da tela da pessoa. */
  escala: number;
  /** O tamanho da página em pontos (já com a unidade dela). */
  area(numero: number): number;
  /** O pedaço à vista de uma página, com uma sobra em volta (em janelas). */
  recorte(numero: number, sobra: number): Quadro | null;
  /** O zoom ainda está mudando: a imagem que existe serve, esticada. */
  mexendo: boolean;
  /** As anotações do arquivo que não entram na imagem desta página, porque a tela as desenha por cima. */
  semEstas?(numero: number): readonly string[];
}

export interface Medidas {
  /** Bytes das imagens guardadas. */
  limite: number;
  /** O maior número de pixels de uma imagem só. */
  teto: number;
  /** Quantos desenhos ao mesmo tempo. */
  juntos: number;
  /** Uma página que passa disto, em milésimos de segundo, é pesada. */
  pesada: number;
  /** Os pixels da versão menor. */
  menor: number;
}

export const MEDIDAS: Medidas = { limite: 128 * 2 ** 20, teto: 16 * 2 ** 20, juntos: 2, pesada: 120, menor: 300_000 };

const SOBRA_DO_DETALHE = 0.25;

type Tipo = "previa" | "inteira" | "detalhe";
/** Do que a pessoa mais sente falta para o que menos sente. */
enum Falta {
  NadaAVista,
  Nitidez,
  Detalhe,
  Perto,
  NitidezPerto,
}

interface Pedido {
  numero: number;
  tipo: Tipo;
  escala: number;
  parte: Quadro | null;
  semEstas: readonly string[];
  falta: Falta;
}

interface Andando extends Pedido {
  parar: AbortController;
}

const NADA: NaFolha = { inteira: null, detalhe: null, falhou: false };
const bytes = (i: Imagem | null) => (i ? i.tela.width * i.tela.height * 4 : 0);
const NENHUMA: readonly string[] = [];
const iguais = (a: readonly string[], b: readonly string[]) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
const mesma = (a: number, b: number) => Math.abs(a - b) <= b * 0.001;
const contem = (fora: Quadro, dentro: Quadro) => fora.x1 <= dentro.x1 && fora.y1 <= dentro.y1 && fora.x2 >= dentro.x2 && fora.y2 >= dentro.y2;

/** Devolve a memória na hora, sem esperar a faxina do navegador. */
function solta(i: Imagem | null) {
  if (i) i.tela.width = i.tela.height = 0;
}

export class Desenhista {
  #folhas = new Map<number, NaFolha>();
  #andando: Andando[] = [];
  #mira: Mira | null = null;
  #pesadas = new Set<number>();
  /** Quanto levaram as últimas páginas: um PDF de páginas pesadas já começa pela versão menor. */
  #tempos: number[] = [];
  /** O pedaço mais nítido não saiu: fica a página inteira, e não se tenta para sempre. */
  #semDetalhe = new Set<number>();
  #fechado = false;

  constructor(
    private readonly pdf: Pick<PdfAberto, "desenhar">,
    private readonly aoMudar: (numero: number) => void,
    private readonly medidas: Medidas = MEDIDAS,
  ) {}

  folha(numero: number): NaFolha {
    return this.#folhas.get(numero) ?? NADA;
  }

  /** Bytes das imagens guardadas agora. */
  memoria(): number {
    let soma = 0;
    for (const f of this.#folhas.values()) soma += bytes(f.inteira) + bytes(f.detalhe);
    return soma;
  }

  mirar(mira: Mira) {
    this.#mira = mira;
    for (const a of this.#andando) if (!this.#aindaServe(a)) a.parar.abort();
    this.#faxina();
    this.#anda();
  }

  fechar() {
    this.#fechado = true;
    for (const a of this.#andando) a.parar.abort();
    for (const f of this.#folhas.values()) {
      solta(f.inteira);
      solta(f.detalhe);
    }
    this.#folhas.clear();
  }

  /** O que falta fazer, do mais urgente para o menos. */
  #fila(): Pedido[] {
    const m = this.#mira;
    if (!m) return [];
    const fila: Pedido[] = [];
    const olha = (numero: number, aVista: boolean) => {
      const { inteira, detalhe, falhou } = this.folha(numero);
      if (falhou) return;
      const area = Math.max(1, m.area(numero));
      const escala = Math.min(m.escala, Math.sqrt(this.medidas.teto / area));
      const semEstas = this.#semEstas(numero);
      if (!inteira) {
        const menor = Math.sqrt(this.medidas.menor / area);
        const comMenor = aVista && escala > menor * 1.5 && this.#pesa(numero);
        fila.push({ numero, parte: null, semEstas, falta: aVista ? Falta.NadaAVista : Falta.Perto, ...(comMenor ? { tipo: "previa", escala: menor } : { tipo: "inteira", escala }) });
        return;
      }
      if (m.mexendo) return;
      if (inteira.previa || !mesma(inteira.escala, escala) || !iguais(inteira.semEstas, semEstas)) fila.push({ numero, tipo: "inteira", escala, parte: null, semEstas, falta: aVista ? Falta.Nitidez : Falta.NitidezPerto });
      const olhado = aVista && escala < m.escala && !this.#semDetalhe.has(numero) ? m.recorte(numero, 0) : null;
      if (olhado && !(detalhe?.parte && mesma(detalhe.escala, m.escala) && contem(detalhe.parte, olhado) && iguais(detalhe.semEstas, semEstas))) {
        // Vai uma sobra, para rolar um pouco sem desenhar de novo.
        const parte = m.recorte(numero, SOBRA_DO_DETALHE);
        fila.push({ numero, tipo: "detalhe", escala: m.escala, parte, semEstas, falta: Falta.Detalhe });
      }
    };
    for (const n of m.aVista) olha(n, true);
    for (const n of m.perto) olha(n, false);
    return fila.sort((a, b) => a.falta - b.falta);
  }

  #semEstas(numero: number) {
    return this.#mira?.semEstas?.(numero) ?? NENHUMA;
  }

  #pesa(numero: number) {
    if (this.#pesadas.has(numero)) return true;
    const t = [...this.#tempos].sort((a, b) => a - b);
    return t.length > 0 && t[t.length >> 1]! > this.medidas.pesada;
  }

  #aindaServe(a: Andando) {
    const m = this.#mira!;
    const aVista = m.aVista.includes(a.numero);
    if (!aVista && !m.perto.includes(a.numero)) return false;
    if (!iguais(a.semEstas, this.#semEstas(a.numero))) return false;
    // Durante o zoom, só segue quem vai pôr algo numa folha vazia.
    if (m.mexendo) return !this.folha(a.numero).inteira;
    if (a.tipo === "previa") return !this.folha(a.numero).inteira;
    if (a.tipo === "detalhe") {
      const olhado = m.recorte(a.numero, 0);
      return aVista && mesma(a.escala, m.escala) && !!olhado && contem(a.parte!, olhado);
    }
    return mesma(a.escala, Math.min(m.escala, Math.sqrt(this.medidas.teto / Math.max(1, m.area(a.numero)))));
  }

  #anda() {
    if (this.#fechado) return;
    const vivos = () => this.#andando.filter((a) => !a.parar.signal.aborted);
    for (const p of this.#fila()) {
      // As de perto esperam: lidas ao mesmo tempo, dobrariam a espera de quem olha para uma página pesada.
      if (p.falta >= Falta.Perto && (vivos().some((a) => a.falta < Falta.Perto) || !this.#cabe(p))) continue;
      if (vivos().some((a) => a.numero === p.numero && (a.tipo === p.tipo || a.tipo === "previa"))) continue;
      if (vivos().length >= this.medidas.juntos) {
        // O que a pessoa está vendo não espera o que ela talvez veja.
        const outro = p.falta <= Falta.Detalhe && vivos().findLast((a) => a.falta >= Falta.Perto && !this.#mira!.aVista.includes(a.numero));
        if (!outro) return;
        outro.parar.abort();
      }
      void this.#desenha({ ...p, parar: new AbortController() });
    }
  }

  /** A de perto só entra se couber junto com as outras: senão uma tiraria a outra, sem fim. */
  #cabe(p: Pedido) {
    const m = this.#mira!;
    const pesa = (n: number, escala: number) => m.area(n) * escala * escala * 4;
    let soma = pesa(p.numero, p.escala);
    for (const n of [...m.aVista, ...m.perto]) soma += bytes(this.folha(n).inteira) + bytes(this.folha(n).detalhe);
    for (const a of this.#andando) if (!a.parar.signal.aborted && !a.parte) soma += pesa(a.numero, a.escala);
    return soma <= this.medidas.limite;
  }

  async #desenha(a: Andando) {
    this.#andando.push(a);
    const { signal } = a.parar;
    const tela = document.createElement("canvas");
    const comeco = performance.now();
    // Demorou e a pessoa está olhando para uma folha vazia: troca pela versão menor. O que já foi lido não se perde.
    const relogio =
      a.tipo === "inteira" && a.falta === Falta.NadaAVista
        ? setTimeout(() => {
            this.#pesadas.add(a.numero);
            if (this.#fila().some((p) => p.numero === a.numero && p.tipo === "previa")) {
              a.parar.abort();
              this.#anda();
            }
          }, this.medidas.pesada)
        : undefined;
    let falhou = false;
    try {
      await this.pdf.desenhar(a.numero, tela, a.escala, signal, a.parte ?? undefined, a.semEstas);
    } catch (erro) {
      falhou = true;
      if (!(erro instanceof ErroDaPagina)) console.error(erro);
    }
    clearTimeout(relogio);
    this.#andando = this.#andando.filter((x) => x !== a);
    if (this.#fechado || (signal.aborted && !falhou)) {
      tela.width = tela.height = 0;
    } else {
      this.#guarda(a, falhou ? null : { tela, escala: a.escala, parte: a.parte, previa: a.tipo === "previa", semEstas: a.semEstas });
      const levou = performance.now() - comeco;
      if (a.tipo === "inteira" && !falhou) {
        this.#tempos = [...this.#tempos.slice(-6), levou];
        if (levou > this.medidas.pesada) this.#pesadas.add(a.numero);
      }
    }
    this.#anda();
  }

  #guarda(a: Pedido, nova: Imagem | null) {
    const antes = this.folha(a.numero);
    let depois: NaFolha;
    if (!nova) {
      // Só a página inteira diz que ela não abre; o pedaço mais nítido pode falhar sem levar a página junto.
      if (a.tipo === "detalhe") return void this.#semDetalhe.add(a.numero);
      depois = { inteira: null, detalhe: null, falhou: true };
    } else if (a.tipo === "detalhe") depois = { ...antes, detalhe: nova };
    else depois = { ...antes, inteira: nova };
    this.#folhas.set(a.numero, depois);
    if (antes.inteira !== depois.inteira) solta(antes.inteira);
    if (antes.detalhe !== depois.detalhe) solta(antes.detalhe);
    this.#faxina();
    this.aoMudar(a.numero);
  }

  #faxina() {
    const m = this.#mira;
    if (!m) return;
    // O pedaço nítido só serve enquanto está à vista e no zoom certo.
    for (const [n, f] of this.#folhas) {
      if (f.detalhe && (!m.aVista.includes(n) || (!m.mexendo && !mesma(f.detalhe.escala, m.escala)))) {
        solta(f.detalhe);
        this.#folhas.set(n, { ...f, detalhe: null });
        this.aoMudar(n);
      }
    }
    let soma = this.memoria();
    if (soma <= this.medidas.limite) return;
    const meio = m.aVista[0] ?? 1;
    // As que vêm a seguir ficam por último: já se contou que elas cabem, e tirá-las faria desenhar de novo, sem fim.
    const longe = (n: number) => Math.abs(n - meio) + (m.perto.includes(n) ? 0 : 1e6);
    const saem = [...this.#folhas].filter(([n, f]) => f.inteira && !m.aVista.includes(n)).sort(([a], [b]) => longe(b) - longe(a));
    for (const [n, f] of saem) {
      if (soma <= this.medidas.limite) break;
      soma -= bytes(f.inteira);
      solta(f.inteira);
      this.#folhas.delete(n);
      this.aoMudar(n);
    }
  }
}
