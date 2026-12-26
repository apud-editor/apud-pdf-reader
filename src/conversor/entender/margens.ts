// O que se repete no alto e no pé das páginas: vai para o cabeçalho e o rodapé do Word, e sai do meio do texto.
import type { Caixa, Pedaco } from "../ler/tipos.ts";
import { area, intersecao, largura } from "../ler/tipos.ts";
import type { FormatoDoNumero, LinhaDaMargem, PedacoDaMargem } from "./documento.ts";
import { emLinhas, maisComum, meio, segmentar, type Linha } from "./linhas.ts";
import { textoDaLinha } from "./paragrafos.ts";
import type { PaginaSeparada } from "./separar.ts";
import { estiloDo } from "./trechos.ts";

export interface MargemDaPagina {
  cabecalho: LinhaDaMargem[];
  rodape: LinhaDaMargem[];
  /** O número escrito nela. */
  numero: number | null;
  formato: FormatoDoNumero;
  /** A distância da borda da folha até o cabeçalho e até o rodapé. */
  alto: number | null;
  pe: number | null;
}

const ROMANOS: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
export function lerRomano(t: string): number | null {
  const s = t.toLowerCase();
  if (!/^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(s) || !s) return null;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const a = ROMANOS[s[i]!]!;
    n += a < (ROMANOS[s[i + 1]!] ?? 0) ? -a : a;
  }
  return n;
}

interface Candidata {
  pagina: number; // A posição na lista, e não o número.
  linha: Linha;
  texto: string;
  zona: "alto" | "pe";
  /** Quantas linhas há entre ela e a borda. */
  camada: number;
  numeros: { valor: number; onde: number; tamanho: number; romano: boolean }[];
  chave: string;
  aceita: boolean;
  daPagina: number | null;
  total: number | null;
  enfeite: boolean;
  /** Logo depois dela, para dentro da página, vem outra linha igual, na distância de um parágrafo. */
  colada: boolean;
  seguinte: Linha | undefined;
  /** Não se repete, mas está longe do texto e em letra menor. */
  sozinha?: boolean;
}

function candidata(pagina: number, linha: Linha, zona: "alto" | "pe", camada: number, seguinte: Linha | undefined): Candidata {
  const texto = textoDaLinha(linha);
  const numeros: Candidata["numeros"] = [];
  const soRomano = texto.match(/^[-–—\s]*([ivxlcdm]+|[IVXLCDM]+)[-–—\s]*$/);
  if (soRomano) {
    const v = lerRomano(soRomano[1]!);
    if (v) numeros.push({ valor: v, onde: texto.indexOf(soRomano[1]!), tamanho: soRomano[1]!.length, romano: true });
  } else for (const m of texto.matchAll(/\d+/g)) if (m[0].length <= 5) numeros.push({ valor: Number(m[0]), onde: m.index, tamanho: m[0].length, romano: false });
  const chave = soRomano ? "#" : texto.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  return { pagina, linha, texto, zona, camada, numeros, chave, aceita: false, daPagina: null, total: null, seguinte, enfeite: linha.pedacos.every((p) => p.enfeite), colada: !!seguinte && Math.abs(seguinte.tamanho - linha.tamanho) < 0.5 && Math.abs(seguinte.base - linha.base) < linha.tamanho * 1.9 };
}

/** `abertura`: as folhas de antes do texto. O que só se repete nelas, como o nome de quem escreveu na capa e na folha de rosto, é delas. */
export function acharMargens(paginas: PaginaSeparada[], totalDoPdf: number, abertura: ReadonlySet<number> = new Set()): MargemDaPagina[] {
  const todas: Candidata[] = [];
  paginas.forEach((pg, i) => {
    if (pg.ehImagem) return;
    const naTabela = (c: Caixa) => pg.grades.some((g) => area(intersecao(g, c)) > area(c) * 0.5);
    const linhas = emLinhas(segmentar(pg.textos.filter((p) => !p.torto))).filter((l) => !naTabela(l));
    linhas.filter((l) => l.base < pg.altura * 0.14).slice(0, 4).forEach((l, k) => todas.push(candidata(i, l, "alto", k, linhas[k + 1])));
    const dePe = [...linhas].reverse();
    dePe.filter((l) => l.base > pg.altura * 0.86).slice(0, 4).forEach((l, k) => todas.push(candidata(i, l, "pe", k, dePe[k + 1])));
  });
  const grupos: Candidata[][] = [];
  for (const c of todas) {
    const g = grupos.find((o) => o[0]!.zona === c.zona && o[0]!.chave === c.chave && Math.abs(o[o.length - 1]!.linha.base - c.linha.base) < 5 && o[o.length - 1]!.pagina !== c.pagina);
    if (g) g.push(c);
    else grupos.push([c]);
  }
  const boas = new Set<Candidata>();
  for (const g of grupos) {
    // Qual dos números anda junto com as páginas?
    const quantos = Math.min(...g.map((c) => c.numeros.length));
    for (let k = 0; k < quantos; k++) {
      const saltos = g.map((c) => c.numeros[k]!.valor - paginas[c.pagina]!.numero);
      const comum = [...new Set(saltos)].map((s) => [s, saltos.filter((o) => o === s).length] as const).sort((a, b) => b[1] - a[1])[0]!;
      const segue = g.filter((c, j) => j > 0 && c.numeros[k]!.valor - g[j - 1]!.numeros[k]!.valor === paginas[c.pagina]!.numero - paginas[g[j - 1]!.pagina]!.numero).length;
      if (g.length >= 2 && (comum[1] >= Math.max(2, g.length * 0.6) || segue >= Math.max(1, (g.length - 1) * 0.7))) {
        for (const c of g) c.daPagina ??= k;
      } else if (g.length >= 2 && g.every((c) => c.numeros[k]!.valor === totalDoPdf) && /(?:de|\/|of|sur)\s*#/.test(g[0]!.chave)) for (const c of g) c.total = k;
    }
    const soNumero = /^[-–—\s]*(?:p[áa]?g?(?:ina|e)?\.?\s*)?#[-–—\s]*$/.test(g[0]!.chave);
    const letras = g[0]!.chave.replace(/[^\p{L}]/gu, "").length;
    const soDaAbertura = g[0]!.daPagina === null && g.every((c) => abertura.has(c.pagina));
    if (g.length >= 2 && !soDaAbertura && (soNumero ? g[0]!.daPagina !== null : letras >= 2 || g[0]!.daPagina !== null)) for (const c of g) boas.add(c);
    // O próprio PDF diz que é enfeite da página.
    else for (const c of g) if (c.enfeite && c.texto.length < 160 && c.linha.tamanho < 20) boas.add(c);
  }
  const comTexto = paginas.filter((pg) => !pg.ehImagem && pg.textos.length).length;
  // Com uma ou duas folhas de texto nada se repete. Vale a linha de letra pequena, longe do texto, e o número da página sozinho.
  paginas.forEach((pg, i) => {
    if (comTexto > 2 && i > 0) return;
    const corpo = maisComum(pg.textos.map((p) => [meio(p.tamanho), p.texto.length] as [number, number])) ?? 11;
    for (const zona of ["alto", "pe"] as const) {
      const dela = todas.filter((c) => c.pagina === i && c.zona === zona).sort((a, b) => a.camada - b.camada);
      const fora = dela.findIndex((c, k) => {
        const seguinte = dela[k + 1]?.linha ?? c.seguinte;
        return !seguinte || Math.abs(seguinte.base - c.linha.base) > corpo * (zona === "pe" ? 3.5 : 2);
      });
      const juntas = dela.slice(0, fora + 1);
      if (!juntas.length || !juntas[juntas.length - 1]!.seguinte) continue;
      const soNumero = juntas.length === 1 && /^[-–—\s]*(?:p[áa]?g?(?:ina|e)?\.?\s*)?#(?:\s*(?:de|of|sur|\/)\s*#)?[-–—\s]*$/.test(juntas[0]!.chave) && juntas[0]!.numeros[0]?.valor === pg.numero;
      // Numa capa, o nome em letra menor que a do título é dela: cabeçalho é o que está longe de um texto.
      if (!soNumero && (abertura.has(i) || !juntas.every((c) => c.linha.tamanho <= corpo * 0.92 && !/^[\d*†‡]/.test(c.texto)))) continue;
      if (soNumero) {
        juntas[0]!.daPagina = 0;
        if (juntas[0]!.numeros[1]?.valor === totalDoPdf) juntas[0]!.total = 1;
      }
      for (const c of juntas) {
        c.sozinha = true;
        boas.add(c);
      }
    }
  });
  // Frases iguais no começo de duas páginas podem ser só do texto: o que se repete colado a um parágrafo é dele.
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (const g of grupos) {
      if (!boas.has(g[0]!) || g[0]!.enfeite || g[0]!.sozinha || g[0]!.daPagina !== null) continue;
      const vizinha = (c: Candidata, d: number) => todas.find((o) => o.pagina === c.pagina && o.zona === c.zona && o.camada === c.camada + d);
      const corrida = (c: Candidata | undefined): boolean => !!c?.colada && largura(c.linha) > paginas[c.pagina]!.largura * 0.6;
      const coladas = g.filter((c) => {
        const [para, de] = [vizinha(c, 1), vizinha(c, -1)];
        return (c.colada && !(para && boas.has(para))) || corrida(c) || (!!de?.colada && !boas.has(de)) || corrida(de);
      });
      if (coladas.length <= g.length / 2) continue;
      for (const c of g) boas.delete(c);
      mudou = true;
    }
  }
  // Uma linha só sai do texto se tudo entre ela e a borda também saiu.
  for (const c of [...todas].sort((a, b) => a.camada - b.camada)) {
    if (!boas.has(c)) continue;
    c.aceita = c.camada === 0 || todas.some((o) => o.pagina === c.pagina && o.zona === c.zona && o.camada === c.camada - 1 && o.aceita);
  }
  return paginas.map((pg, i) => {
    const minhas = todas.filter((c) => c.aceita && c.pagina === i);
    const fora = new Set<Pedaco>(minhas.flatMap((c) => c.linha.pedacos));
    pg.textos = pg.textos.filter((p) => !fora.has(p));
    const segs = segmentar(pg.textos.filter((p) => !p.torto));
    const x1 = Math.min(...segs.map((s) => s.x1), ...minhas.map((c) => c.linha.x1));
    const x2 = Math.max(...segs.map((s) => s.x2), ...minhas.map((c) => c.linha.x2));
    const zona = (z: "alto" | "pe") => minhas.filter((c) => c.zona === z).sort((a, b) => a.linha.base - b.linha.base);
    const comNumero = minhas.find((c) => c.daPagina !== null);
    const n = comNumero?.numeros[comNumero.daPagina!];
    const ROM = n?.romano ? comNumero!.texto.slice(n.onde, n.onde + n.tamanho) : "";
    // O traço que separa o cabeçalho do texto vai embora com ele.
    const alto = zona("alto");
    const pe = zona("pe");
    const cabecalho = alto.map((c) => paraMargem(c, x1, x2, pg.largura));
    const rodape = pe.map((c) => paraMargem(c, x1, x2, pg.largura));
    const umTraco = (perto: (y: number) => number) => pg.reguas.find((r) => perto(r.y1) > 0 && perto(r.y1) < 14 && r.x2 - r.x1 > (x2 - x1) * 0.8);
    const deBaixo = alto.length ? umTraco((y) => y - alto[alto.length - 1]!.linha.y2) : undefined;
    const deCima = pe.length ? umTraco((y) => pe[0]!.linha.y1 - y) : undefined;
    if (deBaixo) cabecalho[cabecalho.length - 1]!.traco = { onde: "baixo", borda: { cor: deBaixo.cor, grossura: deBaixo.grossura }, vao: deBaixo.y1 - alto[alto.length - 1]!.linha.y2 };
    if (deCima) rodape[0]!.traco = { onde: "cima", borda: { cor: deCima.cor, grossura: deCima.grossura }, vao: pe[0]!.linha.y1 - deCima.y1 };
    if (alto.length) pg.reguas = pg.reguas.filter((r) => r.y1 > alto[alto.length - 1]!.linha.y2 + 14 || r.y1 < alto[0]!.linha.y1 - 20);
    if (pe.length) pg.reguas = pg.reguas.filter((r) => r.y1 < pe[0]!.linha.y1 - 14 || r.y1 > pe[pe.length - 1]!.linha.y2 + 20);
    return {
      cabecalho,
      rodape,
      numero: n?.valor ?? null,
      formato: ROM ? (ROM === ROM.toUpperCase() ? "ROMANO" : "romano") : "decimal",
      alto: alto.length ? alto[0]!.linha.y1 : null,
      pe: pe.length ? pg.altura - pe[pe.length - 1]!.linha.y2 : null,
    };
  });
}

function paraMargem(c: Candidata, x1: number, x2: number, larguraDaFolha: number): LinhaDaMargem {
  const saida: LinhaDaMargem = { esquerda: [], centro: [], direita: [], estilo: estiloDo(c.linha.pedacos[0]!, c.linha) };
  const total = Math.max(1, x2 - x1);
  let lidos = 0; // Onde estamos no texto da linha, para achar o número da página.
  for (const s of segmentar(c.linha.pedacos, 1.5).sort((a, b) => a.x1 - b.x1)) {
    const meio = (s.x1 + s.x2) / 2 - x1;
    const noMeioDaFolha = Math.abs((s.x1 + s.x2) / 2 - larguraDaFolha / 2) < 3 && largura(s) < larguraDaFolha * 0.5;
    const lado = noMeioDaFolha || (Math.abs(meio - total / 2) < total * 0.06 && largura(s) < total * 0.9) ? "centro" : s.x1 - x1 < total * 0.12 || meio < total * 0.42 ? "esquerda" : "direita";
    const texto = textoDaLinha(s);
    const onde = c.texto.indexOf(texto, Math.max(0, lidos - 1));
    const campos = c.numeros.map((n, k) => ({ ...n, tipo: k === c.daPagina ? ("pagina" as const) : k === c.total ? ("paginas" as const) : null })).filter((n) => n.tipo && n.onde >= onde && n.onde + n.tamanho <= onde + texto.length);
    const e = estiloDo(s.pedacos[0]!, s);
    const pedacos: PedacoDaMargem[] = [];
    let i = 0;
    for (const n of campos) {
      const de = n.onde - onde;
      if (de > i) pedacos.push({ tipo: "texto", texto: texto.slice(i, de), estilo: e });
      pedacos.push({ tipo: n.tipo! });
      i = de + n.tamanho;
    }
    if (i < texto.length) pedacos.push({ tipo: "texto", texto: texto.slice(i), estilo: e });
    if (saida[lado].length) saida[lado].push({ tipo: "texto", texto: " ", estilo: e });
    saida[lado].push(...pedacos);
    lidos = onde + texto.length;
  }
  return saida;
}

const chaveDe = (ps: PedacoDaMargem[]) => ps.map((p) => (p.tipo === "texto" ? p.texto : `{${p.tipo}}`)).join("");
export const chaveDaMargem = (ls: LinhaDaMargem[]) => ls.map((l) => [l.esquerda, l.centro, l.direita].map(chaveDe).join("|") + (l.traco ? "_" : "")).join("\n");
