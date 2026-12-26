// De um parágrafo com as linhas da página a um parágrafo pronto; e de uma grade a uma tabela.
import type { Caixa, Pedaco, Traco } from "../ler/tipos.ts";
import { caixaDo, contem, juntarTodas, recortar } from "../ler/tipos.ts";
import type { Bloco, Borda, Celula, Figura, LinhaDaTabela, Paragrafo, Tabela } from "./documento.ts";
import type { TabelaDita } from "./estrutura.ts";
import type { CelulaDaGrade, Grade } from "./grades.ts";
import { fundoDa } from "./grades.ts";
import { emLinhas, fazerLinha, linhasNaOrdem, mediana, segmentar, type Linha } from "./linhas.ts";
import { emParagrafos, medir, saoLinhasSoltas, textoDaLinha, xDepoisDoMarcador, type Limites, type Marcador, type ParagrafoCru } from "./paragrafos.ts";
import type { FiguraPedida, PaginaSeparada } from "./separar.ts";
import { escreverLinhas, pontilhar, vaoDeTabulacao, Vocabulario } from "./trechos.ts";

/** `naFolha`: não está numa coluna nem numa célula, e pode passar da margem, como na página. */
export function paraFigura(f: FiguraPedida, limites: Limites, pagina: number, naFolha = false): Figura | null {
  if (!f.imagem) return null;
  const [l, a] = [f.x2 - f.x1, f.y2 - f.y1];
  const total = limites.x2 - limites.x1;
  const fora = naFolha && !f.formula && (f.x1 < limites.x1 - 3 || f.x2 > limites.x2 + 3);
  const cabe = f.solta || fora ? 1 : Math.min(1, total / l);
  const noMeio = Math.abs((f.x1 + f.x2) / 2 - (limites.x1 + limites.x2) / 2) < total * 0.03;
  const alinhamento = f.solta || fora || l > total * 0.94 ? "esquerda" : noMeio ? "centro" : f.x1 - limites.x1 > total * 0.3 && limites.x2 - f.x2 < 6 ? "direita" : "esquerda";
  const alt = [f.alt, f.palavras].filter(Boolean).join(". ");
  const recuo = fora ? f.x1 - limites.x1 : alinhamento === "esquerda" && !f.solta ? Math.max(0, Math.min(f.x1 - limites.x1, total - l * cabe)) : 0;
  const n = f.formula?.numero && fazerLinha(f.formula.numero);
  const lugar = { largura: l * cabe, altura: a * cabe, recuo: Math.abs(recuo) < 3 ? 0 : recuo, meio: (f.x1 + f.x2) / 2 - limites.x1, desce: n ? f.y2 - n.base : 0 };
  if (n) caberComONumero(lugar, f.x1 - limites.x1, { de: n.x1 - limites.x1, ate: n.x2 - limites.x1 }, total);
  const { largura, altura, meio, desce } = lugar;
  const numero = n && { trechos: escreverLinhas([n], { vocabulario: new Vocabulario() }), aEsquerda: n.x1 < f.x1, fim: Math.min(n.x2, limites.x2) - limites.x1, meio, desce };
  return { tipo: "figura", imagem: f.imagem, largura, altura, alinhamento, recuo: lugar.recuo, alt, antes: null, pagina, ...(numero ? { numero } : {}), ...(f.solta ? { solta: { x: f.x1, y: f.y1, atras: f.solta === "atras" } } : {}), ...(f.comentarios ? { comentarios: f.comentarios } : {}) };
}

/** Entre a fórmula e o número dela, no mínimo. */
const VAO_DO_NUMERO = 6;

/** A fórmula larga e o número dela dividem uma linha só no Word: se não couberem, ela anda para o lado livre e, se faltar, encolhe um pouco. */
function caberComONumero(f: { largura: number; altura: number; recuo: number; meio: number; desce: number }, x: number, n: { de: number; ate: number }, total: number): void {
  // Os algarismos da letra do Word podem ser um pouco mais largos.
  const doNumero = (n.ate - n.de) * 1.06 + VAO_DO_NUMERO;
  const [de, ate] = n.de < x ? [n.de + doNumero, total] : [0, Math.min(n.ate, total) - doNumero];
  if (x >= de && x + f.largura <= ate) return;
  const encolhe = Math.min(1, (ate - de) / f.largura);
  f.largura *= encolhe;
  f.altura *= encolhe;
  f.desce *= encolhe;
  f.recuo = Math.max(de, Math.min(x, ate - f.largura));
  f.meio = f.recuo + f.largura / 2;
}

/** A figura não pôde ser desenhada: ao menos as palavras dela ficam. */
export function palavrasDaFigura(f: FiguraPedida, corpo: number, pagina: number): Paragrafo | null {
  const palavras = [f.palavras, f.formula?.numero && textoDaLinha(fazerLinha(f.formula.numero))].filter(Boolean).join(" ");
  if (!palavras) return null;
  return { ...paragrafoVazio(pagina), trechos: [{ tipo: "texto", texto: palavras, estilo: { letra: { nome: "", negrito: false, italico: false, serifa: false, mono: false }, tamanho: corpo, cor: "000000" } }] };
}

export const paragrafoVazio = (pagina: number): Paragrafo => ({ tipo: "paragrafo", papel: "texto", nivel: 0, trechos: [], alinhamento: null, recuo: { esquerda: 0, primeira: 0 }, antes: null, entrelinha: null, pagina });

export interface Contexto {
  pagina: number;
  corpo: number;
  passo: number;
  vocabulario: Vocabulario;
}

const larguraDaPrimeira = (l: Linha) => {
  const p = l.pedacos[0]!;
  const n = p.texto.search(/\s/);
  return (n < 0 ? p.xs[p.xs.length - 1]! : p.xs[n]!) - p.xs[0]!;
};

export function paraParagrafo(cru: ParagrafoCru, limites: Limites, cx: Contexto, como: { papel?: Paragrafo["papel"]; nivel?: number; dito?: boolean } = {}): Paragrafo {
  const { linhas } = cru;
  const dir = linhas.length >= 3 ? Math.max(...linhas.map((l) => l.x2)) : limites.x2;
  const justificado = cru.alinhamento === "justificado";
  const trechos = escreverLinhas(linhas, {
    vocabulario: cx.vocabulario,
    tabulacoes: !justificado || "numero",
    // Quando o PDF diz que é um parágrafo só, uma linha que acaba antes da hora é quebra de linha da pessoa.
    quebraDepois: como.dito
      ? cru.alinhamento !== "centro" && saoLinhasSoltas(linhas) ? () => true : (i) => {
          const [a, b] = [linhas[i]!, linhas[i + 1]!];
          const sobra = dir - a.x2;
          return b.base > a.base && !/\p{L}[-\u2010\u00ad]$/u.test(textoDaLinha(a)) && cru.alinhamento !== "centro" && sobra > larguraDaPrimeira(b) + a.tamanho * 1.2 && sobra > (dir - limites.x1) * 0.12;
        }
      : cru.quebras ? (i) => cru.quebras!.includes(i) : undefined,
  });
  const p: Paragrafo = {
    tipo: "paragrafo",
    papel: como.papel ?? "texto",
    nivel: como.nivel ?? 0,
    trechos,
    alinhamento: cru.alinhamento,
    recuo: { esquerda: cru.esquerda, primeira: cru.primeira },
    antes: null,
    entrelinha: cru.passo,
    pagina: cx.pagina,
  };
  /** Onde começa o que vem depois de cada vão largo da primeira linha: é onde a tabulação para. */
  const paradasDaLinha = (quantas: number) => {
    const l = linhas[0]!;
    const xs = l.pedacos.slice(1).filter((d, i) => d.xs[0]! - l.pedacos[i]!.xs[l.pedacos[i]!.xs.length - 1]! > vaoDeTabulacao(l)).map((d) => d.xs[0]!);
    return xs.slice(0, quantas).map((x) => ({ x: x - limites.x1, pontilhada: false }));
  };
  if (pontilhar(trechos)) {
    // Em "1.1 [vão] Tipos de planta ..... 20", o vão do meio para no começo do nome: sem parada dele, iria até os pontinhos.
    const doMeio = trechos.filter((t) => t.tipo === "tab").length - 1;
    p.paradas = [...paradasDaLinha(doMeio), { x: limites.x2 - limites.x1, pontilhada: true }];
    p.alinhamento = "esquerda";
    if (p.papel === "texto") p.papel = "sumario";
  } else if (trechos.some((t) => t.tipo === "tab")) p.paradas = paradasDaLinha(justificado ? 1 : Infinity);
  return p;
}

/** Tira o marcador do começo do texto: no Word, quem o escreve é a lista. */
export function tirarMarcador(p: Paragrafo, letras: number): void {
  let falta = letras;
  while (falta > 0 && p.trechos.length) {
    const t = p.trechos[0]!;
    if (t.tipo === "formula") break;
    if (t.tipo !== "texto") {
      p.trechos.shift();
      if (t.tipo === "tab") falta--;
      continue;
    }
    if (t.texto.length <= falta) {
      falta -= t.texto.length;
      p.trechos.shift();
    } else {
      t.texto = t.texto.slice(falta);
      falta = 0;
    }
  }
  while (p.trechos[0]?.tipo === "tab") p.trechos.shift();
  const t = p.trechos[0];
  if (t?.tipo === "texto") t.texto = t.texto.replace(/^\s+/, "");
}

export interface PosicaoDoMarcador {
  marcador: Marcador;
  /** Onde começam o marcador e o texto. */
  xMarca: number;
  xTexto: number;
  /** As linhas de baixo acompanham o texto, e não o marcador. */
  pendura: boolean;
}

export function posicaoDoMarcador(cru: ParagrafoCru): PosicaoDoMarcador | null {
  if (!cru.marcador) return null;
  const l = cru.linhas[0]!;
  const xTexto = xDepoisDoMarcador(l, cru.marcador.letras);
  const resto = cru.linhas.slice(1).map((o) => o.x1);
  return { marcador: cru.marcador, xMarca: l.x1, xTexto, pendura: !resto.length || Math.min(...resto) > l.x1 + l.tamanho * 0.4 };
}

/** Um trecho escrito de uma vez pode atravessar a divisa de duas colunas: parte no espaço mais perto dela. */
function partirNasDivisas(textos: Pedaco[], xs: number[]): Pedaco[] {
  return textos.flatMap((p) => {
    const partes: Pedaco[] = [];
    let resto = p;
    for (const x of xs) {
      const fim = resto.xs[resto.xs.length - 1]!;
      if (x <= resto.xs[0]! + 2 || x >= fim - 2) continue;
      let melhor = -1;
      for (let i = 1; i < resto.texto.length - 1; i++) if (resto.texto[i] === " " && Math.abs((resto.xs[i]! + resto.xs[i + 1]!) / 2 - x) < Math.max(6, resto.tamanho * 0.8) && (melhor < 0 || Math.abs(resto.xs[i]! - x) < Math.abs(resto.xs[melhor]! - x))) melhor = i;
      if (melhor < 0) continue;
      partes.push(recortar(resto, 0, melhor));
      resto = recortar(resto, melhor + 1, resto.texto.length);
    }
    return [...partes, resto];
  });
}

interface CelulaPronta {
  g: CelulaDaGrade;
  caixa: Caixa;
  textos: Pedaco[];
}

export function tabelaDaGrade(grade: Grade, textos: Pedaco[], limites: Limites, cx: Contexto, cabecalhos?: number, figuras: FiguraPedida[] = []): Tabela {
  const { xs, ys } = grade;
  const partidos = partirNasDivisas(textos.filter((p) => !p.torto), xs.slice(1, -1));
  const tortos = textos.filter((p) => p.torto);
  let prontas: CelulaPronta[] = grade.celulas.map((g) => ({ g, caixa: { x1: xs[g.coluna]!, x2: xs[g.coluna + g.colunas]!, y1: ys[g.linha]!, y2: ys[g.linha + g.linhas]! }, textos: [] }));
  for (const p of [...partidos, ...tortos]) {
    const c = caixaDo(p);
    const [x, y] = [p.torto ? c.x1 : (c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
    // O que caiu bem na linha vai para a célula mais perto: nenhuma palavra fica de fora.
    const dela = prontas.find((k) => contem(k.caixa, x, y)) ?? prontas.reduce((a, b) => (distancia(a.caixa, x, y) <= distancia(b.caixa, x, y) ? a : b));
    dela.textos.push(p);
  }
  const alturas = ys.slice(1).map((y, i) => y - ys[i]!);
  const repartidas = repartirLinhas(prontas, alturas, ys);
  prontas = repartidas.prontas;
  const nl = repartidas.alturas.length;

  const comTexto = prontas.filter((k) => k.textos.length);
  // Do lado em que o texto encosta: num número à direita, a folga da esquerda é só o que sobrou.
  const lados = comTexto.map((k) => Math.max(0, Math.min(...Object.values(sobras(k)))));
  const lado = Math.min(12, mediana(lados));

  const folga = folgaDe(comTexto.filter((k) => k.g.linhas === 1));
  const linhas: LinhaDaTabela[] = Array.from({ length: nl }, (_, l) => {
    const daLinha = prontas.filter((k) => k.g.linha === l).sort((a, b) => a.g.coluna - b.g.coluna);
    return { altura: repartidas.alturas[l]!, cabecalho: cabecalhos !== undefined ? l < cabecalhos : false, celulas: daLinha.map((k) => celula(k, lado, folga.cima, cx, figuras.filter((f) => contem(k.caixa, (f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2)))) };
  });
  if (cabecalhos === undefined && nl > 1) linhas[0]!.cabecalho = pareceCabecalho(linhas);
  return { tipo: "tabela", larguras: xs.slice(1).map((x, i) => x - xs[i]!), recuo: xs[0]! - limites.x1, linhas, folga: { ...folga, lado }, antes: null, pagina: cx.pagina };
}

/** O espaço entre o texto e as bordas de cima e de baixo, descontado o que o Word já deixa em volta da letra. */
function folgaDe(celulas: { caixa: Caixa; textos: Pedaco[] }[]): { cima: number; baixo: number } {
  // Em cada linha, quem manda é a célula mais cheia: nas outras sobra branco.
  const deCadaLinha = new Map<number, typeof celulas>();
  for (const k of celulas) deCadaLinha.set(Math.round(k.caixa.y1), [...(deCadaLinha.get(Math.round(k.caixa.y1)) ?? []), k]);
  const folga = (medida: (k: { caixa: Caixa; textos: Pedaco[] }) => number) => Math.min(10, Math.max(0, mediana([...deCadaLinha.values()].map((l) => Math.min(...l.map(medida)))) - 0.25 - 0.13 * mediana(celulas.flatMap((k) => k.textos.map((p) => p.tamanho)))));
  return { cima: folga((k) => Math.min(...k.textos.map((p) => caixaDo(p).y1)) - k.caixa.y1), baixo: folga((k) => k.caixa.y2 - Math.max(...k.textos.map((p) => caixaDo(p).y2))) };
}

const sobras = (k: { caixa: Caixa; textos: Pedaco[] }) => ({ esquerda: Math.min(...k.textos.map((p) => p.xs[0]!)) - k.caixa.x1, direita: k.caixa.x2 - Math.max(...k.textos.map((p) => p.xs[p.xs.length - 1]!)) });

const estaNoMeio = (caixa: Caixa, texto: Caixa) => Math.abs(texto.y1 - caixa.y1 - (caixa.y2 - texto.y2)) < 4 && texto.y1 - caixa.y1 > 3;

const distancia = (c: Caixa, x: number, y: number) => Math.hypot(Math.max(c.x1 - x, 0, x - c.x2), Math.max(c.y1 - y, 0, y - c.y2));

function pareceCabecalho(linhas: LinhaDaTabela[]): boolean {
  const negrita = (l: LinhaDaTabela) => {
    const ts = l.celulas.flatMap((c) => c.blocos.flatMap((b) => (b.tipo === "paragrafo" ? b.trechos : [])));
    const letras = ts.filter((t) => t.tipo === "texto");
    return letras.length > 0 && letras.every((t) => t.tipo === "texto" && (t.estilo.letra.negrito || !t.texto.trim()));
  };
  const fundo = (l: LinhaDaTabela) => l.celulas[0]?.fundo;
  return (negrita(linhas[0]!) && !negrita(linhas[1]!)) || (fundo(linhas[0]!) !== undefined && fundo(linhas[0]!) !== fundo(linhas[1]!) && linhas.length > 2 && fundo(linhas[0]!) !== fundo(linhas[2]!));
}

function celula(k: CelulaPronta, comum: number, cima: number, cx: Contexto, figuras: FiguraPedida[]): Celula {
  // Numa coluna justa, a folga comum partiria as palavras: fica a que couber. A letra do Word pode ser um pouco mais larga.
  const larguraDaCelula = k.caixa.x2 - k.caixa.x1;
  const maior = Math.max(0, ...segmentar(k.textos.filter((p) => !p.torto)).map((s) => s.x2 - s.x1)) * 1.06 + 1;
  const sobra = Math.max(0, larguraDaCelula - maior);
  const { esquerda: e, direita: d } = k.textos.length ? sobras(k) : { esquerda: 0, direita: 0 };
  // Primeiro cede o lado em que o texto não encosta.
  const folga = sobra >= comum * 2 ? null : Math.abs(e - d) < 3 ? { esquerda: sobra / 2, direita: sobra / 2 } : e < d ? { esquerda: Math.min(comum, sobra), direita: Math.max(0, sobra - comum) } : { esquerda: Math.max(0, sobra - comum), direita: Math.min(comum, sobra) };
  const dentro = { x1: k.caixa.x1 + (folga?.esquerda ?? comum), x2: k.caixa.x2 - (folga?.direita ?? comum) };
  const c: Celula = { blocos: blocosDaCelula(k.textos, dentro, cx, figuras, k.caixa.y1 + cima), ...(folga ? { folga } : {}), colunas: k.g.colunas, linhas: k.g.linhas, bordas: k.g.bordas };
  if (k.g.fundo) c.fundo = k.g.fundo;
  if (k.textos.length) {
    if (estaNoMeio(k.caixa, juntarTodas(k.textos.filter((p) => !p.torto).map(caixaDo)))) {
      c.meio = true;
      c.blocos[0]!.antes = null;
    }
  }
  return c;
}

export function blocosDaCelula(textos: Pedaco[], limites: Limites, cx: Contexto, figuras: FiguraPedida[] = [], topo = -Infinity): Bloco[] {
  const linhas = emLinhas(segmentar(textos.filter((p) => !p.torto)));
  const comLugar: { y: number; fim: number; bloco: Bloco }[] = emParagrafos(linhas, limites, cx.corpo).map((cru) => {
    const p = paraParagrafo(cru, limites, cx);
    p.recuo = p.alinhamento === null && cru.linhas.length === 1 && p.recuo.esquerda < 6 ? { esquerda: 0, primeira: 0 } : p.recuo;
    const [l, u] = [cru.linhas[0]!, cru.linhas[cru.linhas.length - 1]!];
    return { y: l.base - l.tamanho * 0.9, fim: u.base + ((cru.passo ?? 1.18) - 0.9) * u.tamanho, bloco: p };
  });
  for (const f of figuras) {
    const bloco = paraFigura(f, limites, cx.pagina) ?? palavrasDaFigura(f, cx.corpo, cx.pagina);
    if (bloco) comLugar.push({ y: f.y1, fim: f.y2, bloco });
  }
  comLugar.sort((a, b) => a.y - b.y);
  // O branco que a pessoa deixou acima de cada parágrafo da célula.
  comLugar.forEach((c, i) => {
    const vao = c.y - (i ? comLugar[i - 1]!.fim : topo);
    if (vao > 2.5 && Number.isFinite(vao)) c.bloco.antes = vao;
  });
  const saida = comLugar.map((c) => c.bloco);
  const tortos = textos.filter((p) => p.torto);
  if (tortos.length) saida.push(paraParagrafo(medir([{ ...juntarTodas(tortos.map(caixaDo)), pedacos: tortos, base: tortos[0]!.base, tamanho: tortos[0]!.tamanho }], limites), limites, cx));
  return saida;
}

/** Uma faixa com várias linhas de texto alinhadas em todas as colunas, sem traço entre elas, são várias linhas da tabela. */
function repartirLinhas(prontas: CelulaPronta[], alturas: number[], ys: number[]): { prontas: CelulaPronta[]; alturas: number[] } {
  const novasAlturas: number[] = [];
  const saida: CelulaPronta[] = [];
  const novaPosicao: number[] = [];
  const divididas = new Map<number, number[][]>();
  for (let l = 0; l < alturas.length; l++) {
    novaPosicao.push(novasAlturas.length);
    const daFaixa = prontas.filter((k) => k.g.linha === l);
    const simples = daFaixa.every((k) => k.g.linhas === 1) && !prontas.some((k) => k.g.linha < l && k.g.linha + k.g.linhas > l);
    const bases = daFaixa.map((k) => emLinhas(segmentar(k.textos.filter((p) => !p.torto))));
    const n = Math.max(0, ...bases.map((b) => b.length));
    const cheias = bases.filter((b) => b.length > 0);
    const iguais = simples && n >= 3 && cheias.length >= 2 && cheias.every((b) => b.length === n && b.every((x, i) => Math.abs(x.base - cheias[0]![i]!.base) < 1.5)) && !cheias.some((b) => b.some((x) => textoDaLinha(x).length > 40));
    const b0 = iguais ? cheias[0]! : simples ? itensLadoALado(cheias) : null;
    if (!b0) {
      novasAlturas.push(alturas[l]!);
      continue;
    }
    const cortes = [ys[l]!, ...b0.slice(1).map((x, i) => (iguais ? (b0[i]!.base + x.base - x.tamanho * 0.5) / 2 : x.base - x.tamanho * 0.95)), ys[l + 1]!];
    divididas.set(l, [cortes]);
    for (let i = 0; i < b0.length; i++) novasAlturas.push(cortes[i + 1]! - cortes[i]!);
  }
  novaPosicao.push(novasAlturas.length);
  for (const k of prontas) {
    const cortes = divididas.get(k.g.linha)?.[0];
    const linha = novaPosicao[k.g.linha]!;
    if (!cortes) {
      saida.push({ ...k, g: { ...k.g, linha, linhas: novaPosicao[k.g.linha + k.g.linhas]! - linha } });
      continue;
    }
    for (let i = 0; i + 1 < cortes.length; i++) {
      const caixa = { ...k.caixa, y1: cortes[i]!, y2: cortes[i + 1]! };
      saida.push({ caixa, textos: k.textos.filter((p) => p.base > caixa.y1 && p.base <= caixa.y2), g: { ...k.g, linha: linha + i, linhas: 1, bordas: { ...k.g.bordas, cima: i === 0 ? k.g.bordas.cima : null, baixo: i + 2 === cortes.length ? k.g.bordas.baixo : null } } });
    }
  }
  return { prontas: saida, alturas: novasAlturas };
}

/** Os itens de uma nota: quase todas as colunas têm uma linha para cada um, e só a descrição tem mais. Devolve a primeira linha de cada item. */
function itensLadoALado(colunas: Linha[][]): Linha[] | null {
  if (colunas.length < 4) return null;
  const menor = Math.min(...colunas.map((c) => c.length));
  const b0 = colunas.find((c) => c.length === menor)!;
  if (menor < 2) return null;
  const mesma = (a: Linha, b: Linha) => Math.abs(a.base - b.base) < 1.5;
  const certas = colunas.filter((c) => c.length === menor && c.every((x, i) => mesma(x, b0[i]!)));
  const curtas = certas.every((c) => c.every((x) => textoDaLinha(x).length <= 24));
  return curtas && certas.length >= colunas.length * 0.7 && colunas.every((c) => mesma(c[0]!, b0[0]!) && b0.every((b) => c.some((x) => mesma(x, b)))) ? b0 : null;
}

/** A tabela que a estrutura do PDF descreve, com as medidas tiradas do lugar do texto e dos traços em volta. */
export function tabelaDaEstrutura(t: TabelaDita, pg: PaginaSeparada, limites: Limites, cx: Contexto): { tabela: Tabela; caixa: Caixa } {
  // Primeiro, em que coluna cada célula cai, contando as que ocupam mais de uma.
  const ocupadas: boolean[][] = [];
  const postas = t.linhas.flatMap((l, i) => {
    let c = 0;
    return l.map((cel) => {
      while (ocupadas[i]?.[c]) c++;
      const lugar = { cel, linha: i, coluna: c };
      for (let a = 0; a < cel.linhas; a++) for (let b = 0; b < cel.colunas; b++) (ocupadas[i + a] ??= [])[c + b] = true;
      c += cel.colunas;
      return lugar;
    });
  });
  const nc = Math.max(1, ...postas.map((p) => p.coluna + p.cel.colunas));
  const nl = t.linhas.length;
  const caixaDaCelula = (p: (typeof postas)[number]) => {
    const ps = p.cel.blocos.flatMap((b) => [...b.rotulo, ...b.textos]);
    return ps.length ? juntarTodas(ps.map(caixaDo)) : null;
  };
  const caixas = postas.map(caixaDaCelula);
  const toda = juntarTodas(t.textos.map(caixaDo));
  const perto = tracosPerto(pg.tracosDaPagina, toda);
  const deitados = perto.filter((x) => x.y1 === x.y2);
  const x1 = Math.min(toda.x1 - 3, ...deitados.map((x) => x.x1));
  const x2 = Math.max(toda.x2 + 3, ...deitados.map((x) => x.x2));
  const xs = [x1];
  for (let c = 1; c < nc; c++) {
    const antes = Math.max(xs[c - 1]! + 4, ...postas.map((p, i) => (p.coluna + p.cel.colunas === c && caixas[i] ? caixas[i]!.x2 : -Infinity)));
    const depois = Math.min(...postas.map((p, i) => (p.coluna === c && caixas[i] ? caixas[i]!.x1 : Infinity)));
    xs.push(Number.isFinite(depois) ? Math.max(antes, depois - Math.min(5, Math.max(0, (depois - antes) / 2))) : antes + 20);
  }
  xs.push(Math.max(x2, xs[nc - 1]! + 10));
  const ys = [Math.min(toda.y1 - 2, ...deitados.map((d) => d.y1).filter((y) => y > toda.y1 - 14))];
  for (let l = 1; l < nl; l++) {
    const antes = Math.max(ys[l - 1]! + 4, ...postas.map((p, i) => (p.linha + p.cel.linhas === l && caixas[i] ? caixas[i]!.y2 : -Infinity)));
    const depois = Math.min(...postas.map((p, i) => (p.linha === l && caixas[i] ? caixas[i]!.y1 : Infinity)));
    const traco = deitados.find((d) => d.y1 >= antes - 3 && d.y1 <= depois + 3);
    ys.push(traco ? traco.y1 : Number.isFinite(depois) ? Math.max(antes, (antes + depois) / 2) : antes + 12);
  }
  ys.push(Math.max(toda.y2 + 2, ys[nl - 1]! + 4, ...deitados.map((d) => d.y1).filter((y) => y < toda.y2 + 14)));
  const borda = (emPe: boolean, em: number, de: number, ate: number): Borda | null => {
    const d = perto.find((k) => (k.x1 === k.x2) === emPe && Math.abs((emPe ? k.x1 : k.y1) - em) < 4 && Math.min(emPe ? k.y2 : k.x2, ate) - Math.max(emPe ? k.y1 : k.x1, de) > (ate - de) * 0.5);
    return d ? { cor: d.cor, grossura: d.grossura } : null;
  };
  const linhas: LinhaDaTabela[] = t.linhas.map((_, l) => {
    const daLinha = postas.filter((p) => p.linha === l);
    return {
      altura: ys[l + 1]! - ys[l]!,
      cabecalho: false,
      celulas: daLinha.map((p) => {
        const c = { x1: xs[p.coluna]!, x2: xs[p.coluna + p.cel.colunas]!, y1: ys[l]!, y2: ys[Math.min(nl, l + p.cel.linhas)]! };
        const lim = { x1: c.x1 + 4, x2: c.x2 - 4 };
        const fundo = fundoDa({ x1: c.x1 + 4, x2: c.x2 - 4, y1: c.y1 + 2, y2: c.y2 - 2 }, pg.fundosDaPagina);
        const blocos = p.cel.blocos.filter((b) => b.textos.length || b.rotulo.length).map((b) => paraParagrafo(medir(linhasNaOrdem([...b.rotulo, ...b.textos]), lim), lim, cx, { dito: true }));
        for (const b of blocos) if (b.recuo.esquerda < 8) b.recuo = { esquerda: 0, primeira: 0 };
        const cel: Celula = { blocos, colunas: p.cel.colunas, linhas: Math.min(p.cel.linhas, nl - l), bordas: { cima: borda(false, c.y1, c.x1, c.x2), baixo: borda(false, c.y2, c.x1, c.x2), esquerda: borda(true, c.x1, c.y1, c.y2), direita: borda(true, c.x2, c.y1, c.y2) } };
        if (fundo) cel.fundo = fundo;
        const texto = caixaDaCelula(p);
        if (texto && estaNoMeio(c, texto)) cel.meio = true;
        return cel;
      }),
    };
  });
  for (let l = 0; l < nl && t.linhas[l]!.every((c) => c.titulo); l++) if (l < nl - 1) linhas[l]!.cabecalho = true;
  const simples = postas.filter((p, i) => caixas[i] && p.cel.linhas === 1).map((p) => ({ caixa: { x1: 0, x2: 0, y1: ys[p.linha]!, y2: ys[p.linha + 1]! }, textos: p.cel.blocos.flatMap((b) => [...b.rotulo, ...b.textos]) }));
  // O texto da primeira coluna continua onde estava: a folga do lado é a que existe entre a borda e ele.
  const lados = postas.flatMap((p, i) => (caixas[i] ? [caixas[i]!.x1 - xs[p.coluna]!] : [])).filter((d) => d >= 0);
  const tabela: Tabela = { tipo: "tabela", larguras: xs.slice(1).map((x, i) => x - xs[i]!), recuo: x1 - limites.x1, linhas, folga: { ...folgaDe(simples), lado: Math.min(12, mediana(lados)) }, antes: null, pagina: cx.pagina };
  return { tabela, caixa: { x1, x2: xs[nc]!, y1: ys[0]!, y2: ys[nl]! } };
}

export const tracosPerto = (tracos: Traco[], c: Caixa) => tracos.filter((t) => t.x2 >= c.x1 - 12 && t.x1 <= c.x2 + 12 && t.y2 >= c.y1 - 14 && t.y1 <= c.y2 + 14);
