// Escreve o documento entendido num arquivo do Word, com os estilos do próprio Word: é o que faz dele um arquivo bom de
// editar, e não uma cópia da página.
import {
  AlignmentType, Bookmark, BorderStyle, ColumnBreak, CommentRangeEnd, CommentRangeStart, CommentReference, Document, ExternalHyperlink, Footer, FootnoteReferenceRun, Header, HeadingLevel, HeightRule, HighlightColor, HorizontalPositionRelativeFrom, ImageRun, InternalHyperlink, LeaderType, LevelFormat, LevelSuffix, LineRuleType,
  NoteNumberRestart, NumberFormat, Packer, PageNumber, PageOrientation, Paragraph, SectionType, ShadingType, Tab, Table, TableCell, TableLayoutType, TableRow, TabStopType, TextRun, TextWrappingType, UnderlineType, VerticalAlignTable, VerticalPositionRelativeFrom, WidthType,
  type FileChild, type IBorderOptions, type ILevelsOptions, type IParagraphOptions, type IRunStylePropertiesOptions, type ISectionOptions, type ParagraphChild,
} from "docx";
import type { ValeConferir } from "../../contratos/conversor.ts";
import type { Alinhamento, Bloco, Borda, Documento, Estilo, EstiloDoParagrafo, Figura, FormatoDoNumero, LinhaDaMargem, LinhaDaTabela, Margem, NivelDaLista, Paragrafo, PedacoDaMargem, Secao, Tabela } from "../entender/documento.ts";
import { temEstilo } from "../entender/documento.ts";
import { estiloDe, nomeDaAncora } from "../entender/index.ts";
import { letraNoWord } from "./letras.ts";

const tw = (pt: number) => Math.round(pt * 20);
const emu = (pt: number) => Math.round(pt * 12700);
const meios = (pt: number) => Math.max(2, Math.round(pt * 2));

const ALINHAR: Record<Alinhamento, (typeof AlignmentType)[keyof typeof AlignmentType]> = { esquerda: AlignmentType.LEFT, direita: AlignmentType.RIGHT, centro: AlignmentType.CENTER, justificado: AlignmentType.JUSTIFIED };
const TITULOS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6] as const;
const NUMEROS: Record<FormatoDoNumero, (typeof LevelFormat)[keyof typeof LevelFormat]> = { decimal: LevelFormat.DECIMAL, decimal0: LevelFormat.DECIMAL_ZERO, letra: LevelFormat.LOWER_LETTER, LETRA: LevelFormat.UPPER_LETTER, romano: LevelFormat.LOWER_ROMAN, ROMANO: LevelFormat.UPPER_ROMAN };
const PAGINAS: Record<FormatoDoNumero, (typeof NumberFormat)[keyof typeof NumberFormat]> = { decimal: NumberFormat.DECIMAL, decimal0: NumberFormat.DECIMAL_ZERO, letra: NumberFormat.LOWER_LETTER, LETRA: NumberFormat.UPPER_LETTER, romano: NumberFormat.LOWER_ROMAN, ROMANO: NumberFormat.UPPER_ROMAN };

/** O marca-texto do Word só tem estas cores claras. A mais parecida, pelo tom. */
export function grifoDoWord(cor: string): (typeof HighlightColor)[keyof typeof HighlightColor] {
  const n = Number.parseInt(cor, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const [maior, menor] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (maior - menor < 18) return HighlightColor.LIGHT_GRAY;
  const d = maior - menor;
  const tom = (60 * (maior === r ? ((g - b) / d + 6) % 6 : maior === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
  if (tom >= 20 && tom < 70) return HighlightColor.YELLOW;
  if (tom >= 70 && tom < 165) return HighlightColor.GREEN;
  if (tom >= 165 && tom < 250) return HighlightColor.CYAN;
  return HighlightColor.MAGENTA;
}

const claro = (cor: string) => {
  const n = Number.parseInt(cor, 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 225;
};

class Escritor {
  readonly trocadas = new Map<string, number>();
  readonly #ancoras = new Set<string>();
  readonly #comecos = new Map<number, Estilo>();
  readonly #fins = new Map<number, Estilo>();
  readonly #presos = new Set<number>();
  #pagina = 1;

  constructor(readonly d: Documento) {}

  #letra(e: Estilo): string {
    const l = letraNoWord(e.letra);
    if (l.trocada && !this.trocadas.has(e.letra.nome)) this.trocadas.set(e.letra.nome, this.#pagina);
    return l.nome;
  }

  /** Só o que é diferente do estilo do parágrafo: assim, mudar o estilo no Word muda o texto todo. */
  #cara(e: Estilo, base: Estilo | null, sobreCor?: boolean): IRunStylePropertiesOptions {
    const o: { -readonly [K in keyof IRunStylePropertiesOptions]: IRunStylePropertiesOptions[K] } = {};
    const letra = this.#letra(e);
    if (!base || letra !== this.#letra(base)) o.font = letra;
    if (!base || meios(e.tamanho) !== meios(base.tamanho)) o.size = meios(e.tamanho);
    // Letra clara sem o fundo escuro que a acompanhava sumiria no papel branco.
    const cor = claro(e.cor) && !e.fundo && !e.sobreFaixa && !sobreCor ? "auto" : e.cor;
    if (base ? cor !== base.cor && !(cor === "auto" && base.cor === "000000") : cor !== "000000") o.color = cor;
    if (e.letra.negrito !== (base?.letra.negrito ?? false)) o.bold = e.letra.negrito;
    if (e.letra.italico !== (base?.letra.italico ?? false)) o.italics = e.letra.italico;
    if (e.sublinhado) o.underline = { type: UnderlineType.SINGLE };
    if (e.riscado) o.strike = true;
    if (e.posicao === "sobre") o.superScript = true;
    if (e.posicao === "sob") o.subScript = true;
    if (e.fundo) o.shading = { type: ShadingType.CLEAR, fill: e.fundo, color: "auto" };
    if (e.grifo) o.highlight = grifoDoWord(e.grifo);
    return o;
  }

  #filhos(p: Pick<Paragrafo, "trechos" | "fundo">, base: Estilo, comentarios: number[] = []): ParagraphChild[] {
    const saida: ParagraphChild[] = [];
    let quebras = 0;
    const abrir = (ns: number[]) => {
      for (const n of ns) if (!this.#presos.has(n)) {
        this.#presos.add(n);
        saida.push(new CommentRangeStart(n));
      }
    };
    const fechar = (ns: number[], e: Estilo | null) => {
      for (const n of ns) if (!e || this.#fins.get(n) === e) saida.push(new CommentRangeEnd(n), new TextRun({ children: [new CommentReference(n)] }));
    };
    abrir(comentarios);
    for (const t of p.trechos) {
      if (t.tipo === "quebra") quebras++;
      else if (t.tipo === "tab") saida.push(new TextRun({ children: [new Tab()] }));
      else if (t.tipo === "nota") saida.push(new FootnoteReferenceRun(t.nota + 1));
      else {
        const e = t.estilo;
        const ns = e.comentarios ?? [];
        abrir(ns.filter((n) => this.#comecos.get(n) === e));
        const link = e.link;
        const alvo = link && "dentro" in link ? nomeDaAncora(link.dentro.pagina, link.dentro.y) : null;
        if (t.tipo === "formula" && quebras) saida.push(new TextRun({ break: quebras }));
        const o = t.tipo === "formula" ? desenho("Fórmula", t, t.desce) : new TextRun({ ...this.#cara(e, base, !!p.fundo || this.#escuro), text: t.texto, ...(quebras ? { break: quebras } : {}) });
        quebras = 0;
        if (link && "fora" in link) saida.push(new ExternalHyperlink({ link: link.fora, children: [o] }));
        else if (alvo && this.#ancoras.has(alvo)) saida.push(new InternalHyperlink({ anchor: alvo, children: [o] }));
        else saida.push(o);
        fechar(ns, e);
      }
    }
    fechar(comentarios, null);
    return saida;
  }

  #escuro = false;

  #comAncoras(ancoras: string[] | undefined, filhos: ParagraphChild[]): ParagraphChild[] {
    if (!ancoras?.length) return filhos;
    // Um marcador do Word em volta do parágrafo; os outros nomes para o mesmo lugar, vazios, logo antes.
    const [primeira, ...outras] = [...new Set(ancoras)];
    return [...outras.map((id) => new Bookmark({ id, children: [] })), new Bookmark({ id: primeira!, children: filhos })];
  }

  #entrelinha(passo: number | null, e: Estilo): number | undefined {
    if (passo === null) return undefined;
    // A distância medida no PDF, em "linhas" da letra usada no Word.
    const n = Math.min(3, Math.max(0.8, passo / letraNoWord(e.letra).linha));
    return Math.abs(n - 1) < 0.04 ? 240 : Math.round(n * 240);
  }

  paragrafo(p: Paragrafo, naTabela = false): Paragraph {
    this.#pagina = p.pagina;
    const estilo = estiloDe(p, this.d);
    // Numa célula, o espaço entre os parágrafos do texto não vale.
    const espaco: { -readonly [K in keyof NonNullable<IParagraphOptions["spacing"]>]: NonNullable<IParagraphOptions["spacing"]>[K] } = {};
    if (p.antes !== null) espaco.before = tw(p.antes);
    if (p.depois !== undefined) espaco.after = tw(p.depois);
    const passo = p.entrelinha;
    if (naTabela) {
      espaco.before = tw(p.antes ?? 0);
      espaco.after = 0;
      espaco.line = this.#entrelinha(passo ?? null, this.#dominante(p) ?? estilo.estilo) ?? 240;
      espaco.lineRule = LineRuleType.AUTO;
    } else if (passo !== null && estilo.entrelinha !== null && Math.abs(passo - estilo.entrelinha) > estilo.entrelinha * 0.12) {
      espaco.line = this.#entrelinha(passo, this.#dominante(p) ?? estilo.estilo);
      espaco.lineRule = LineRuleType.AUTO;
    } else if (passo === null && (this.#dominante(p)?.tamanho ?? 0) > estilo.estilo.tamanho * 1.4) {
      espaco.line = 240;
      espaco.lineRule = LineRuleType.AUTO;
    }
    const alinhamento = p.alinhamento ?? (naTabela ? "esquerda" : null);
    const q = p.quadro;
    const recuo = p.recuo.esquerda || p.recuo.primeira || q ? { left: tw(p.recuo.esquerda + (q ? q.esquerda + q.lado : 0)), ...(q ? { right: tw(q.direita + q.lado) } : {}), ...(p.recuo.primeira >= 0 ? { firstLine: tw(p.recuo.primeira) } : { hanging: tw(-p.recuo.primeira) }) } : undefined;
    // Uma borda da cor do fundo é o que dá, no Word, o respiro em volta do texto.
    const emVolta = p.moldura ?? (p.fundo && q ? { cor: p.fundo, grossura: 0.25 } : undefined);
    const nivel = p.papel === "titulo" ? TITULOS[p.nivel - 1] : undefined;
    const o: IParagraphOptions = {
      ...(nivel ? { heading: nivel } : p.papel === "lista" ? { style: "ListParagraph" } : p.papel === "legenda" ? { style: "Caption" } : {}),
      ...(p.papel === "lista" && p.lista !== undefined ? { numbering: { reference: `lista${p.lista}`, level: p.nivel } } : {}),
      ...(alinhamento && alinhamento !== estilo.alinhamento || naTabela && alinhamento ? { alignment: ALINHAR[alinhamento!] } : {}),
      ...(Object.keys(espaco).length ? { spacing: espaco } : {}),
      ...(recuo && p.papel !== "lista" ? { indent: recuo } : {}),
      ...(p.novaPagina ? { pageBreakBefore: true } : {}),
      // O nome não se separa da linha em que a pessoa assina.
      ...(p.paradas?.some((t) => t.riscada) ? { keepNext: true } : {}),
      ...(p.fundo ? { shading: { type: ShadingType.CLEAR, fill: p.fundo, color: "auto" } } : {}),
      ...(emVolta ? { border: { top: bordaDe(emVolta, q?.cima ?? 1), bottom: bordaDe(emVolta, q?.baixo ?? 1), left: bordaDe(emVolta, q?.lado ?? 4), right: bordaDe(emVolta, q?.lado ?? 4) } } : p.tracoAbaixo ? { border: { bottom: bordaDe(p.tracoAbaixo, p.tracoAbaixo.vao) } } : {}),
      ...(p.paradas?.length ? { tabStops: p.paradas.map((t) => (t.riscada ? { type: TabStopType.LEFT, position: tw(t.x), leader: LeaderType.UNDERSCORE } : t.pontilhada ? { type: TabStopType.RIGHT, position: tw(t.x), leader: LeaderType.DOT } : { type: TabStopType.LEFT, position: tw(t.x) })) } : {}),
      children: [...colunaNova(p), ...this.#comAncoras(p.ancoras, this.#filhos(p, estilo.estilo))],
    };
    return new Paragraph(o);
  }

  #dominante(p: Paragrafo): Estilo | null {
    let melhor: Estilo | null = null;
    let n = 0;
    for (const t of p.trechos) if (t.tipo === "texto" && t.texto.length > n) [melhor, n] = [t.estilo, t.texto.length];
    return melhor;
  }

  #figura(f: Figura): Paragraph {
    this.#pagina = f.pagina;
    if (f.numero) return this.#formulaNumerada(f, f.numero);
    const imagem = desenho("Figura", f);
    const ns = f.comentarios ?? [];
    return new Paragraph({
      children: [...colunaNova(f), ...this.#comAncoras(f.ancoras, [...ns.map((n) => new CommentRangeStart(n)), imagem, ...ns.flatMap((n) => [new CommentRangeEnd(n), new TextRun({ children: [new CommentReference(n)] })])])],
      alignment: ALINHAR[f.alinhamento],
      // A marca do parágrafo, no tamanho do texto, deixaria um branco debaixo da figura.
      run: { size: 2 },
      ...(f.novaPagina ? { pageBreakBefore: true } : {}),
      ...(f.recuo ? { indent: { left: tw(f.recuo) } } : {}),
      // Sozinha, a figura solta não pode empurrar o texto: a linha dela tem quase altura nenhuma.
      spacing: f.solta ? { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT } : { before: tw(f.antes ?? 0), after: 0, line: 240, lineRule: LineRuleType.AUTO },
    });
  }

  /** A fórmula no lugar dela e o número na beirada, na mesma linha: é assim que se numera uma fórmula no Word. */
  #formulaNumerada(f: Figura, n: NonNullable<Figura["numero"]>): Paragraph {
    const ns = f.comentarios ?? [];
    const imagem = [...ns.map((k) => new CommentRangeStart(k)), desenho("Fórmula", f, n.desce), ...ns.flatMap((k) => [new CommentRangeEnd(k), new TextRun({ children: [new CommentReference(k)] })])];
    const numero = this.#filhos(n, this.d.normal.estilo);
    const tab = () => new TextRun({ children: [new Tab()] });
    const noMeio = f.alinhamento === "centro";
    const lugar = noMeio ? { type: TabStopType.CENTER, position: tw(n.meio) } : { type: TabStopType.LEFT, position: tw(f.recuo) };
    return new Paragraph({
      children: [...colunaNova(f), ...this.#comAncoras(f.ancoras, n.aEsquerda ? [...numero, tab(), ...imagem] : [...(noMeio || f.recuo ? [tab()] : []), ...imagem, tab(), ...numero])],
      alignment: AlignmentType.LEFT,
      tabStops: [...(noMeio || f.recuo ? [lugar] : []), ...(n.aEsquerda ? [] : [{ type: TabStopType.RIGHT, position: tw(n.fim) }])],
      ...(f.novaPagina ? { pageBreakBefore: true } : {}),
      spacing: { before: tw(f.antes ?? 0), after: 0, line: 240, lineRule: LineRuleType.AUTO },
    });
  }

  #tabela(t: Tabela): Table {
    this.#pagina = t.pagina;
    const nada: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "auto" };
    const b = (x: Borda | null) => (x ? bordaDe(x) : nada);
    const lado = tw(t.folga.lado);
    // O Word soma à altura pedida o vão de cima e o de baixo da célula e a borda. Sem descontar, cada linha cresce, e a
    // tabela do pé da folha passa para a outra. O texto nunca é cortado: a altura é só a menor que a linha pode ter.
    const emVolta = (l: LinhaDaTabela) => t.folga.cima + t.folga.baixo + Math.max(0, ...l.celulas.flatMap((c) => [c.bordas.cima, c.bordas.baixo]).map((x) => (x ? oitavos(x) / 8 : 0)));
    return new Table({
      layout: TableLayoutType.FIXED,
      width: { size: tw(t.larguras.reduce((a, c) => a + c, 0)), type: WidthType.DXA },
      columnWidths: t.larguras.map(tw),
      indent: { size: tw(t.recuo), type: WidthType.DXA },
      borders: { top: nada, bottom: nada, left: nada, right: nada, insideHorizontal: nada, insideVertical: nada },
      margins: { marginUnitType: WidthType.DXA, top: tw(t.folga.cima), bottom: tw(t.folga.baixo), left: lado, right: lado },
      rows: t.linhas.map((l) => {
        return new TableRow({
          cantSplit: !t.soLugar && l.altura < 200,
          ...(l.cabecalho ? { tableHeader: true } : {}),
          height: { value: tw(Math.max(1, l.altura - emVolta(l))), rule: HeightRule.ATLEAST },
          children: l.celulas.map(
            (c) =>
              new TableCell({
                columnSpan: c.colunas,
                rowSpan: c.linhas,
                ...(c.fundo ? { shading: { type: ShadingType.CLEAR, fill: c.fundo, color: "auto" } } : {}),
                ...(c.meio ? { verticalAlign: VerticalAlignTable.CENTER } : {}),
                ...(c.folga ? { margins: { marginUnitType: WidthType.DXA, top: tw(t.folga.cima), bottom: tw(t.folga.baixo), left: tw(c.folga.esquerda), right: tw(c.folga.direita) } } : {}),
                borders: { top: b(c.bordas.cima), bottom: b(c.bordas.baixo), left: b(c.bordas.esquerda), right: b(c.bordas.direita) },
                children: t.soLugar ? this.#lado(c.blocos, !!c.fundo) : this.#naCelula(c.blocos, !!c.fundo),
              }),
          ),
        });
      }),
    });
  }

  #naCelula(blocos: Bloco[], comFundo: boolean): (Paragraph | Table)[] {
    const antes = this.#escuro;
    this.#escuro ||= comFundo;
    const saida: (Paragraph | Table)[] = blocos.map((b) => (b.tipo === "paragrafo" ? this.paragrafo(b, true) : b.tipo === "figura" ? this.#figura(b) : this.#tabela(b)));
    this.#escuro = antes;
    if (!saida.length || blocos[blocos.length - 1]!.tipo === "tabela") saida.push(new Paragraph({ spacing: { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO } }));
    return saida;
  }

  /** Um dos lados da página: escreve-se como o texto dela, e não como célula de tabela. */
  #lado(blocos: Bloco[], comFundo: boolean): (Paragraph | Table)[] {
    const antes = this.#escuro;
    this.#escuro ||= comFundo;
    const saida = this.#fila(blocos, Infinity) as (Paragraph | Table)[];
    this.#escuro = antes;
    return saida;
  }

  #blocos(s: Secao): FileChild[] {
    this.#escuro = false;
    return this.#fila(s.blocos, s.largura);
  }

  #fila(blocos: Bloco[], larguraDaFolha: number): FileChild[] {
    const saida: FileChild[] = [];
    blocos.forEach((b, i) => {
      const anterior = blocos[i - 1];
      if (b.tipo === "tabela") {
        // Duas tabelas seguidas virariam uma só; e é um parágrafo que leva a quebra de página e o espaço de cima.
        const espaco = b.antes ?? 0;
        if (b.novaPagina || b.novaColuna || b.ancoras?.length || anterior?.tipo === "tabela" || espaco > 2) {
          saida.push(new Paragraph({ children: [...colunaNova(b), ...this.#comAncoras(b.ancoras, [])], ...(b.novaPagina ? { pageBreakBefore: true } : {}), spacing: { before: tw(Math.max(0, espaco - 1)), after: 0, line: 20, lineRule: LineRuleType.EXACT } }));
        }
        saida.push(this.#tabela(b));
      } else if (b.tipo === "figura") {
        if (b.solta?.atras && b.largura > larguraDaFolha * 0.8 && b.altura > b.largura * 0.5) this.#escuro = true;
        saida.push(this.#figura(b));
      } else {
        if (b.novaPagina) this.#escuro = false;
        saida.push(this.paragrafo(b));
      }
    });
    if (blocos[blocos.length - 1]?.tipo === "tabela") saida.push(new Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT } }));
    return saida;
  }

  #linhaDaMargem(l: LinhaDaMargem, s: Secao): Paragraph {
    const util = s.largura - s.margens.esquerda - s.margens.direita;
    const base = this.d.normal.estilo;
    const runs = (ps: PedacoDaMargem[]): ParagraphChild[] => ps.map((p) => new TextRun({ ...this.#cara(p.tipo === "texto" ? p.estilo : l.estilo, base), ...(p.tipo === "texto" ? { text: p.texto } : { children: [p.tipo === "pagina" ? PageNumber.CURRENT : PageNumber.TOTAL_PAGES] }) }));
    const espaco = { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO };
    const border = l.traco ? { [l.traco.onde === "cima" ? "top" : "bottom"]: bordaDe(l.traco.borda, l.traco.vao) } : undefined;
    const so = l.esquerda.length ? (!l.centro.length && !l.direita.length ? "esquerda" : null) : l.centro.length ? (!l.direita.length ? "centro" : null) : "direita";
    if (so) return new Paragraph({ alignment: ALINHAR[so], border, spacing: espaco, children: runs(l[so]) });
    const tab = () => new TextRun({ children: [new Tab()] });
    const paradas = [...(l.centro.length ? [{ type: TabStopType.CENTER, position: tw(util / 2) }] : []), ...(l.direita.length ? [{ type: TabStopType.RIGHT, position: tw(util) }] : [])];
    return new Paragraph({ alignment: AlignmentType.LEFT, border, tabStops: paradas, spacing: espaco, children: [...runs(l.esquerda), ...(l.centro.length ? [tab(), ...runs(l.centro)] : []), ...(l.direita.length ? [tab(), ...runs(l.direita)] : [])] });
  }

  #margem<T>(m: Margem | null, s: Secao, comPares: boolean, fazer: (filhos: Paragraph[]) => T): { default: T; first?: T; even?: T } {
    const linhas = (ls: LinhaDaMargem[]) => fazer(ls.length ? ls.map((l) => this.#linhaDaMargem(l, s)) : [new Paragraph({})]);
    if (!m) return { default: linhas([]), first: linhas([]), ...(comPares ? { even: linhas([]) } : {}) };
    return { default: linhas(m.todas), first: linhas(m.primeira ?? m.todas), ...(comPares ? { even: linhas(m.pares ?? m.todas) } : {}) };
  }

  #secao(s: Secao, comPares: boolean): ISectionOptions {
    const deitada = s.largura > s.altura;
    const m = s.margens;
    const temMargem = this.d.secoes.some((o) => o.cabecalho || o.rodape);
    const n = this.d.numeracaoDasNotas;
    return {
      properties: {
        type: s.continua ? SectionType.CONTINUOUS : SectionType.NEXT_PAGE,
        page: {
          // A biblioteca troca os lados quando a folha está deitada: recebe sempre o menor primeiro.
          size: { width: tw(Math.min(s.largura, s.altura)), height: tw(Math.max(s.largura, s.altura)), orientation: deitada ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          margin: { top: tw(m.cima), bottom: tw(m.baixo), left: tw(m.esquerda), right: tw(m.direita), header: tw(m.cabecalho), footer: tw(m.rodape), gutter: 0 },
          ...(s.numeracao ? { pageNumbers: { ...(s.numeracao.inicio !== null ? { start: s.numeracao.inicio } : {}), formatType: PAGINAS[s.numeracao.formato] } } : {}),
        },
        ...(s.colunas.quantas > 1 ? { column: { count: s.colunas.quantas, space: tw(s.colunas.vao), equalWidth: true } } : {}),
        ...(!s.continua && (s.cabecalho?.primeira || s.rodape?.primeira) ? { titlePage: true } : {}),
        ...(this.d.notas.length && (n.porPagina || n.inicio !== 1) ? { footnoteProperties: { ...(n.porPagina ? { restart: NoteNumberRestart.EACH_PAGE } : { start: n.inicio }) } } : {}),
      },
      ...(temMargem && !s.continua ? { headers: this.#margem(s.cabecalho, s, comPares, (children) => new Header({ children })), footers: this.#margem(s.rodape, s, comPares, (children) => new Footer({ children })) } : {}),
      children: this.#blocos(s),
    };
  }

  #lista(niveis: NivelDaLista[], i: number) {
    const base = (this.d.lista ?? this.d.normal).estilo;
    return {
      reference: `lista${i}`,
      levels: niveis.map((n, level): ILevelsOptions => ({
        level,
        start: n.sinal === null ? n.inicio : 1,
        format: n.sinal === null ? NUMEROS[n.formato] : LevelFormat.BULLET,
        text: n.sinal ?? n.modelo.replace("%", `%${level + 1}`),
        alignment: AlignmentType.LEFT,
        suffix: LevelSuffix.TAB,
        style: {
          paragraph: { indent: { left: tw(n.recuo + n.vao), hanging: tw(n.vao) } },
          // O sinal vai numa letra que todo Windows tem: era assim que ele virava caixinha.
          run: n.sinal !== null ? { font: n.sinal === "o" ? "Courier New" : /^[•\-–▪]$/.test(n.sinal) ? "Arial" : "Segoe UI Symbol", bold: false, italics: false } : { bold: base.letra.negrito, italics: false },
        },
      })),
    };
  }

  #estilo(e: EstiloDoParagrafo, base: Estilo | null) {
    return {
      run: this.#cara(e.estilo, base),
      paragraph: { alignment: ALINHAR[e.alinhamento], spacing: { before: tw(e.antes), after: tw(e.depois), line: this.#entrelinha(e.entrelinha, e.estilo) ?? 240, lineRule: LineRuleType.AUTO } },
    };
  }

  documento(): Document {
    const d = this.d;
    const cada = (b: Bloco, f: (p: Paragrafo) => void): void => {
      if (b.tipo === "paragrafo") f(b);
      else if (b.tipo === "tabela") for (const l of b.linhas) for (const c of l.celulas) for (const k of c.blocos) cada(k, f);
    };
    const todos = [...d.secoes.flatMap((s) => s.blocos), ...d.notas.flatMap((n) => n.blocos)];
    // Onde cada comentário começa e acaba, na ordem do texto.
    for (const b of todos) {
      for (const a of b.tipo === "figura" || b.tipo === "tabela" || b.tipo === "paragrafo" ? (b.ancoras ?? []) : []) this.#ancoras.add(a);
      cada(b, (p) => {
        for (const a of p.ancoras ?? []) this.#ancoras.add(a);
        for (const t of p.trechos) if (temEstilo(t)) for (const n of t.estilo.comentarios ?? []) {
          // O estilo é a chave: cada trecho tem de ter o seu.
          t.estilo = { ...t.estilo };
          if (!this.#comecos.has(n)) this.#comecos.set(n, t.estilo);
        }
      });
    }
    for (const b of todos) cada(b, (p) => {
      for (const t of p.trechos) if (temEstilo(t)) for (const n of t.estilo.comentarios ?? []) this.#fins.set(n, t.estilo);
    });
    for (const b of todos) cada(b, (p) => {
      for (const t of p.trechos) if (temEstilo(t)) for (const n of t.estilo.comentarios ?? []) if (![...this.#comecos].some(([k, e]) => k === n && existe(todos, e))) this.#comecos.set(n, t.estilo);
    });

    const usados = new Set<number>([...this.#comecos.keys(), ...todos.flatMap((b) => (b.tipo === "figura" ? (b.comentarios ?? []) : []))]);
    const normal = d.normal.estilo;
    const estilo = (e: EstiloDoParagrafo | null | undefined, padrao: { tamanho: number; negrito: boolean }) => this.#estilo(e ?? { ...d.normal, estilo: { ...normal, tamanho: padrao.tamanho, letra: { ...normal.letra, negrito: padrao.negrito } }, alinhamento: "esquerda", antes: 12, depois: 6 }, null);
    const comPares = d.secoes.some((s) => s.cabecalho?.pares || s.rodape?.pares);
    const titulo = (i: number) => {
      const e = estilo(d.titulos[i], { tamanho: Math.max(normal.tamanho, normal.tamanho + (5 - i) * 1.5), negrito: true });
      return { ...e, run: { ...e.run, color: e.run.color ?? "000000", bold: e.run.bold ?? false, italics: e.run.italics ?? false }, paragraph: { ...e.paragraph, keepNext: true, keepLines: true, outlineLevel: i } };
    };
    const legenda = estilo(d.legenda, { tamanho: Math.max(8, normal.tamanho - 1), negrito: false });
    const lista = this.#estilo(d.lista ?? d.normal, normal);
    const secoes = d.secoes.map((s) => this.#secao(s, comPares));
    const notas = Object.fromEntries(d.notas.map((n, i) => [String(i + 1), { children: n.blocos.map((p) => this.paragrafo(p)) }]));
    const tamanhoDaNota = d.notas.length ? this.#dominante(d.notas[0]!.blocos[0]!)?.tamanho : undefined;
    return new Document({
      title: d.titulo ?? "",
      creator: d.autor ?? "",
      lastModifiedBy: "",
      description: "",
      // Sem isto, o Word abre em "Modo de Compatibilidade".
      compatibility: { version: 15 },
      evenAndOddHeaderAndFooters: comPares,
      styles: {
        default: {
          document: { run: { ...this.#cara(normal, null), language: { value: d.idioma } } },
          heading1: titulo(0), heading2: titulo(1), heading3: titulo(2), heading4: titulo(3), heading5: titulo(4), heading6: titulo(5),
          footnoteText: { run: { size: meios(tamanhoDaNota ?? 9) }, paragraph: { spacing: { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO }, alignment: ALINHAR[d.normal.alinhamento] } },
        },
        paragraphStyles: [
          { id: "Normal", name: "Normal", quickFormat: true, paragraph: this.#estilo(d.normal, null).paragraph },
          { id: "ListParagraph", name: "List Paragraph", basedOn: "Normal", quickFormat: true, ...lista },
          { id: "Caption", name: "caption", basedOn: "Normal", next: "Normal", quickFormat: true, ...legenda },
        ],
      },
      numbering: { config: d.listas.map((n, i) => this.#lista(n, i)) },
      ...(d.notas.length ? { footnotes: notas } : {}),
      ...(usados.size ? { comments: { children: d.comentarios.filter((c) => usados.has(c.numero)).map((c) => ({ id: c.numero, author: c.autor, initials: c.autor.split(/\s+/).map((s) => s[0] ?? "").join("").slice(0, 3), ...(c.data ? { date: c.data } : {}), children: c.texto.split(/\r\n?|\n/).map((t) => new Paragraph({ children: [new TextRun(t)] })) })) } } : {}),
      sections: secoes,
    });
  }
}

/** A imagem, no tamanho que tem na página. `desce`: quanto dela fica abaixo da linha das letras. */
function desenho(nome: string, f: Pick<Figura, "imagem" | "largura" | "altura" | "alt" | "solta">, desce = 0): ImageRun {
  return new ImageRun({
    type: f.imagem.tipo,
    data: f.imagem.dados,
    transformation: { width: (f.largura * 96) / 72, height: (f.altura * 96) / 72 },
    altText: { name: nome, title: "", description: f.alt },
    ...(f.solta
      ? { floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: emu(f.solta.x) }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: emu(f.solta.y) }, behindDocument: f.solta.atras, allowOverlap: true, wrap: { type: TextWrappingType.NONE } } }
      : {}),
    // O Word mede isto em meios pontos, sem casa depois da vírgula.
    ...(Math.round(desce * 2) ? { run: { position: String(-Math.round(desce * 2)) as `${number}pt` } } : {}),
  });
}

const colunaNova = (b: Bloco): ParagraphChild[] => (b.novaColuna ? [new TextRun({ children: [new ColumnBreak()] })] : []);

function existe(todos: Bloco[], e: Estilo): boolean {
  return todos.some(function olhar(b: Bloco): boolean {
    if (b.tipo === "paragrafo") return b.trechos.some((t) => temEstilo(t) && t.estilo === e);
    if (b.tipo === "tabela") return b.linhas.some((l) => l.celulas.some((c) => c.blocos.some(olhar)));
    return false;
  });
}

/** O Word mede a grossura em oitavos de ponto. */
const oitavos = (b: Borda) => Math.max(2, Math.min(48, Math.round((b.grossura || 0.5) * 8)));

function bordaDe(b: Borda, vao?: number): IBorderOptions {
  return { style: BorderStyle.SINGLE, size: oitavos(b), color: b.cor, ...(vao !== undefined ? { space: Math.round(Math.min(31, Math.max(0, vao))) } : {}) };
}

export const MIME_DO_WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function escrever(d: Documento): Promise<{ arquivo: Blob; conferir: ValeConferir[] }> {
  const e = new Escritor(d);
  const feito = await Packer.toArrayBuffer(e.documento());
  return { arquivo: new Blob([feito], { type: MIME_DO_WORD }), conferir: [...e.trocadas.values()].map((pagina) => ({ pagina, motivo: "letra-trocada" as const })) };
}
