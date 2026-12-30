// O QUE VALE PARA CADA PARÁGRAFO E CADA PALAVRA, somando na ordem do Word: o padrão do documento, o estilo da tabela, o da
// lista, o do parágrafo, o da palavra e o que se escolheu à mão.
import { realce, Tema } from "./cores.ts";
import { atr, filho, filhos, ligado, nome, numero, pontos, valor, type Pacote } from "./pacote.ts";

export interface Borda {
  /** Do CSS: "solid", "double", "none". */
  estilo: string;
  /** Em pontos, como a distância até o texto. */
  largura: number;
  cor: string;
  espaco: number;
}
export type Lado = "top" | "right" | "bottom" | "left";

/** As de uma palavra. O que falta não foi dito. Medidas em pontos. */
export interface Letra {
  fonte?: string;
  /** A que o Word usa nas letras do Oriente. */
  outraFonte?: string;
  corpo?: number;
  negrito?: boolean;
  italico?: boolean;
  caixaAlta?: boolean;
  versalete?: boolean;
  corte?: boolean;
  oculto?: boolean;
  sublinha?: { tipo: string; cor?: string } | null;
  cor?: string;
  realce?: string | null;
  fundo?: string | null;
  altura?: "super" | "sub" | null;
  sobe?: number;
  espaco?: number;
  /** Mais larga ou mais estreita, em relação ao normal. */
  escala?: number;
  /** A partir de que corpo os pares como "AV" se aproximam. Sem isso, o Word não aproxima. */
  pares?: number;
  juntas?: boolean;
  borda?: Borda | null;
  lingua?: string;
}
/** Ligar duas vezes desliga: um título em negrito com uma palavra em "Forte". */
const DE_LIGAR = ["negrito", "italico", "caixaAlta", "versalete", "corte", "oculto"] as const;

export interface Parada {
  onde: number;
  tipo: "left" | "center" | "right" | "decimal" | "bar" | "clear";
  guia?: string;
}

export interface Paragrafo {
  estilo?: string;
  alinhar?: string;
  esquerda?: number;
  direita?: number;
  /** Negativa: a primeira linha começa antes das outras. */
  primeira?: number;
  antes?: number | "auto";
  depois?: number | "auto";
  linha?: { regra: "auto" | "exact" | "atLeast"; valor: number };
  /** Entre dois do mesmo estilo, sem espaço. */
  semEspacoIgual?: boolean;
  comOProximo?: boolean;
  junto?: boolean;
  quebraAntes?: boolean;
  /** Nunca uma linha sozinha no fim ou no começo da página. */
  semViuva?: boolean;
  paradas?: Parada[];
  bordas?: Partial<Record<Lado | "between", Borda | null>>;
  fundo?: string | null;
  /** 0 é o de "Título 1". */
  nivel?: number;
  lista?: { numero: string; nivel: number } | null;
  daDireita?: boolean;
  /** Letra capitular, ou um quadro solto na página. */
  moldura?: Element;
}

const ESTILOS_DE_BORDA: Record<string, string> = { nil: "none", none: "none", double: "double", triple: "double", dotted: "dotted", dashed: "dashed", dashSmallGap: "dashed", dotDash: "dashed", dotDotDash: "dashed", inset: "solid", outset: "solid" };

export interface Estilo {
  id: string;
  tipo: string;
  nome: string;
  base: string | null;
  ligado: string | null;
  e: Element;
}

export class Estilos {
  readonly tema: Tema;
  readonly todos = new Map<string, Estilo>();
  readonly padrao: { paragrafo?: string; tabela?: string };
  #letraDeSempre: Letra;
  #paragrafoDeSempre: Paragrafo;
  #letras = new Map<string, Letra>();
  #paragrafos = new Map<string, Paragrafo>();
  /** O recuo que o nível da lista dá, sem o que o estilo disser por cima. */
  recuoDaLista: (lista: { numero: string; nivel: number }) => Paragrafo = () => ({});
  /** Num título numerado, quem diz o nível é a lista: "este nível é o do Título 2". */
  nivelDoEstilo: (numero: string, estilo: string) => number | null = () => null;

  constructor(pacote: Pacote) {
    this.tema = new Tema(pacote);
    const parte = pacote.ligada("styles");
    const raiz = parte ? (pacote.xml(parte)?.documentElement ?? null) : null;
    const padrao = filho(raiz, "w:docDefaults");
    this.#letraDeSempre = this.lerLetra(filho(filho(padrao, "w:rPrDefault"), "w:rPr"));
    this.#paragrafoDeSempre = this.lerParagrafo(filho(filho(padrao, "w:pPrDefault"), "w:pPr"));
    this.padrao = {};
    for (const e of filhos(raiz, "w:style")) {
      const [id, tipo] = [atr(e, "styleId") ?? "", atr(e, "type") ?? "paragraph"];
      this.todos.set(id, { id, tipo, nome: valor(filho(e, "w:name")) ?? id, base: valor(filho(e, "w:basedOn")), ligado: valor(filho(e, "w:link")), e });
      if (/^(1|true|on)$/i.test(atr(e, "default") ?? "")) {
        if (tipo === "paragraph") this.padrao.paragrafo = id;
        if (tipo === "table") this.padrao.tabela = id;
      }
    }
  }

  /** Do mais antigo para o mais novo: cada um muda o que o de antes disse. */
  linhagem(id: string | null | undefined): Estilo[] {
    const saida: Estilo[] = [];
    for (let e = id ? this.todos.get(id) : undefined; e && !saida.includes(e); e = e.base ? this.todos.get(e.base) : undefined) saida.unshift(e);
    return saida;
  }

  /** A do estilo, sem o padrão do documento. */
  letraDoEstilo(id: string | null | undefined): Letra {
    if (!id) return {};
    let l = this.#letras.get(id);
    if (!l) this.#letras.set(id, (l = Object.assign({}, ...this.linhagem(id).map((e) => this.lerLetra(filho(e.e, "w:rPr")))) as Letra));
    return l;
  }

  paragrafoDoEstilo(id: string | null | undefined): Paragrafo {
    if (!id) return {};
    let p = this.#paragrafos.get(id);
    if (!p) {
      p = this.linhagem(id).reduce<Paragrafo>((soma, e) => {
        const agora = this.lerParagrafo(filho(e.e, "w:pPr"));
        if (agora.lista) agora.lista.nivel = this.nivelDoEstilo(agora.lista.numero || soma.lista?.numero || "", e.id) ?? agora.lista.nivel;
        return this.#comLista(soma, agora);
      }, {});
      this.#paragrafos.set(id, p);
    }
    return p;
  }

  /** O recuo da lista entra no lugar em que ela foi escolhida: perde para o que se disser junto ou depois. */
  #comLista(antes: Paragrafo, agora: Paragrafo): Paragrafo {
    const lista = agora.lista ? { numero: agora.lista.numero || antes.lista?.numero || "", nivel: agora.lista.nivel } : agora.lista;
    const daLista = lista?.numero ? this.recuoDaLista(lista) : {};
    return somarParagrafo(somarParagrafo(antes, daLista), { ...agora, ...(lista !== undefined && { lista }) });
  }

  paragrafo(pPr: Element | null, daTabela: Paragrafo = {}): Paragrafo {
    const estilo = valor(filho(pPr, "w:pStyle")) ?? this.padrao.paragrafo;
    const conhecido = estilo && this.todos.has(estilo) ? estilo : this.padrao.paragrafo;
    const doEstilo = this.paragrafoDoEstilo(conhecido);
    return { ...this.#comLista(somarParagrafo(somarParagrafo(this.#paragrafoDeSempre, daTabela), doEstilo), this.lerParagrafo(pPr)), estilo: conhecido };
  }

  /** `direta`: o que se escolheu à mão. `noParagrafo`: o estilo dele. */
  letra(direta: Element | null, noParagrafo: string | undefined, daTabela: Letra = {}): Letra {
    const daPalavra = this.letraDoEstilo(valor(filho(direta, "w:rStyle")));
    const doParagrafo = this.letraDoEstilo(noParagrafo);
    const soma: Letra = { ...this.#letraDeSempre, ...daTabela, ...doParagrafo, ...daPalavra };
    for (const q of DE_LIGAR) {
      const quantas = [daTabela[q], doParagrafo[q], daPalavra[q]].filter(Boolean).length;
      if (quantas) soma[q] = quantas % 2 === 1;
    }
    return { ...soma, ...this.lerLetra(direta) };
  }

  lerLetra(e: Element | null): Letra {
    const l: Letra = {};
    for (const f of e?.children ?? []) {
      switch (nome(f)) {
        case "w:rFonts": {
          const { letras } = this.tema;
          const doTema = (q: string) => {
            const t = atr(f, q);
            return t ? (/^major/.test(t) ? letras.titulo : letras.texto) : undefined;
          };
          const fonte = doTema("asciiTheme") ?? doTema("hAnsiTheme") ?? atr(f, "ascii") ?? atr(f, "hAnsi");
          if (fonte) l.fonte = fonte;
          const outra = atr(f, "eastAsia");
          if (outra) l.outraFonte = outra;
          break;
        }
        case "w:sz": {
          const n = numero(valor(f));
          if (n) l.corpo = n / 2;
          break;
        }
        case "w:b":
          l.negrito = ligado(f);
          break;
        case "w:i":
          l.italico = ligado(f);
          break;
        case "w:caps":
          l.caixaAlta = ligado(f);
          break;
        case "w:smallCaps":
          l.versalete = ligado(f);
          break;
        case "w:strike":
        case "w:dstrike":
          l.corte = ligado(f) || (nome(f) === "w:dstrike" ? l.corte : false);
          break;
        case "w:vanish":
          l.oculto = ligado(f);
          break;
        case "w:u": {
          const tipo = valor(f) ?? "single";
          const cor = this.tema.doTexto(f, ["color", "themeColor", "themeTint", "themeShade"]);
          l.sublinha = tipo === "none" ? null : { tipo, ...(cor && cor !== "auto" && { cor }) };
          break;
        }
        case "w:color":
          l.cor = this.tema.doTexto(f);
          break;
        case "w:highlight":
          l.realce = realce(valor(f)) ?? null;
          break;
        case "w:shd":
          l.fundo = this.tema.fundo(f);
          break;
        case "w:vertAlign": {
          const v = valor(f);
          l.altura = v === "superscript" ? "super" : v === "subscript" ? "sub" : null;
          break;
        }
        case "w:position":
          l.sobe = (numero(valor(f)) ?? 0) / 2;
          break;
        case "w:spacing":
          l.espaco = pontos(valor(f)) ?? 0;
          break;
        case "w:w":
          l.escala = (numero(valor(f)) ?? 100) / 100;
          break;
        case "w:kern":
          l.pares = (numero(valor(f)) ?? 0) / 2;
          break;
        case "w14:ligatures":
          l.juntas = valor(f) !== "none";
          break;
        case "w:bdr":
          l.borda = this.borda(f);
          break;
        case "w:lang":
          l.lingua = valor(f) ?? undefined;
          break;
      }
    }
    return l;
  }

  borda(e: Element | null): Borda | null {
    const tipo = valor(e) ?? "nil";
    const estilo = ESTILOS_DE_BORDA[tipo] ?? "solid";
    if (!e || estilo === "none") return null;
    const cor = this.tema.doTexto(e, ["color", "themeColor", "themeTint", "themeShade"]);
    // Em oitavos de ponto. As de duas linhas dizem a grossura de cada uma.
    const largura = Math.max(0.25, (numero(atr(e, "sz")) ?? 4) / 8) * (estilo === "double" ? 3 : 1);
    return { estilo, largura, cor: cor && cor !== "auto" ? cor : "#000000", espaco: numero(atr(e, "space")) ?? 0 };
  }

  bordas<L extends string>(e: Element | null, quais: Record<string, L>): Partial<Record<L, Borda | null>> {
    const saida: Partial<Record<L, Borda | null>> = {};
    for (const f of e?.children ?? []) {
      const lado = quais[f.localName];
      if (lado) saida[lado] = this.borda(f);
    }
    return saida;
  }

  lerParagrafo(e: Element | null): Paragrafo {
    const p: Paragrafo = {};
    for (const f of e?.children ?? []) {
      switch (nome(f)) {
        case "w:jc":
          p.alinhar = valor(f) ?? undefined;
          break;
        case "w:ind": {
          const lado = (a: string, b: string) => pontos(atr(f, a)) ?? pontos(atr(f, b));
          const [esquerda, direita] = [lado("start", "left"), lado("end", "right")];
          const [pendurada, primeira] = [pontos(atr(f, "hanging")), pontos(atr(f, "firstLine"))];
          if (esquerda !== null) p.esquerda = esquerda;
          if (direita !== null) p.direita = direita;
          if (pendurada !== null) p.primeira = -pendurada;
          else if (primeira !== null) p.primeira = primeira;
          break;
        }
        case "w:spacing": {
          const espaco = (qual: string) => {
            const auto = atr(f, `${qual}Autospacing`);
            if (auto && /^(1|true|on)$/i.test(auto)) return "auto" as const;
            const linhas = numero(atr(f, `${qual}Lines`));
            const v = linhas ? (linhas / 100) * 12 : pontos(atr(f, qual));
            return v === null && auto ? undefined : (v ?? undefined);
          };
          const [antes, depois, linha] = [espaco("before"), espaco("after"), atr(f, "line")];
          if (antes !== undefined) p.antes = antes;
          if (depois !== undefined) p.depois = depois;
          if (linha !== null) {
            const regra = atr(f, "lineRule") ?? "auto";
            const n = Math.abs(numero(linha) ?? 240);
            p.linha = regra === "exact" || regra === "atLeast" ? { regra, valor: pontos(linha) ?? 12 } : { regra: "auto", valor: n / 240 };
          }
          break;
        }
        case "w:contextualSpacing":
          p.semEspacoIgual = ligado(f);
          break;
        case "w:keepNext":
          p.comOProximo = ligado(f);
          break;
        case "w:keepLines":
          p.junto = ligado(f);
          break;
        case "w:pageBreakBefore":
          p.quebraAntes = ligado(f);
          break;
        case "w:widowControl":
          p.semViuva = ligado(f);
          break;
        case "w:tabs":
          p.paradas = filhos(f, "w:tab").map((t) => {
            const v = valor(t) ?? "left";
            const tipo = { start: "left", end: "right", num: "left", center: "center", right: "right", decimal: "decimal", bar: "bar", clear: "clear" }[v] ?? "left";
            return { onde: pontos(atr(t, "pos")) ?? 0, tipo: tipo as Parada["tipo"], guia: atr(t, "leader") ?? undefined };
          });
          break;
        case "w:pBdr":
          p.bordas = this.bordas(f, { top: "top", bottom: "bottom", left: "left", start: "left", right: "right", end: "right", between: "between" });
          break;
        case "w:shd":
          p.fundo = this.tema.fundo(f);
          break;
        case "w:outlineLvl":
          p.nivel = numero(valor(f)) ?? 9;
          break;
        case "w:numPr": {
          const numeroDaLista = valor(filho(f, "w:numId"));
          const nivel = numero(valor(filho(f, "w:ilvl"))) ?? 0;
          p.lista = numeroDaLista === "0" ? null : { numero: numeroDaLista ?? "", nivel };
          break;
        }
        case "w:bidi":
          p.daDireita = ligado(f);
          break;
        case "w:framePr":
          p.moldura = f;
          break;
      }
    }
    return p;
  }
}

/** `b` por cima de `a`. As paradas da tabulação se somam, e uma pode tirar outra. */
export function somarParagrafo(a: Paragrafo, b: Paragrafo): Paragrafo {
  const soma = { ...a, ...b };
  if (a.paradas && b.paradas) {
    const mudadas = new Set(b.paradas.map((t) => Math.round(t.onde * 2)));
    soma.paradas = [...a.paradas.filter((t) => !mudadas.has(Math.round(t.onde * 2))), ...b.paradas];
  }
  if (a.bordas && b.bordas) soma.bordas = { ...a.bordas, ...b.bordas };
  return soma;
}
