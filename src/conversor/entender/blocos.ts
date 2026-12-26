// Uma página vira uma fila de blocos, na ordem de leitura: parágrafos, tabelas e figuras.
import type { Caixa, Pedaco, Traco } from "../ler/tipos.ts";
import { area, caixaDo, contem, intersecao, juntarTodas, largura } from "../ler/tipos.ts";
import type { Tabela } from "./documento.ts";
import type { Dito } from "./estrutura.ts";
import { acharGradesSemTraco, type Grade } from "./grades.ts";
import { emLinhas, linhasNaOrdem, segmentar } from "./linhas.ts";
import { type Contexto, tabelaDaEstrutura, tabelaDaGrade } from "./montar.ts";
import { ordenar, ordenarComPaineis, type Item, type Lado, type Regiao } from "./ordem.ts";
import { emParagrafos, medir, textoDaLinha, type Limites, type ParagrafoCru } from "./paragrafos.ts";
import { ehLegenda, type FiguraPedida, type PaginaSeparada, type Quadro } from "./separar.ts";

export interface Lugar extends Limites {
  colunas: number;
  indice: number;
  vao: number;
  iguais: boolean;
  lado?: Lado;
}

interface NoLugar {
  caixa: Caixa;
  lugar: Lugar;
  pagina: number;
}
export interface TextoColocado extends NoLugar {
  tipo: "texto";
  cru: ParagrafoCru;
  papel: "texto" | "titulo" | "lista" | "legenda" | "sumario" | "nota";
  nivel: number;
  /** Quem disse o que ele é foi o próprio PDF. */
  dito: boolean;
  /** O marcador, quando a estrutura o traz separado do texto. */
  rotulo: string | null;
  xRotulo: number | null;
  quadro: Quadro | null;
  /** É o nome embaixo de uma linha de assinar. */
  assina?: boolean;
}
export interface TabelaColocada extends NoLugar {
  tipo: "tabela";
  tabela: Tabela;
}
export interface FiguraColocada extends NoLugar {
  tipo: "figura";
  figura: FiguraPedida;
}
export interface ReguaColocada extends NoLugar {
  tipo: "regua";
  regua: Traco;
  /** É uma linha de assinar: os traços que estão nesta altura. */
  assinar?: Traco[];
}
export type Colocado = TextoColocado | TabelaColocada | FiguraColocada | ReguaColocada;

export interface PaginaEmBlocos {
  colocados: Colocado[];
  /** Presas à folha, e não ao texto. */
  soltas: FiguraPedida[];
  ordemIncerta: boolean;
  tabelaIncerta: boolean;
}

type ItemDaPagina = Item & { textos?: Pedaco[]; atomo?: { grade: Grade } | { quadro: Quadro } | { figura: FiguraPedida } | { regua: Traco } };

const centro = (c: Caixa): [number, number] => [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];

export function blocosDaPagina(pg: PaginaSeparada, ditos: Dito[] | null, limites: Limites, cx: Contexto): PaginaEmBlocos {
  const saida: PaginaEmBlocos = { colocados: [], soltas: pg.figuras.filter((f) => f.solta), ordemIncerta: false, tabelaIncerta: pg.grades.some((g) => !g.certa) };
  const noTexto = pg.figuras.filter((f) => !f.solta);
  const direitos = pg.textos.filter((p) => !p.torto);
  const tortos = pg.textos.filter((p) => p.torto);
  const naCaixa = (c: Caixa, ps: Pedaco[]) => ps.filter((p) => contem(c, ...centro(caixaDo(p)), 0.8));

  // O que está dentro de tabela ou quadro não conta para achar as colunas da página.
  const daGrade = new Map<Grade, Pedaco[]>();
  const doQuadro = new Map<Quadro, Pedaco[]>();
  const presos = new Set<Pedaco>();
  for (const g of pg.grades) {
    const ps = naCaixa(g, pg.textos).filter((p) => !presos.has(p));
    daGrade.set(g, ps);
    for (const p of ps) presos.add(p);
  }
  for (const q of [...pg.quadros].sort((a, b) => area(a) - area(b))) {
    const ps = naCaixa(q, direitos).filter((p) => !presos.has(p));
    doQuadro.set(q, ps);
    if (ps.length) {
      const t = juntarTodas(ps.map(caixaDo));
      q.folga = { lado: Math.max(1, t.x1 - q.x1), cima: Math.max(1, t.y1 - q.y1), baixo: Math.max(1, q.y2 - t.y2) };
    }
    for (const p of ps) presos.add(p);
  }
  let livres = direitos.filter((p) => !presos.has(p));
  // Nos artigos do LaTeX, o vão entre as duas colunas é da largura de uma letra: as linhas de uma emendariam nas da outra.
  const apertadas = ordenar(segmentar(livres, 0.9).map((s) => ({ ...s, texto: textoDaLinha(s) })), pg.largura).regioes.some((r) => r.colunas > 1 && r.iguais && r.itens.length >= 6 && r.vao < cx.corpo * 1.5);
  const vao = apertadas ? 0.9 : 1.5;

  // Tabela sem traço nenhum: só quando a estrutura não diz outra coisa.
  if (!ditos) {
    // Numa página em colunas, cada coluna se olha sozinha.
    const soltos = segmentar(livres, vao).map((s) => ({ ...s, texto: textoDaLinha(s) }));
    const colunas = (pg.paineis.length ? ordenarComPaineis(soltos, pg.largura, pg.paineis) : ordenar(soltos, pg.largura)).regioes.map((r) => r.itens.flatMap((s) => s.pedacos));
    for (const g of colunas.flatMap((ps) => acharGradesSemTraco(ps, { x1: 0, x2: pg.largura }))) {
      const ps = naCaixa(g, livres);
      if (pg.figuras.some((f) => !f.solta && area(intersecao(f, g)) > 0)) continue;
      daGrade.set(g, ps);
      const fora = new Set(ps);
      livres = livres.filter((p) => !fora.has(p));
      saida.tabelaIncerta = true;
    }
  }

  const itens: ItemDaPagina[] = segmentar(livres, vao).map((s) => ({ ...s, texto: textoDaLinha(s), textos: s.pedacos }));
  for (const [g] of daGrade) itens.push({ x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, texto: null, tamanho: 0, atomo: { grade: g } });
  for (const [q, ps] of doQuadro) if (ps.length) itens.push({ x1: q.x1, y1: q.y1, x2: q.x2, y2: q.y2, texto: null, tamanho: 0, atomo: { quadro: q } });
  for (const f of noTexto) itens.push({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2, texto: null, tamanho: 0, atomo: { figura: f } });
  for (const r of pg.reguas) itens.push({ x1: r.x1, y1: r.y1 - 0.5, x2: r.x2, y2: r.y1 + 0.5, texto: null, tamanho: 0, atomo: { regua: r } });
  const ordem = pg.paineis.length ? ordenarComPaineis(itens, pg.largura, pg.paineis) : ordenar(itens, pg.largura);
  const lugarDa = (r: Regiao<ItemDaPagina>): Lugar => (r.colunas > 1 ? { x1: r.x1, x2: r.x2, colunas: r.colunas, indice: r.indice, vao: r.vao, iguais: r.iguais, ...(r.lado ? { lado: r.lado } : {}) } : { ...limites, colunas: 1, indice: 0, vao: 0, iguais: true });

  const texto = (cru: ParagrafoCru, lugar: Lugar, quadro: Quadro | null): TextoColocado => ({ tipo: "texto", caixa: juntarTodas(cru.linhas), lugar, pagina: pg.numero, cru, papel: ehLegenda(textoDaLinha(cru.linhas[0]!)) && cru.linhas.length <= 3 ? "legenda" : "texto", nivel: 0, dito: false, rotulo: null, xRotulo: null, quadro });

  const deQuadro = (q: Quadro, ps: Pedaco[], lugar: Lugar): Colocado[] => {
    const segs = segmentar(ps);
    const folga = Math.max(2, Math.min(...segs.map((s) => s.x1)) - q.x1);
    const dentro = { x1: q.x1 + folga, x2: Math.max(q.x2 - folga, ...segs.map((s) => s.x2)) };
    return ordenar(segs.map((s) => ({ ...s, texto: textoDaLinha(s) })), pg.largura).regioes.flatMap((r) => emParagrafos(emLinhas(r.itens), r.colunas > 1 ? r : dentro, cx.corpo).map((c) => texto(c, { ...lugar, ...dentro }, q)));
  };

  const atomo = (a: NonNullable<ItemDaPagina["atomo"]>, lugar: Lugar): Colocado[] => {
    if ("grade" in a) return [{ tipo: "tabela", caixa: a.grade, lugar, pagina: pg.numero, tabela: tabelaDaGrade(a.grade, daGrade.get(a.grade)!, lugar, cx, undefined, pg.figurasDaGrade) }];
    if ("quadro" in a) return deQuadro(a.quadro, doQuadro.get(a.quadro)!, lugar);
    if ("figura" in a) return [{ tipo: "figura", caixa: a.figura, lugar, pagina: pg.numero, figura: a.figura }];
    return [{ tipo: "regua", caixa: { x1: a.regua.x1, x2: a.regua.x2, y1: a.regua.y1, y2: a.regua.y1 }, lugar, pagina: pg.numero, regua: a.regua }];
  };

  const porLugar = (itensDaRegiao: ItemDaPagina[], lugar: Lugar): Colocado[] => {
    const fila: Colocado[] = [];
    let segs: Pedaco[] = [];
    const soltar = () => {
      if (segs.length) fila.push(...emParagrafos(emLinhas(segmentar(segs)), lugar, cx.corpo, undefined).map((c) => texto(c, lugar, null)));
      segs = [];
    };
    for (const i of [...itensDaRegiao].sort((a, b) => (a.texto === null ? a.y1 : a.y1 + 1) - (b.texto === null ? b.y1 : b.y1 + 1))) {
      if (i.textos) segs.push(...i.textos);
      else if (i.atomo) {
        soltar();
        fila.push(...atomo(i.atomo, lugar));
      }
    }
    soltar();
    return fila;
  };

  if (!ditos) {
    saida.ordemIncerta = ordem.incerta;
    saida.colocados = ordem.regioes.flatMap((r) => porLugar(r.itens, lugarDa(r)));
  } else {
    // A ordem e os papéis vêm da estrutura; o lugar de cada bloco, da página.
    const lugarPara = (c: Caixa): Lugar => {
      const r = ordem.regioes.find((o) => o.colunas > 1 && contem(o, c.x1 + 2, (c.y1 + Math.min(c.y2, c.y1 + 12)) / 2, 3) && largura(c) <= largura(o) + 4);
      return r ? lugarDa(r) : { ...limites, colunas: 1, indice: 0, vao: 0, iguais: true };
    };
    const usados = new Set<Pedaco>();
    const postas = new Set<Grade>();
    for (const d of ditos) {
      if (d.tipo === "tabela") {
        const ps = d.textos.filter((p) => !p.torto);
        const c = juntarTodas((ps.length ? ps : d.textos).map(caixaDo));
        // Os traços só valem se cercam a tabela toda: numa sem traço por cima, o cabeçalho fica de fora deles.
        const g = [...daGrade.keys()].find((o) => o.certa && !postas.has(o) && ps.every((p) => contem(o, ...centro(caixaDo(p)), 1)) && area(intersecao(o, c)) > area(c) * 0.7);
        for (const p of d.textos) usados.add(p);
        if (g) {
          postas.add(g);
          const cabecalhos = d.linhas.findIndex((l) => !l.every((k) => k.titulo));
          const lugar = lugarPara(g);
          saida.colocados.push({ tipo: "tabela", caixa: g, lugar, pagina: pg.numero, tabela: tabelaDaGrade(g, daGrade.get(g)!, lugar, cx, cabecalhos > 0 ? cabecalhos : undefined, pg.figurasDaGrade) });
          for (const p of daGrade.get(g)!) usados.add(p);
        } else {
          const lugar = lugarPara(c);
          const { tabela, caixa } = tabelaDaEstrutura(d, pg, lugar, cx);
          saida.colocados.push({ tipo: "tabela", caixa, lugar, pagina: pg.numero, tabela });
          for (const [o] of daGrade) if (area(intersecao(o, caixa)) > area(o) * 0.7) postas.add(o);
        }
        continue;
      }
      // Um bloco que caiu dentro de uma tabela já colocada pela grade não se repete.
      const ps = d.textos.filter((p) => !usados.has(p) && !p.torto);
      const rotulo = d.rotulo.filter((p) => !usados.has(p));
      if (!ps.length && !rotulo.length) continue;
      const linhas = linhasNaOrdem(ps.length ? ps : rotulo);
      for (const p of [...ps, ...rotulo]) usados.add(p);
      const primeiraColuna = linhas.findIndex((l, i) => i > 0 && l.base < linhas[i - 1]!.base - l.tamanho * 2);
      const juntas = primeiraColuna > 0 ? linhas.slice(0, primeiraColuna) : linhas;
      const caixa = juntarTodas(juntas);
      const quadro = [...doQuadro.keys()].find((q) => contem(q, ...centro(caixa))) ?? null;
      let lugar = lugarPara(caixa);
      if (quadro) {
        const x = Math.min(...doQuadro.get(quadro)!.map((p) => p.xs[0]!));
        lugar = { ...lugar, x1: x, x2: Math.max(quadro.x2 - (x - quadro.x1), caixa.x2) };
      }
      // Alinhamento e recuo se medem na primeira coluna; o texto leva todas as linhas.
      const cru: ParagrafoCru = { ...medir(juntas, lugar), linhas };
      saida.colocados.push({ tipo: "texto", caixa: juntarTodas(primeiraColuna > 0 ? linhas.slice(primeiraColuna) : linhas), lugar, pagina: pg.numero, cru, papel: d.papel, nivel: d.nivel, dito: true, rotulo: rotulo.length && ps.length ? textoDaLinha(linhasNaOrdem(rotulo)[0]!) : null, xRotulo: rotulo.length ? rotulo[0]!.xs[0]! : null, quadro });
    }
    saida.tabelaIncerta = [...daGrade].some(([g, ps]) => !g.certa && !postas.has(g) && !ps.some((p) => usados.has(p)));
    // O que a estrutura esqueceu entra no lugar dele na página.
    const sobras = ordem.regioes.flatMap((r) => {
      const itensDela = r.itens.flatMap((i): ItemDaPagina[] => {
        if (i.textos) {
          const t = i.textos.filter((p) => !usados.has(p));
          return t.length ? [{ ...i, textos: t }] : [];
        }
        if (i.atomo && "grade" in i.atomo) return postas.has(i.atomo.grade) || daGrade.get(i.atomo.grade)!.some((p) => usados.has(p)) ? [] : [i];
        if (i.atomo && "quadro" in i.atomo) {
          const q = i.atomo.quadro;
          const t = doQuadro.get(q)!.filter((p) => !usados.has(p));
          doQuadro.set(q, t);
          return t.length ? [i] : [];
        }
        return [i];
      });
      return itensDela.length ? porLugar(itensDela, lugarDa(r)) : [];
    });
    // Uma célula cuja grade não foi usada, mas cujo texto a estrutura leu só em parte: o resto vai em parágrafos.
    for (const [g, ps] of daGrade) if (!postas.has(g) && ps.some((p) => usados.has(p))) {
      const t = ps.filter((p) => !usados.has(p) && !p.torto);
      if (t.length) sobras.push(...porLugar([{ ...juntarTodas(t.map(caixaDo)), texto: "", tamanho: 0, textos: t }], { ...limites, colunas: 1, indice: 0, vao: 0, iguais: true }));
    }
    for (const s of sobras) {
      const i = saida.colocados.findIndex((c) => c.lugar.colunas === s.lugar.colunas && c.lugar.indice === s.lugar.indice && (c.caixa.y1 + c.caixa.y2) / 2 > (s.caixa.y1 + s.caixa.y2) / 2);
      const semRegiao = i < 0 ? saida.colocados.findIndex((c) => c.lugar.colunas === 1 && c.caixa.y1 > s.caixa.y2) : i;
      if (semRegiao < 0) saida.colocados.push(s);
      else saida.colocados.splice(semRegiao, 0, s);
    }
  }

  // O texto de lado, ou torto, vai no fim da página, um parágrafo para cada.
  const livresTortos = tortos.filter((p) => !presos.has(p) && !ditos?.some((d) => d.tipo === "tabela" && d.textos.includes(p)));
  if (livresTortos.length) {
    saida.ordemIncerta = true;
    const grupos: Pedaco[][] = [];
    for (const p of livresTortos) {
      const g = grupos[grupos.length - 1];
      if (g && p.op - g[g.length - 1]!.op < 12 && Math.abs(p.tamanho - g[0]!.tamanho) < 0.5) g.push(p);
      else grupos.push([p]);
    }
    const lugar: Lugar = { ...limites, colunas: 1, indice: 0, vao: 0, iguais: true };
    for (const g of grupos) {
      const lidos = g.map((p, i) => ({ ...p, base: g[0]!.base, tamanho: g[0]!.tamanho, xs: p.xs.map((_, k) => limites.x1 + i * 1000 + k) }));
      const linha = { x1: limites.x1, x2: limites.x1 + 50, y1: pg.altura - 1, y2: pg.altura, pedacos: lidos, base: pg.altura, tamanho: g[0]!.tamanho };
      const cru: ParagrafoCru = { ...medir([linha], lugar), marcador: null, alinhamento: null, esquerda: 0, primeira: 0, cheio: false };
      saida.colocados.push({ ...texto(cru, lugar, null), papel: "texto" });
    }
  }
  return saida;
}
