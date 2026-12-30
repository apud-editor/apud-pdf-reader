// FIGURAS, CAIXAS DE TEXTO E DESENHOS: os de hoje (DrawingML) e os antigos (VML), na linha ou soltos na página.
import { solta } from "./cores.ts";
import { deFormula } from "./formulas.ts";
import { contorno, contornoAntigo, estiloEscrito, miolo, pontasDe, type Contorno } from "./formas.ts";
import type { Montador } from "./montar.ts";
import { atr, atrDe, desce, filho, filhos, nome, numero, pontos, type Pacote } from "./pacote.ts";
import { px, type Falta, type Onde, type Posicao, type Solto } from "./tipos.ts";

const EMU = 12_700;
const SVG = "http://www.w3.org/2000/svg";
/** Tudo o que se desenha no jeito antigo. O resto do que há dentro de um "pict" são as propriedades. */
const ANTIGA = /^v:(shape|rect|roundrect|oval|line|group|polyline|arc|curve|image)$/;
const emu = (e: Element | null, qual: string) => (numero(e?.getAttribute(qual)) ?? 0) / EMU;

export interface Recurso {
  endereco: string;
  tipo: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Pelo começo do arquivo, e não pelo nome. */
export function tipoDaImagem(b: Uint8Array): string | null {
  const comeca = (...v: number[]) => v.every((x, i) => b[i] === x);
  if (comeca(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (comeca(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (comeca(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (comeca(0x42, 0x4d)) return "image/bmp";
  if (comeca(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  if (comeca(1, 0, 0, 0) && b[40] === 0x20 && b[41] === 0x45) return "image/emf";
  if (comeca(0xd7, 0xcd, 0xc6, 0x9a) || comeca(1, 0, 9, 0)) return "image/wmf";
  if (comeca(0x49, 0x49, 0x2a, 0) || comeca(0x4d, 0x4d, 0, 0x2a)) return "image/tiff";
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 600)))) return "image/svg+xml";
  return null;
}
/** As que o navegador desenha. As outras viram PNG antes, quando dá. */
const DESENHA = /png|jpeg|gif|bmp|webp|svg/;

interface Traco {
  cor: string;
  opaca: number;
  largura: number;
  tracejado?: string;
  pontas: { comeco: boolean; fim: boolean };
}
interface Pintura {
  dentro: string | null;
  opaca: number;
  traco: Traco | null;
}

export class Figuras {
  readonly recursos: Recurso[] = [];
  readonly imagens: { e: HTMLImageElement; pronta: Promise<unknown> }[] = [];
  #m: Montador;
  #pacote: Pacote;
  #feitas = new Map<string, Recurso | null>();
  #ordem = 0;

  constructor(m: Montador, pacote: Pacote) {
    this.#m = m;
    this.#pacote = pacote;
  }

  #div(l: number, a: number, estilo = ""): HTMLElement {
    const e = this.#m.novo("span");
    e.style.cssText = `display:block;position:relative;width:${px(l)};height:${px(a)};${estilo}`;
    return e;
  }

  #falta(l: number, a: number, qual: Falta): HTMLElement {
    const e = this.#div(l, a);
    e.dataset.falta = qual;
    return e;
  }

  #recurso(parte: string): Recurso | null {
    let r = this.#feitas.get(parte);
    if (r === undefined) {
      const bytes = this.#pacote.bytes(parte);
      const tipo = bytes && tipoDaImagem(bytes);
      r = null;
      if (bytes && tipo && DESENHA.test(tipo)) {
        const proprios = new Uint8Array(bytes);
        r = { endereco: URL.createObjectURL(new Blob([proprios], { type: tipo })), tipo, bytes: proprios };
        this.recursos.push(r);
      }
      this.#feitas.set(parte, r);
    }
    return r;
  }
  soltar() {
    for (const r of this.recursos) URL.revokeObjectURL(r.endereco);
  }

  /** `corte`: quanto se tira de cada lado, em parte do tamanho. */
  imagem(parte: string | null, l: number, a: number, corte = [0, 0, 0, 0], descricao = ""): HTMLElement {
    const r = parte ? this.#recurso(parte) : null;
    if (!r) return this.#falta(l, a, "figura");
    const caixa = this.#div(l, a, "overflow:hidden");
    const img = this.#m.novo("img");
    img.src = r.endereco;
    img.alt = descricao;
    const [ce, cc, cd, cb] = corte as [number, number, number, number];
    const [lt, at] = [l / Math.max(0.01, 1 - ce - cd), a / Math.max(0.01, 1 - cc - cb)];
    img.style.cssText = `display:block;position:absolute;width:${px(lt)};height:${px(at)};left:${px(-lt * ce)};top:${px(-at * cc)}`;
    this.imagens.push({ e: img, pronta: img.decode().catch(() => (caixa.dataset.falta = "figura")) });
    caixa.append(img);
    return caixa;
  }
  #ligada(parte: string, id: string | null): string | null {
    const r = id ? this.#pacote.relacoes(parte).get(id) : null;
    // A que mora noutro endereço não se busca.
    return r && !r.deFora ? r.alvo : null;
  }

  // OS DE HOJE

  drawing(e: Element, onde: Onde): { e: HTMLElement; solto?: Solto } | null {
    const caixa = filhos(e)[0];
    if (!caixa) return null;
    const tamanho = filho(caixa, "wp:extent");
    const [l, a] = [emu(tamanho, "cx"), emu(tamanho, "cy")];
    const propriedades = filho(caixa, "wp:docPr");
    if (/^(1|true)$/.test(propriedades?.getAttribute("hidden") ?? "")) return null;
    const descricao = propriedades?.getAttribute("descr") ?? "";
    const dados = desce(caixa, "a:graphic", "a:graphicData");
    const feito = dados?.firstElementChild ? this.#objeto(dados.firstElementChild, l, a, onde, descricao) : this.#falta(l, a, "desenho");
    if (nome(caixa) === "wp:inline") return { e: feito };
    const posicao = (qual: string): Posicao => {
      const p = filho(caixa, `wp:position${qual}`);
      const parte = [...(p?.children ?? [])].find((f) => /^pctPos/.test(f.localName));
      return { de: p?.getAttribute("relativeFrom") ?? "column", alinhar: filho(p, "wp:align")?.textContent?.trim(), onde: (numero(filho(p, "wp:posOffset")?.textContent) ?? 0) / EMU, ...(parte && { parte: (numero(parte.textContent) ?? 0) / 100_000 }) };
    };
    const volta = filhos(caixa).find((f) => /^wrap/.test(f.localName))?.localName ?? "wrapNone";
    const longe = (q: string) => emu(caixa, `dist${q}`);
    return {
      e: feito,
      solto: {
        e: feito,
        largura: l,
        altura: a,
        h: posicao("H"),
        v: posicao("V"),
        volta: volta === "wrapNone" ? "nada" : volta === "wrapTopAndBottom" ? "embaixo" : "lado",
        atras: /^(1|true)$/.test(caixa.getAttribute("behindDoc") ?? ""),
        ordem: numero(caixa.getAttribute("relativeHeight")) ?? this.#ordem++,
        longe: { cima: longe("T"), baixo: longe("B"), esquerda: longe("L"), direita: longe("R") },
      },
    };
  }

  #objeto(e: Element, l: number, a: number, onde: Onde, descricao = ""): HTMLElement {
    switch (nome(e)) {
      case "pic:pic":
        return this.#foto(e, l, a, onde, descricao);
      case "wps:wsp":
        return this.#forma(e, l, a, onde);
      case "wpg:wgp":
      case "wpc:wpc":
      case "wpg:grpSp":
        return this.#grupo(e, l, a, onde);
      case "dgm:relIds": {
        // Um SmartArt guarda ao lado o desenho já pronto dele.
        const pronto = [...this.#pacote.relacoes(onde.parte).values()].filter((r) => r.tipo === "diagramDrawing" && !r.deFora);
        const dado = this.#ligada(onde.parte, atrDe(e, "r:dm"));
        const meu = pronto.find((r) => r.alvo.match(/\d+/)?.[0] === dado?.match(/\d+/)?.[0]) ?? pronto[0];
        const arvore = meu && filho(this.#pacote.xml(meu.alvo)?.documentElement, "dsp:spTree");
        return arvore ? this.#grupo(arvore, l, a, { ...onde, parte: meu.alvo }) : this.#falta(l, a, "desenho");
      }
      case "c:chart":
        return this.#falta(l, a, "grafico");
      default:
        return this.#falta(l, a, /chart/i.test(e.namespaceURI ?? "") ? "grafico" : "desenho");
    }
  }

  #virar(caixa: HTMLElement, xfrm: Element | null) {
    const giro = (numero(xfrm?.getAttribute("rot")) ?? 0) / 60_000;
    const [h, v] = ["flipH", "flipV"].map((q) => /^(1|true)$/.test(xfrm?.getAttribute(q) ?? ""));
    const como = [giro ? `rotate(${giro}deg)` : "", h || v ? `scale(${h ? -1 : 1},${v ? -1 : 1})` : ""].filter(Boolean).join(" ");
    if (como) caixa.style.transform = como;
    return { espelhada: h || v, giro };
  }

  #foto(e: Element, l: number, a: number, onde: Onde, descricao: string): HTMLElement {
    const blip = desce(e, "pic:blipFill", "a:blip");
    const recorte = desce(e, "pic:blipFill", "a:srcRect");
    const corte = ["l", "t", "r", "b"].map((q) => (numero(recorte?.getAttribute(q)) ?? 0) / 100_000);
    const spPr = filho(e, "pic:spPr");
    const foto = this.imagem(this.#ligada(onde.parte, atrDe(blip, "r:embed")), l, a, corte, descricao);
    const forma = filho(spPr, "a:prstGeom")?.getAttribute("prst");
    if (forma && forma !== "rect" && !foto.dataset.falta) {
      const c = contorno(spPr, l * 10, a * 10);
      if (c && !c.aberta) foto.style.clipPath = `path("${c.d}")`;
    }
    const traco = this.#traco(filho(spPr, "a:ln"), null);
    if (traco) {
      const caixa = this.#div(l, a);
      caixa.append(foto, this.#svg(contorno(spPr, l, a) ?? { d: `M0 0H${l}V${a}H0Z` }, l, a, { dentro: null, opaca: 1, traco }));
      this.#virar(caixa, filho(spPr, "a:xfrm"));
      return caixa;
    }
    this.#virar(foto, filho(spPr, "a:xfrm"));
    return foto;
  }

  #traco(ln: Element | null, estilo: Element | null): Traco | null {
    if (filho(ln, "a:noFill")) return null;
    const { tema } = this.#m.estilos;
    const doEstilo = numero(estilo?.getAttribute("idx")) ? tema.doDesenho(estilo) : undefined;
    const cor = tema.doDesenho(filho(ln, "a:solidFill"), doEstilo?.cor) ?? (filho(ln, "a:gradFill") ? this.#meioDaMistura(filho(ln, "a:gradFill")!, doEstilo?.cor) : undefined) ?? doEstilo;
    if (!cor) return null;
    const largura = emu(ln, "w") || 0.75;
    const tipo = filho(ln, "a:prstDash")?.getAttribute("val") ?? "solid";
    const passos = { dash: [4, 3], sysDash: [3, 1], dot: [1, 3], sysDot: [1, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], sysDashDot: [3, 1, 1, 1] }[tipo];
    const ponta = (q: string) => !/^(none)?$/.test(filho(ln, q)?.getAttribute("type") ?? "");
    return { ...cor, largura, tracejado: passos?.map((p) => p * largura).join(" "), pontas: { comeco: ponta("a:headEnd"), fim: ponta("a:tailEnd") } };
  }
  #meioDaMistura(grad: Element, propria?: string) {
    const cores = filhos(filho(grad, "a:gsLst"), "a:gs");
    return this.#m.estilos.tema.doDesenho(cores[Math.floor(cores.length / 2)] ?? null, propria);
  }

  #pintura(spPr: Element | null, estilo: Element | null, onde: Onde, id: string): Pintura & { mistura?: Element; foto?: string | null } {
    const { tema } = this.#m.estilos;
    const doEstilo = numero(filho(estilo, "wps:fillRef")?.getAttribute("idx")) ? tema.doDesenho(filho(estilo, "wps:fillRef")) : undefined;
    const traco = this.#traco(filho(spPr, "a:ln"), filho(estilo, "wps:lnRef"));
    if (filho(spPr, "a:noFill") || filho(spPr, "a:grpFill")) return { dentro: null, opaca: 1, traco };
    const lisa = tema.doDesenho(filho(spPr, "a:solidFill"), doEstilo?.cor);
    if (lisa) return { dentro: lisa.cor, opaca: lisa.opaca, traco };
    const grad = filho(spPr, "a:gradFill");
    if (grad) {
      const mistura = this.#mistura(grad, doEstilo?.cor, id);
      return mistura ? { dentro: `url(#${id})`, opaca: 1, traco, mistura } : { dentro: null, opaca: 1, traco };
    }
    const blip = desce(spPr, "a:blipFill", "a:blip");
    if (blip) return { dentro: null, opaca: 1, traco, foto: this.#ligada(onde.parte, atrDe(blip, "r:embed")) };
    const trama = filho(spPr, "a:pattFill");
    if (trama) {
      const c = tema.doDesenho(filho(trama, "a:bgClr"));
      return { dentro: c?.cor ?? null, opaca: 1, traco };
    }
    return { dentro: doEstilo?.cor ?? null, opaca: doEstilo?.opaca ?? 1, traco };
  }
  #mistura(grad: Element, propria: string | undefined, id: string): Element | undefined {
    const cores = filhos(filho(grad, "a:gsLst"), "a:gs").flatMap((g) => {
      const c = this.#m.estilos.tema.doDesenho(g, propria);
      return c ? [{ ...c, onde: (numero(g.getAttribute("pos")) ?? 0) / 100_000 }] : [];
    });
    if (!cores.length) return undefined;
    const redonda = !!filho(grad, "a:path");
    const giro = (((numero(filho(grad, "a:lin")?.getAttribute("ang")) ?? 0) / 60_000) * Math.PI) / 180;
    const [x, y] = [Math.cos(giro) / 2, Math.sin(giro) / 2];
    const m = this.#s(redonda ? "radialGradient" : "linearGradient", redonda ? { id } : { id, x1: 0.5 - x, y1: 0.5 - y, x2: 0.5 + x, y2: 0.5 + y });
    for (const c of cores.sort((p, q) => p.onde - q.onde)) m.append(this.#s("stop", { offset: c.onde, "stop-color": c.cor, "stop-opacity": c.opaca }));
    return m;
  }

  #s(qual: string, atributos: Record<string, string | number | undefined>): SVGElement {
    const e = this.#m.doc.createElementNS(SVG, qual);
    for (const [n, v] of Object.entries(atributos)) if (v !== undefined) e.setAttribute(n, String(v));
    return e;
  }
  #svg(c: Contorno, l: number, a: number, p: Pintura, mistura?: Element): SVGElement {
    const s = this.#s("svg", { viewBox: `0 0 ${Math.max(l, 0.01)} ${Math.max(a, 0.01)}`, "aria-hidden": "true", preserveAspectRatio: "none" });
    s.style.cssText = `position:absolute;left:0;top:0;width:${px(Math.max(l, 0.01))};height:${px(Math.max(a, 0.01))};overflow:visible`;
    if (mistura) s.append(mistura);
    s.append(this.#s("path", { d: c.d, fill: (!c.aberta && p.dentro) || "none", "fill-opacity": p.opaca === 1 ? undefined : p.opaca, "fill-rule": "evenodd", stroke: p.traco?.cor ?? "none", "stroke-opacity": p.traco && p.traco.opaca !== 1 ? p.traco.opaca : undefined, "stroke-width": p.traco?.largura, "stroke-dasharray": p.traco?.tracejado }));
    if (c.aberta && p.traco) {
      const linha = s.lastElementChild as SVGPathElement;
      const fim = linha.getTotalLength();
      for (const [quer, onde, perto] of [[p.traco.pontas.comeco, 0, Math.min(1, fim)], [p.traco.pontas.fim, fim, Math.max(0, fim - 1)]] as const) {
        if (!quer) continue;
        const [q, r] = [linha.getPointAtLength(onde), linha.getPointAtLength(perto)];
        const g = Math.atan2(q.y - r.y, q.x - r.x);
        const t = Math.max(2, p.traco.largura) * 3;
        const canto = (x: number) => `${q.x + t * Math.cos(g + x)} ${q.y + t * Math.sin(g + x)}`;
        s.append(this.#s("path", { d: `M${q.x} ${q.y}L${canto(Math.PI - 0.42)}L${canto(Math.PI + 0.42)}Z`, fill: p.traco.cor }));
      }
    }
    return s;
  }

  #forma(e: Element, l: number, a: number, onde: Onde): HTMLElement {
    const ns = nome(e).split(":")[0]!;
    const spPr = filho(e, `${ns}:spPr`);
    const estilo = filho(e, `${ns}:style`);
    const corpo = filho(e, `${ns}:bodyPr`) ?? filho(filho(e, `${ns}:txBody`), "a:bodyPr");
    const c = contorno(spPr, l, a);
    const caixa = this.#div(l, a);
    if (!c) caixa.dataset.falta = "desenho";
    const id = `m${this.#ordem++}`;
    const p = this.#pintura(spPr, estilo, onde, id);
    if (p.foto !== undefined) {
      const foto = this.imagem(p.foto, l, a);
      const recorte = contorno(spPr, l * 10, a * 10);
      if (recorte && !recorte.aberta) foto.style.clipPath = `path("${recorte.d}")`;
      foto.style.position = "absolute";
      caixa.append(foto);
    }
    if (p.dentro || p.traco) caixa.append(this.#svg(c ?? { d: `M0 0H${l}V${a}H0Z` }, l, a, p, p.mistura));
    const { espelhada, giro } = this.#virar(caixa, filho(spPr, "a:xfrm"));
    const texto = desce(e, "wps:txbx", "w:txbxContent");
    const doTexto = texto || filho(e, "dsp:txBody");
    const segue = filho(e, "wps:linkedTxbx");
    if (doTexto || segue) {
      const recuo = (q: string, padrao: number) => (corpo?.hasAttribute(q) ? emu(corpo, q) : padrao);
      const m = miolo(filho(spPr, "a:prstGeom")?.getAttribute("prst") ?? "rect");
      const dentro = this.#caixaDeTexto(l, a, [recuo("tIns", 3.6) + m[0] * a, recuo("rIns", 7.2) + m[1] * l, recuo("bIns", 3.6) + m[2] * a, recuo("lIns", 7.2) + m[3] * l], corpo?.getAttribute("anchor") ?? "t", corpo?.getAttribute("vert") ?? "horz");
      const cor = this.#m.estilos.tema.doDesenho(filho(estilo, "wps:fontRef"));
      if (texto) {
        const letra = cor ? { cor: cor.cor } : undefined;
        this.#m.encher(dentro.texto, texto, { ...onde, largura: dentro.largura, lugar: "caixa", letra, paragrafo: undefined, naTabela: false, escuro: false });
      } else if (doTexto) this.#textoDoDesenho(dentro.texto, doTexto, cor?.cor);
      const corrente = (segue ?? filho(e, "wps:txbx"))?.getAttribute("id");
      const vez = numero(segue?.getAttribute("seq")) ?? 0;
      this.#ligar(dentro.e, onde, corrente ? `${corrente}.${vez}` : "", corrente ? `${corrente}.${vez + 1}` : undefined, (!texto && !segue) || !!filho(corpo, "a:spAutoFit"));
      if (espelhada && !giro) dentro.e.style.transform = "scale(-1,1)";
      caixa.append(dentro.e);
    }
    return caixa;
  }

  #caixaDeTexto(l: number, a: number, [c, d, b, e]: [number, number, number, number], ancora: string, vertical: string) {
    const fora = this.#m.novo("span");
    const emPe = vertical === "vert" || vertical === "eaVert" ? "vertical-rl" : vertical === "vert270" ? "sideways-lr" : "";
    fora.style.cssText = `position:absolute;left:0;top:0;width:${px(l)};height:${px(a)};box-sizing:border-box;padding:${px(c)} ${px(d)} ${px(b)} ${px(e)};display:flex;flex-direction:column;justify-content:${{ ctr: "center", b: "flex-end" }[ancora] ?? "flex-start"};${emPe ? `writing-mode:${emPe};` : ""}`;
    const texto = this.#m.novo("span");
    texto.className = "bloco";
    texto.style.flex = "none";
    fora.append(texto);
    return { e: fora, texto, largura: Math.max(5, (emPe ? a - c - b : l - d - e) || 5) };
  }

  /** Caixas ligadas: o texto que não couber nesta vai para a seguinte, quando as duas já estiverem na página. */
  #ligar(caixa: HTMLElement, onde: Onde, esta: string, proxima: string | undefined, cresce: boolean) {
    caixa.dataset.caixa = `${onde.parte}|${esta}`;
    if (cresce) caixa.dataset.cresce = "";
    if (proxima) caixa.dataset.proxima = `${onde.parte}|${proxima}`;
  }

  /** O de um SmartArt vem no jeito do PowerPoint. */
  #textoDoDesenho(onde: HTMLElement, corpo: Element, cor?: string) {
    for (const p of filhos(corpo, "a:p")) {
      const linha = this.#m.novo("p");
      const alinhar = { ctr: "center", r: "right" }[filho(p, "a:pPr")?.getAttribute("algn") ?? ""] ?? "left";
      linha.style.cssText = `text-align:${alinhar};line-height:0`;
      for (const r of filhos(p, "a:r")) {
        const rPr = filho(r, "a:rPr");
        const daqui = this.#m.estilos.tema.doDesenho(filho(rPr, "a:solidFill"))?.cor ?? cor;
        linha.append(this.#m.pedaco(filho(r, "a:t")?.textContent ?? "", { fonte: filho(rPr, "a:latin")?.getAttribute("typeface")?.replace(/^\+.*/, "") || this.#m.estilos.tema.letras.texto, corpo: (numero(rPr?.getAttribute("sz")) ?? 1100) / 100, negrito: rPr?.getAttribute("b") === "1", italico: rPr?.getAttribute("i") === "1", cor: daqui }, { regra: "auto", valor: 0.9 }));
      }
      if (linha.childNodes.length) onde.append(linha);
    }
  }

  #grupo(e: Element, l: number, a: number, onde: Onde): HTMLElement {
    const caixa = this.#div(l, a);
    const xfrm = filho(filhos(e).find((f) => /grpSpPr$/.test(f.localName)), "a:xfrm");
    const [dentro, tamanho] = [filho(xfrm, "a:chOff"), filho(xfrm, "a:chExt")];
    const [ex, ey] = [l / (emu(tamanho, "cx") || l || 1), a / (emu(tamanho, "cy") || a || 1)];
    for (const f of filhos(e).flatMap((x) => (nome(x) === "mc:AlternateContent" ? filhos(this.#m.escolher(x)) : [x]))) {
      if (!/^(wps:wsp|pic:pic|wpg:grpSp|dsp:sp|wpg:graphicFrame|wpc:graphicFrame)$/.test(nome(f))) {
        // As propriedades do grupo não se desenham. O resto, como um risco feito à caneta, faltou.
        if (!/(Pr|^bg|^whole|^extLst)$/.test(f.localName)) caixa.append(this.#falta(0, 0, "desenho"));
        continue;
      }
      const ns = nome(f).split(":")[0]!;
      const x = filho(filho(f, `${ns}:spPr`) ?? filho(f, `${ns}:grpSpPr`), "a:xfrm") ?? filho(f, `${ns}:xfrm`);
      const [off, ext] = [filho(x, "a:off"), filho(x, "a:ext")];
      const [fl, fa] = [emu(ext, "cx") * ex, emu(ext, "cy") * ey];
      const feito = f.localName === "graphicFrame" ? this.#objeto(desce(f, "a:graphic", "a:graphicData")?.firstElementChild ?? f, fl, fa, onde) : ns === "dsp" ? this.#forma(f, fl, fa, onde) : this.#objeto(f, fl, fa, onde);
      if (f.localName === "grpSp") this.#virar(feito, x);
      feito.style.position = "absolute";
      feito.style.left = px((emu(off, "x") - emu(dentro, "x")) * ex);
      feito.style.top = px((emu(off, "y") - emu(dentro, "y")) * ey);
      caixa.append(feito);
    }
    return caixa;
  }

  // OS ANTIGOS

  pict(e: Element, onde: Onde): { e: HTMLElement; solto?: Solto }[] {
    const ole = filhos(e).find((f) => nome(f) === "o:OLEObject");
    const vs = filhos(e).filter((f) => ANTIGA.test(nome(f)));
    if (vs.length) return vs.flatMap((v) => this.#umAntigo(v, onde, ole) ?? []);
    const drawing = filho(e, "w:drawing");
    if (drawing) return [this.drawing(drawing, onde) ?? []].flat();
    // Um objeto de outro programa, ou um controle, sem a figura dele.
    const [l, a] = ["dxaOrig", "dyaOrig"].map((q) => pontos(atr(e, q)) ?? 0) as [number, number];
    return nome(e) === "w:object" ? [{ e: this.#falta(l, a, ole && deFormula(ole) ? "formula" : "figura") }] : filhos(e).some((f) => !/^v:shapetype$/.test(nome(f))) ? [{ e: this.#falta(0, 0, "desenho") }] : [];
  }
  /** O que não se sabe desenhar, no lugar em que estaria. */
  desconhecido = () => ({ e: this.#falta(0, 0, "desenho") });

  #umAntigo(v: Element, onde: Onde, ole?: Element): { e: HTMLElement; solto?: Solto } | null {
    const s = estiloEscrito(v);
    if (s.get("visibility") === "hidden") return null;
    const medida = (q: string) => pontos(s.get(q)?.replace(/^(-?[\d.]+)$/, "$1px"));
    const linha = pontasDe(v, (x) => pontos(x.replace(/^(-?[\d.]+)$/, "$1px")) ?? 0);
    const l = linha ? linha.largura : (medida("width") ?? 0);
    const a = linha ? linha.altura : (medida("height") ?? 0);
    const feito = this.#vml(v, l, a, onde, ole);
    if (s.get("position") !== "absolute" && nome(v) !== "v:line") return { e: feito };
    const volta = filhos(v).find((f) => nome(f) === "w10:wrap")?.getAttribute("type");
    const de = (q: string) => s.get(`mso-position-${q}-relative`) ?? "text";
    const alinhar = (q: string) => ((x) => (x && x !== "absolute" ? x : undefined))(s.get(`mso-position-${q}`));
    const z = numero(s.get("z-index")) ?? 0;
    return {
      e: feito,
      solto: {
        e: feito,
        largura: l,
        altura: a,
        h: { de: { text: "column", char: "character" }[de("horizontal")] ?? de("horizontal"), alinhar: alinhar("horizontal"), onde: linha ? linha.x : (medida("margin-left") ?? medida("left") ?? 0) },
        v: { de: { text: "paragraph" }[de("vertical")] ?? de("vertical"), alinhar: alinhar("vertical"), onde: linha ? linha.y : (medida("margin-top") ?? medida("top") ?? 0) },
        volta: volta === "topAndBottom" ? "embaixo" : volta && volta !== "none" ? "lado" : "nada",
        atras: z < 0,
        ordem: z,
        longe: { cima: 0, baixo: 0, esquerda: 9, direita: 9 },
      },
    };
  }

  #vml(v: Element, l: number, a: number, onde: Onde, ole?: Element): HTMLElement {
    const figura = nome(v) === "v:image" ? v : filho(v, "v:imagedata");
    if (figura) {
      const corte = ["cropleft", "croptop", "cropright", "cropbottom"].map((q) => ((t) => (t?.endsWith("f") ? parseFloat(t) / 65_536 : (numero(t) ?? 0)))(figura.getAttribute(q)));
      const feita = this.imagem(this.#ligada(onde.parte, atrDe(figura, "r:id")), l, a, corte, v.getAttribute("alt") ?? "");
      if (feita.dataset.falta && ole && deFormula(ole)) feita.dataset.falta = "formula";
      return feita;
    }
    const caixa = this.#div(l, a);
    const s = estiloEscrito(v);
    const giro = numero(s.get("rotation")) ?? 0;
    // No desenho antigo, a forma gira e o texto de dentro fica de pé.
    const virar = <T extends HTMLElement | SVGElement>(e: T): T => {
      if (giro) e.style.transform = `rotate(${Math.abs(giro) > 360 ? giro / 65_536 : giro}deg)`;
      return e;
    };
    const nao = (q: string) => /^(f|false|0)$/i.test(v.getAttribute(q) ?? "");
    const letreiro = filho(v, "v:textpath")?.getAttribute("string");
    const dentro = nao("filled") ? null : (solta(v.getAttribute("fillcolor")) ?? (letreiro ? "#000000" : "#ffffff"));
    const parte = (t: string | null | undefined) => (t ? (t.endsWith("f") ? parseFloat(t) / 65_536 : (numero(t) ?? 1)) : 1);
    const opaca = parte(filho(v, "v:fill")?.getAttribute("opacity"));
    if (letreiro) {
      caixa.append(this.#letreiro(letreiro, estiloEscrito(filho(v, "v:textpath")!), l, a, dentro ?? "#000000", opaca));
      return virar(caixa);
    }
    if (nome(v) === "v:group") {
      const [ox, oy] = (v.getAttribute("coordorigin") ?? "0,0").split(",").map(Number) as [number, number];
      const [cl, ca] = (v.getAttribute("coordsize") ?? "1000,1000").split(",").map(Number) as [number, number];
      for (const f of filhos(v).filter((x) => ANTIGA.test(nome(x)))) {
        const fs = estiloEscrito(f);
        const q = (n: string) => numero(fs.get(n)) ?? 0;
        const pontas = pontasDe(f, (t) => numero(t) ?? 0);
        const [x, y, fl, fa] = pontas ? [pontas.x, pontas.y, pontas.largura, pontas.altura] : [q("left"), q("top"), q("width"), q("height")];
        const feito = this.#vml(f, (fl! / cl) * l, (fa! / ca) * a, onde);
        feito.style.position = "absolute";
        feito.style.left = px(((x! - ox) / cl) * l);
        feito.style.top = px(((y! - oy) / ca) * a);
        caixa.append(feito);
      }
      return virar(caixa);
    }
    const cor = nao("stroked") ? null : (solta(v.getAttribute("strokecolor")) ?? "#000000");
    const risco = filho(v, "v:stroke");
    const ponta = (q: string) => !/^(|none)$/.test(risco?.getAttribute(q) ?? "");
    const traco = cor ? { cor, opaca: 1, largura: pontos(v.getAttribute("strokeweight")) ?? 0.75, tracejado: /dash|dot/i.test(risco?.getAttribute("dashstyle") ?? "") ? "4 3" : undefined, pontas: { comeco: ponta("startarrow"), fim: ponta("endarrow") } } : null;
    const forma = contornoAntigo(v, l, a);
    // O 75 é o lugar de uma figura: vazio, não desenha nada.
    const lugar = /_t75$/.test(v.getAttribute("type") ?? "");
    if (lugar && ole) caixa.dataset.falta = deFormula(ole) ? "formula" : "figura";
    const foto = filho(v, "v:fill");
    if (foto && !nao("filled") && /^(frame|tile)$/.test(foto.getAttribute("type") ?? "") && !lugar) {
      const cheia = this.imagem(this.#ligada(onde.parte, atrDe(foto, "r:id")), l, a);
      const recorte = contornoAntigo(v, l * 10, a * 10);
      if (recorte && !recorte.aberta) cheia.style.clipPath = `path("${recorte.d}")`;
      cheia.style.position = "absolute";
      caixa.append(virar(cheia));
    }
    if (!forma && !lugar && !filho(v, "v:textbox")) caixa.dataset.falta = "desenho";
    if (!lugar && (forma || filho(v, "v:textbox"))) {
      const desenho = virar(this.#svg(forma ?? { d: `M0 0H${l}V${a}H0Z` }, l, a, { dentro: caixa.childElementCount ? null : dentro, opaca, traco }));
      const [de, ate] = nome(v) === "v:line" ? ["from", "to"].map((q) => (v.getAttribute(q) ?? "0,0").split(",").map((t) => parseFloat(t) || 0)) : [[0, 0], [1, 1]];
      const vira = [ate![0]! < de![0]!, ate![1]! < de![1]!].map((x, i) => x !== (s.get("flip") ?? "").includes(i ? "y" : "x"));
      if (vira[0] || vira[1]) desenho.style.transform = `${desenho.style.transform} scale(${vira[0] ? -1 : 1},${vira[1] ? -1 : 1})`;
      desenho.style.transformOrigin = "50% 50%";
      caixa.append(desenho);
    }
    const quadro = filho(v, "v:textbox");
    const texto = filho(quadro, "w:txbxContent");
    const segue = /mso-next-textbox:\s*#([^;]+)/.exec(quadro?.getAttribute("style") ?? "")?.[1]?.trim();
    if (quadro) {
      const recuos = (quadro!.getAttribute("inset") ?? "").split(",").map((x) => (x.trim() ? pontos(x.trim().replace(/^(-?[\d.]+)$/, "$1px")) : null));
      const [e = null, c = null, d = null, b = null] = recuos;
      const m = miolo(nome(v) === "v:oval" || /_t(3|120)$/.test(v.getAttribute("type") ?? "") ? "ellipse" : "rect");
      const dentroDela = this.#caixaDeTexto(l, a, [(c ?? 3.6) + m[0] * a, (d ?? 7.2) + m[1] * l, (b ?? 3.6) + m[2] * a, (e ?? 7.2) + m[3] * l], { middle: "ctr", bottom: "b" }[s.get("v-text-anchor") ?? ""] ?? "t", /vertical/.test(quadro!.getAttribute("style") ?? "") ? (/bottom-to-top/.test(quadro!.getAttribute("style") ?? "") ? "vert270" : "vert") : "horz");
      if (texto) this.#m.encher(dentroDela.texto, texto, { ...onde, largura: dentroDela.largura, lugar: "caixa", letra: undefined, paragrafo: undefined, naTabela: false, escuro: false });
      // A que não está ligada a nenhuma aponta para ela mesma.
      const id = v.getAttribute("id") ?? "";
      this.#ligar(dentroDela.e, onde, id, segue === id ? undefined : segue, /mso-fit-shape-to-text:\s*t/.test(quadro.getAttribute("style") ?? ""));
      caixa.append(dentroDela.e);
    }
    return caixa;
  }

  /** Uma marca d'água escrita ("CÓPIA"): o texto se estica até encher a caixa. */
  #letreiro(texto: string, s: Map<string, string>, l: number, a: number, cor: string, opaca: number): SVGElement {
    const svg = this.#s("svg", { viewBox: `0 0 ${l} ${a}`, preserveAspectRatio: "none" });
    svg.style.cssText = `position:absolute;left:0;top:0;width:${px(l)};height:${px(a)};overflow:visible`;
    const fonte = (s.get("font-family") ?? "Calibri").replace(/["&]|quot;/g, "");
    const linhas = texto.split(/\r?\n/);
    const alto = a / linhas.length;
    linhas.forEach((t, i) => {
      const e = this.#s("text", { x: 0, y: alto * (i + 0.8), textLength: l, lengthAdjust: "spacingAndGlyphs", "font-size": alto * 0.95, fill: cor, "fill-opacity": opaca });
      e.style.fontFamily = this.#m.letras.familia(fonte);
      if (/bold/.test(s.get("font-weight") ?? "")) e.style.fontWeight = "700";
      if (/italic/.test(s.get("font-style") ?? "")) e.style.fontStyle = "italic";
      e.textContent = t;
      svg.append(e);
    });
    return svg;
  }
}
