// AS LISTAS E OS TÍTULOS NUMERADOS: o número não está escrito no arquivo, só a regra para contar.
import type { Estilos, Letra, Paragrafo } from "./estilos.ts";
import { sinal } from "./letras.ts";
import { atr, atrDe, filho, filhos, ligado, numero, valor, type Pacote } from "./pacote.ts";

interface Nivel {
  formato: string;
  texto: string;
  inicio: number;
  /** Depois de qual nível a conta recomeça: 0 é nunca. */
  recomeca: number | null;
  depois: "tab" | "space" | "nothing";
  alinhar: string;
  letra: Letra;
  rPr: Element | null;
  paragrafo: Paragrafo;
  estilo: string | null;
  soNumeros: boolean;
  figura: string | null;
}

export interface Marcador {
  texto: string;
  depois: Nivel["depois"];
  alinhar: string;
  letra: Letra;
  /** Uma figura no lugar do número: a parte do arquivo. */
  figura: string | null;
}

const UNIDADES = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const ORDINAIS = ["", "primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "sétimo", "oitavo", "nono"];
const DEZENAS_ORDINAIS = ["", "décimo", "vigésimo", "trigésimo", "quadragésimo", "quinquagésimo", "sexagésimo", "septuagésimo", "octogésimo", "nonagésimo"];
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function romano(n: number): string {
  let saida = "";
  for (const [v, r] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) for (; n >= v; n -= v) saida += r;
  return saida;
}

/** Um número do jeito que o Word escreve: nas listas, nas páginas e nas notas. */
export function escrever(n: number, formato: string | null): string {
  switch (formato) {
    case "none":
      return "";
    case "decimalZero":
      return String(n).padStart(2, "0");
    case "upperRoman":
      return n > 0 && n < 4000 ? romano(n) : String(n);
    case "lowerRoman":
      return n > 0 && n < 4000 ? romano(n).toLowerCase() : String(n);
    case "upperLetter":
    case "lowerLetter": {
      // Depois do "z", "aa", "bb", "cc".
      if (n < 1) return String(n);
      const letra = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
      return formato === "upperLetter" ? letra.toUpperCase() : letra;
    }
    case "ordinal":
      return `${n}º`;
    case "cardinalText":
      return n > 0 && n < 100 ? maiuscula(n < 20 ? UNIDADES[n]! : [DEZENAS[Math.floor(n / 10)], UNIDADES[n % 10]].filter(Boolean).join(" e ")) : String(n);
    case "ordinalText":
      return n > 0 && n < 100 ? maiuscula([DEZENAS_ORDINAIS[Math.floor(n / 10)], ORDINAIS[n % 10]].filter(Boolean).join(" ")) : `${n}º`;
    case "numberInDash":
      return `- ${n} -`;
    case "chicago":
      return n > 0 ? ["*", "†", "‡", "§"][(n - 1) % 4]!.repeat(Math.ceil(n / 4)) : "";
    default:
      return String(n);
  }
}

export class Numeracao {
  #abstratas = new Map<string, Nivel[]>();
  #listas = new Map<string, { abstrata: string; niveis: Nivel[]; recomecos: Map<number, number> }>();
  #contas = new Map<string, (number | undefined)[]>();
  #comecadas = new Set<string>();
  #estilos: Estilos;

  constructor(pacote: Pacote, estilos: Estilos) {
    this.#estilos = estilos;
    const parte = pacote.ligada("numbering");
    const raiz = parte ? pacote.xml(parte)?.documentElement : null;
    const figuras = new Map<string, string>();
    for (const f of filhos(raiz, "w:numPicBullet")) {
      const imagem = [...f.getElementsByTagNameNS("*", "imagedata")][0];
      const r = parte && imagem ? pacote.relacoes(parte).get(atrDe(imagem, "r:id") ?? "") : null;
      if (r && !r.deFora) figuras.set(atr(f, "numPicBulletId") ?? "", r.alvo);
    }
    const doEstilo = new Map<string, string>();
    for (const a of filhos(raiz, "w:abstractNum")) {
      const id = atr(a, "abstractNumId") ?? "";
      const niveis: Nivel[] = [];
      for (const l of filhos(a, "w:lvl")) niveis[numero(atr(l, "ilvl")) ?? 0] = this.#nivel(l, figuras);
      this.#abstratas.set(id, niveis);
      const estilo = valor(filho(a, "w:styleLink"));
      if (estilo) doEstilo.set(estilo, id);
    }
    for (const a of filhos(raiz, "w:abstractNum")) {
      const outra = doEstilo.get(valor(filho(a, "w:numStyleLink")) ?? "");
      if (outra) this.#abstratas.set(atr(a, "abstractNumId") ?? "", this.#abstratas.get(outra)!);
    }
    for (const n of filhos(raiz, "w:num")) {
      const abstrata = valor(filho(n, "w:abstractNumId")) ?? "";
      const niveis = [...(this.#abstratas.get(abstrata) ?? [])];
      const recomecos = new Map<number, number>();
      for (const o of filhos(n, "w:lvlOverride")) {
        const i = numero(atr(o, "ilvl")) ?? 0;
        const lvl = filho(o, "w:lvl");
        if (lvl) niveis[i] = this.#nivel(lvl, figuras);
        const de = numero(valor(filho(o, "w:startOverride")));
        if (de !== null) recomecos.set(i, de);
      }
      this.#listas.set(atr(n, "numId") ?? "", { abstrata, niveis, recomecos });
    }
    estilos.recuoDaLista = ({ numero: n, nivel }) => this.#listas.get(n)?.niveis[nivel]?.paragrafo ?? {};
    estilos.nivelDoEstilo = (n, estilo) => {
      const i = this.#listas.get(n)?.niveis.findIndex((x) => x?.estilo === estilo) ?? -1;
      return i < 0 ? null : i;
    };
  }

  #nivel(l: Element, figuras: Map<string, string>): Nivel {
    const rPr = filho(l, "w:rPr");
    // Um formato novo vem num "AlternateContent", com o de sempre ao lado.
    const formato = [...l.getElementsByTagNameNS("*", "numFmt")].at(-1) ?? null;
    return {
      formato: valor(formato) ?? "decimal",
      texto: valor(filho(l, "w:lvlText")) ?? "",
      inicio: numero(valor(filho(l, "w:start"))) ?? 0,
      recomeca: numero(valor(filho(l, "w:lvlRestart"))),
      depois: (valor(filho(l, "w:suff")) ?? "tab") as Nivel["depois"],
      alinhar: valor(filho(l, "w:lvlJc")) ?? "left",
      letra: this.#estilos.lerLetra(rPr),
      rPr,
      paragrafo: this.#estilos.lerParagrafo(filho(l, "w:pPr")),
      estilo: valor(filho(l, "w:pStyle")),
      soNumeros: ligado(filho(l, "w:isLgl")) ?? false,
      figura: figuras.get(valor(filho(l, "w:lvlPicBulletId")) ?? "") ?? null,
    };
  }

  /** Conta mais um, e diz o que se escreve antes do parágrafo. */
  proximo({ numero: n, nivel: i }: { numero: string; nivel: number }, daMarca: Letra): Marcador | null {
    const lista = this.#listas.get(n);
    const nivel = lista?.niveis[i];
    if (!lista || !nivel) return null;
    let contas = this.#contas.get(lista.abstrata);
    if (!contas) this.#contas.set(lista.abstrata, (contas = []));
    if (!this.#comecadas.has(n)) {
      this.#comecadas.add(n);
      for (const [j, de] of lista.recomecos) contas[j] = de - 1;
    }
    contas[i] = (contas[i] ?? nivel.inicio - 1) + 1;
    for (let j = i + 1; j < lista.niveis.length; j++) {
      const r = lista.niveis[j]?.recomeca;
      if (r === undefined || r === null || (r > 0 && i < r)) contas[j] = undefined;
    }
    let texto = "";
    const letra = { ...daMarca, ...nivel.letra };
    if (nivel.formato === "bullet") {
      for (const c of nivel.texto) texto += sinal(c.codePointAt(0)!, letra.fonte) ?? "•";
    } else {
      texto = nivel.texto.replace(/%(\d)/g, (_, d: string) => {
        const j = Number(d) - 1;
        const outro = lista.niveis[j];
        const quanto = contas[j] ?? outro?.inicio ?? 1;
        return escrever(quanto, nivel.soNumeros && j !== i ? "decimal" : (outro?.formato ?? null));
      });
    }
    return { texto, depois: nivel.depois, alinhar: nivel.alinhar, letra, figura: nivel.formato === "bullet" ? nivel.figura : null };
  }
}
