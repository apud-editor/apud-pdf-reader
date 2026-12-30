// As grades: onde os traços desenhados formam uma tabela, com as células, as bordas e os fundos.
import type { Caixa, Fundo, Pedaco, Traco } from "../ler/tipos.ts";
import { area, caixaDo, contem, intersecao, juntarTodas } from "../ler/tipos.ts";
import type { Borda } from "./documento.ts";
import { emLinhas, mediana, segmentar } from "./linhas.ts";

export interface CelulaDaGrade {
  linha: number;
  coluna: number;
  linhas: number;
  colunas: number;
  bordas: { cima: Borda | null; baixo: Borda | null; esquerda: Borda | null; direita: Borda | null };
  fundo?: string;
}

export interface Grade extends Caixa {
  xs: number[];
  ys: number[];
  celulas: CelulaDaGrade[];
  /** As linhas desenhadas dizem onde é cada célula. Senão, foi deduzido do lugar do texto. */
  certa: boolean;
  /** As linhas de texto dentro de uma faixa não foram separadas por traços. */
  tracos: Traco[];
  fundos: Fundo[];
}

const deitado = (t: Traco) => t.y1 === t.y2;
const borda = (t: Traco | undefined): Borda | null => (t ? { cor: t.cor, grossura: t.grossura } : null);

interface Reta {
  /** A posição (y nas deitadas, x nas em pé) e o trecho que cobre. */
  em: number;
  de: number;
  ate: number;
  partes: Traco[];
}

function retas(tracos: Traco[], emPe: boolean): Reta[] {
  const saida: Reta[] = [];
  const dados = tracos
    .filter((t) => deitado(t) !== emPe)
    .map((t) => (emPe ? { em: t.x1, de: t.y1, ate: t.y2, t } : { em: t.y1, de: t.x1, ate: t.x2, t }))
    .sort((a, b) => a.em - b.em || a.de - b.de);
  for (const d of dados) {
    const r = saida.find((o) => Math.abs(o.em - d.em) <= 1.3 && d.de <= o.ate + 2 && d.ate >= o.de - 2);
    if (r) {
      r.de = Math.min(r.de, d.de);
      r.ate = Math.max(r.ate, d.ate);
      r.partes.push(d.t);
    } else saida.push({ em: d.em, de: d.de, ate: d.ate, partes: [d.t] });
  }
  return saida;
}

function agrupar(ns: number[], folga: number): number[] {
  const o = [...ns].sort((a, b) => a - b);
  const grupos: number[][] = [];
  for (const n of o) {
    const g = grupos[grupos.length - 1];
    if (g && n - g[g.length - 1]! <= folga) g.push(n);
    else grupos.push([n]);
  }
  return grupos.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

const cobre = (t: Traco, de: number, ate: number, emPe: boolean) => {
  const [a, b] = emPe ? [t.y1, t.y2] : [t.x1, t.x2];
  return Math.max(0, Math.min(b, ate) - Math.max(a, de));
};

/** O traço que separa duas células, se houver um que cubra a maior parte da divisa. */
function divisa(partes: Traco[], emPe: boolean, em: number, de: number, ate: number): Traco | undefined {
  const perto = partes.filter((t) => Math.abs((emPe ? t.x1 : t.y1) - em) <= 2.6);
  const soma = perto.reduce((s, t) => s + cobre(t, de, ate, emPe), 0);
  if (soma < (ate - de) * 0.6) return undefined;
  return perto.reduce((a, b) => (cobre(b, de, ate, emPe) > cobre(a, de, ate, emPe) ? b : a));
}

export function fundoDa(caixa: Caixa, fundos: Fundo[]): string | undefined {
  // O último a cobrir a célula é o que aparece.
  let cor: string | undefined;
  for (const f of fundos) if (area(intersecao(caixa, f)) > area(caixa) * 0.6 && f.x1 <= caixa.x1 + 4 && f.x2 >= caixa.x2 - 4) cor = f.cor;
  return cor === "ffffff" ? undefined : cor;
}

/** As grades de linhas deitadas e em pé que se cruzam. As de uma célula só voltam como caixas. */
export function acharGrades(tracos: Traco[], fundos: Fundo[]): Grade[] {
  const hs = retas(tracos.filter((t) => Math.max(t.x2 - t.x1, t.y2 - t.y1) >= 3), false);
  const vs = retas(tracos.filter((t) => Math.max(t.x2 - t.x1, t.y2 - t.y1) >= 3), true);
  const dono = [...hs, ...vs].map((_, i) => i);
  const raiz = (i: number): number => (dono[i] === i ? i : (dono[i] = raiz(dono[i]!)));
  hs.forEach((h, i) => vs.forEach((v, j) => {
    if (v.em >= h.de - 3 && v.em <= h.ate + 3 && h.em >= v.de - 3 && h.em <= v.ate + 3) dono[raiz(i)] = raiz(hs.length + j);
  }));
  const grupos = new Map<number, { h: Reta[]; v: Reta[] }>();
  [...hs, ...vs].forEach((r, i) => {
    const k = raiz(i);
    if (!grupos.has(k)) grupos.set(k, { h: [], v: [] });
    grupos.get(k)![i < hs.length ? "h" : "v"].push(r);
  });
  const saida: Grade[] = [];
  for (const { h, v } of grupos.values()) {
    if (!h.length || !v.length) continue;
    const partes = [...h, ...v].flatMap((r) => r.partes);
    const ys = agrupar(h.map((r) => r.em), 3.5);
    const xs = agrupar(v.map((r) => r.em), 3.5);
    // Tabela aberta dos lados: a ponta das linhas faz as vezes da borda.
    const esq = Math.min(...h.map((r) => r.de));
    const dir = Math.max(...h.map((r) => r.ate));
    const alto = Math.min(...v.map((r) => r.de));
    const baixo = Math.max(...v.map((r) => r.ate));
    if (esq < xs[0]! - 6) xs.unshift(esq);
    if (dir > xs[xs.length - 1]! + 6) xs.push(dir);
    if (alto < ys[0]! - 6) ys.unshift(alto);
    if (baixo > ys[ys.length - 1]! + 6) ys.push(baixo);
    if (xs.length < 2 || ys.length < 2) continue;
    saida.push(montar(xs, ys, partes, fundos, true));
  }
  return saida;
}

function montar(xs: number[], ys: number[], partes: Traco[], fundos: Fundo[], juntarSemTraco: boolean): Grade {
  const nl = ys.length - 1;
  const nc = xs.length - 1;
  const hs = partes.filter(deitado);
  const vs = partes.filter((t) => !deitado(t));
  const id = (l: number, c: number) => l * nc + c;
  const dono = Array.from({ length: nl * nc }, (_, i) => i);
  const raiz = (i: number): number => (dono[i] === i ? i : (dono[i] = raiz(dono[i]!)));
  if (juntarSemTraco) {
    for (let l = 0; l < nl; l++) for (let c = 0; c < nc; c++) {
      if (c + 1 < nc && !divisa(vs, true, xs[c + 1]!, ys[l]!, ys[l + 1]!)) dono[raiz(id(l, c))] = raiz(id(l, c + 1));
      if (l + 1 < nl && !divisa(hs, false, ys[l + 1]!, xs[c]!, xs[c + 1]!)) dono[raiz(id(l, c))] = raiz(id(l + 1, c));
    }
  }
  // Uma célula junta tem de ser um retângulo: cresce até ser.
  let mudou = true;
  while (mudou) {
    mudou = false;
    const limites = new Map<number, [number, number, number, number]>();
    for (let l = 0; l < nl; l++) for (let c = 0; c < nc; c++) {
      const k = raiz(id(l, c));
      const m = limites.get(k);
      if (!m) limites.set(k, [l, c, l, c]);
      else limites.set(k, [Math.min(m[0], l), Math.min(m[1], c), Math.max(m[2], l), Math.max(m[3], c)]);
    }
    for (const [k, [l1, c1, l2, c2]] of limites) for (let l = l1; l <= l2; l++) for (let c = c1; c <= c2; c++) {
      if (raiz(id(l, c)) !== raiz(k)) {
        dono[raiz(id(l, c))] = raiz(k);
        mudou = true;
      }
    }
  }
  const celulas: CelulaDaGrade[] = [];
  const vistas = new Set<number>();
  for (let l = 0; l < nl; l++) for (let c = 0; c < nc; c++) {
    const k = raiz(id(l, c));
    if (vistas.has(k)) continue;
    vistas.add(k);
    let linhas = 1;
    let colunas = 1;
    while (l + linhas < nl && raiz(id(l + linhas, c)) === k) linhas++;
    while (c + colunas < nc && raiz(id(l, c + colunas)) === k) colunas++;
    const caixa = { x1: xs[c]!, y1: ys[l]!, x2: xs[c + colunas]!, y2: ys[l + linhas]! };
    const fundo = fundoDa(caixa, fundos);
    celulas.push({
      linha: l, coluna: c, linhas, colunas,
      bordas: {
        cima: borda(divisa(hs, false, caixa.y1, caixa.x1, caixa.x2)),
        baixo: borda(divisa(hs, false, caixa.y2, caixa.x1, caixa.x2)),
        esquerda: borda(divisa(vs, true, caixa.x1, caixa.y1, caixa.y2)),
        direita: borda(divisa(vs, true, caixa.x2, caixa.y1, caixa.y2)),
      },
      ...(fundo ? { fundo } : {}),
    });
  }
  const caixa = { x1: xs[0]!, y1: ys[0]!, x2: xs[nc]!, y2: ys[nl]! };
  return { ...caixa, xs, ys, celulas, certa: true, tracos: partes, fundos: fundos.filter((f) => area(intersecao(f, caixa)) > area(f) * 0.8) };
}

/** Onde, na largura, quase nenhuma linha de texto passa: as divisas das colunas. */
export function vaosDoTexto(linhas: { x1: number; x2: number }[][], x1: number, x2: number, menor: number): number[] {
  const n = Math.ceil(x2 - x1);
  if (n <= 0 || n > 5000) return [];
  const conta = new Array<number>(n + 1).fill(0);
  for (const l of linhas) {
    const visto = new Set<number>();
    for (const s of l) for (let k = Math.max(0, Math.floor(s.x1 - x1)); k <= Math.min(n, Math.ceil(s.x2 - x1)); k++) visto.add(k);
    for (const k of visto) conta[k]! += 1;
  }
  const tolera = Math.floor(linhas.length * 0.15);
  const cortes: number[] = [];
  let comeco = -1;
  for (let k = 0; k <= n; k++) {
    if (conta[k]! <= tolera) {
      if (comeco < 0) comeco = k;
    } else {
      if (comeco > 0 && k - comeco >= menor) cortes.push(x1 + meioDoVao(conta, comeco, k));
      comeco = -1;
    }
  }
  return cortes;
}

/** O meio do vão. Se um título mais comprido entra por um lado dele, o meio do que sobrou: a divisa não pode cortar o título. */
function meioDoVao(conta: number[], de: number, ate: number): number {
  const menos = Math.min(...conta.slice(de, ate));
  let melhor = [de, de];
  for (let k = de, c = de; k <= ate; k++) {
    if (k < ate && conta[k] === menos) continue;
    if (k - c > melhor[1]! - melhor[0]!) melhor = [c, k];
    c = k + 1;
  }
  return (melhor[0]! + melhor[1]!) / 2;
}

/** Texto corrido dentro das "células" quer dizer que não é tabela, é página em colunas. */
export function pareceProsa(colunas: { texto: string; ocupa: number }[][]): boolean {
  return colunas.some((c) => c.length >= 4 && mediana(c.map((l) => l.ocupa)) > 0.85 && mediana(c.map((l) => l.texto.length)) > 30);
}

/** Duas tabelas da mesma largura, uma embaixo da outra: entre as linhas de uma e da outra há um texto de lado a lado, ou um título solto. */
function separarTabelas(g: Reta[], textos: Pedaco[]): Reta[][] {
  const ys = agrupar(g.map((r) => r.em), 3.5);
  const comum = mediana(ys.slice(1).map((y, i) => y - ys[i]!));
  const x1 = Math.min(...g.map((r) => r.de));
  const largura = Math.max(...g.map((r) => r.ate)) - x1;
  const cortes = ys.slice(1).flatMap((y, i) => {
    const de = ys[i]!;
    // Cada lado do corte tem de ficar com linhas bastantes para ser uma tabela.
    if (i < 2 || i > ys.length - 4 || y - de < comum * 1.6) return [];
    const linhas = emLinhas(segmentar(textos.filter((p) => !p.torto && p.base > de && p.base < y && p.xs[0]! < x1 + largura && p.xs.at(-1)! > x1), 0.9));
    const sozinha = (l: (typeof linhas)[number]) => segmentar(l.pedacos, 0.9).length === 1 && l.x1 < x1 + largura * 0.1;
    const c = linhas.findLastIndex((l) => !sozinha(l)) + 1;
    const soltas = linhas.slice(c);
    const antes = linhas[c - 1];
    if (!soltas.length) return linhas.length ? [] : [(de + y) / 2];
    const longe = !!antes && soltas[0]!.base - antes.base > comum * 1.3;
    if (!longe && !soltas.some((l) => l.x2 - l.x1 > largura * 0.5)) return [];
    return [((antes?.y2 ?? de) + soltas[0]!.y1) / 2];
  });
  return [...cortes, Infinity].map((c, i) => g.filter((r) => r.em < c && r.em > (cortes[i - 1] ?? -Infinity)));
}

/** As tabelas que só têm linhas deitadas, ou faixas de cor. */
export function acharGradesDeitadas(tracos: Traco[], fundos: Fundo[], textos: Pedaco[], alturaDaFolha: number): Grade[] {
  const dentroDe = (c: Caixa) => textos.filter((p) => {
    const k = caixaDo(p);
    return contem(c, (k.x1 + k.x2) / 2, (k.y1 + k.y2) / 2);
  });
  const faixas = fundos.filter((f) => f.y2 - f.y1 >= 7 && f.y2 - f.y1 < alturaDaFolha * 0.3 && f.x2 - f.x1 > 10 && dentroDe(f).length > 0);
  const deFundo = faixas.flatMap((f): Traco[] => [f.y1, f.y2].map((y) => ({ x1: f.x1, x2: f.x2, y1: y, y2: y, grossura: 0, cor: "", op: f.op, marca: f.marca })));
  const rs = retas([...tracos.filter(deitado), ...deFundo], false).filter((r) => r.ate - r.de > 40).sort((a, b) => a.em - b.em);
  const grupos: Reta[][] = [];
  for (const r of rs) {
    const g = grupos.find((o) => {
      const u = o[o.length - 1]!;
      return Math.abs(u.de - r.de) <= 4 && Math.abs(u.ate - r.ate) <= 4 && r.em - u.em < alturaDaFolha * 0.35;
    });
    if (g) g.push(r);
    else grupos.push([r]);
  }
  const saida: Grade[] = [];
  for (const g of grupos.flatMap((g) => separarTabelas(g, textos))) {
    const ys = agrupar(g.map((r) => r.em), 3.5);
    if (ys.length < 3) continue;
    const caixa = { x1: Math.min(...g.map((r) => r.de)), x2: Math.max(...g.map((r) => r.ate)), y1: ys[0]!, y2: ys[ys.length - 1]! };
    if (saida.some((s) => area(intersecao(s, caixa)) > 0)) continue;
    const dentro = dentroDe(caixa);
    if (dentro.length < 4) continue;
    const linhasDeTexto = emLinhas(segmentar(dentro, 1)).map((l) => ({ linha: l, segs: segmentar(l.pedacos, 0.9) }));
    // Muitos programas desenham a borda de cada célula: onde uma acaba, acaba a coluna.
    const quebras = agrupar(g.flatMap((r) => r.partes.length > 1 ? r.partes.flatMap((t) => [t.x1, t.x2]) : []), 3);
    const certos = quebras.filter((x) => x > caixa.x1 + 5 && x < caixa.x2 - 5 && g.filter((r) => r.partes.some((t) => Math.abs(t.x1 - x) < 3)).length >= g.length * 0.6);
    const certa = certos.length > 0;
    const corpo = mediana(linhasDeTexto.map((l) => l.linha.tamanho));
    const cortes = certa ? certos : vaosDoTexto(linhasDeTexto.map((l) => l.segs), caixa.x1, caixa.x2, Math.max(5, corpo * 0.7));
    if (!cortes.length) continue;
    const xs = [caixa.x1, ...cortes, caixa.x2];
    const naColuna = (x: number) => xs.findIndex((_, i) => i + 1 < xs.length && x < xs[i + 1]!);
    const porLinha = linhasDeTexto.map((l) => {
      const cheias = new Set(l.segs.map((s) => naColuna((s.x1 + s.x2) / 2)));
      return { ...l, cheias };
    });
    if (porLinha.filter((l) => l.cheias.size >= 2).length < Math.max(2, porLinha.length * 0.4)) continue;
    const prosa = xs.slice(1).map((x, c) => porLinha.flatMap((l) => l.segs.filter((s) => naColuna((s.x1 + s.x2) / 2) === c).map((s) => ({ texto: s.pedacos.map((p) => p.texto).join(" "), ocupa: (s.x2 - s.x1) / (x - xs[c]!) }))));
    if (pareceProsa(prosa)) continue;
    // Poucas linhas desenhadas para muito texto: cada linha de texto que começa na primeira coluna abre outra.
    const faixasDaGrade = ys.length - 1;
    let ysFinais = ys;
    if (faixasDaGrade < porLinha.length * 0.6 && !certa) {
      ysFinais = [...ys];
      for (let i = 1; i < porLinha.length; i++) {
        const [a, b] = [porLinha[i - 1]!, porLinha[i]!];
        const corte = (a.linha.base + a.linha.tamanho * 0.22 + b.linha.base - b.linha.tamanho * 0.78) / 2;
        if (b.cheias.has(0) && !ys.some((y) => y > a.linha.base - 1 && y < b.linha.base - b.linha.tamanho * 0.5)) ysFinais.push(corte);
      }
      ysFinais.sort((a, b) => a - b);
    }
    // O cabeçalho sem traço por cima, ou a última linha sem traço por baixo, também são da tabela. Numa listrada sem traço
    // nenhum, a primeira linha pode ser das que não têm cor, e o cabeçalho está em cima dela.
    for (const lado of g.some((r) => r.partes.some((t) => t.grossura > 0)) ? [-1, 1] : [-1, -1, 1]) {
      const borda = lado < 0 ? ysFinais[0]! : ysFinais[ysFinais.length - 1]!;
      const vizinhos = textos.filter((p) => !p.torto && p.xs[p.xs.length - 1]! > caixa.x1 - 2 && p.xs[0]! < caixa.x2 + 2);
      const alturas = ysFinais.slice(1).map((y, i) => y - ysFinais[i]!);
      const alcance = Math.min(mediana(alturas) * 1.3, corpo * 4);
      const linha = emLinhas(segmentar(vizinhos, 0.9)).filter((l) => (lado < 0 ? l.y2 < borda + 2 && borda - l.y1 < alcance : l.y1 > borda - 2 && l.y2 - borda < alcance)).at(lado < 0 ? -1 : 0);
      if (!linha) continue;
      const segs = segmentar(linha.pedacos, 0.9);
      const colunas = segs.map((s) => naColuna((s.x1 + s.x2) / 2));
      const cabem = segs.every((s, i) => colunas[i]! >= 0 && s.x1 >= xs[colunas[i]!]! - 2 && s.x2 <= xs[colunas[i]! + 1]! + 2);
      if (!cabem || new Set(colunas).size !== colunas.length || colunas.length < Math.max(2, (xs.length - 1) * 0.6)) continue;
      if (lado < 0) ysFinais = [Math.min(linha.y1 - 2, borda - 6), ...ysFinais];
      else ysFinais = [...ysFinais, Math.max(linha.y2 + 2, borda + 6)];
    }
    const partes = g.flatMap((r) => r.partes).filter((t) => t.grossura > 0);
    const grade = montar(xs, ysFinais, partes, faixas, false);
    grade.certa = certa;
    grade.fundos = faixas.filter((f) => area(intersecao(f, caixa)) > area(f) * 0.8);
    saida.push(grade);
  }
  return saida;
}

/** Tabela sem traço nenhum: só com muita certeza. Linhas seguidas, com as mesmas colunas, alinhadas, de textos curtos. */
export function acharGradesSemTraco(textos: Pedaco[], regiao: { x1: number; x2: number }): Grade[] {
  const linhas = emLinhas(segmentar(textos, 1.4)).map((l) => ({ linha: l, segs: segmentar(l.pedacos, 1.4) }));
  const saida: Grade[] = [];
  let i = 0;
  while (i < linhas.length) {
    const n = linhas[i]!.segs.length;
    if (n < 2) {
      i++;
      continue;
    }
    let j = i + 1;
    const passo = j < linhas.length ? linhas[j]!.linha.base - linhas[i]!.linha.base : 0;
    while (j < linhas.length && linhas[j]!.segs.length === n && Math.abs(linhas[j]!.linha.base - linhas[j - 1]!.linha.base - passo) < Math.max(1.5, passo * 0.15) && passo < linhas[i]!.linha.tamanho * 4) j++;
    const grupo = linhas.slice(i, j);
    const comeco = i;
    i = j;
    if (grupo.length < (n >= 3 ? 3 : 4)) {
      i = Math.max(comeco + 1, j - 1);
      continue;
    }
    const alinha = (de: (s: { x1: number; x2: number }) => number, c: number, gs = grupo) => {
      const v = gs.map((l) => de(l.segs[c]!));
      return Math.max(...v) - Math.min(...v) < 2.5;
    };
    const semTitulo = grupo.slice(1);
    const todas = Array.from({ length: n }, (_, c) => c).every((c) => alinha((s) => s.x1, c) || alinha((s) => s.x2, c) || alinha((s) => (s.x1 + s.x2) / 2, c) || alinha((s) => s.x1, c, semTitulo) || alinha((s) => s.x2, c, semTitulo));
    const curtas = grupo.every((l) => l.segs.every((s, c) => s.pedacos.map((p) => p.texto).join(" ").length <= (c === 0 ? 45 : 28)));
    const numeros = semTitulo.every((l) => /^[\s\d.,%R$€£+\-–()/:]+$/.test(l.segs[n - 1]!.pedacos.map((p) => p.texto).join("")));
    // "1." e o texto ao lado não são duas colunas: são uma lista.
    const lista = grupo.filter((l) => l.segs[0]!.pedacos.map((p) => p.texto).join("").length <= 3).length > grupo.length / 2;
    if (!todas || !curtas || lista || (n === 2 && !numeros)) continue;
    const cortes = vaosDoTexto(grupo.map((l) => l.segs), regiao.x1, regiao.x2, 6);
    const divisas = cortes.filter((x) => grupo.every((l) => l.segs.every((s) => x <= s.x1 + 1 || x >= s.x2 - 1)));
    if (divisas.length !== n - 1) continue;
    const c = juntarTodas(grupo.map((l) => l.linha));
    // Colunas alinhadas à esquerda começam logo antes do texto; a última fica com o espaço que houver.
    const lados = divisas.map((x, k) => {
      const comeco = Math.min(...grupo.map((l) => l.segs[k + 1]!.x1));
      const fim = Math.max(...grupo.map((l) => l.segs[k]!.x2));
      return alinha((s) => s.x1, k + 1) || alinha((s) => s.x1, k + 1, semTitulo) ? Math.max((fim + comeco) / 2, comeco - 4) : x;
    });
    const doFim = Math.min(regiao.x2, c.x2 + Math.max(10, grupo[0]!.linha.tamanho * 1.5));
    const ys = [c.y1 - 1, ...grupo.slice(1).map((l, k) => (grupo[k]!.linha.y2 + l.linha.y1) / 2), c.y2 + 1];
    const g = montar([c.x1 - 4, ...lados, doFim], ys, [], [], false);
    g.certa = false;
    saida.push(g);
  }
  return saida;
}
