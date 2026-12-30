// AS TABELAS: as larguras, as bordas que valem em cada casa, e as linhas, entregues aos poucos.
import { escura } from "./cores.ts";
import type { Borda, Letra, Paragrafo } from "./estilos.ts";
import { somarParagrafo } from "./estilos.ts";
import type { Montador } from "./montar.ts";
import { atr, filho, filhos, ligado, nome, numero, pontos, valor } from "./pacote.ts";
import { px, type Item, type Onde, type TabelaPronta } from "./tipos.ts";

type LadoDaCasa = "top" | "right" | "bottom" | "left" | "insideH" | "insideV";
type Bordas = Partial<Record<LadoDaCasa, Borda | null>>;
const LADOS: Record<string, LadoDaCasa> = { top: "top", bottom: "bottom", left: "left", start: "left", right: "right", end: "right", insideH: "insideH", insideV: "insideV" };

interface Casa {
  e: Element;
  tcPr: Element | null;
  coluna: number;
  quantas: number;
  desce: "comeca" | "continua" | null;
}
interface Linha {
  e: Element;
  trPr: Element | null;
  casas: Casa[];
  antes: number;
}

/** O que um pedaço do estilo da tabela muda. */
interface Parte {
  bordas: Bordas;
  fundo?: string | null;
  letra: Letra;
  paragrafo: Paragrafo;
  tcPr: Element | null;
}

export class Tabelas {
  #m: Montador;
  constructor(m: Montador) {
    this.#m = m;
  }

  #filhosDe(pai: Element, qual: string): Element[] {
    return filhos(pai).flatMap((e) => (nome(e) === qual ? [e] : nome(e) === "w:sdt" ? this.#filhosDe(filho(e, "w:sdtContent") ?? e, qual) : /^w:(ins|moveTo|customXml)$/.test(nome(e)) ? this.#filhosDe(e, qual) : []));
  }

  *tabela(e: Element, onde: Onde): Generator<Item> {
    const m = this.#m;
    const tblPr = filho(e, "w:tblPr");
    const linhas = this.#linhas(e);
    if (!linhas.length) return;
    const quantasColunas = Math.max(...linhas.map((l) => (l.casas.at(-1)?.coluna ?? 0) + (l.casas.at(-1)?.quantas ?? 1)));
    const linhagem = m.estilos.linhagem(valor(filho(tblPr, "w:tblStyle")) ?? m.estilos.padrao.tabela);
    const propriedades = [...linhagem.map((s) => filho(s.e, "w:tblPr")), tblPr];
    const ultima = (qual: string) => propriedades.map((p) => filho(p, qual)).findLast(Boolean) ?? null;

    const margem = (tc: Element | null, lado: string, outro: string): number | null => {
      const x = filho(tc, `w:${lado}`) ?? filho(tc, `w:${outro}`);
      return x ? (atr(x, "type") === "nil" ? 0 : pontos(atr(x, "w"))) : null;
    };
    const daTabela = (lado: string, outro: string, padrao: number) => propriedades.map((p) => margem(filho(p, "w:tblCellMar"), lado, outro)).findLast((x) => x !== null) ?? padrao;
    const recheio = { cima: daTabela("top", "top", 0), direita: daTabela("right", "end", 5.4), baixo: daTabela("bottom", "bottom", 0), esquerda: daTabela("left", "start", 5.4) };

    const larguras = this.#larguras(e, linhas, quantasColunas, onde, ultima("w:tblW"), valor(filho(tblPr, "w:tblLayout")) ?? atr(ultima("w:tblLayout"), "type"), recheio);
    const total = larguras.reduce((a, b) => a + b, 0);
    // O arquivo guarda metade: o que fica de cada lado de uma casa.
    const vao = 2 * (pontos(atr(ultima("w:tblCellSpacing"), "w")) ?? 0);

    // A tabela inteira: o lugar e as colunas.
    const casca = m.novo("table");
    const alinhar = valor(ultima("w:jc"));
    const recuo = pontos(atr(ultima("w:tblInd"), "w")) ?? 0;
    // Do Word 2013 em diante, quem se alinha à margem é a borda; antes, era o texto da primeira casa.
    const esquerda = alinhar === "center" ? (onde.largura - total) / 2 : alinhar === "right" || alinhar === "end" ? onde.largura - total : recuo - (m.folhaDeRosto.compat >= 15 ? 0 : recheio.esquerda);
    casca.className = m.classe(`table-layout:fixed;width:${px(total)};margin-left:${px(esquerda)};border-collapse:${vao ? "separate" : "collapse"};border-spacing:${px(vao)}${ligado(ultima("w:bidiVisual")) ? ";direction:rtl" : ""}`);
    const grupo = m.novo("colgroup");
    for (const l of larguras) grupo.append(Object.assign(m.novo("col"), { style: `width:${px(l)}` }));
    casca.append(grupo, m.novo("tbody"));
    const pronta: TabelaPronta = { casca, cabeca: [] };
    m.infos.set(casca, { colunas: larguras, tabela: pronta });

    const bordasDaTabela: Bordas = Object.assign({}, ...propriedades.map((p) => m.estilos.bordas(filho(p, "w:tblBorders"), LADOS)));
    const olhar = filho(tblPr, "w:tblLook");
    const bits = parseInt(valor(olhar) ?? "0000", 16);
    const quer = (qual: string, bit: number) => (atr(olhar, qual) !== null ? /^(1|true|on)$/i.test(atr(olhar, qual)!) : (bits & bit) !== 0);
    const olha = { primeiraLinha: quer("firstRow", 0x20), ultimaLinha: quer("lastRow", 0x40), primeiraColuna: quer("firstColumn", 0x80), ultimaColuna: quer("lastColumn", 0x100), semFaixas: quer("noHBand", 0x200), semColunas: quer("noVBand", 0x400) };
    const doEstilo = linhagem.map((s) => ({ geral: this.#parte(s.e), partes: new Map(filhos(s.e, "w:tblStylePr").map((p) => [atr(p, "type") ?? "", this.#parte(p)])) }));
    const faixa = { linhas: numero(valor(ultima("w:tblStyleRowBandSize"))) ?? 1, colunas: numero(valor(ultima("w:tblStyleColBandSize"))) ?? 1 };

    let grupoDeLinhas: HTMLTableRowElement[] = [];
    let presas = 0;
    let cabecalho = true;
    for (const [i, linha] of linhas.entries()) {
      if (ligado(filho(linha.trPr, "w:del"))) continue;
      const tr = m.novo("tr");
      const altura = filho(linha.trPr, "w:trHeight");
      const alta = pontos(valor(altura)) ?? 0;
      const exata = atr(altura, "hRule") === "exact";
      if (alta && atr(altura, "hRule") !== "auto") tr.style.height = px(alta);
      const vazia = (q: number) => {
        if (q > 0) tr.append(Object.assign(m.novo("td"), { colSpan: q, className: "fora" }));
      };
      vazia(linha.antes);
      for (const c of linha.casas) {
        if (c.desce === "continua") continue;
        let linhasDela = 1;
        if (c.desce === "comeca") for (let j = i + 1; j < linhas.length && linhas[j]!.casas.some((o) => o.coluna === c.coluna && o.desce === "continua"); j++) linhasDela++;
        const fim = { linha: i + linhasDela - 1, coluna: c.coluna + c.quantas - 1 };
        const quais = this.#quais(i, c.coluna, fim.coluna, linhas.length, quantasColunas, olha, faixa);
        const partes = doEstilo.flatMap((s) => [s.geral, ...quais.flatMap((q) => s.partes.get(q) ?? [])]);

        const td = m.novo("td");
        if (c.quantas > 1) td.colSpan = c.quantas;
        if (linhasDela > 1) td.rowSpan = linhasDela;
        td.dataset.g = String(c.coluna);
        // Uma borda de dentro é a de cima de quem não é o primeiro.
        const aplicar = (b: Bordas, soma: Record<string, Borda | null | undefined>, bordaDeFora = true) => {
          const por = (lado: string, fora: LadoDaCasa, dentro: LadoDaCasa, naBeira: boolean) => {
            const qual = naBeira ? fora : dentro;
            if (naBeira ? bordaDeFora && b[fora] !== undefined : b[qual] !== undefined) soma[lado] = b[qual];
          };
          por("top", "top", "insideH", i === 0);
          por("bottom", "bottom", "insideH", fim.linha === linhas.length - 1);
          por("left", "left", "insideV", c.coluna === 0);
          por("right", "right", "insideV", fim.coluna === quantasColunas - 1);
        };
        const soma: Record<string, Borda | null | undefined> = {};
        aplicar(bordasDaTabela, soma);
        for (const s of doEstilo) for (const q of quais) {
          const b = s.partes.get(q)?.bordas;
          if (b) for (const lado of ["top", "right", "bottom", "left"] as const) if (b[lado] !== undefined && this.#naBeira(q, lado, i, fim.linha, c.coluna, fim.coluna, linhas.length, quantasColunas, olha)) soma[lado] = b[lado];
          if (b?.insideH !== undefined && !/Row$/.test(q)) for (const lado of ["top", "bottom"] as const) soma[lado] = b.insideH;
          if (b?.insideV !== undefined && !/Col$/.test(q)) {
            if (c.coluna > 0) soma.left = b.insideV;
            if (fim.coluna < quantasColunas - 1) soma.right = b.insideV;
          }
        }
        aplicar(m.estilos.bordas(filho(filho(linha.e, "w:tblPrEx"), "w:tblBorders"), LADOS), soma);
        const proprias = m.estilos.bordas(filho(c.tcPr, "w:tcBorders"), LADOS);
        for (const lado of ["top", "right", "bottom", "left"] as const) if (proprias[lado] !== undefined) soma[lado] = proprias[lado];

        const fundo = m.estilos.tema.fundo(filho(c.tcPr, "w:shd")) ?? partes.map((p) => p.fundo).findLast((f) => f !== undefined) ?? null;
        const tcMar = filho(c.tcPr, "w:tcMar");
        const r = { cima: margem(tcMar, "top", "top") ?? recheio.cima, direita: margem(tcMar, "right", "end") ?? recheio.direita, baixo: margem(tcMar, "bottom", "bottom") ?? recheio.baixo, esquerda: margem(tcMar, "left", "start") ?? recheio.esquerda };
        const css = [`padding:${px(r.cima)} ${px(r.direita)} ${px(r.baixo)} ${px(r.esquerda)}`];
        for (const lado of ["top", "right", "bottom", "left"] as const) {
          const b = soma[lado];
          if (b) css.push(`border-${lado}:${px(b.largura)} ${b.estilo} ${b.cor}`);
        }
        if (fundo) css.push(`background:${fundo}`);
        const naAltura = valor(filho(c.tcPr, "w:vAlign")) ?? partes.map((p) => valor(filho(p.tcPr, "w:vAlign"))).findLast(Boolean);
        if (naAltura === "center" || naAltura === "bottom") css.push(`vertical-align:${naAltura === "center" ? "middle" : "bottom"}`);
        if (ligado(filho(c.tcPr, "w:noWrap")) && !onde.naTabela) css.push("white-space:pre");
        td.className = m.classe(css.join(";"));

        const largura = larguras.slice(c.coluna, c.coluna + c.quantas).reduce((x, y) => x + y, 0) - r.esquerda - r.direita;
        const dentro = m.novo("div");
        dentro.className = "bloco";
        const virado = valor(filho(c.tcPr, "w:textDirection"));
        if (virado === "btLr" || virado === "tbRl" || virado === "tbRlV") {
          dentro.style.writingMode = virado === "btLr" ? "sideways-lr" : "vertical-rl";
          if (alta) dentro.style.height = px(alta - r.cima - r.baixo);
        }
        if (exata) {
          dentro.style.maxHeight = px(Math.max(0, alta - r.cima - r.baixo));
          dentro.style.overflow = "hidden";
        }
        m.encher(dentro, c.e, { ...onde, largura: Math.max(3, virado && /^(btLr|tbRl)/.test(virado) && alta ? alta : largura), naTabela: true, letra: Object.assign({}, ...partes.map((p) => p.letra)), paragrafo: partes.reduce<Paragrafo>((x, p) => somarParagrafo(x, p.paragrafo), {}), escuro: fundo ? escura(fundo) : onde.escuro });
        // Depois de uma tabela no fim da casa o arquivo põe sempre um parágrafo; vazio, o Word não o mostra.
        const fimDaCasa = dentro.lastElementChild;
        if (fimDaCasa?.previousElementSibling?.tagName === "TABLE" && !fimDaCasa.textContent && fimDaCasa.childElementCount === 1 && fimDaCasa.firstElementChild!.classList.contains("so")) fimDaCasa.remove();
        td.append(dentro);
        tr.append(td);
        presas = Math.max(presas, linhasDela);
      }
      const contadas = linha.casas.at(-1);
      vazia(quantasColunas - (contadas ? contadas.coluna + contadas.quantas : linha.antes));
      const primeiro = tr.querySelector("p,h1,h2,h3,h4,h5,h6");
      m.infos.set(tr, { inteira: ligado(filho(linha.trPr, "w:cantSplit")) || exata, comOProximo: !!primeiro && !!m.infos.get(primeiro)?.comOProximo });
      if (cabecalho && ligado(filho(linha.trPr, "w:tblHeader"))) {
        tr.dataset.cabeca = "";
        pronta.cabeca.push(tr);
      } else cabecalho = false;
      grupoDeLinhas.push(tr);
      presas--;
      // Só se entrega onde nenhuma casa atravessa.
      if (presas <= 0 && grupoDeLinhas.length >= 12) {
        yield { tipo: "linhas", tabela: pronta, linhas: grupoDeLinhas };
        grupoDeLinhas = [];
      }
    }
    if (grupoDeLinhas.length) yield { tipo: "linhas", tabela: pronta, linhas: grupoDeLinhas };
  }

  #linhas(e: Element): Linha[] {
    return this.#filhosDe(e, "w:tr").map((tr) => {
      const trPr = filho(tr, "w:trPr");
      const antes = numero(valor(filho(trPr, "w:gridBefore"))) ?? 0;
      let coluna = antes;
      const casas = this.#filhosDe(tr, "w:tc").map((tc): Casa => {
        const tcPr = filho(tc, "w:tcPr");
        const quantas = Math.max(1, numero(valor(filho(tcPr, "w:gridSpan"))) ?? 1);
        const v = filho(tcPr, "w:vMerge");
        const casa: Casa = { e: tc, tcPr, coluna, quantas, desce: v ? (valor(v) === "restart" ? "comeca" : "continua") : null };
        coluna += quantas;
        return casa;
      });
      return { e: tr, trPr, casas, antes };
    }).filter((l, i, todas) => {
      // Uma que diz continuar sem haver de quem é começo.
      for (const c of l.casas) if (c.desce === "continua" && !todas.slice(0, i).some((o) => o.casas.some((x) => x.coluna === c.coluna && x.desce))) c.desce = "comeca";
      return l.casas.length > 0;
    });
  }

  #larguras(e: Element, linhas: Linha[], quantas: number, onde: Onde, tblW: Element | null, disposicao: string | null, recheio: { esquerda: number; direita: number }): number[] {
    const medida = (x: Element | null): number | null => {
      const [tipo, w] = [atr(x, "type"), atr(x, "w")];
      if (!w || tipo === "auto" || tipo === "nil") return null;
      if (tipo === "pct" || w.endsWith("%")) return (onde.largura * (w.endsWith("%") ? parseFloat(w) / 100 : (numero(w) ?? 0) / 5000));
      return pontos(w) || null;
    };
    const grade = filhos(filho(e, "w:tblGrid"), "w:gridCol").map((g) => pontos(atr(g, "w")) ?? 0);
    const saida = Array.from({ length: quantas }, (_, i) => grade[i] ?? 0);
    // Quando a casa diz uma largura e a grade outra, o Word fica com a da casa.
    const ditas = saida.map((_, i) => Math.max(0, ...linhas.flatMap((l) => l.casas.filter((c) => c.coluna === i && c.quantas === 1).map((c) => medida(filho(c.tcPr, "w:tcW")) ?? 0))));
    if (ditas.every((d) => d > 0)) for (const [i, d] of ditas.entries()) saida[i] = d;
    const semNada = saida.filter((l) => l <= 0).length;
    const total = medida(tblW);
    const soma = () => saida.reduce((a, b) => a + b, 0);
    if (semNada) {
      const sobra = Math.max(semNada * (recheio.esquerda + recheio.direita + 6), (total ?? onde.largura) - soma());
      for (const [i, l] of saida.entries()) if (l <= 0) saida[i] = sobra / semNada;
    }
    if (total && Math.abs(total - soma()) > 1) {
      const v = total / soma();
      for (let i = 0; i < saida.length; i++) saida[i]! *= v;
    } else if (!total && disposicao !== "fixed" && soma() > onde.largura * 1.02 + recheio.esquerda + recheio.direita) {
      // Sem largura dita, ela se ajusta ao que cabe.
      const v = (onde.largura + recheio.esquerda + recheio.direita) / soma();
      for (let i = 0; i < saida.length; i++) saida[i]! *= v;
    }
    return saida;
  }

  #parte(e: Element): Parte {
    const { estilos } = this.#m;
    const tcPr = filho(e, "w:tcPr");
    return { bordas: { ...estilos.bordas(filho(filho(e, "w:tblPr"), "w:tblBorders"), LADOS), ...estilos.bordas(filho(tcPr, "w:tcBorders"), LADOS) }, fundo: estilos.tema.fundo(filho(tcPr, "w:shd")), letra: estilos.lerLetra(filho(e, "w:rPr")), paragrafo: estilos.lerParagrafo(filho(e, "w:pPr")), tcPr };
  }

  /** Do mais geral ao mais certo: cada um muda o que o de antes disse. */
  #quais(linha: number, coluna: number, ate: number, linhas: number, colunas: number, o: Record<string, boolean>, faixa: { linhas: number; colunas: number }): string[] {
    const saida: string[] = [];
    const [pl, ul, pc, uc] = [o.primeiraLinha && linha === 0, o.ultimaLinha && linha === linhas - 1 && linhas > 1, o.primeiraColuna && coluna === 0, o.ultimaColuna && ate === colunas - 1 && colunas > 1];
    if (!o.semColunas && !pc && !uc) saida.push(Math.floor((coluna - (o.primeiraColuna ? 1 : 0)) / faixa.colunas) % 2 ? "band2Vert" : "band1Vert");
    if (!o.semFaixas && !pl && !ul) saida.push(Math.floor((linha - (o.primeiraLinha ? 1 : 0)) / faixa.linhas) % 2 ? "band2Horz" : "band1Horz");
    if (uc) saida.push("lastCol");
    if (pc) saida.push("firstCol");
    if (ul) saida.push("lastRow");
    if (pl) saida.push("firstRow");
    if (pl && pc) saida.push("nwCell");
    if (pl && uc) saida.push("neCell");
    if (ul && pc) saida.push("swCell");
    if (ul && uc) saida.push("seCell");
    return saida;
  }
  /** A borda de uma faixa cerca a faixa, e não cada casa dela. */
  #naBeira(qual: string, lado: string, l0: number, l1: number, c0: number, c1: number, linhas: number, colunas: number, o: Record<string, boolean>): boolean {
    if (/Cell$/.test(qual)) return true;
    if (/Row$|Horz$/.test(qual)) return lado === "top" || lado === "bottom" || (lado === "left" ? c0 === 0 : c1 === colunas - 1);
    if (/Col$|Vert$/.test(qual)) return lado === "left" || lado === "right" || (lado === "top" ? l0 === (o.primeiraLinha ? 1 : 0) : l1 === linhas - 1);
    return true;
  }
}
