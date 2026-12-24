// As listas: junta os itens seguidos, acha os níveis e confere se a numeração do Word vai dar os mesmos números do PDF.
import type { FormatoDoNumero, NivelDaLista } from "./documento.ts";
import { lerRomano } from "./margens.ts";

/** Um item, ainda com o marcador como estava escrito. */
export interface ItemDaLista {
  escrito: string;
  numerado: boolean;
  /** Da margem até o marcador e até o texto. */
  xMarca: number;
  xTexto: number;
  /** O nível que a estrutura do PDF disse, ou nulo. */
  nivel: number | null;
  /** Quantos blocos que não são item vieram desde o último. */
  distancia: number;
}

export interface NaLista {
  lista: number;
  nivel: number;
}

function leituras(escrito: string): { formato: FormatoDoNumero; valor: number; modelo: string }[] {
  const m = escrito.match(/^(\(?)([\dA-Za-z]+)(.*)$/);
  if (!m) return [];
  const n = m[2]!;
  const modelo = `${m[1]}%${m[3]}`;
  if (/^\d+$/.test(n)) {
    // "09." e depois "10.": o dez serve aos dois jeitos de contar.
    const [comum, comZero] = (["decimal", "decimal0"] as const).map((formato) => ({ formato, valor: Number(n), modelo }));
    return /^0\d$/.test(n) ? [comZero!] : /^\d\d$/.test(n) ? [comum!, comZero!] : [comum!];
  }
  const maiuscula = n === n.toUpperCase();
  const saida: { formato: FormatoDoNumero; valor: number; modelo: string }[] = [];
  const r = lerRomano(n);
  const letra = n.length === 1 ? n.toLowerCase().charCodeAt(0) - 96 : null;
  // "i)" sozinho é romano; "c)" e "d)" são letras, a não ser que a conta diga o contrário.
  if (r && (n.length > 1 || /i/i.test(n))) saida.push({ formato: maiuscula ? "ROMANO" : "romano", valor: r, modelo });
  if (letra) saida.push({ formato: maiuscula ? "LETRA" : "letra", valor: letra, modelo });
  if (r && !saida.some((s) => /romano/i.test(s.formato))) saida.push({ formato: maiuscula ? "ROMANO" : "romano", valor: r, modelo });
  return saida;
}

interface NivelAberto {
  x: number;
  nivel: NivelDaLista;
  ultimo: number;
}

export class Listas {
  listas: NivelDaLista[][] = [];
  #abertos: NivelAberto[] = [];
  #atual = -1;

  entrar(i: ItemDaLista): NaLista {
    if (i.distancia > 0 && !i.numerado) this.#abertos = [];
    let n = this.#abertos.length ? this.#nivelDe(i) : 0;
    // Voltou para fora: os de dentro recomeçam.
    let aberto: NivelAberto | undefined = this.#abertos[n];
    const lidas = i.numerado ? leituras(i.escrito) : [];
    if (aberto && i.numerado) {
      const segue = lidas.find((l) => l.formato === aberto!.nivel.formato && l.modelo === aberto!.nivel.modelo && l.valor === aberto!.ultimo + 1);
      if (segue && aberto.nivel.sinal === null) {
        aberto.ultimo = segue.valor;
        this.#abertos.length = n + 1;
        return { lista: this.#atual, nivel: n };
      }
      aberto = undefined;
    } else if (aberto && aberto.nivel.sinal === sinalDoWord(i.escrito) && i.distancia === 0) {
      this.#abertos.length = n + 1;
      return { lista: this.#atual, nivel: n };
    } else aberto = undefined;

    const leitura = lidas.find((l) => l.valor === 1) ?? lidas[0];
    const novo: NivelDaLista = {
      sinal: i.numerado && leitura ? null : i.numerado ? i.escrito : sinalDoWord(i.escrito),
      formato: leitura?.formato ?? "decimal",
      modelo: leitura?.modelo ?? "%.",
      inicio: leitura?.valor ?? 1,
      recuo: Math.max(0, i.xMarca),
      vao: Math.min(60, Math.max(6, i.xTexto - i.xMarca)),
    };
    const ultimo = leitura?.valor ?? 0;
    const niveis = this.listas[this.#atual];
    // Um nível novo dentro da lista aberta; ou um que já existiu nela e recomeça do mesmo número.
    if (this.#abertos.length && n > 0 && niveis && n <= niveis.length && n <= this.#abertos.length) {
      const antigo = niveis[n];
      if (!antigo) {
        niveis.push(novo);
        this.#abertos.length = n;
        this.#abertos.push({ x: i.xMarca, nivel: novo, ultimo });
        return { lista: this.#atual, nivel: n };
      }
      if (!this.#abertos[n] && antigo.sinal === novo.sinal && antigo.formato === novo.formato && antigo.modelo === novo.modelo && antigo.inicio === novo.inicio) {
        this.#abertos.length = n;
        this.#abertos.push({ x: i.xMarca, nivel: antigo, ultimo });
        return { lista: this.#atual, nivel: n };
      }
    }
    // Outra lista. Se está dentro de um item, guarda os níveis de fora para o recuo continuar certo.
    const deFora = n > 0 ? this.#abertos.slice(0, n) : [];
    this.listas.push([...deFora.map((a) => ({ ...a.nivel, inicio: a.nivel.sinal === null ? a.ultimo + 1 : 1 })), novo]);
    this.#atual = this.listas.length - 1;
    this.#abertos = [...deFora.map((a, k) => ({ ...a, nivel: this.listas[this.#atual]![k]! })), { x: i.xMarca, nivel: novo, ultimo }];
    n = this.#abertos.length - 1;
    return { lista: this.#atual, nivel: n };
  }

  /** O próximo número esperado em algum nível aberto: serve para saber se um texto solto continua a lista. */
  esperado(escrito: string): boolean {
    return this.#abertos.some((a) => a.nivel.sinal === null && leituras(escrito).some((l) => l.formato === a.nivel.formato && l.modelo === a.nivel.modelo && l.valor === a.ultimo + 1));
  }

  fechar(): void {
    this.#abertos = [];
  }

  #nivelDe(i: ItemDaLista): number {
    // Alguns programas não dizem que uma lista está dentro da outra: o lugar do item também conta.
    const dito = Math.min(i.nivel ?? 0, this.#abertos.length);
    const perto = this.#abertos.findIndex((a) => Math.abs(a.x - i.xMarca) < 5 || Math.abs(a.nivel.recuo + a.nivel.vao - i.xTexto) < 3);
    const lugar = perto >= 0 ? perto : this.#abertos.filter((a) => a.x < i.xMarca).length;
    return Math.min(8, Math.max(dito, lugar));
  }
}

/** O traço e a bolinha do teclado viram os sinais que toda letra do Word tem. */
function sinalDoWord(s: string): string {
  if (s === "-") return "-";
  if (/[●∙·⚫]/u.test(s)) return "•";
  if (/[○❍]/u.test(s)) return "o";
  if (/[■◼⬛]/u.test(s)) return "▪";
  if (/[□◻❑❒❐]/u.test(s)) return "□";
  return s;
}
