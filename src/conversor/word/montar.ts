// DO WORD PARA A PÁGINA: cada parágrafo, palavra, campo, nota e tabela vira o pedaço de página que se mede e se imprime.
// Só se criam elementos por aqui: nada que venha escrito no arquivo entra como HTML.
import { escura } from "./cores.ts";
import { Estilos, type Borda, type Letra, type Paragrafo } from "./estilos.ts";
import { campoEq, type Escrita } from "./campo-eq.ts";
import { Figuras } from "./figuras.ts";
import { Formulas } from "./formulas.ts";
import { deSinais, Letras, sinal } from "./letras.ts";
import { escrever, Numeracao } from "./numeracao.ts";
import { atr, atrDe, dentro, filho, filhos, ligado, nome, numero, pontos, valor, type Pacote } from "./pacote.ts";
import { Tabelas } from "./tabelas.ts";
import { PT, px, type Falta, type Info, type Item, type Margens, type Onde, type Secao, type Solto } from "./tipos.ts";

/** Para uma palavra a mais caber na linha justificada, o Word 2013 e os de depois apertam os espaços até este tanto. */
const APERTA = 0.25;

/** Os campos que se escrevem de novo, porque dependem da página. */
const DA_PAGINA = /^(PAGE|NUMPAGES|SECTIONPAGES|SECTION|PAGEREF|STYLEREF)$/;
/** Os que o Word desenha na hora: o arquivo não traz o que eles mostram. */
const NA_HORA = /^\s*(EQ|SYMBOL|MACROBUTTON|GOTOBUTTON|AUTONUM|AUTONUMLGL|AUTONUMOUT|LISTNUM)\b/i;

interface Campo {
  texto: string;
  /** O mesmo texto, com a letra de cada pedaço. */
  escrita: Escrita[];
  /** Outro campo escrito no meio deste. */
  temOutro?: boolean;
  /** O que já havia no lugar quando o resultado começou. */
  havia?: number;
  resultado: boolean;
  /** Onde o resultado se escreve: um "a" de link, um lugar de número de página, ou o de antes. */
  volta: HTMLElement;
  letra: Element | null;
  ffData: Element | null;
  aberto: boolean;
}

interface Feito {
  e: HTMLElement;
  p: Paragrafo;
  caixa: HTMLElement | null;
}

export interface Nota {
  tipo: "f" | "e";
  id: string;
  numero: string;
}

export class Montador {
  readonly doc: Document;
  readonly pacote: Pacote;
  readonly estilos: Estilos;
  readonly numeracao: Numeracao;
  readonly letras: Letras;
  readonly figuras: Figuras;
  readonly tabelas: Tabelas;
  readonly soltos = new Map<string, Solto>();
  readonly infos = new WeakMap<Element, Info>();
  readonly secoes: Secao[];
  readonly notas: Nota[] = [];
  readonly paradaDeSempre: number;
  readonly lingua: string;
  readonly folhaDeRosto: { compat: number; paresDiferentes: boolean; naoEsticaQuebra: boolean; somaEspacos: boolean };
  #classes = new Map<string, string>();
  #regras: CSSStyleSheet;
  texto = "";
  #campos: Campo[] = [];
  /** O que separa os itens de uma lista no computador de quem escreveu: ";" aqui, "," em outros países. */
  readonly separa: string | null;
  #ultimo: Feito | null = null;
  #secaoAtual = 0;
  #contaDasNotas = { f: 0, e: 0 };
  #ultimaNota = -1;
  #corpo: Element;

  constructor(doc: Document, pacote: Pacote) {
    this.doc = doc;
    this.pacote = pacote;
    const folha = doc.createElement("style");
    doc.head.append(folha);
    this.#regras = folha.sheet!;
    this.estilos = new Estilos(pacote);
    this.numeracao = new Numeracao(pacote, this.estilos);
    this.letras = new Letras(doc, pacote);
    this.figuras = new Figuras(this, pacote);
    this.tabelas = new Tabelas(this);
    const ajustes = pacote.ligada("settings");
    const s = ajustes ? (pacote.xml(ajustes)?.documentElement ?? null) : null;
    this.paradaDeSempre = pontos(valor(filho(s, "w:defaultTabStop"))) || 36;
    this.separa = valor(filho(s, "w:listSeparator"));
    const compat = filho(s, "w:compat");
    this.folhaDeRosto = {
      compat: numero(valor(filhos(compat, "w:compatSetting").find((c) => atr(c, "name") === "compatibilityMode"))) ?? 12,
      paresDiferentes: ligado(filho(s, "w:evenAndOddHeaders")) ?? false,
      somaEspacos: ligado(filho(compat, "w:doNotUseHTMLParagraphAutoSpacing")) ?? false,
      naoEsticaQuebra: ligado(filho(compat, "w:doNotExpandShiftReturn")) ?? false,
    };
    this.lingua = this.estilos.letra(null, this.estilos.padrao.paragrafo).lingua ?? "pt-BR";
    this.#corpo = filho(pacote.xml(pacote.principal)!.documentElement, "w:body")!;
    this.secoes = this.#lerSecoes();
  }

  novo<T extends keyof HTMLElementTagNameMap>(qual: T): HTMLElementTagNameMap[T] {
    return this.doc.createElement(qual);
  }
  /** O mesmo jeito é uma classe só. */
  classe(css: string): string {
    let c = this.#classes.get(css);
    if (!c) {
      this.#classes.set(css, (c = `k${this.#classes.size}`));
      this.regra(`.${c}{${css}}`);
    }
    return c;
  }
  regra(texto: string) {
    this.#regras.insertRule(texto, this.#regras.cssRules.length);
    this.texto += `${texto}\n`;
  }

  // AS SEÇÕES

  #lerSecoes(): Secao[] {
    const saida: Secao[] = [];
    for (const s of [...dentro(this.#corpo, "w:p").flatMap((p) => filhos(filho(p, "w:pPr"), "w:sectPr")), ...filhos(this.#corpo, "w:sectPr")]) saida.push(this.#secao(s, saida.at(-1)));
    if (!saida.length || !filho(this.#corpo, "w:sectPr")) saida.push(this.#secao(null, saida.at(-1)));
    return saida;
  }
  #secao(s: Element | null, antes: Secao | undefined): Secao {
    const tamanho = filho(s, "w:pgSz");
    const m = filho(s, "w:pgMar");
    const de = (qual: string, padrao: number) => pontos(atr(m, qual)) ?? padrao;
    const largura = pontos(atr(tamanho, "w")) || 612;
    const altura = pontos(atr(tamanho, "h")) || 792;
    const calha = de("gutter", 0);
    const margens: Margens = { cima: Math.abs(de("top", 72)), baixo: Math.abs(de("bottom", 72)), esquerda: Math.max(0, de("left", 72) + calha), direita: Math.max(0, de("right", 72)), cabeca: de("header", 36), pe: de("footer", 36), cimaFixa: de("top", 72) < 0, baixoFixa: de("bottom", 72) < 0 };
    const util = Math.max(36, largura - margens.esquerda - margens.direita);
    const c = filho(s, "w:cols");
    const quantas = Math.max(1, Math.min(20, numero(atr(c, "num")) ?? 1));
    const vao = pontos(atr(c, "space")) ?? 36;
    const proprias = ligado({ getAttributeNS: () => atr(c, "equalWidth"), getAttribute: () => atr(c, "equalWidth") } as unknown as Element) === false ? filhos(c, "w:col").map((x) => ({ largura: pontos(atr(x, "w")) ?? util, vao: pontos(atr(x, "space")) ?? 0 })) : [];
    const colunas = proprias.length ? proprias : Array.from({ length: quantas }, () => ({ largura: (util - vao * (quantas - 1)) / quantas, vao }));
    const ligadas = (qual: string, velhas: Record<string, string> | undefined) => {
      const mapa: Record<string, string> = { ...velhas };
      for (const r of filhos(s, `w:${qual}Reference`)) {
        const alvo = this.pacote.relacoes(this.pacote.principal).get(atrDe(r, "r:id") ?? "");
        if (alvo && !alvo.deFora) mapa[atr(r, "type") ?? "default"] = alvo.alvo;
      }
      return mapa;
    };
    const paginas = filho(s, "w:pgNumType");
    return {
      largura,
      altura,
      margens,
      tipo: (valor(filho(s, "w:type")) ?? "nextPage") as Secao["tipo"],
      colunas,
      linhaEntre: /^(1|true|on)$/i.test(atr(c, "sep") ?? ""),
      cabecas: ligadas("header", antes?.cabecas),
      pes: ligadas("footer", antes?.pes),
      primeiraDiferente: ligado(filho(s, "w:titlePg")) ?? false,
      comeca: numero(atr(paginas, "start")),
      formato: atr(paginas, "fmt"),
      naAltura: valor(filho(s, "w:vAlign")) ?? "top",
      bordas: filho(s, "w:pgBorders"),
    };
  }

  // O DOCUMENTO, DO COMEÇO AO FIM

  *corpo(): Generator<Item> {
    const { principal } = this.pacote;
    const onde = (): Onde => ({ parte: principal, largura: this.secoes[this.#secaoAtual]!.colunas[0]!.largura, lugar: "corpo" });
    yield { tipo: "secao", secao: this.secoes[0]!, numero: 0 };
    for (const e of this.#soltarSdt(this.#corpo)) {
      yield* this.bloco(e, onde());
      if (nome(e) === "w:p" && filho(filho(e, "w:pPr"), "w:sectPr")) {
        this.#secaoAtual = Math.min(this.#secaoAtual + 1, this.secoes.length - 1);
        this.#ultimo = null;
        yield { tipo: "secao", secao: this.secoes[this.#secaoAtual]!, numero: this.#secaoAtual };
      }
    }
    const finais = this.notas.filter((n) => n.tipo === "e");
    if (finais.length) {
      const linha = this.novo("div");
      linha.className = "separa";
      yield { tipo: "bloco", e: linha };
      for (const n of finais) for (const item of this.nota(n, onde().largura)) yield item;
    }
  }

  /** Um bloco de conteúdo é só um embrulho. */
  *#soltarSdt(pai: Element): Generator<Element> {
    for (const e of filhos(pai)) {
      const n = nome(e);
      if (n === "w:sdt") yield* this.#soltarSdt(filho(e, "w:sdtContent") ?? e);
      else if (n === "w:ins" || n === "w:moveTo" || n === "w:customXml") yield* this.#soltarSdt(e);
      else if (n === "mc:AlternateContent") yield* this.#soltarSdt(this.escolher(e) ?? e);
      else yield e;
    }
  }
  escolher(e: Element): Element | null {
    const boa = filhos(e, "mc:Choice").find((c) => (c.getAttribute("Requires") ?? "").split(/\s+/).every((p) => /^(wps|wpg|wpc|w14|wp14|a14|pic14|w15|w16\w*|v)$/.test(p) || /wordprocessing(Shape|Group|Canvas)$|word\/20\d\d\//.test(c.lookupNamespaceURI(p) ?? "")));
    const reserva = filho(e, "mc:Fallback");
    // O risco feito à caneta não se desenha, mas costuma vir com uma figura dele.
    return boa && !(reserva?.childElementCount && dentro(boa, "w14:contentPart").length) ? boa : reserva;
  }

  /** Um parágrafo ou uma tabela. */
  *bloco(e: Element, onde: Onde): Generator<Item> {
    switch (nome(e)) {
      case "w:p":
        yield* this.#paragrafo(e, onde);
        break;
      case "w:tbl":
        this.#ultimo = null;
        yield* this.tabelas.tabela(e, onde);
        break;
      case "w:altChunk":
      case "w:subDoc":
        yield { tipo: "bloco", e: this.falta("anexo") };
        break;
      case "m:oMathPara":
      case "m:oMath": {
        // Fora de um parágrafo, vale por um.
        const p = e.ownerDocument.createElementNS(e.parentElement!.namespaceURI, "w:p");
        p.append(e.cloneNode(true));
        yield* this.#paragrafo(p, onde);
        break;
      }
    }
  }
  /** Enche uma casa, uma caixa ou uma nota. */
  encher(caixa: HTMLElement, pai: Element, onde: Onde) {
    const antes = this.#ultimo;
    const campos = this.#campos;
    this.#ultimo = null;
    this.#campos = [];
    for (const e of this.#soltarSdt(pai)) for (const item of this.bloco(e, onde)) this.por(caixa, item);
    this.#ultimo = antes;
    this.#campos = campos;
  }
  por(caixa: HTMLElement, item: Item) {
    if (item.tipo === "bloco") caixa.append(item.e);
    else if (item.tipo === "linhas") {
      let casca = caixa.lastElementChild as HTMLTableElement | null;
      if (!casca || this.infos.get(casca)?.tabela !== item.tabela) {
        casca = item.tabela.casca.cloneNode(true) as HTMLTableElement;
        this.infos.set(casca, { ...this.infos.get(item.tabela.casca), tabela: item.tabela });
        caixa.append(casca);
      }
      casca.tBodies[0]!.append(...item.linhas);
    }
  }

  cabecaOuPe(parte: string, largura: number): HTMLElement {
    const caixa = this.novo("div");
    const raiz = this.pacote.xml(parte)?.documentElement;
    if (raiz) this.encher(caixa, raiz, { parte, largura, lugar: "cabeca" });
    return caixa;
  }

  falta(qual: Falta): HTMLElement {
    const e = this.novo("div");
    e.dataset.falta = qual;
    return e;
  }

  // AS NOTAS

  #configurarNotas(tipo: "f" | "e") {
    const qual = tipo === "f" ? "w:footnotePr" : "w:endnotePr";
    const ajustes = this.pacote.ligada("settings");
    const daSecao = [...dentro(this.#corpo, "w:sectPr")][this.#secaoAtual];
    const [a, b] = [filho(daSecao, qual), filho(ajustes ? this.pacote.xml(ajustes)?.documentElement : null, qual)];
    const de = (q: string) => valor(filho(a, q)) ?? valor(filho(b, q));
    return { formato: de("w:numFmt") ?? (tipo === "f" ? "decimal" : "lowerRoman"), comeca: numero(de("w:numStart")) ?? 1, recomeca: de("w:numRestart") };
  }
  chamada(r: Element, tipo: "f" | "e"): Nota {
    const { formato, comeca, recomeca } = this.#configurarNotas(tipo);
    if (recomeca === "eachSect" && this.#ultimaNota !== this.#secaoAtual) this.#contaDasNotas = { f: 0, e: 0 };
    this.#ultimaNota = this.#secaoAtual;
    const propria = /^(1|true|on)$/i.test(atr(r, "customMarkFollows") ?? "");
    const n: Nota = { tipo, id: atr(r, "id") ?? "", numero: propria ? "" : escrever(comeca + this.#contaDasNotas[tipo]++, formato) };
    this.notas.push(n);
    return n;
  }
  /** O risco que separa as notas do texto também é uma nota, sem número. */
  nota(n: Nota | { tipo: "f" | "e"; separa: "separator" | "continuationSeparator" }, largura: number): Item[] {
    const parte = this.pacote.ligada(n.tipo === "f" ? "footnotes" : "endnotes");
    const e = parte ? filhos(this.pacote.xml(parte)?.documentElement).find((x) => ("separa" in n ? atr(x, "type") === n.separa : atr(x, "id") === n.id)) : null;
    if (!parte || !e) return [];
    const caixa = this.novo("div");
    this.encher(caixa, e, { parte, largura, lugar: "nota", nota: "separa" in n ? undefined : n.numero });
    return [...caixa.children].map((x) => ({ tipo: "bloco", e: x as HTMLElement }));
  }

  formulas = () => new Formulas(this.doc);

  // O PARÁGRAFO

  *#paragrafo(e: Element, onde: Onde): Generator<Item> {
    const pPr = filho(e, "w:pPr");
    const p = this.estilos.paragrafo(pPr, onde.paragrafo);
    const marca = filho(pPr, "w:rPr");
    const letraDaMarca = this.estilos.letra(marca, p.estilo, onde.letra);
    const escuro = p.fundo ? escura(p.fundo) : onde.escuro;
    const ultimo = this.#ultimo;

    const linha = p.linha ?? { regra: "auto", valor: 1 };
    const nivel = p.nivel ?? 9;
    const pai = this.novo(nivel < 6 && onde.lugar === "corpo" && e.textContent?.trim() ? (`h${nivel + 1}` as "h1") : "p");
    const caixas: { e: HTMLElement; dentro: HTMLElement; caixa: HTMLElement | null }[] = [];
    const info: Info = { p, comOProximo: p.comOProximo, junto: p.junto, semViuva: p.semViuva !== false, quebraAntes: p.quebraAntes && onde.lugar === "corpo" };

    const [antes, depois] = this.#espacos(p, ultimo?.p, onde);
    const naoTemBorda = !p.bordas || !Object.values(p.bordas).some(Boolean);
    const jeito = (l: Letra) => {
      const css = [`padding:${px(antes)} 0 ${px(depois)}`, `margin:0 ${px(p.direita ?? 0)} 0 ${px(p.esquerda ?? 0)}`, `text-indent:${px(p.primeira ?? 0)}`, this.#alinhar(p), ...(p.daDireita ? ["direction:rtl"] : []), ...this.#pilar(linha, l)];
      if (naoTemBorda && p.fundo) css.push(`background:${p.fundo} content-box`);
      return this.classe(css.join(";"));
    };
    pai.className = jeito(letraDaMarca);

    const abrir = () => {
      const este = caixas.length ? (pai.cloneNode(false) as HTMLElement) : pai;
      if (caixas.length) {
        este.style.paddingTop = "0";
        delete este.dataset.vazio;
      }
      let dentro = este;
      let caixa: HTMLElement | null = null;
      if (!naoTemBorda) {
        caixa = this.novo("span");
        caixa.style.cssText = this.#caixa(p, ultimo, onde);
        este.style.marginLeft = este.style.marginRight = "0";
        este.append(caixa);
        dentro = caixa;
      }
      caixas.push({ e: este, dentro, caixa });
      this.infos.set(este, { ...info, ...(caixas.length > 1 && { quebraAntes: false, continua: true }) });
      return dentro;
    };
    const escritor = new Escritor(this, abrir(), onde, p, linha, escuro);
    if (p.alinhar === "both" && this.folhaDeRosto.compat >= 15) for (const c of caixas) c.e.classList.add("aperta");

    // O número da lista, e o que o separa do texto.
    if (p.lista?.numero && !(marca && filho(marca, "w:del") && !e.textContent)) {
      const m = this.numeracao.proximo(p.lista, letraDaMarca);
      if (m && letraDaMarca.oculto !== true) {
        const rotulo = this.novo("span");
        rotulo.className = `rotulo${m.alinhar === "right" || m.alinhar === "end" ? " fim" : m.alinhar === "center" ? " meio" : ""}`;
        if (m.figura) {
          const t = (m.letra.corpo ?? 10) * 0.8;
          const f = this.figuras.imagem(m.figura, t, t);
          f.style.display = "inline-block";
          rotulo.append(f);
        } else if (m.texto) rotulo.append(this.pedaco(m.texto, { ...m.letra, sublinha: null }, linha, escuro));
        if (rotulo.childNodes.length) escritor.onde.append(rotulo);
        if (m.depois === "tab") escritor.tabulacao(m.letra);
        else if (m.depois === "space") escritor.onde.append(this.pedaco(" ", m.letra, linha, escuro));
      }
    }

    const itens: Item[] = [];
    const quebrar = (qual: "pagina" | "coluna") => {
      const { e: este } = caixas.at(-1)!;
      const vazio = !este.textContent && !este.querySelector("img,math,svg,.t,[data-solto],[data-falta]");
      if (vazio && caixas.length === 1 && !p.lista) este.dataset.vazio = "";
      else {
        este.style.paddingBottom = "0";
        this.#fecharLinha(escritor, letraDaMarca, linha, true);
      }
      itens.push({ tipo: "quebra", onde: qual });
      escritor.onde = abrir();
    };
    escritor.quebrar = onde.lugar === "corpo" && !onde.naTabela ? quebrar : () => undefined;
    escritor.escrever(e, this.#campos);

    // Numa altura exata, quem se põe no meio da linha é a maior letra dela.
    if (linha.regra === "exact" && escritor.maiorDeTodas && (escritor.maiorDeTodas.corpo ?? 10) > (letraDaMarca.corpo ?? 10)) for (const c of caixas) c.e.classList.replace(jeito(letraDaMarca), jeito(escritor.maiorDeTodas));

    const ultima = caixas.at(-1)!;
    if (caixas.length > 1 && !ultima.e.textContent && !ultima.e.querySelector("img,math,svg,.t,[data-solto],[data-falta]")) {
      // Depois da quebra não veio nada: a marca do parágrafo fica na página de antes.
      caixas.pop();
      this.infos.delete(ultima.e);
    } else if (letraDaMarca.oculto && !ultima.e.textContent && !ultima.e.querySelector("img,math,svg")) {
      return;
    } else this.#fecharLinha(escritor, letraDaMarca, linha, !ultima.e.textContent);

    if (ultimo?.caixa && caixas[0]!.caixa && this.#mesmaCaixa(ultimo.p, p)) {
      // Dois seguidos com a mesma borda moram na mesma caixa.
      ultimo.caixa.style.borderBottom = "none";
      ultimo.caixa.style.paddingBottom = ultimo.e.style.paddingBottom || px(this.#espacos(ultimo.p, undefined, onde)[1]);
      ultimo.e.style.paddingBottom = "0";
    }
    if (ultimo && !ultimo.caixa && naoTemBorda && p.fundo && this.#mesmaCaixa(ultimo.p, p)) {
      // Dois seguidos da mesma cor: a faixa não se interrompe no espaço entre eles, nem num fio claro.
      const emenda = this.novo("span");
      emenda.className = "emenda";
      const sobra = parseFloat(ultimo.e.style.paddingBottom || px(this.#espacos(ultimo.p, undefined, onde)[1]));
      emenda.style.cssText = `top:${-sobra - 5}px;height:${sobra + antes * PT + 10}px;background:${p.fundo}`;
      pai.prepend(emenda);
    }
    this.#ultimo = { e: caixas.at(-1)!.e, p, caixa: caixas.at(-1)!.caixa };
    if (p.moldura && !this.#capitular(p.moldura)) {
      yield* this.#quadro(caixas[0]!.e, p.moldura, onde);
      return;
    }
    if (p.moldura) this.#fazerCapitular(caixas[0]!.e, p.moldura);
    for (const [i, c] of caixas.entries()) {
      if (c.e.dataset.vazio === undefined) yield { tipo: "bloco", e: c.e };
      if (itens[i]) yield itens[i];
    }
  }

  #espacos(p: Paragrafo, antes: Paragrafo | undefined, onde: Onde): [number, number] {
    const { somaEspacos } = this.folhaDeRosto;
    const v = (x: number | "auto" | undefined) => (x === "auto" ? (p.lista ? 0 : somaEspacos ? 5 : 14) : (x ?? 0));
    let cima = p.antes === "auto" && !antes && onde.naTabela ? 0 : v(p.antes);
    if (antes) {
      const iguais = antes.estilo === p.estilo;
      if (iguais && p.semEspacoIgual) cima = 0;
      let doAntes = v(antes.depois);
      if (iguais && antes.semEspacoIgual) {
        doAntes = 0;
        if (this.#ultimo) this.#ultimo.e.style.paddingBottom = "0";
      }
      // Entre dois parágrafos vale o maior dos dois espaços, e não a soma, a não ser que o arquivo peça.
      if (!somaEspacos) cima = Math.max(0, cima - doAntes);
    }
    return [cima, v(p.depois)];
  }
  #alinhar(p: Paragrafo): string {
    switch (p.alinhar) {
      case "center":
        return "text-align:center";
      case "right":
        return p.daDireita ? "text-align:left" : "text-align:right";
      case "end":
        return "text-align:end";
      case "both":
      case "lowKashida":
      case "mediumKashida":
      case "highKashida":
        return "text-align:justify";
      case "distribute":
      case "thaiDistribute":
        return "text-align:justify;text-align-last:justify";
      default:
        return p.alinhar === "left" && p.daDireita ? "text-align:right" : "text-align:start";
    }
  }
  /** A altura que toda linha tem, mesmo vazia. */
  #pilar(linha: NonNullable<Paragrafo["linha"]>, l: Letra): string[] {
    if (linha.regra === "auto") return ["font-size:0", "line-height:0"];
    const corpo = l.corpo ?? 10;
    const [altura, desce] = [this.letras.altura(this.#fonte(l)) * corpo, this.letras.desce(this.#fonte(l)) * corpo];
    // No mínimo: o que sobra vai para cima. Exata: metade para cada lado.
    const abaixo = linha.regra === "atLeast" ? desce : desce + (linha.valor - altura) / 2;
    const v = linha.regra === "atLeast" ? Math.max(linha.valor, altura) : linha.valor;
    return [`font-size:${px(corpo)}`, `line-height:${px(v)}`, `font-family:${this.letras.familia(this.#fonte(l), { sobe: Math.max(0, v - abaixo) / corpo, desce: Math.max(0, abaixo) / corpo })}`];
  }

  #mesmaCaixa(a: Paragrafo, b: Paragrafo): boolean {
    return JSON.stringify([a.bordas, a.esquerda, a.direita, a.fundo]) === JSON.stringify([b.bordas, b.esquerda, b.direita, b.fundo]);
  }
  #caixa(p: Paragrafo, ultimo: Feito | null, onde: Onde): string {
    const b = p.bordas!;
    const junta = !!ultimo?.caixa && this.#mesmaCaixa(ultimo.p, p);
    const risco = (x: Borda | null | undefined) => (x ? `${px(x.largura)} ${x.estilo} ${x.cor}` : "none");
    const fora = (x: Borda | null | undefined) => (x ? x.espaco + x.largura : 0);
    const cima = junta ? b.between : b.top;
    const [antes] = junta ? this.#espacos(p, ultimo?.p, onde) : [0];
    return ["display:block", `margin:0 ${px((p.direita ?? 0) - fora(b.right))} 0 ${px((p.esquerda ?? 0) - fora(b.left))}`, `border-top:${risco(cima)}`, `border-right:${risco(b.right)}`, `border-bottom:${risco(b.bottom)}`, `border-left:${risco(b.left)}`, `padding:${px((cima?.espaco ?? 0) + antes)} ${px(b.right?.espaco ?? 0)} ${px(b.bottom?.espaco ?? 0)} ${px(b.left?.espaco ?? 0)}`, ...(p.fundo ? [`background:${p.fundo}`] : [])].join(";");
  }

  /** Um parágrafo vazio também tem altura: a da letra da marca dele. Com texto, a marca não conta, mesmo que seja maior. */
  #fecharLinha(escritor: Escritor, l: Letra, linha: NonNullable<Paragrafo["linha"]>, vazia: boolean) {
    const ultimo = escritor.onde.lastElementChild;
    const soFigura = ultimo && !ultimo.textContent && !ultimo.classList.contains("solto");
    if (!vazia && !soFigura && !ultimo?.classList.contains("volta")) return;
    const fim = this.fimDeLinha({ corpo: l.corpo, fonte: l.fonte }, linha);
    // Um parágrafo vazio sem largura caberia ao lado de um desenho que toma a página inteira.
    if (!ultimo) fim.classList.add("so");
    escritor.onde.append(fim);
  }

  // QUADROS E LETRA CAPITULAR

  #capitular = (m: Element) => /^(drop|margin)$/.test(atr(m, "dropCap") ?? "");
  /** A letra grande do começo do texto: a altura dela, que o Word já diz, é a das linhas que ficam ao lado. */
  #fazerCapitular(e: HTMLElement, m: Element) {
    const longe = pontos(atr(m, "hSpace")) ?? 0;
    e.classList.add("capitular");
    e.style.marginRight = px(longe);
    if (atr(m, "dropCap") === "margin") {
      e.classList.add("naMargem");
      e.style.marginLeft = px(-longe);
    }
  }
  #quadroAberto: { caixa: HTMLElement; chave: string } | null = null;
  *#quadro(e: HTMLElement, m: Element, onde: Onde): Generator<Item> {
    const chave = [...m.attributes].map((a) => `${a.localName}=${a.value}`).join();
    if (this.#quadroAberto?.chave === chave && this.#ultimo && this.#quadroAberto.caixa.isConnected !== undefined && this.#quadroAberto.caixa.dataset.fim === undefined) {
      this.#quadroAberto.caixa.append(e);
      return;
    }
    const caixa = this.novo("div");
    caixa.className = "bloco quadro";
    caixa.append(e);
    this.#quadroAberto = { caixa, chave };
    const l = pontos(atr(m, "w"));
    if (l) caixa.style.width = px(l);
    else caixa.style.maxWidth = px(onde.largura);
    const a = pontos(atr(m, "h"));
    if (a) caixa.style[atr(m, "hRule") === "exact" ? "height" : "minHeight"] = px(a);
    const de = (q: string) => ({ text: q === "h" ? "column" : "paragraph" })[atr(m, `${q}Anchor`) ?? (q === "h" ? "text" : "page")] ?? atr(m, `${q}Anchor`)!;
    const longe = { h: pontos(atr(m, "hSpace")) ?? 0, v: pontos(atr(m, "vSpace")) ?? 0 };
    const ancora = this.novo("p");
    ancora.className = "ancora";
    ancora.append(this.solto({ e: caixa, largura: l ?? 0, altura: 0, h: { de: de("h"), alinhar: atr(m, "xAlign") ?? undefined, onde: pontos(atr(m, "x")) ?? 0 }, v: { de: de("v"), alinhar: atr(m, "yAlign") ?? undefined, onde: pontos(atr(m, "y")) ?? 0 }, volta: atr(m, "wrap") === "none" ? "nada" : "lado", atras: false, ordem: 0, longe: { cima: longe.v, baixo: longe.v, esquerda: longe.h, direita: longe.h } }));
    yield { tipo: "bloco", e: ancora };
  }

  /** O lugar de onde um desenho solto se conta. */
  solto(s: Solto): HTMLElement {
    const e = this.novo("span");
    e.className = "solto";
    const id = String(this.soltos.size);
    e.dataset.solto = id;
    this.soltos.set(id, s);
    return e;
  }

  // A PALAVRA

  #fonte = (l: Letra) => l.fonte || "Times New Roman";
  classeDaLetra(l: Letra, linha: NonNullable<Paragrafo["linha"]>, escuro?: boolean): string {
    const fonte = this.#fonte(l);
    const altura = this.letras.altura(fonte);
    const desce = this.letras.desce(fonte);
    const css: string[] = [];
    let familia: string;
    if (linha.regra === "auto") {
      // O que a linha tem a mais fica embaixo do texto; o que tem a menos sai de cima.
      const m = linha.valor;
      familia = this.letras.familia(fonte, m >= 1 ? { sobe: altura - desce, desce: desce + (m - 1) * altura } : { sobe: Math.max(0, m * altura - desce), desce });
      css.push(`line-height:${(altura * m).toFixed(4)}`);
    } else {
      familia = this.letras.familia(fonte);
      css.push(linha.regra === "exact" ? "line-height:0" : `line-height:${altura.toFixed(4)}`);
    }
    css.push(`font-family:${familia}`, `font-size:${px(l.corpo ?? 10)}`);
    if (l.negrito) css.push("font-weight:700");
    if (l.italico) css.push("font-style:italic");
    if (l.caixaAlta) css.push("text-transform:uppercase");
    const fundo = l.realce ?? l.fundo;
    if (fundo) css.push(`background:${fundo}`);
    const cor = l.cor && l.cor !== "auto" ? l.cor : (fundo ? escura(fundo) : escuro) ? "#ffffff" : null;
    if (cor) css.push(`color:${cor}`);
    const riscos = [l.sublinha && "underline", l.corte && "line-through"].filter(Boolean);
    if (riscos.length) {
      const t = l.sublinha?.tipo ?? "single";
      const tipo = /double/i.test(t) ? "double" : /^dott/.test(t) ? "dotted" : /dash|dot/i.test(t) ? "dashed" : /wav/i.test(t) ? "wavy" : "solid";
      css.push(`text-decoration:${riscos.join(" ")} ${tipo}${l.sublinha?.cor ? ` ${l.sublinha.cor}` : ""}${/thick|heavy/i.test(t) ? " .1em" : ""}`);
    }
    if (l.sobe) css.push(`vertical-align:${px(l.sobe)}`);
    // O Word não aproxima "AV" nem junta "fi", a não ser que se peça.
    if (l.pares && (l.corpo ?? 10) >= l.pares) css.push("font-kerning:normal");
    if (l.juntas) css.push("font-variant-ligatures:common-ligatures");
    const espaco = (l.espaco ?? 0) + (l.escala && l.escala !== 1 ? (l.corpo ?? 10) * 0.46 * (l.escala - 1) : 0);
    if (espaco) css.push(`letter-spacing:${px(espaco)}`);
    css.push(`word-spacing:calc(var(--e) * ${(this.letras.espaco(fonte) * -APERTA).toFixed(4)}em)`);
    if (l.borda) css.push(`border:${px(l.borda.largura)} ${l.borda.estilo} ${l.borda.cor}`);
    return this.classe(css.join(";"));
  }

  /** Uma quebra no fim não abre outra linha, mas dá à dela a altura da letra. */
  /** O "br" vai dentro: sozinho, a letra dele não conta na altura da linha. */
  fimDeLinha(l: Letra, linha: NonNullable<Paragrafo["linha"]>): HTMLElement {
    const e = this.novo("span");
    e.className = `volta ${this.classeDaLetra(l, linha)}`;
    e.append(this.novo("br"));
    return e;
  }

  pedaco(texto: string, l: Letra, linha: NonNullable<Paragrafo["linha"]>, escuro?: boolean): HTMLElement {
    const e = this.novo("span");
    e.className = this.classeDaLetra(l, linha, escuro);
    const alvo = l.altura ? e.appendChild(this.novo("span")) : e;
    if (l.altura) alvo.className = l.altura === "super" ? "alto" : "baixo";
    if (l.versalete && !l.caixaAlta) {
      for (const [t] of texto.matchAll(/\p{Ll}+|\P{Ll}+/gu)) {
        if (!/\p{Ll}/u.test(t)) {
          alvo.append(t);
          continue;
        }
        const m = this.novo("span");
        m.className = "versalete";
        m.textContent = t;
        alvo.append(m);
      }
    } else alvo.textContent = texto;
    return e;
  }

}

/** Escreve, na ordem, o que há dentro de um parágrafo. */
class Escritor {
  onde: HTMLElement;
  maiorDeTodas: Letra | null = null;
  quebrar: (qual: "pagina" | "coluna") => void = () => undefined;
  #m: Montador;
  #lugar: Onde;
  #p: Paragrafo;
  #linha: NonNullable<Paragrafo["linha"]>;
  #escuro: boolean | undefined;
  #anterior: { e: HTMLElement; classe: string } | null = null;

  constructor(m: Montador, onde: HTMLElement, lugar: Onde, p: Paragrafo, linha: NonNullable<Paragrafo["linha"]>, escuro: boolean | undefined) {
    this.#m = m;
    this.onde = onde;
    this.#lugar = lugar;
    this.#p = p;
    this.#linha = linha;
    this.#escuro = escuro;
  }

  escrever(pai: Element, campos: Campo[]) {
    for (const e of filhos(pai)) {
      switch (nome(e)) {
        case "w:r":
          this.#corrida(e, campos);
          break;
        case "w:hyperlink": {
          const id = atrDe(e, "r:id");
          const ancora = atr(e, "anchor");
          const fora = id ? this.#m.pacote.relacoes(this.#lugar.parte).get(id) : null;
          this.#dentroDe(this.#link(fora?.deFora ? fora.alvo : null, ancora), () => this.escrever(e, campos));
          break;
        }
        case "w:fldSimple": {
          const campo: Campo = { texto: atr(e, "instr") ?? "", escrita: [{ texto: atr(e, "instr") ?? "", letra: null }], resultado: false, volta: this.onde, letra: null, ffData: null, aberto: true };
          campos.push(campo);
          this.#comecarResultado(campo);
          this.escrever(e, campos);
          this.#fecharCampo(campos);
          break;
        }
        case "w:sdt":
          this.escrever(filho(e, "w:sdtContent") ?? e, campos);
          break;
        case "w:ins":
        case "w:moveTo":
        case "w:smartTag":
        case "w:customXml":
        case "w:dir":
        case "w:bdo":
          this.escrever(e, campos);
          break;
        case "mc:AlternateContent":
          this.escrever(this.#m.escolher(e) ?? e, campos);
          break;
        case "m:oMathPara": {
          this.#formulasSoltas(e, valor(filho(filho(e, "m:oMathParaPr"), "m:jc")), campos);
          break;
        }
        case "m:oMath":
          this.#formula(e, false, null);
          break;
        case "w:bookmarkStart": {
          const n = atr(e, "name");
          if (n && !this.onde.closest("a")) {
            const a = this.#m.novo("span");
            a.id = `m-${n}`;
            this.onde.append(a);
          } else if (n) this.onde.closest("a")!.before(Object.assign(this.#m.novo("span"), { id: `m-${n}` }));
          break;
        }
      }
    }
  }

  #dentroDe(e: HTMLElement | null, faz: () => void) {
    if (!e) return faz();
    const antes = this.onde;
    antes.append(e);
    this.onde = e;
    this.#anterior = null;
    faz();
    // Uma quebra de página no meio do link já mudou o lugar.
    if (this.onde === e) this.onde = antes;
    this.#anterior = null;
  }
  /** Só endereço de abrir no navegador ou de mandar e-mail, e lugares daqui de dentro. */
  #link(fora: string | null, ancora: string | null): HTMLElement | null {
    if (this.onde.closest("a")) return null;
    const alvo = fora ? (/^(https?:|mailto:)/i.test(fora) ? fora + (ancora ? `#${ancora}` : "") : null) : ancora ? `#m-${ancora}` : null;
    if (!alvo) return null;
    const a = this.#m.novo("a");
    a.setAttribute("href", alvo);
    return a;
  }

  /** As de um parágrafo só de fórmulas, também as que alguém pôs depois, com as revisões ligadas. */
  #formulasSoltas(pai: Element, alinhar: string | null, campos: Campo[]) {
    for (const e of filhos(pai)) {
      const n = nome(e);
      if (n === "m:oMath") this.#formula(e, true, alinhar);
      else if (n === "w:r") this.#corrida(e, campos);
      else if (!/^(m:oMathParaPr|w:del|w:moveFrom|w:sdtPr|w:rPr)$/.test(n)) this.#formulasSoltas(e, alinhar, campos);
    }
  }
  /** Sozinha na linha, a fórmula ocupa ao menos a altura que o texto teria. */
  #pilar(f: Formulas, l: Letra): Element {
    const fonte = l.fonte || "Times New Roman";
    const [altura, desce] = [this.#m.letras.altura(fonte), this.#m.letras.desce(fonte)];
    const mais = this.#linha.regra === "auto" ? Math.max(0, this.#linha.valor - 1) * altura : 0;
    return f.e("mspace", [], this.#linha.regra === "exact" ? {} : { height: px((altura - desce) * (l.corpo ?? 10)), depth: px((desce + mais) * (l.corpo ?? 10)) });
  }
  #formula(e: Element, solta: boolean, alinhar: string | null) {
    const f = this.#m.formulas();
    const feita = f.formula(e, solta) as HTMLElement;
    const l = this.#m.estilos.letra(null, this.#p.estilo, this.#lugar.letra);
    const corpo = numero(valor(filho(e.getElementsByTagNameNS("*", "r")[0] ? filho([...e.getElementsByTagNameNS("*", "r")].find((r) => nome(r) === "m:r") ?? null, "w:rPr") : null, "w:sz")));
    feita.style.fontSize = px(corpo ? corpo / 2 : (l.corpo ?? 10));
    if (l.cor && l.cor !== "auto") feita.style.color = l.cor;
    if (f.falhou) feita.dataset.falta = "formula";
    if (solta) {
      feita.style.textAlign = { left: "left", right: "right" }[alinhar ?? ""] ?? "center";
      feita.prepend(this.#pilar(f, l));
    }
    this.onde.append(feita);
    this.#anterior = null;
  }

  // OS CAMPOS

  #escondido = (campos: Campo[]) => campos.some((c) => !c.resultado);
  #quantoHa = () => this.onde.textContent!.length + this.onde.getElementsByTagName("*").length;
  #comecarResultado(c: Campo) {
    c.resultado = true;
    if (NA_HORA.test(c.texto)) c.havia = this.#quantoHa();
    c.volta = this.onde;
    const [qual = "", ...resto] = c.texto.trim().match(/"[^"]*"|\S+/g) ?? [];
    const tipo = qual.toUpperCase();
    if (tipo === "HYPERLINK") {
      const semChave = resto.filter((r, i) => !r.startsWith("\\") && !/^\\[otm]$/.test(resto[i - 1] ?? "") && resto[i - 1] !== "\\l");
      const ancora = resto[resto.indexOf("\\l") + 1];
      const a = this.#link(semChave[0]?.replaceAll('"', "") || null, resto.includes("\\l") && ancora ? ancora.replaceAll('"', "") : null);
      if (a) {
        this.onde.append(a);
        this.onde = a;
      }
    } else if (DA_PAGINA.test(tipo)) {
      const e = this.#m.novo("span");
      e.dataset.campo = tipo;
      const formato = /\\\*\s*(\w+)/.exec(c.texto)?.[1];
      if (formato && !/^mergeformat$/i.test(formato)) e.dataset.formato = { roman: "lowerRoman", ROMAN: "upperRoman", Roman: "upperRoman", alphabetic: "lowerLetter", ALPHABETIC: "upperLetter", Arabic: "decimal", arabic: "decimal" }[formato] ?? "";
      if (resto[0] && !resto[0].startsWith("\\")) e.dataset.alvo = resto[0].replaceAll('"', "");
      if (tipo === "STYLEREF" && /\\l/.test(c.texto)) e.dataset.ultimo = "";
      this.onde.append(e);
      this.onde = e;
    }
    this.#anterior = null;
  }
  #fecharCampo(campos: Campo[]) {
    const c = campos.pop();
    if (!c) return;
    const tipo = c.texto.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
    const antes = this.onde;
    const vazio = NA_HORA.test(c.texto) && !this.#escondido(campos) && (!c.resultado || c.havia === this.#quantoHa());
    if (!c.resultado) {
      c.resultado = true;
      if (DA_PAGINA.test(tipo)) this.#comecarResultado(c);
    }
    if (antes !== this.onde || this.onde.dataset.campo !== undefined) {
      if (this.onde.dataset.campo !== undefined && !this.onde.textContent) this.#texto("0", this.#letra(c.letra));
    }
    if (c.ffData) this.#campoDeFormulario(c, tipo);
    else if (vazio && !this.#letra(c.letra).oculto) this.#semResultado(c, tipo);
    // Volta a escrever onde estava, a menos que uma quebra de página tenha mudado de parágrafo.
    if (c.volta.isConnected || c.volta.contains(this.onde)) this.onde = c.volta;
    this.#anterior = null;
  }
  #semResultado(c: Campo, tipo: string) {
    if (tipo === "SYMBOL") this.#simbolo(c);
    else if (tipo === "MACROBUTTON" || tipo === "GOTOBUTTON") this.#texto(c.texto.trim().split(/\s+/).slice(2).join(" "), this.#letra(c.letra));
    else if (tipo === "EQ") this.#formulaDeCampo(c);
    else {
      const numero = this.#m.novo("span");
      numero.dataset.falta = "numero";
      this.onde.append(numero);
    }
  }
  #formulaDeCampo(c: Campo) {
    const f = this.#m.formulas();
    f.falhou = !!c.temOutro;
    const pular = /^\s*EQ\s*/i.exec(c.texto)![0].length;
    let falta = pular;
    const escrita = c.escrita.map(({ texto, letra }) => {
      const de = Math.min(falta, texto.length);
      falta -= de;
      return { texto: texto.slice(de), letra };
    });
    while (escrita.length && !(escrita.at(-1)!.texto = escrita.at(-1)!.texto.trimEnd())) escrita.pop();
    const simples = { regra: "auto", valor: 1 } as const;
    const nos = campoEq(escrita, { formulas: f, separa: this.#m.separa, escrever: (t, letra) => this.#m.pedaco(t, this.#letra(letra ?? c.letra), simples, this.#escuro) });
    const feita = f.e("math", nos, { displaystyle: "true" }) as HTMLElement;
    const l = this.#letra(c.letra);
    feita.style.fontSize = px(l.corpo ?? 10);
    if (l.cor && l.cor !== "auto") feita.style.color = l.cor;
    if (f.falhou) feita.dataset.falta = "formula";
    this.onde.append(feita);
  }
  #simbolo(c: Campo) {
    const [, codigo, , fonte] = /SYMBOL\s+(\S+)(.*?\\f\s*"?([^"\\]+)"?)?/i.exec(c.texto) ?? [];
    const n = codigo ? Number(codigo) : NaN;
    if (n > 0) this.#texto(sinal(n, fonte?.trim()) ?? String.fromCodePoint(n), this.#letra(c.letra));
  }
  /** As casinhas e as listas de escolher dos formulários antigos não têm texto: dizem só o que foi escolhido. */
  #campoDeFormulario(c: Campo, tipo: string) {
    const casinha = filho(c.ffData, "w:checkBox");
    const lista = filho(c.ffData, "w:ddList");
    if (tipo === "FORMCHECKBOX" && casinha) {
      const marcada = ligado(filho(casinha, "w:checked")) ?? ligado(filho(casinha, "w:default")) ?? false;
      this.#texto(marcada ? "☒" : "☐", this.#letra(c.letra));
    } else if (tipo === "FORMDROPDOWN" && lista) {
      const qual = numero(valor(filho(lista, "w:result"))) ?? numero(valor(filho(lista, "w:default"))) ?? 0;
      this.#texto(valor(filhos(lista, "w:listEntry")[qual]) ?? "", this.#letra(c.letra));
    }
  }

  // UMA CORRIDA DE TEXTO

  #letra(rPr: Element | null): Letra {
    return this.#m.estilos.letra(rPr, this.#p.estilo, this.#lugar.letra);
  }

  #corrida(r: Element, campos: Campo[]) {
    const rPr = filho(r, "w:rPr");
    const l = this.#letra(rPr);
    for (const e of filhos(r)) this.#peca(e, l, rPr, campos);
  }

  #peca(e: Element, l: Letra, rPr: Element | null, campos: Campo[]) {
    const n = nome(e);
    if (n === "w:fldChar") {
      const tipo = atr(e, "fldCharType");
      const dono = campos.at(-1);
      if (tipo === "begin" && dono && !dono.resultado) dono.temOutro = true;
      if (tipo === "begin") campos.push({ texto: "", escrita: [], resultado: false, volta: this.onde, letra: rPr, ffData: filho(e, "w:ffData"), aberto: true });
      else if (tipo === "separate") {
        const c = campos.at(-1);
        if (c && !campos.slice(0, -1).some((x) => !x.resultado)) this.#comecarResultado(c);
        else if (c) c.resultado = true;
        if (c) c.letra ??= rPr;
      } else if (tipo === "end") this.#fecharCampo(campos);
      return;
    }
    if (n === "w:instrText") {
      const c = campos.at(-1);
      if (c && !c.resultado) {
        c.texto += e.textContent ?? "";
        c.escrita.push({ texto: e.textContent ?? "", letra: rPr });
      }
      return;
    }
    if (n === "w:rPr" || this.#escondido(campos)) return;
    if (l.oculto) return;
    switch (n) {
      case "w:t": {
        let t = (e.textContent ?? "").replace(/[\r\n]+/g, " ");
        if (e.getAttribute("xml:space") !== "preserve") t = t.trim();
        for (const [i, parte] of t.split("\t").entries()) {
          if (i) this.tabulacao(l);
          if (parte) this.#texto(parte, l);
        }
        break;
      }
      case "w:tab":
        this.tabulacao(l);
        break;
      case "w:ptab":
        this.tabulacao(l, `${atr(e, "alignment")}|${atr(e, "relativeTo")}|${atr(e, "leader")}`);
        break;
      case "w:br": {
        const tipo = atr(e, "type");
        if (tipo === "page") this.#novaPagina("pagina");
        else if (tipo === "column") this.#novaPagina("coluna");
        else this.#novaLinha(l, atr(e, "clear"));
        break;
      }
      case "w:cr":
        this.#novaLinha(l, null);
        break;
      case "w:noBreakHyphen":
        this.#texto("\u2011", l);
        break;
      case "w:softHyphen":
        this.#texto("\u00ad", l);
        break;
      case "w:sym": {
        const fonte = atr(e, "font") ?? undefined;
        const codigo = parseInt(atr(e, "char") ?? "", 16);
        if (!Number.isFinite(codigo)) break;
        const s = sinal(codigo, fonte);
        this.#texto(s ?? "□", { ...l, ...(s === null && fonte ? { fonte } : {}) });
        if (s === null) this.onde.lastElementChild!.setAttribute("data-falta", "desenho");
        break;
      }
      case "w:pgNum":
        this.#dentroDe(Object.assign(this.#m.novo("span"), {}), () => {
          this.onde.dataset.campo = "PAGE";
          this.#texto("0", l);
        });
        break;
      case "w:footnoteReference":
      case "w:endnoteReference": {
        const nota = this.#m.chamada(e, n === "w:footnoteReference" ? "f" : "e");
        const s = this.#m.pedaco(nota.numero, l, this.#linha, this.#escuro);
        s.dataset.nota = String(this.#m.notas.length - 1);
        this.onde.append(s);
        this.#anterior = null;
        break;
      }
      case "w:separator":
      case "w:continuationSeparator": {
        const risco = this.#m.novo("span");
        risco.className = n === "w:separator" ? "risco curto" : "risco";
        this.onde.append(risco);
        this.#anterior = null;
        break;
      }
      case "w:footnoteRef":
      case "w:endnoteRef":
        if (this.#lugar.nota) this.#texto(this.#lugar.nota, l);
        break;
      case "w:drawing":
        this.#figura(this.#m.figuras.drawing(e, this.#lugar), l);
        break;
      case "w:pict":
      case "w:object":
        for (const f of this.#m.figuras.pict(e, this.#lugar)) this.#figura(f, l);
        break;
      case "w14:contentPart":
      case "w:contentPart":
        this.#figura(this.#m.figuras.desconhecido(), l);
        break;
      case "mc:AlternateContent": {
        const boa = this.#m.escolher(e);
        for (const f of filhos(boa)) this.#peca(f, l, rPr, campos);
        break;
      }
      case "w:ruby":
        for (const f of filhos(filho(e, "w:rubyBase"), "w:r")) this.#corrida(f, campos);
        break;
      case "w:lastRenderedPageBreak":
        if (this.#lugar.lugar === "corpo") {
          const d = this.#m.novo("span");
          d.className = "dica";
          this.onde.append(d);
          this.#anterior = null;
        }
        break;
    }
  }

  #novaPagina(qual: "pagina" | "coluna") {
    this.#anterior = null;
    this.quebrar(qual);
  }

  #texto(t: string, l: Letra) {
    // As letras de sinais: cada código é um desenho, e vira o sinal de verdade.
    if (deSinais(l.fonte)) t = [...t].map((c) => (/\s/.test(c) ? c : (sinal(c.codePointAt(0)!, l.fonte) ?? c))).join("");
    if ((l.corpo ?? 10) > (this.maiorDeTodas?.corpo ?? 0)) this.maiorDeTodas = l;
    const e = this.#m.pedaco(t, l, this.#linha, this.#escuro);
    const chave = `${e.className}|${l.altura ?? ""}|${l.versalete ?? ""}`;
    // O Word parte uma palavra em várias corridas: juntas, ela não se quebra no meio.
    if (this.#anterior?.classe === chave && this.#anterior.e.parentNode === this.onde && this.#anterior.e === this.onde.lastElementChild && !l.versalete) {
      const alvo = this.#anterior.e.firstElementChild ?? this.#anterior.e;
      alvo.append(t);
      alvo.normalize();
      return;
    }
    this.onde.append(e);
    this.#anterior = { e, classe: chave };
  }

  tabulacao(l: Letra, propria?: string) {
    const e = this.#m.novo("span");
    e.className = `t ${this.#m.classeDaLetra({ ...l, altura: null }, this.#linha, this.#escuro)}`;
    if (propria) e.dataset.propria = propria;
    if (l.sublinha) e.dataset.risco = "";
    this.onde.append(e);
    this.#anterior = null;
  }

  #novaLinha(l: Letra, limpa: string | null) {
    const br = this.#m.fimDeLinha(l, this.#linha);
    if (limpa === "all" || limpa === "left" || limpa === "right") (br.firstElementChild as HTMLElement).style.clear = limpa === "all" ? "both" : limpa;
    this.onde.append(br);
    this.#anterior = null;
  }

  #figura(f: { e: HTMLElement; solto?: Solto } | null, l: Letra) {
    if (!f) return;
    this.#anterior = null;
    if (f.solto) {
      this.onde.append(this.#m.solto(f.solto));
      return;
    }
    f.e.style.display = "inline-block";
    f.e.style.verticalAlign = l.sobe ? px(l.sobe) : "baseline";
    f.e.classList.add("naLinha");
    this.onde.append(f.e);
  }
}
