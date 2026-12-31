// Percorre os pedidos de desenho de uma página e anota o que cada um põe nela: letras, traços, fundos, imagens.
//
// Por que não o getTextContent do PDF.js: ele não diz a cor, nem de que letra é cada trecho com certeza, nem que
// traços e imagens estão em volta. Aqui tudo sai da mesma passada, com as mesmas medidas.
import type { FolhaPdf, ModuloPdfJs } from "./pdfjs.ts";
import { acentuar, ehAcento, letraDoPdf, traduzir } from "./letras.ts";
import type { Caixa, Desenho, Fundo, ImagemLida, LetraLida, Pedaco, Traco } from "./tipos.ts";
import { altura, area, caixaDo, intersecao, largura } from "./tipos.ts";

type Matriz = [number, number, number, number, number, number];
const vezes = (m: Matriz, n: ArrayLike<number>): Matriz => [
  m[0] * n[0]! + m[2] * n[1]!,
  m[1] * n[0]! + m[3] * n[1]!,
  m[0] * n[2]! + m[2] * n[3]!,
  m[1] * n[2]! + m[3] * n[3]!,
  m[0] * n[4]! + m[2] * n[5]! + m[4],
  m[1] * n[4]! + m[3] * n[5]! + m[5],
];
const ponto = (m: Matriz, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function caixaPela(m: Matriz, x1: number, y1: number, x2: number, y2: number): Caixa {
  const ps = [ponto(m, x1, y1), ponto(m, x2, y1), ponto(m, x1, y2), ponto(m, x2, y2)];
  const xs = ps.map((p) => p[0]);
  const ys = ps.map((p) => p[1]);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

interface FonteDoPdf {
  name?: string;
  fontMatrix?: number[];
  isType3Font?: boolean;
  vertical?: boolean;
  loadedName?: string;
  /** Não veio no PDF: quem desenha é uma do computador. */
  missingFile?: boolean;
  /** Numa letra feita de desenhos, os pedidos de cada uma. */
  charProcOperatorList?: Map<string, ListaDePedidos>;
}
interface Sinal {
  unicode: string;
  originalCharCode?: number;
  width: number;
  isSpace?: boolean;
  vmetric?: number[];
  fontChar?: string;
  /** Sem isto, o PDF.js não a desenha. */
  isInFont?: boolean;
  operatorListId?: string;
}

interface Estado {
  ctm: Matriz;
  corte: Caixa;
  pinta: string | null;
  risca: string | null;
  alfaPinta: number;
  alfaRisca: number;
  grossura: number;
  fonte: FonteDoPdf | null;
  letra: LetraLida;
  tamanho: number;
  direcao: number;
  entreLetras: number;
  entrePalavras: number;
  escalaH: number;
  entrelinha: number;
  sobe: number;
  modo: number;
}

export interface Desenhado {
  textos: Pedaco[];
  tracos: Traco[];
  fundos: Fundo[];
  desenhos: Desenho[];
  imagens: ImagemLida[];
  /** Os pedidos de cada anotação da pessoa, do primeiro ao último. */
  anotacoes: Map<string, [number, number]>;
  /** Quantos pedidos a página tem. Zero em página em branco, ou que não se conseguiu ler. */
  pedidos: number;
  /** Para onde aponta a maior parte do texto, em graus. */
  giroDoTexto: 0 | 90 | 180 | 270;
  /** As letras que a página desenha e de que nada se escreveu, uma vez cada. Quase sempre é o espaço; quando não é, faltou texto. */
  mudas: LetraMuda[];
}

export interface LetraMuda {
  /** O nome com que o navegador conhece a letra, e o sinal dela. */
  letra: string;
  sinal: string;
  /** Já se sabe que tem tinta. */
  pinta?: true;
}

export interface ListaDePedidos {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

const SEM_LETRA: LetraLida = { nome: "", negrito: false, italico: false, serifa: false, mono: false };

/** A cor como aparece no papel branco, já descontada a transparência. */
function corNoPapel(cor: string, alfa: number): string {
  const n = Number.parseInt(cor.slice(1), 16);
  const canal = (d: number) => Math.round(((n >> d) & 255) * alfa + 255 * (1 - alfa));
  return [16, 8, 0].map((d) => canal(d).toString(16).padStart(2, "0")).join("");
}

export interface ComoLer {
  /** Diz se a anotação entra como texto da página (campo de formulário, caixa de texto). */
  anotacaoComTexto: (id: string) => boolean;
  camadaVisivel: (camada: unknown) => boolean;
}

export function percorrer(pdfjs: ModuloPdfJs, folha: FolhaPdf, lista: ListaDePedidos, inicial: number[], tamanhoDaFolha: { largura: number; altura: number }, como: ComoLer): Desenhado {
  const { OPS } = pdfjs;
  const folhaInteira: Caixa = { x1: 0, y1: 0, x2: tamanhoDaFolha.largura, y2: tamanhoDaFolha.altura };
  const comeco = inicial as Matriz;
  const novo = (): Estado => ({
    ctm: comeco, corte: folhaInteira, pinta: "#000000", risca: "#000000", alfaPinta: 1, alfaRisca: 1, grossura: 1, fonte: null, letra: SEM_LETRA,
    tamanho: 0, direcao: 1, entreLetras: 0, entrePalavras: 0, escalaH: 1, entrelinha: 0, sobe: 0, modo: 0,
  });
  let e = novo();
  const pilha: Estado[] = [];
  const guardar = () => pilha.push({ ...e });
  const voltar = () => {
    const antes = pilha.pop();
    if (antes) e = antes;
  };

  const saida: Desenhado = { textos: [], tracos: [], fundos: [], desenhos: [], imagens: [], anotacoes: new Map(), pedidos: lista.fnArray.length, giroDoTexto: 0, mudas: [] };
  const mudas = new Set<string>();
  const anotarMuda = (f: FonteDoPdf, s: Sinal) => {
    const chave = `${f.loadedName} ${s.fontChar} ${s.operatorListId}`;
    if (!f.loadedName || f.missingFile || !(s.isInFont || f.isType3Font) || mudas.has(chave)) return;
    mudas.add(chave);
    const pedidos = f.isType3Font ? f.charProcOperatorList?.get(s.operatorListId ?? "") : undefined;
    const pinta = !!pedidos && Array.from(pedidos.fnArray).some((fn) => fn === OPS.constructPath || fn === OPS.showText || (fn >= OPS.paintImageMaskXObject && fn <= OPS.paintSolidColorImageMask));
    if (!f.isType3Font || pinta) saida.mudas.push({ letra: f.loadedName, sinal: s.fontChar ?? "", ...(pinta ? { pinta } : {}) });
  };
  const marcas: { marca: string | null; enfeite: boolean; escondida: boolean }[] = [];
  let marca: string | null = null;
  let enfeite = false;
  let escondida = false;
  const refazMarcas = () => {
    marca = null;
    for (const m of marcas) if (m.marca !== null) marca = m.marca;
    enfeite = marcas.some((m) => m.enfeite);
    escondida = marcas.some((m) => m.escondida);
  };
  let mascara = 0; // Dentro de um grupo que só serve de máscara, nada aparece.
  const grupos: boolean[] = [];
  let cortar = false;
  let anotacao: { id: string; inicio: number; pilha: Estado[]; e: Estado; soTexto: boolean } | null = null;

  // ---- As letras ----
  let tm: Matriz = [1, 0, 0, 1, 0, 0];
  let x = 0;
  let y = 0;
  let linhaX = 0;
  let linhaY = 0;
  let aberto: Pedaco | null = null;
  let espaco = false;
  let porEscrever: { c: string; de: number; ate: number; base: number; op: number } | null = null; // Um acento à espera da letra dele.
  const porTexto = new Map<string, Pedaco[]>();
  const quantos = [0, 0, 0, 0];

  function fecharPedaco() {
    const p = aberto;
    aberto = null;
    espaco = false;
    if (!p) return;
    // O negrito de mentira escreve duas vezes, quase no mesmo lugar.
    const iguais = porTexto.get(p.texto);
    const dobra = iguais?.find((q) => Math.abs(q.base - p.base) < p.tamanho * 0.12 && Math.abs(q.xs[0]! - p.xs[0]!) < p.tamanho * 0.12 && Math.abs(q.tamanho - p.tamanho) < 0.5);
    if (dobra) {
      if (dobra.invisivel && !p.invisivel) Object.assign(dobra, p);
      else if (Math.abs(dobra.xs[0]! - p.xs[0]!) > 0.05 && dobra.cor === p.cor) dobra.letra = { ...dobra.letra, negrito: true };
      return;
    }
    if (iguais) iguais.push(p);
    else porTexto.set(p.texto, [p]);
    saida.textos.push(p);
  }

  function escreverLetra(c: string, de: number, ate: number, base: number, tamanho: number, torto: boolean, inclinada: boolean, op: number, angulo = 0) {
    const cor = e.modo === 1 || e.modo === 5 ? e.risca : e.pinta;
    const alfa = e.modo === 1 || e.modo === 5 ? e.alfaRisca : e.alfaPinta;
    const invisivel = e.modo === 3 || e.modo === 7 || alfa < 0.02;
    const corFinal = corNoPapel(cor ?? "#000000", alfa);
    const letra = (inclinada && !e.letra.italico) || (e.modo === 2 && !e.letra.negrito) ? { ...e.letra, italico: e.letra.italico || inclinada, negrito: e.letra.negrito || e.modo === 2 } : e.letra;
    const p = aberto;
    const vao = p ? de - p.xs[p.xs.length - 1]! : 0;
    const mesmaLetra = !!p && (p.letra === letra || (p.letra.nome === letra.nome && p.letra.negrito === letra.negrito && p.letra.italico === letra.italico));
    const continua = p && mesmaLetra && Math.abs(p.tamanho - tamanho) < 0.05 && p.cor === corFinal && p.marca === marca && !!p.torto === torto && !!p.invisivel === invisivel && Math.abs(p.base - base) < tamanho * 0.03 && vao > -tamanho * 0.4 && vao < tamanho * 0.9;
    if (!continua) {
      fecharPedaco();
      aberto = { texto: "", xs: [de], base, tamanho, letra, cor: corFinal, marca, op };
      if (enfeite) aberto.enfeite = true;
      if (torto) [aberto.torto, aberto.angulo] = [true, angulo];
      if (invisivel) aberto.invisivel = true;
    } else {
      if (op !== p.op && p.outrosOps?.at(-1) !== op) (p.outrosOps ??= []).push(op);
      if (espaco || vao > tamanho * 0.15) {
        p.texto += " ";
        p.xs.push(Math.max(de, p.xs[p.xs.length - 1]!));
      }
    }
    espaco = false;
    const q = aberto!;
    // Uma letra do PDF pode valer mais de uma ("ﬁ"): a largura se divide.
    for (let i = 0; i < c.length; i++) q.xs.push(Math.max(q.xs[q.xs.length - 1]!, de + ((ate - de) * (i + 1)) / c.length));
    q.texto += c;
  }

  function escrever(sinais: (Sinal | number)[], op: number) {
    const f = e.fonte;
    if (!f || !e.tamanho) return;
    const visto = !escondida && !mascara && !(anotacao && !anotacao.soTexto);
    const porMil = e.tamanho * (f.fontMatrix?.[0] || 0.001);
    const h = e.escalaH * e.direcao;
    const m = vezes(e.ctm, tm);
    const escalaX = Math.hypot(m[0], m[1]) || 1;
    const alto = Math.abs(m[0] * m[3] - m[1] * m[2]) / escalaX; // Quanto vale 1 de altura, sem contar a inclinação.
    let tamanho = e.tamanho * alto;
    if (f.isType3Font) tamanho = e.tamanho * alto * Math.min(1.5, Math.abs((f.fontMatrix?.[3] || 0.001) * 1000)) || tamanho;
    const angulo = Math.atan2(m[1] * h, m[0] * h);
    const quarto = Math.round(angulo / (Math.PI / 2));
    const reto = Math.abs(angulo - quarto * (Math.PI / 2)) < 0.02;
    const torto = quarto !== 0 || !reto;
    const inclinada = Math.abs((m[0] * m[2] + m[1] * m[3]) / (escalaX * escalaX)) > 0.12;
    for (const s of sinais) {
      if (typeof s === "number") {
        if (f.vertical) y += (s * e.tamanho) / 1000;
        else x -= ((s * e.tamanho) / 1000) * h;
        continue;
      }
      const folgas = (s.isSpace ? e.entrePalavras : 0) + e.entreLetras;
      const anda = f.vertical ? -(s.vmetric?.[0] ?? -s.width) * porMil : s.width * porMil * h;
      const [ax, ay] = ponto(m, x, y + e.sobe);
      if (f.vertical) y -= Math.abs(anda) + folgas;
      const xFim = f.vertical ? x + e.tamanho : x + anda;
      if (!f.vertical) x += anda + folgas * h;
      const [bx] = ponto(m, xFim, y + e.sobe);
      if (!visto) continue;
      const c = traduzir(s.unicode, e.letra, s.originalCharCode);
      if (!c.trim() && e.modo !== 3 && e.modo !== 7) anotarMuda(f, s);
      if (!c) continue;
      if (c.trim() === "") {
        espaco = true;
        continue;
      }
      if (!torto || reto) quantos[((quarto % 4) + 4) % 4]! += 1;
      const de = torto ? ax : Math.min(ax, bx);
      const ate = torto ? ax + Math.abs(anda) * escalaX : Math.max(ax, bx);
      const meio = torto ? de : (de + ate) / 2;
      const dentro = (k: Caixa) => meio >= k.x1 - 1 && meio <= k.x2 + 1 && ay - tamanho * 0.3 >= k.y1 - 1 && ay - tamanho * 0.3 <= k.y2 + 1;
      if (!dentro(folhaInteira) || (!torto && !dentro(e.corte))) continue;

      // O acento que o LaTeX desenha por cima, ou por baixo, da vogal.
      if (porEscrever) {
        const a = porEscrever;
        porEscrever = null;
        const sobre = Math.min(a.ate, ate) - Math.max(a.de, de);
        const junta = sobre > (a.ate - a.de) * 0.4 && Math.abs(a.base - ay) < tamanho * 0.5 ? acentuar(a.c, c) : null;
        if (junta) {
          escreverLetra(junta, de, ate, ay, tamanho, torto, inclinada, op, angulo);
          // O acento e a letra podem vir em pedidos separados: sem o dele, o desenho sairia sem o acento.
          if (a.op !== op) (aberto!.outrosOps ??= []).unshift(a.op);
          continue;
        }
        escreverLetra(a.c, a.de, a.ate, a.base, tamanho, torto, inclinada, a.op, angulo);
      }
      if (ehAcento(c)) {
        const p = aberto as Pedaco | null;
        const ultima = p?.texto.length ? p.texto[p.texto.length - 1]! : "";
        const sobre = p ? Math.min(p.xs[p.xs.length - 1]!, ate) - Math.max(p.xs[p.xs.length - 2]!, de) : 0;
        const junta = p && !espaco && sobre > (ate - de) * 0.4 ? acentuar(c, ultima) : null;
        if (junta) p!.texto = p!.texto.slice(0, -1) + junta;
        else porEscrever = { c, de, ate, base: ay, op };
        continue;
      }
      escreverLetra(c, de, ate, ay, tamanho, torto, inclinada, op, angulo);
    }
    if (porEscrever) {
      const seguinte = lista.fnArray[op + 1];
      if (seguinte === OPS.endText) {
        escreverLetra(porEscrever.c, porEscrever.de, porEscrever.ate, porEscrever.base, tamanho, torto, inclinada, porEscrever.op, angulo);
        porEscrever = null;
      }
    }
  }

  // ---- Os desenhos ----
  const some = () => escondida || mascara > 0 || (anotacao !== null && !anotacao.soTexto);
  const naFolha = (c: Caixa): Caixa | null => {
    const v = intersecao(intersecao(c, e.corte), folhaInteira);
    return v.x2 - v.x1 > -0.01 && v.y2 - v.y1 > -0.01 ? v : null;
  };

  function umCaminho(pontos: [number, number][], curvo: boolean, retas: number, fechado: boolean, pinta: boolean, risca: boolean, op: number) {
    if (!pontos.length) return;
    const xs = pontos.map((p) => p[0]);
    const ys = pontos.map((p) => p[1]);
    const inteira: Caixa = { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
    const c = naFolha(inteira);
    if (!c) return;
    const l = c.x2 - c.x1;
    const a = c.y2 - c.y1;
    const reto = !curvo && pontos.every((p, i) => i === 0 || Math.abs(p[0] - pontos[i - 1]![0]) < 0.3 || Math.abs(p[1] - pontos[i - 1]![1]) < 0.3);
    const caixote = reto && pontos.length >= 4 && pontos.length <= 6 && pontos.every((p) => (Math.abs(p[0] - inteira.x1) < 0.4 || Math.abs(p[0] - inteira.x2) < 0.4) && (Math.abs(p[1] - inteira.y1) < 0.4 || Math.abs(p[1] - inteira.y2) < 0.4));
    // Um retângulo de cantos redondos: todos os pontos estão na borda da caixa dele, e quase tudo é reta.
    const redondo = curvo && l > 12 && a > 12 && retas > (largura(inteira) + altura(inteira)) && pontos.every((p) => Math.min(Math.abs(p[0] - inteira.x1), Math.abs(p[0] - inteira.x2), Math.abs(p[1] - inteira.y1), Math.abs(p[1] - inteira.y2)) < 0.4 + Math.min(l, a) * 0.04);
    if (pinta) {
      const cor = e.pinta === null ? null : corNoPapel(e.pinta, e.alfaPinta);
      if (e.alfaPinta < 0.02) return;
      if (caixote && cor !== null) {
        // Um retângulo muito fino é um traço: é assim que muitos programas desenham as bordas.
        if (Math.min(l, a) <= 2.2 && Math.max(l, a) > 4) {
          if (cor !== "ffffff") saida.tracos.push(l > a ? { x1: c.x1, x2: c.x2, y1: (c.y1 + c.y2) / 2, y2: (c.y1 + c.y2) / 2, grossura: a, cor, op, marca } : { x1: (c.x1 + c.x2) / 2, x2: (c.x1 + c.x2) / 2, y1: c.y1, y2: c.y2, grossura: l, cor, op, marca });
        } else saida.fundos.push({ ...c, cor, op, marca });
      } else saida.desenhos.push({ ...c, op, marca, ...(redondo && cor !== null ? { redondo: { cor, linha: null } } : {}) });
      if (!risca) return;
    }
    if (!risca || e.alfaRisca < 0.02) return;
    const cor = corNoPapel(e.risca ?? "#000000", e.alfaRisca);
    const grossura = Math.max(0.1, e.grossura * Math.sqrt(Math.abs(e.ctm[0] * e.ctm[3] - e.ctm[1] * e.ctm[2])));
    if (cor === "ffffff") {
      // Um traço branco fino só separa; um grosso é desenho: as ruas de um mapa.
      if (grossura > 4) saida.desenhos.push({ ...(naFolha({ x1: inteira.x1 - grossura / 2, y1: inteira.y1 - grossura / 2, x2: inteira.x2 + grossura / 2, y2: inteira.y2 + grossura / 2 }) ?? c), op, marca, branco: true });
      return;
    }
    if (reto && (pontos.length === 2 || caixote) && grossura < 6) {
      const ps = caixote && fechado ? [...pontos, pontos[0]!] : pontos;
      for (let i = 1; i < ps.length; i++) {
        const [p, q] = [ps[i - 1]!, ps[i]!];
        const t = naFolha({ x1: Math.min(p[0], q[0]), y1: Math.min(p[1], q[1]), x2: Math.max(p[0], q[0]), y2: Math.max(p[1], q[1]) });
        if (!t || Math.max(t.x2 - t.x1, t.y2 - t.y1) < 1) continue;
        const deitado = t.x2 - t.x1 > t.y2 - t.y1;
        saida.tracos.push(deitado ? { x1: t.x1, x2: t.x2, y1: t.y1, y2: t.y1, grossura, cor, op, marca } : { x1: t.x1, x2: t.x1, y1: t.y1, y2: t.y2, grossura, cor, op, marca });
      }
    } else saida.desenhos.push({ ...c, op, marca, ...(redondo ? { redondo: { cor: null, linha: { cor, grossura } } } : {}) });
  }

  function caminho(como: number, dados: ArrayLike<number> | null | undefined, limites: ArrayLike<number> | null | undefined, op: number) {
    if (cortar) {
      cortar = false;
      if (limites && Number.isFinite(limites[0]!)) e.corte = intersecao(e.corte, caixaPela(e.ctm, limites[0]!, limites[1]!, limites[2]!, limites[3]!));
    }
    const pinta = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(como as never);
    const risca = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(como as never);
    if ((!pinta && !risca) || some() || !dados || anotacao) return;
    const sempreFecha = como === OPS.closeStroke || como === OPS.closeFillStroke || como === OPS.closeEOFillStroke;
    let pontos: [number, number][] = [];
    let curvo = false;
    let fechado = false;
    let retas = 0;
    const solta = () => {
      if (pontos.length > 1) umCaminho(pontos, curvo, retas, fechado || sempreFecha, pinta, risca, op);
      pontos = [];
      curvo = false;
      fechado = false;
      retas = 0;
    };
    for (let i = 0; i < dados.length; ) {
      const cod = dados[i++]!;
      if (cod === 0) {
        solta();
        pontos.push(ponto(e.ctm, dados[i]!, dados[i + 1]!));
        i += 2;
      } else if (cod === 1) {
        const [de, ate] = [pontos.at(-1), ponto(e.ctm, dados[i]!, dados[i + 1]!)];
        if (de) retas += Math.hypot(ate[0] - de[0], ate[1] - de[1]);
        pontos.push(ate);
        i += 2;
      } else if (cod === 2 || cod === 3) {
        const n = cod === 2 ? 6 : 4;
        curvo = true;
        for (let k = 0; k < n; k += 2) pontos.push(ponto(e.ctm, dados[i + k]!, dados[i + k + 1]!));
        i += n;
      } else fechado = true;
    }
    solta();
  }

  function imagem(m: Matriz, pw: number, ph: number, op: number) {
    if (some() || anotacao || e.alfaPinta < 0.02) return;
    const c = naFolha(caixaPela(m, 0, 0, 1, 1));
    if (!c || area(c) < 1) return;
    const inteira = caixaPela(m, 0, 0, 1, 1);
    const densidade = Math.sqrt((Math.max(1, pw) * Math.max(1, ph)) / Math.max(1, area(inteira)));
    saida.imagens.push({ ...c, op, marca, densidade });
  }

  const n = lista.fnArray.length;
  for (let i = 0; i < n; i++) {
    const fn = lista.fnArray[i]!;
    const a = (lista.argsArray[i] ?? []) as never[] & Record<number, never>;
    switch (fn) {
      case OPS.save:
        guardar();
        break;
      case OPS.restore:
        voltar();
        break;
      case OPS.transform:
        e.ctm = vezes(e.ctm, a);
        break;
      case OPS.setLineWidth:
        e.grossura = a[0];
        break;
      case OPS.setGState:
        for (const [nome, valor] of a[0] as [string, never][]) {
          if (nome === "LW") e.grossura = valor;
          else if (nome === "ca") e.alfaPinta = valor;
          else if (nome === "CA") e.alfaRisca = valor;
          else if (nome === "Font") definirFonte(valor[0], valor[1]);
        }
        break;
      case OPS.setFillRGBColor:
        e.pinta = a[0];
        break;
      case OPS.setStrokeRGBColor:
        e.risca = a[0];
        break;
      case OPS.setFillColorN:
      case OPS.setFillTransparent:
        e.pinta = null;
        break;
      case OPS.setStrokeColorN:
      case OPS.setStrokeTransparent:
        e.risca = null;
        break;
      case OPS.clip:
      case OPS.eoClip:
        cortar = true;
        break;
      case OPS.constructPath:
        caminho(a[0], (a[1] as ArrayLike<number>[] | null)?.[0], a[2], i);
        break;
      case OPS.rawFillPath:
        break;
      case OPS.shadingFill:
        if (!some() && !anotacao) {
          const c = naFolha(e.corte);
          if (c) saida.desenhos.push({ ...c, op: i, marca });
        }
        break;

      case OPS.beginText:
        tm = [1, 0, 0, 1, 0, 0];
        x = y = linhaX = linhaY = 0;
        break;
      case OPS.setCharSpacing:
        e.entreLetras = a[0];
        break;
      case OPS.setWordSpacing:
        e.entrePalavras = a[0];
        break;
      case OPS.setHScale:
        e.escalaH = a[0] / 100;
        break;
      case OPS.setLeading:
        e.entrelinha = -a[0];
        break;
      case OPS.setTextRise:
        e.sobe = a[0];
        break;
      case OPS.setTextRenderingMode:
        e.modo = a[0];
        break;
      case OPS.setFont:
        definirFonte(a[0], a[1]);
        break;
      case OPS.setLeadingMoveText:
        e.entrelinha = a[1];
        x = linhaX += a[0];
        y = linhaY += a[1];
        break;
      case OPS.moveText:
        x = linhaX += a[0];
        y = linhaY += a[1];
        break;
      case OPS.setTextMatrix:
        tm = [...(a[0] as Matriz)];
        x = y = linhaX = linhaY = 0;
        break;
      case OPS.nextLine:
        x = linhaX;
        y = linhaY += e.entrelinha;
        break;
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
        x = linhaX;
        y = linhaY += e.entrelinha;
        escrever((fn === OPS.nextLineShowText ? a[0] : a[2]) as (Sinal | number)[], i);
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        escrever(a[0] as (Sinal | number)[], i);
        break;

      case OPS.beginMarkedContent:
      case OPS.beginMarkedContentProps: {
        const dados = a[1] as unknown;
        marcas.push({ marca: typeof dados === "number" ? String(dados) : null, enfeite: a[0] === ("Artifact" as never), escondida: a[0] === ("OC" as never) && !como.camadaVisivel(dados) });
        refazMarcas();
        break;
      }
      case OPS.endMarkedContent:
        marcas.pop();
        refazMarcas();
        break;

      case OPS.paintFormXObjectBegin:
        guardar();
        if (a[0]) e.ctm = vezes(e.ctm, a[0]);
        if (a[1]) e.corte = intersecao(e.corte, caixaPela(e.ctm, a[1][0], a[1][1], a[1][2], a[1][3]));
        break;
      case OPS.paintFormXObjectEnd:
        voltar();
        break;
      case OPS.beginGroup: {
        const g = a[0] as { matrix?: number[]; bbox?: number[]; smask?: unknown };
        guardar();
        if (g.matrix) e.ctm = vezes(e.ctm, g.matrix);
        if (g.bbox) e.corte = intersecao(e.corte, caixaPela(e.ctm, g.bbox[0]!, g.bbox[1]!, g.bbox[2]!, g.bbox[3]!));
        grupos.push(!!g.smask);
        if (g.smask) mascara++;
        break;
      }
      case OPS.endGroup:
        if (grupos.pop()) mascara--;
        voltar();
        break;

      case OPS.beginAnnotation: {
        fecharPedaco();
        const id = a[0] as string;
        anotacao = { id, inicio: i, pilha: pilha.splice(0), e, soTexto: como.anotacaoComTexto(id) };
        e = novo();
        if (a[2]) e.ctm = vezes(e.ctm, a[2]);
        if (a[3]) e.ctm = vezes(e.ctm, a[3]);
        break;
      }
      case OPS.endAnnotation:
        fecharPedaco();
        if (anotacao) {
          saida.anotacoes.set(anotacao.id, [anotacao.inicio, i]);
          pilha.splice(0, pilha.length, ...anotacao.pilha);
          e = anotacao.e;
          anotacao = null;
        }
        break;

      case OPS.paintImageXObject:
        imagem(e.ctm, a[1], a[2], i);
        break;
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject: {
        const img = a[0] as { width: number; height: number };
        imagem(e.ctm, img.width, img.height, i);
        break;
      }
      case OPS.paintImageXObjectRepeat: {
        const lugares = a[3] as ArrayLike<number>;
        for (let k = 0; k < lugares.length; k += 2) imagem(vezes(e.ctm, [a[1], 0, 0, a[2], lugares[k]!, lugares[k + 1]!]), 200, 200, i);
        break;
      }
      case OPS.paintImageMaskXObjectRepeat: {
        const lugares = a[5] as ArrayLike<number>;
        for (let k = 0; k < lugares.length; k += 2) imagem(vezes(e.ctm, [a[1], a[2], a[3], a[4], lugares[k]!, lugares[k + 1]!]), 200, 200, i);
        break;
      }
      case OPS.paintInlineImageXObjectGroup:
        for (const parte of a[1] as { transform: number[]; w: number; h: number }[]) imagem(vezes(e.ctm, parte.transform), parte.w, parte.h, i);
        break;
      case OPS.paintImageMaskXObjectGroup:
        for (const parte of a[0] as { transform: number[]; width: number; height: number }[]) imagem(vezes(e.ctm, parte.transform), parte.width, parte.height, i);
        break;
      case OPS.paintSolidColorImageMask: {
        const c = some() || anotacao ? null : naFolha(caixaPela(e.ctm, 0, 0, 1, 1));
        if (c && e.pinta) umCaminho([[c.x1, c.y1], [c.x2, c.y1], [c.x2, c.y2], [c.x1, c.y2]], false, 0, true, true, false, i);
        break;
      }
    }
  }
  fecharPedaco();

  function definirFonte(id: string, tamanho: number) {
    let f: FonteDoPdf | null = null;
    try {
      f = folha.commonObjs.has(id) ? folha.commonObjs.get(id) : null;
    } catch {
      f = null;
    }
    if (f !== e.fonte || !f) {
      e.fonte = f ?? { fontMatrix: [0.001, 0, 0, 0.001, 0, 0] };
      e.letra = letraGuardada(f);
    }
    e.tamanho = Math.abs(tamanho);
    e.direcao = tamanho < 0 ? -1 : 1;
  }

  saida.textos = saida.textos.filter((p) => p.texto.trim() !== "" && Number.isFinite(p.base) && area(caixaDo(p)) >= 0);
  const maior = quantos.indexOf(Math.max(...quantos));
  // Só gira quando quase tudo está de lado: um nome de eixo em pé não vira a página.
  if (maior !== 0 && quantos[maior]! > quantos[0]! * 3 + 20) saida.giroDoTexto = (maior * 90) as 90 | 180 | 270;
  return saida;
}

const guardadas = new WeakMap<object, LetraLida>();
function letraGuardada(f: FonteDoPdf | null): LetraLida {
  if (!f) return SEM_LETRA;
  let l = guardadas.get(f);
  if (!l) guardadas.set(f, (l = letraDoPdf(f)));
  return l;
}
