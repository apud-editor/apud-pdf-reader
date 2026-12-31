// Lê uma página inteira: o desenho, a estrutura, os links e as anotações. Não entende nada; só traz.
import type { DocumentoPdf, FolhaPdf, ModuloPdfJs } from "./pdfjs.ts";
import { percorrer, type LetraMuda, type ListaDePedidos } from "./pagina.ts";
import type { Caixa, Comentario, ItemDoSumarioLido, LinkLido, No, PaginaLida, Pedaco, Rabisco, SobreOPdf } from "./tipos.ts";
import { mudarDentro } from "./tipos.ts";

/** O Word não aceita página com mais de 22 polegadas: um pôster encolhe inteiro. */
const MAIOR_LADO = 1584;

export interface Imagem {
  tipo: "png" | "jpg";
  dados: Uint8Array;
}

/** A página como se vê, em cinza: um byte por ponto, linha por linha. */
export interface Foto {
  largura: number;
  altura: number;
  /** Quantos pontos da foto em cada medida da leitura. */
  densidade: number;
  pontos: Uint8Array;
}

type OQueDesenhar = { ops: Set<number> } | { anotacao: string } | "tudo";
interface ComoDesenhar {
  densidade: number;
  temFoto: boolean;
  transparente?: boolean;
}

export interface FolhaLida {
  lida: PaginaLida;
  /** Quanto a página encolheu para caber no Word: quase sempre 1. */
  escala: number;
  /** Destas medidas para as da página (contratos/pdf.ts), já com o giro: x' = a·x + c·y + e, y' = b·x + d·y + f. */
  naPagina: readonly number[];
  /** Quanto a página foi virada para se ler: numa que se vê em pé, zero. */
  virada: number;
  /** O que está guardado em cada campo de escrever e em cada lista. O desenho dele pode ser antigo, e dizer outra coisa. */
  campos: readonly CampoGuardado[];
  /** As anotações como o PDF.js as entrega: links, campos, comentários, carimbos. */
  anotacoes: readonly AnotacaoDoPdf[];
  /** Tudo o que se clica e leva a algum lugar, de cima para baixo, também os botões e o que não está em cima de texto. */
  ligacoes: readonly Ligacao[];
  /** O PDF.js reclamou de algo que não conseguiu ler nesta página. O que se leu pode não ser tudo. */
  reclamou: boolean;
  /** Desenha um pedaço da página, só com os pedidos dados (ou só a anotação dada). */
  desenhar: (caixa: Caixa, oQue: OQueDesenhar, como: ComoDesenhar) => Promise<Imagem>;
  /** Como `desenhar`, mas a imagem sai justa à tinta. Nulo quando não há tinta nenhuma ali. */
  desenharJusto: (caixa: Caixa, oQue: OQueDesenhar, como: ComoDesenhar) => Promise<{ imagem: Imagem; caixa: Caixa } | null>;
  /** A página inteira, com os campos preenchidos e sem o que alguém anotou por cima. */
  fotografar: (densidade: number) => Promise<Foto>;
  /** A página desenha letras de que não diz nada: parecem um espaço, ou coisa nenhuma, e têm tinta. Só depois de desenhar. */
  escondeLetras: () => boolean;
  soltar: () => void;
}

export interface Ligacao {
  /** `outro`: um comando do PDF, ou um arquivo. O leitor não o cumpre; só diz qual é. `perdido`: a página para onde ia não se achou. */
  para: LinkLido | { outro: string } | { perdido: true };
  comTexto: boolean;
}

export interface AnotacaoDoPdf {
  id: string;
  subtype: string;
  rect: number[];
  quadPoints?: ArrayLike<number> | null;
  color?: ArrayLike<number> | null;
  contentsObj?: { str: string };
  titleObj?: { str: string };
  modificationDate?: string | null;
  creationDate?: string | null;
  inReplyTo?: string | null;
  url?: string;
  /** O endereço como está escrito, também quando não é de internet. */
  unsafeUrl?: string;
  dest?: unknown;
  action?: string;
  actions?: unknown;
  /** O arquivo que ela leva, para pedir ao PDF. */
  fileId?: string | null;
  hidden?: boolean;
  noView?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  fieldValue?: unknown;
  buttonValue?: string;
  exportValue?: string;
  password?: boolean;
  combo?: boolean;
  options?: readonly { exportValue: string; displayValue: string }[];
}

export interface CampoGuardado {
  caixa: Caixa;
  /** Numa lista podem ser vários. */
  valores: readonly string[];
  /** As de uma lista que mostra todas ao mesmo tempo. */
  opcoes: readonly string[];
}

export class LeitorDoPdf {
  #indices = new Map<string, number>();
  #comentarios = 0;
  readonly #comTinta = new Map<string, boolean>();

  constructor(
    readonly pdfjs: ModuloPdfJs,
    readonly doc: DocumentoPdf,
    private readonly estragos?: () => number,
  ) {}

  async sobre(): Promise<SobreOPdf> {
    const info = ((await this.doc.getMetadata().catch(() => null))?.info ?? {}) as Record<string, unknown>;
    const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const sumario: ItemDoSumarioLido[] = [];
    type Item = { title: string; dest: unknown; items: Item[] };
    const descer = async (itens: Item[], nivel: number) => {
      for (const i of itens) {
        if (sumario.length > 5000) return;
        sumario.push({ titulo: i.title, nivel, pagina: (await this.#destino(i.dest))?.pagina ?? null });
        if (nivel < 9) await descer(i.items, nivel + 1);
      }
    };
    await descer(((await this.doc.getOutline().catch(() => null)) ?? []) as Item[], 1).catch(() => undefined);
    return { titulo: texto(info.Title), autor: texto(info.Author), idioma: texto(info.Language), sumario };
  }

  async pagina(numero: number): Promise<FolhaLida> {
    const folha = await this.doc.getPage(numero);
    const inteira = folha.getViewport({ scale: 1 });
    const escala = Math.min(1, MAIOR_LADO / Math.max(inteira.width, inteira.height));
    let vista = folha.getViewport({ scale: escala });
    const antes = this.estragos?.() ?? -1;
    const lista = (await folha.getOperatorList()) as unknown as ListaDePedidos;
    const anotacoes = ((await folha.getAnnotations().catch(() => [])) as AnotacaoDoPdf[]).filter((a) => !a.hidden && !a.noView);
    const porId = new Map(anotacoes.map((a) => [a.id, a]));
    const camadas = await this.doc.getOptionalContentConfig().catch(() => null);
    const como = {
      anotacaoComTexto: (id: string) => {
        const a = porId.get(id);
        return a?.subtype === "FreeText" || (a?.subtype === "Widget" && !a.checkBox && !a.radioButton);
      },
      camadaVisivel: (c: unknown) => !camadas || c === null || c === undefined || camadas.isVisible(c as never),
    };
    let d = percorrer(this.pdfjs, folha, lista, vista.transform, { largura: vista.width, altura: vista.height }, como);
    if (d.giroDoTexto) {
      vista = folha.getViewport({ scale: escala, rotation: (folha.rotate + 360 - d.giroDoTexto) % 360 });
      d = percorrer(this.pdfjs, folha, lista, vista.transform, { largura: vista.width, altura: vista.height }, como);
    }
    const arvore = await folha.getStructTree().catch(() => null);
    const estrutura = arvore ? paraNo(arvore as unknown as NoDoPdf) : null;

    const naVista = (r: ArrayLike<number>): Caixa => {
      const [ax, ay] = vista.convertToViewportPoint(r[0]!, r[1]!) as [number, number];
      const [bx, by] = vista.convertToViewportPoint(r[2]!, r[3]!) as [number, number];
      return { x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) };
    };
    const reclamou = (this.estragos?.() ?? -1) > antes;
    const { textos, comentarios, rabiscos, ligacoes } = await this.#anotar(numero, anotacoes, d.textos, naVista);

    const lida: PaginaLida = {
      numero,
      largura: vista.width,
      altura: vista.height,
      textos,
      tracos: d.tracos,
      fundos: d.fundos,
      desenhos: d.desenhos,
      imagens: d.imagens,
      estrutura,
      comentarios,
      rabiscos,
      estragada: d.pedidos === 0 && reclamou,
    };
    const [ox, oy] = vista.convertToPdfPoint(0, 0) as [number, number];
    const [ax, ay] = vista.convertToPdfPoint(1, 0) as [number, number];
    const [bx, by] = vista.convertToPdfPoint(0, 1) as [number, number];
    return {
      lida,
      escala,
      naPagina: [ax - ox, ay - oy, bx - ox, by - oy, ox, oy],
      virada: (folha.rotate - vista.rotation + 360) % 360,
      campos: anotacoes.flatMap((a) => guardado(a, naVista) ?? []),
      anotacoes,
      ligacoes,
      reclamou,
      desenhar: async (caixa, oQue, op) => (await this.#desenhar(folha, vista.rotation, escala, d.anotacoes, caixa, oQue, op))!.imagem,
      desenharJusto: (caixa, oQue, op) => this.#desenhar(folha, vista.rotation, escala, d.anotacoes, caixa, oQue, op, true),
      fotografar: (densidade) => this.#fotografar(folha, vista.rotation, escala, d.anotacoes, (id) => !["Widget", "FreeText"].includes(porId.get(id)?.subtype ?? ""), densidade),
      escondeLetras: () => d.mudas.some((m) => m.pinta ?? this.#temTinta(m, folha)),
      soltar: () => void folha.cleanup(),
    };
  }

  async #anotar(paginaAtual: number, anotacoes: AnotacaoDoPdf[], textos: Pedaco[], naVista: (r: ArrayLike<number>) => Caixa) {
    const comentarios: Comentario[] = [];
    const rabiscos: Rabisco[] = [];
    const ondeEsta = new Map<string, Caixa[]>();
    const ligacoes: { caixa: Caixa; ligacao: Ligacao }[] = [];
    for (const a of anotacoes) {
      const caixa = naVista(a.rect);
      const quadros: Caixa[] = [];
      const q = a.quadPoints;
      if (q) for (let i = 0; i + 7 < q.length; i += 8) {
        const cs = [0, 2, 4, 6].map((k) => naVista([q[i + k]!, q[i + k + 1]!, q[i + k]!, q[i + k + 1]!]));
        quadros.push({ x1: Math.min(...cs.map((c) => c.x1)), y1: Math.min(...cs.map((c) => c.y1)), x2: Math.max(...cs.map((c) => c.x2)), y2: Math.max(...cs.map((c) => c.y2)) });
      }
      const marcaTexto = ["Highlight", "Underline", "Squiggly", "StrikeOut"].includes(a.subtype);
      if (marcaTexto && !quadros.length) quadros.push(caixa);
      ondeEsta.set(a.id, quadros);

      if (a.subtype === "Link") {
        const link = await this.#link(a);
        let comTexto = false;
        if (link) textos = mudarDentro(textos, caixa, (p) => {
          p.link = link;
          comTexto = true;
        });
        ligacoes.push({ caixa, ligacao: { para: link ?? comando(a), comTexto } });
        continue;
      }
      if (a.subtype === "Widget") {
        if (a.url || a.unsafeUrl || a.dest || a.action || a.actions) ligacoes.push({ caixa, ligacao: { para: (await this.#link(a)) ?? comando(a), comTexto: false } });
        textos = campo(a, caixa, textos);
        continue;
      }
      if (marcaTexto) {
        const cor = a.color?.length === 3 ? [...Array.from(a.color)].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("") : "ffff00";
        for (const c of quadros) textos = mudarDentro(textos, c, (p) => {
          if (a.subtype === "Highlight") p.grifo = cor;
          else if (a.subtype === "StrikeOut") p.riscado = true;
          else p.sublinhado = true;
        });
      }
      if (["Ink", "Square", "Circle", "Line", "Polygon", "PolyLine", "Stamp"].includes(a.subtype)) rabiscos.push({ ...caixa, anotacao: a.id });
      const texto = a.contentsObj?.str.trim();
      if (!texto || a.subtype === "FreeText" || a.subtype === "Popup") continue;
      const numero = this.#comentarios++;
      const pai = a.inReplyTo ? ondeEsta.get(a.inReplyTo) : undefined;
      const alvo = quadros.length ? quadros : (pai ?? []);
      let preso = false;
      for (const c of alvo) textos = mudarDentro(textos, c, (p) => {
        p.comentarios = [...(p.comentarios ?? []), numero];
        preso = true;
      });
      const data = this.pdfjs.PDFDateString.toDateObject(a.modificationDate ?? a.creationDate ?? "");
      comentarios.push({ pagina: paginaAtual, numero, texto, autor: a.titleObj?.str.trim() ?? "", data: data ?? null, ponto: preso ? null : { x: caixa.x1, y: (caixa.y1 + caixa.y2) / 2 } });
    }
    ligacoes.sort((x, y) => (Math.abs(x.caixa.y1 - y.caixa.y1) > 3 ? x.caixa.y1 - y.caixa.y1 : x.caixa.x1 - y.caixa.x1));
    return { textos, comentarios, rabiscos, ligacoes: ligacoes.map((l) => l.ligacao) };
  }

  async #link(a: AnotacaoDoPdf): Promise<LinkLido | null> {
    // O PDF.js só preenche `url` com endereço de internet ou de e-mail; o resto (rodar programa, abrir arquivo) fica de fora.
    if (a.url) return /^(https?|mailto|tel|ftp):/i.test(a.url) ? { fora: a.url } : null;
    const d = await this.#destino(a.dest);
    return d ? { dentro: d } : null;
  }

  async #destino(dest: unknown): Promise<{ pagina: number; y: number | null } | null> {
    try {
      const d = (typeof dest === "string" ? await this.doc.getDestination(dest) : dest) as unknown[] | null;
      if (!Array.isArray(d)) return null;
      const ref = d[0];
      let indice: number;
      if (typeof ref === "number") indice = ref;
      else {
        const chave = JSON.stringify(ref);
        indice = this.#indices.get(chave) ?? (await this.doc.getPageIndex(ref as never));
        this.#indices.set(chave, indice);
      }
      const tipo = (d[1] as { name?: string })?.name;
      const y = tipo === "XYZ" ? d[3] : tipo === "FitH" || tipo === "FitBH" ? d[2] : tipo === "FitR" ? d[5] : null;
      if (typeof y !== "number") return { pagina: indice + 1, y: null };
      const vista = (await this.doc.getPage(indice + 1)).getViewport({ scale: 1 });
      return { pagina: indice + 1, y: (vista.convertToViewportPoint(typeof d[2] === "number" && tipo === "XYZ" ? d[2] : 0, y) as number[])[1]! };
    } catch {
      return null; // Um destino quebrado não impede a página: o texto fica sem o link.
    }
  }

  /** A letra do PDF está carregada depois que a página se desenhou: basta escrevê-la e ver. */
  #temTinta({ letra, sinal }: LetraMuda, { commonObjs }: FolhaPdf): boolean {
    const chave = `${letra} ${sinal}`;
    let tem = this.#comTinta.get(chave);
    if (tem === undefined) {
      const c = new OffscreenCanvas(48, 48).getContext("2d", { willReadFrequently: true })!;
      const fonte = (commonObjs.has(letra) ? commonObjs.get(letra) : null) as { disableFontFace?: boolean; getPathGenerator(objs: unknown, sinal: string): Path2D } | null;
      if (fonte?.disableFontFace) {
        c.setTransform(24, 0, 0, -24, 12, 32);
        c.fill(fonte.getPathGenerator(commonObjs, sinal));
      } else {
        c.font = `24px "${letra}"`;
        c.fillText(sinal, 12, 32);
      }
      tem = c.getImageData(0, 0, 48, 48).data.some((v, i) => i % 4 === 3 && v > 40);
      this.#comTinta.set(chave, tem);
    }
    return tem;
  }

  async #fotografar(folha: FolhaPdf, giro: number, escala: number, anotacoes: Map<string, [number, number]>, daPessoa: (id: string) => boolean, pedida: number): Promise<Foto> {
    const inteira = folha.getViewport({ scale: escala, rotation: giro });
    const densidade = Math.min(pedida, MAIOR_FOTO / Math.max(inteira.width, inteira.height));
    const solta = folha.getViewport({ scale: escala * densidade, rotation: giro });
    // Cada programa arredonda a altura da folha de um jeito (595,3039 ou 595,304), e isso bastava para a beirada de um traço cair no ponto
    // de cima, ou no de baixo. O canto da folha fica sempre num lugar certo, um nadinha fora da conta redonda: é nela que os traços caem.
    const [offsetX, offsetY] = [solta.transform[4]!, solta.transform[5]!].map((v) => Math.round(v * 64) / 64 + FORA_DA_CONTA - v);
    const vista = folha.getViewport({ scale: escala * densidade, rotation: giro, offsetX, offsetY });
    const [largura, altura] = [Math.max(1, Math.round(vista.width)), Math.max(1, Math.round(vista.height))];
    const contexto = new OffscreenCanvas(largura, altura).getContext("2d", { alpha: false, willReadFrequently: true })!;
    const fora = [...anotacoes].filter(([id]) => daPessoa(id)).map(([, faixa]) => faixa);
    const filtro = (i: number) => !fora.some(([de, ate]) => i >= de && i <= ate);
    await folha.render({ canvas: null, canvasContext: contexto, viewport: vista, background: "#ffffff", ...(fora.length ? { operationsFilter: filtro } : {}) } as never).promise;
    const { data } = contexto.getImageData(0, 0, largura, altura);
    const cores = new Uint32Array(data.buffer);
    const pontos = new Uint8Array(largura * altura);
    for (let i = 0; i < pontos.length; i++) {
      const c = cores[i]!;
      pontos[i] = c === BRANCO ? 255 : ((c & 255) * 77 + ((c >> 8) & 255) * 150 + ((c >> 16) & 255) * 29) >> 8;
    }
    return { largura, altura, densidade, pontos };
  }

  async #desenhar(folha: FolhaPdf, giro: number, escala: number, anotacoes: Map<string, [number, number]>, caixa: Caixa, oQue: OQueDesenhar, como: ComoDesenhar, justo = false): Promise<{ imagem: Imagem; caixa: Caixa } | null> {
    const lado = Math.max(caixa.x2 - caixa.x1, caixa.y2 - caixa.y1, 1);
    const s = Math.max(0.5, Math.min(como.densidade, 4000 / lado));
    const vista = folha.getViewport({ scale: escala * s, rotation: giro, offsetX: -caixa.x1 * s, offsetY: -caixa.y1 * s });
    const fabrica = this.doc.canvasFactory as { create: (l: number, a: number) => { canvas: HTMLCanvasElement }; destroy: (c: object) => void };
    const tela = fabrica.create(Math.max(1, Math.round((caixa.x2 - caixa.x1) * s)), Math.max(1, Math.round((caixa.y2 - caixa.y1) * s)));
    const { OPS } = this.pdfjs;
    const pinta = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText, OPS.shadingFill, OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask]);
    const faixa = typeof oQue === "object" && "anotacao" in oQue ? anotacoes.get(oQue.anotacao) : undefined;
    const vale = (i: number) => (oQue === "tudo" ? true : "ops" in oQue ? oQue.ops.has(i) : !!faixa && i >= faixa[0] && i <= faixa[1]);
    const filtro = (i: number, lista: ListaDePedidos) => {
      const fn = lista.fnArray[i]!;
      const pintura = pinta.has(fn) || (fn === OPS.constructPath && (lista.argsArray[i] as unknown[])[0] !== OPS.endPath);
      return !pintura || vale(i);
    };
    try {
      await folha.render({ canvas: tela.canvas, viewport: vista, background: como.transparente || justo ? "rgba(0,0,0,0)" : "#ffffff", ...(oQue === "tudo" ? {} : { operationsFilter: filtro }) } as never).promise;
      if (justo) {
        const t = tintaDe(tela.canvas);
        if (!t) return null;
        const so = fabrica.create(t.x2 - t.x1, t.y2 - t.y1);
        try {
          const c = so.canvas.getContext("2d")!;
          if (!como.transparente) {
            c.fillStyle = "#ffffff";
            c.fillRect(0, 0, so.canvas.width, so.canvas.height);
          }
          c.drawImage(tela.canvas, -t.x1, -t.y1);
          const daTela = (x: number, y: number): [number, number] => [caixa.x1 + x / s, caixa.y1 + y / s];
          const [[x1, y1], [x2, y2]] = [daTela(t.x1, t.y1), daTela(t.x2, t.y2)];
          return { imagem: { tipo: "png", dados: await emBytes(so.canvas, "image/png") }, caixa: { x1, y1, x2, y2 } };
        } finally {
          fabrica.destroy(so);
        }
      }
      const png = await emBytes(tela.canvas, "image/png");
      if (!como.temFoto || como.transparente) return { imagem: { tipo: "png", dados: png }, caixa };
      // Foto pesa muito menos em JPEG; desenho e página de texto ficam melhores em PNG.
      const jpg = await emBytes(tela.canvas, "image/jpeg", 0.9);
      return { imagem: jpg.length < png.length * 0.7 ? { tipo: "jpg", dados: jpg } : { tipo: "png", dados: png }, caixa };
    } finally {
      fabrica.destroy(tela);
    }
  }
}

const MAIOR_FOTO = 2600;
/** Em pontos da foto. */
const FORA_DA_CONTA = 0.0093;
const BRANCO = 0xffffffff;

/** Até onde vai o que foi pintado, em pontos da tela, com uma beirada. */
function tintaDe(tela: HTMLCanvasElement): Caixa | null {
  const { width: l, height: a } = tela;
  const { data } = tela.getContext("2d")!.getImageData(0, 0, l, a);
  const t = { x1: l, y1: a, x2: 0, y2: 0 };
  for (let y = 0, i = 3; y < a; y++) for (let x = 0; x < l; x++, i += 4) if (data[i]! > 8) {
    if (x < t.x1) t.x1 = x;
    if (x >= t.x2) t.x2 = x + 1;
    if (y < t.y1) t.y1 = y;
    t.y2 = y + 1;
  }
  // Uma beirada de dois pontos: sem ela, o Word come o fim da última letra ao mudar o tamanho da imagem.
  return t.x2 ? { x1: t.x1 - 2, y1: t.y1 - 2, x2: t.x2 + 2, y2: t.y2 + 2 } : null;
}

function emBytes(tela: HTMLCanvasElement, tipo: string, qualidade?: number): Promise<Uint8Array> {
  return new Promise((certo, errado) => {
    tela.toBlob((b) => (b ? b.arrayBuffer().then((a) => certo(new Uint8Array(a)), errado) : errado(new Error("A imagem não pôde ser feita"))), tipo, qualidade);
  });
}

function guardado(a: AnotacaoDoPdf, naVista: (r: ArrayLike<number>) => Caixa): CampoGuardado | null {
  if (a.subtype !== "Widget" || a.checkBox || a.radioButton || a.password) return null;
  const valores = [a.fieldValue].flat().filter((v): v is string => typeof v === "string" && !!v.trim());
  const comoSeVe = (v: string) => a.options?.find((o) => o.exportValue === v)?.displayValue ?? v;
  return { caixa: naVista(a.rect), valores: valores.map(comoSeVe), opcoes: a.combo ? [] : (a.options ?? []).map((o) => o.displayValue) };
}

/** Caixa de marcar e bolinha viram um sinal no texto; o que foi escrito num campo já veio com o desenho dele. */
function campo(a: AnotacaoDoPdf, caixa: Caixa, textos: Pedaco[]): Pedaco[] {
  const novo = (texto: string, tamanho: number): Pedaco => ({
    texto,
    xs: Array.from({ length: texto.length + 1 }, (_, i) => caixa.x1 + (i * (caixa.x2 - caixa.x1)) / Math.max(1, texto.length)),
    base: (caixa.y1 + caixa.y2) / 2 + tamanho * 0.35,
    tamanho,
    letra: { nome: "", negrito: false, italico: false, serifa: false, mono: false },
    cor: "000000",
    marca: null,
    op: Number.MAX_SAFE_INTEGER,
  });
  const vizinho = textos.find((p) => Math.abs(p.base - p.tamanho * 0.3 - (caixa.y1 + caixa.y2) / 2) < 6)?.tamanho ?? 11;
  if (a.checkBox || a.radioButton) {
    const marcado = a.checkBox ? a.fieldValue === a.exportValue && a.fieldValue !== "Off" : a.fieldValue === a.buttonValue && !!a.buttonValue;
    return [...textos, novo(marcado ? "☒" : "☐", vizinho)];
  }
  const valor = Array.isArray(a.fieldValue) ? a.fieldValue.join(", ") : a.fieldValue;
  if (typeof valor !== "string" || !valor.trim() || a.password) return textos;
  const jaVeio = textos.some((p) => p.xs[0]! >= caixa.x1 - 1 && p.xs[0]! <= caixa.x2 && p.base >= caixa.y1 && p.base <= caixa.y2 + 1);
  if (jaVeio) return textos;
  const t = valor.replace(/\s+/g, " ").trim();
  const p = novo(t, vizinho);
  p.xs = p.xs.map((_, i) => caixa.x1 + i * vizinho * 0.5);
  return [...textos, p];
}

type NoDoPdf = { role?: string; children?: NoDoPdf[]; type?: string; id?: string; alt?: string; rowSpan?: number; colSpan?: number };
function paraNo(n: NoDoPdf): No {
  const no: No = { papel: n.role ?? "", filhos: [] };
  if (n.alt) no.alt = n.alt;
  if (typeof n.rowSpan === "number" && n.rowSpan > 1) no.linhas = n.rowSpan;
  if (typeof n.colSpan === "number" && n.colSpan > 1) no.colunas = n.colSpan;
  for (const f of n.children ?? []) {
    if (f.type === "content") {
      const marca = f.id?.match(/_mc(\d+)$/)?.[1];
      if (marca) no.filhos.push({ marca });
    } else if (!f.type) no.filhos.push(paraNo(f));
  }
  return no;
}

const comando = (a: AnotacaoDoPdf): Ligacao["para"] => (a.dest ? { perdido: true } : { outro: JSON.stringify([a.unsafeUrl ?? a.url ?? null, a.action ?? null, a.actions ?? null]) });
