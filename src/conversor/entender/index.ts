// Junta as páginas num documento só: o que atravessa a página se emenda, o que se repete vai para o cabeçalho, e cada
// trecho ganha o papel que tem no Word. Não lê PDF nem escreve Word.
import type { ValeConferir } from "../../contratos/conversor.ts";
import { acharIdioma } from "../../reconhecer/idiomas.ts";
import { semNome } from "../ler/letras.ts";
import type { Caixa, Comentario, SobreOPdf } from "../ler/tipos.ts";
import { altura, caixaDo } from "../ler/tipos.ts";
import { comPoucoTexto, folhasDeAbertura, LINHAS_DE_PAGINA, prenderLogotipos } from "./abertura.ts";
import { acharAssinaturas, linhaDeAssinar } from "./assinaturas.ts";
import { blocosDaPagina, type Colocado, type PaginaEmBlocos, type TextoColocado } from "./blocos.ts";
import type { Bloco, Documento, Estilo, EstiloDoParagrafo, Figura, Margem, Paragrafo, Secao, Tabela } from "./documento.ts";
import { temEstilo, textoDo } from "./documento.ts";
import { estruturaServe, lerEstrutura, type Dito } from "./estrutura.ts";
import { maisComum, mediana, meio, segmentar } from "./linhas.ts";
import { Listas } from "./listas.ts";
import { acharMargens, chaveDaMargem, type MargemDaPagina } from "./margens.ts";
import { palavrasDaFigura, paragrafoVazio, paraFigura, paraParagrafo, posicaoDoMarcador, tirarMarcador, type Contexto } from "./montar.ts";
import { acharNotas } from "./notas.ts";
import { textoDaLinha, type Limites } from "./paragrafos.ts";
import { imagensDa, type PaginaSeparada } from "./separar.ts";
import { acharTitulos } from "./titulos.ts";
import { mesmoEstilo, Vocabulario } from "./trechos.ts";

export interface Materia {
  paginas: PaginaSeparada[];
  comentarios: Comentario[];
  sobre: SobreOPdf;
  totalDoPdf: number;
  conferir: ValeConferir[];
}

/** O nome de um lugar de dentro do documento, para onde um link aponta. */
export const nomeDaAncora = (pagina: number, y: number | null) => `p${pagina}_${y === null ? 0 : Math.max(0, Math.round(y))}`;

const FIM = /[.!?:;…][)"”»’\]]*$/u;
const PARTIDA = /\p{L}[-\u2010\u00ad]$/u;

interface NaFila {
  c: Colocado;
  /** O que veio de outras páginas ou colunas e se emendou a este texto. */
  pagina: number; // Posição na lista de páginas.
}

export function entender({ paginas, comentarios, sobre, totalDoPdf, conferir }: Materia): Documento {
  for (const pg of paginas) if (pg.textos.some((p) => semNome(p.texto))) conferir.push({ pagina: pg.numero, motivo: "letra-trocada" });
  prenderComentarios(paginas, comentarios);
  const poucas = comPoucoTexto(paginas);
  const abertura = folhasDeAbertura(poucas);
  const margens = acharMargens(paginas, totalDoPdf, abertura);

  const corpo = maisComum(paginas.flatMap((pg) => pg.textos.map((p) => [meio(p.tamanho), p.texto.length] as [number, number]))) ?? 11;
  const vocabulario = new Vocabulario();
  const linhas: string[] = [];
  for (const pg of paginas)
    for (const s of segmentar(pg.textos)) {
      const linha = textoDaLinha(s);
      vocabulario.juntar(linha);
      linhas.push(linha);
    }
  const limites = acharLimites(paginas, abertura);
  for (const i of abertura) prenderLogotipos(paginas[i]!, limites[i]!);

  // A estrutura do PDF só vale se servir para o documento inteiro.
  const ditos = paginas.map((pg): Dito[] | null => (pg.estrutura && !pg.reconhecida && pg.textos.length ? lerEstrutura(pg.estrutura, pg.textos) : null));
  const comEstrutura = paginas.map((pg, i) => ({ ditos: ditos[i] ?? [], textos: pg.textos })).filter((_, i) => ditos[i]);
  const serve = comEstrutura.length > 0 && estruturaServe(comEstrutura);
  const emBlocos: PaginaEmBlocos[] = paginas.map((pg, i) => {
    const dela = serve && ditos[i] && estruturaServe([{ ditos: ditos[i]!, textos: pg.textos }]) ? ditos[i]! : null;
    const cx: Contexto = { pagina: pg.numero, corpo, passo: 1.2, vocabulario };
    return blocosDaPagina(pg, dela, limites[i]!, cx);
  });
  emBlocos.forEach((b, i) => {
    if (b.ordemIncerta) conferir.push({ pagina: paginas[i]!.numero, motivo: "ordem-incerta" });
    if (b.tabelaIncerta) conferir.push({ pagina: paginas[i]!.numero, motivo: "tabela-incerta" });
    if (paginas[i]!.reconhecida) conferir.push({ pagina: paginas[i]!.numero, motivo: "texto-reconhecido" });
    if (imagensDa(paginas[i]!).some((f) => f.formula && f.imagem)) conferir.push({ pagina: paginas[i]!.numero, motivo: "formula-virou-imagem" });
    if (paginas[i]!.figuras.some((f) => f.avisa)) conferir.push({ pagina: paginas[i]!.numero, motivo: "desenho-virou-imagem" });
  });
  acharAssinaturas(emBlocos, corpo);
  acharTitulos(emBlocos, corpo, sobre.sumario);
  const notas = acharNotas(emBlocos, corpo);

  // ---- Uma fila só, com o que atravessa a página emendado ----
  const fila: NaFila[] = [];
  const emendadas = new Set<number>(); // Páginas que começam no meio de um parágrafo da anterior.
  const pontas = new Map<Colocado, Ponta>();
  const depoisDoQueSaiu = new Set<Colocado>(); // O texto que ficava logo acima destes foi para a página anterior.
  const recuaPrimeira = usaRecuo(emBlocos);
  emBlocos.forEach((pg, i) => {
    const cs = [...pg.colocados];
    for (let k = 0; k < cs.length; k++) {
      const c = cs[k]!;
      const u = fila[fila.length - 1];
      const mudou = !!u && (u.pagina !== i || u.c.lugar.indice !== c.lugar.indice || u.c.lugar.colunas !== c.lugar.colunas);
      if (mudou && k <= 3 || (mudou && u!.pagina === i)) {
        const antes = ultimoTexto(fila);
        if (antes && antes.c.tipo === "texto" && c.tipo === "texto" && seguidas(antes, i, paginas) && continua(antes.c, c, recuaPrimeira, antes !== u || !c.lugar.iguais || !antes.c.lugar.iguais || cs.slice(0, k).some((o) => o.tipo !== "texto"))) {
          antes.c.cru.linhas = [...antes.c.cru.linhas, ...c.cru.linhas];
          antes.c.cru.cheio = c.cru.cheio;
          antes.c.caixa = { ...antes.c.caixa };
          pontas.set(antes.c, { c, pagina: i });
          if (k === 0 && u!.pagina !== i) emendadas.add(i);
          continue;
        }
        if (k === 0 && u && u.c.tipo === "tabela" && c.tipo === "tabela" && u.pagina !== i && seguidas(u, i, paginas) && mesmasColunas(u.c.tabela, c.tabela)) {
          emendarTabela(u.c.tabela, c.tabela);
          pontas.set(u.c, { c, pagina: i });
          emendadas.add(i);
          continue;
        }
      }
      // Uma figura no alto da página, no meio de um parágrafo: o texto se emenda e a figura vem depois.
      if (k === 0 && c.tipo !== "texto" && !ehFormula(c) && u && u.pagina !== i) {
        const j = cs.findIndex((o) => o.tipo === "texto" && o.papel === "texto");
        const t = cs[j];
        const antes = ultimoTexto(fila);
        if (j > 0 && j <= 3 && t?.tipo === "texto" && antes?.c.tipo === "texto" && seguidas(antes, i, paginas) && continua(antes.c, t, recuaPrimeira, true)) {
          antes.c.cru.linhas = [...antes.c.cru.linhas, ...t.cru.linhas];
          antes.c.cru.cheio = t.cru.cheio;
          pontas.set(antes.c, { c: t, pagina: i });
          cs.splice(j, 1);
          if (cs[j]) depoisDoQueSaiu.add(cs[j]);
          k--;
          continue;
        }
      }
      fila.push({ c, pagina: i });
    }
  });

  // ---- As seções: onde muda a folha, a numeração, o cabeçalho ou o número de colunas ----
  const corpos = paginas.map((pg, i) => corpoDaPagina(pg, emBlocos[i]!));
  const molduraDe = (is: number[]) => moldura(is.map((i) => paginas[i]!), is.map((i) => corpos[i]!), is.map((i) => limites[i]!), is.map((i) => margens[i]!));
  // A folha de abertura que não começa na altura das outras tem a seção dela, e a margem de cima é que dá o lugar. O espaço
  // antes do parágrafo não serve: no alto de uma página que não seja a primeira, o Word 2013 em diante o joga fora.
  const sozinhas = new Set<number>();
  for (const { de, ate } of agruparPaginas(paginas, margens)) {
    const delas = intervalo(de, ate);
    const resto = delas.filter((i) => !abertura.has(i));
    const { cima } = molduraDe(resto.length ? resto : delas).margens;
    for (const i of delas) {
      const desce = abertura.has(i) && corpos[i] && !emendadas.has(i) ? corpos[i].y1 - cima : 0;
      if (desce < -8 || (desce > 8 && i > 0)) sozinhas.add(i);
    }
  }
  const grupos = agruparPaginas(paginas, margens, sozinhas);
  const doGrupo = paginas.map((_, i) => grupos.findIndex((g) => i >= g.de && i <= g.ate));
  const molduras = grupos.map((g) => molduraDe(intervalo(g.de, g.ate)));
  // Numa capa que começa bem no alto, a linha vazia do cabeçalho sobe: embaixo dela, o texto desceria.
  grupos.forEach((g, k) => {
    const { margens: m } = molduras[k]!;
    if (abertura.has(g.ate) && !g.cabecalho) m.cabecalho = Math.max(0, Math.min(m.cabecalho, m.cima - corpo * 2.2));
  });

  const listas = new Listas();
  const cxDe = (i: number): Contexto => ({ pagina: paginas[i]!.numero, corpo, passo: 1.2, vocabulario });
  const ehLista = decidirListas(fila);
  const secoes: Secao[] = [];
  const medidos: Medido[] = [];
  let grupoAberto = -1;
  let colunasAbertas = 1;
  let desdeOItem = 0;
  let forcar = false;

  const abrirSecao = (g: number, colunas: { quantas: number; vao: number }, continuaNaPagina: boolean) => {
    const m = molduras[g]!;
    const nova = grupoAberto !== g;
    secoes.push({ largura: m.largura, altura: m.altura, margens: m.margens, colunas, continua: continuaNaPagina, numeracao: nova ? grupos[g]!.numeracao : grupos[g]!.numeracao && { ...grupos[g]!.numeracao!, inicio: null }, cabecalho: grupos[g]!.cabecalho, rodape: grupos[g]!.rodape, blocos: [] });
    grupoAberto = g;
    colunasAbertas = colunas.quantas;
  };

  const passoDoTexto = maisComum(fila.flatMap(({ c }) => (c.tipo === "texto" && c.papel !== "titulo" && c.cru.passo ? [[Math.round(c.cru.passo * 50) / 50, c.cru.linhas.length] as [number, number]] : []))) ?? 1.18;
  const porPagina = new Map<number, NaFila[]>();
  for (const f of fila) {
    if (!porPagina.has(f.pagina)) porPagina.set(f.pagina, []);
    porPagina.get(f.pagina)!.push(f);
  }
  paginas.forEach((pg, i) => {
    const g = doGrupo[i]!;
    const m = molduras[g]!;
    const daPagina = porPagina.get(i) ?? [];
    const soltas = emBlocos[i]!.soltas;
    const primeiro = daPagina[0]?.c;
    const colunasDo = (c: Colocado | undefined) => (c && c.lugar.colunas > 1 && c.lugar.iguais ? { quantas: c.lugar.colunas, vao: c.lugar.vao } : { quantas: 1, vao: 0 });
    let novaPagina = false;
    if (grupoAberto !== g) {
      if (!daPagina.length && emendadas.has(i) && !soltas.length && secoes.length) return; // A página inteira se emendou à anterior.
      abrirSecao(g, colunasDo(primeiro), false);
    } else if (i > 0) {
      const sobrou = m.fundo - Math.max(corpos[i - 1]?.y2 ?? 0, m.margens.cima);
      const vazia = !daPagina.length && !emendadas.has(i);
      const separada = paginas[i]!.numero !== paginas[i - 1]!.numero + 1;
      // De uma página de pouco texto para outra, a folha muda sempre, mesmo que a última linha dela esteja no pé.
      const deUmaFolhaSo = !emendadas.has(i) && poucas[i - 1]! && !paginas[i - 1]!.figuras.some((f) => !f.solta && !f.formula);
      if (vazia || forcar || separada || deUmaFolhaSo || (!emendadas.has(i) && primeiro && sobrou > precisa(primeiro, corpo) + corpo * 1.5) || soltas.length) novaPagina = !emendadas.has(i) || vazia;
    }
    forcar = false;
    const secaoDaPagina = () => secoes[secoes.length - 1]!;

    // O que fica preso à folha entra no primeiro parágrafo dela.
    const presas = soltas.map((f) => paraFigura(f, limites[i]!, pg.numero));
    const vazia = !daPagina.length && !emendadas.has(i);
    if (vazia) {
      const temSolta = presas.filter((p): p is Figura => p !== null);
      if (temSolta.length) {
        if (novaPagina) temSolta[0]!.novaPagina = true;
        secaoDaPagina().blocos.push(...temSolta);
      } else if (i > 0 || paginas.length === 1) secaoDaPagina().blocos.push({ ...paragrafoVazio(pg.numero), ...(novaPagina ? { novaPagina: true } : {}) });
      forcar = true;
      return;
    }
    let abriu = novaPagina;
    for (const f of presas) if (f) {
      if (abriu) f.novaPagina = true;
      abriu = false;
      secaoDaPagina().blocos.push(f);
    }

    daPagina.forEach((f, k) => {
      const c = f.c;
      const cols = colunasDo(c);
      if (cols.quantas !== colunasAbertas) {
        const comPagina = k === 0 && abriu;
        abrirSecao(g, cols, !comPagina);
        if (comPagina) abriu = false;
      }
      const anterior = medidos[medidos.length - 1];
      const mesmaFolha = !!anterior && k > 0 && !depoisDoQueSaiu.has(c) && anterior.pagina === i && anterior.c.lugar.indice === c.lugar.indice && anterior.c.lugar.colunas === c.lugar.colunas;
      // O texto que passa de uma coluna para duas, ou de volta, mede o espaço até o que estiver logo acima.
      const mudouDeColunas = !!anterior && k > 0 && anterior.pagina === i && anterior.c.lugar.colunas !== c.lugar.colunas;
      const acima = mudouDeColunas ? medidos.filter((o) => o.pagina === i && o.c.lugar.colunas === anterior.c.lugar.colunas && o.c.caixa.y1 < c.caixa.y1) : [];
      const noAlto = k === 0 && !emendadas.has(i) && (abriu || novaPagina || (!secaoDaPagina().continua && secaoDaPagina().blocos.every((b) => b.tipo === "figura" && b.solta)));
      if (c.tipo === "regua" && !c.assinar) {
        const p = secaoDaPagina().blocos.at(-1);
        if (p?.tipo === "paragrafo" && mesmaFolha && c.regua.x2 - c.regua.x1 > (c.lugar.x2 - c.lugar.x1) * 0.5) p.tracoAbaixo = { cor: c.regua.cor, grossura: c.regua.grossura, vao: Math.max(1, Math.min(30, c.regua.y1 - anterior!.c.caixa.y2)) };
        return;
      }
      let bloco: Bloco | null;
      if (c.tipo === "regua") bloco = linhaDeAssinar(c.assinar!, c.lugar.x1, pg.numero);
      else if (c.tipo === "tabela") bloco = c.tabela;
      else if (c.tipo === "figura") bloco = paraFigura(c.figura, c.lugar, pg.numero, c.lugar.colunas === 1) ?? palavrasDaFigura(c.figura, corpo, pg.numero);
      else bloco = paraTexto(c, cxDe(i), limites[i]!, ehLista.has(c) ? listas : null, desdeOItem);
      if (!bloco) return;
      if (bloco.tipo === "paragrafo" && bloco.papel === "lista") desdeOItem = 0;
      else desdeOItem++;
      if (abriu) bloco.novaPagina = true;
      abriu = false;
      if (k > 0 && acabouAColuna(emBlocos[i]!.colocados, c, m.fundo, corpo)) bloco.novaColuna = true;
      medidos.push({ c, bloco, pagina: i, vao: mesmaFolha ? distanciaEntre(anterior!.c, c, passoDoTexto, anterior!.bloco.tipo === "paragrafo" && anterior!.bloco.tracoAbaixo ? anterior!.bloco.tracoAbaixo.vao + anterior!.bloco.tracoAbaixo.grossura : 0) : acima.length ? Math.min(...acima.map((o) => distanciaEntre(o.c, c, passoDoTexto))) : noAlto ? Math.max(0, topoDe(c) - m.margens.cima) : null, noAlto, anterior: mesmaFolha || acima.length ? anterior!.bloco : null });
      secaoDaPagina().blocos.push(bloco);
    });
  });

  porAncoras(medidos, paginas);
  medirNaVirada(medidos, new Set(secoes.filter((s) => !s.continua).map((s) => s.blocos[0])), pontas, passoDoTexto, corpo);
  // O espaço em volta de uma assinatura não é o do texto.
  const estilos = acharEstilos(medidos.filter(({ c }) => c.tipo !== "regua" && !(c.tipo === "texto" && c.assina)), corpo);
  // Quem não se sabe de que lado está, está à esquerda: não herda o meio nem a direita dos títulos vizinhos.
  for (const { bloco } of medidos) if (bloco.tipo === "paragrafo" && !bloco.alinhamento && ["centro", "direita"].includes(estiloDe(bloco, estilos).alinhamento)) bloco.alinhamento = "esquerda";
  espacar(medidos, estilos);
  for (const s of secoes) s.blocos = porLadoALado(s.blocos, medidos, limites);
  const uteis = secoes.filter((s) => s.blocos.length);
  if (!uteis.length) uteis.push({ largura: 595.3, altura: 841.9, margens: { cima: 72, baixo: 72, esquerda: 72, direita: 72, cabecalho: 36, rodape: 36 }, colunas: { quantas: 1, vao: 0 }, continua: false, numeracao: null, cabecalho: null, rodape: null, blocos: [paragrafoVazio(1)] });
  uteis[0]!.continua = false;

  return {
    titulo: semValor(sobre.titulo),
    autor: semValor(sobre.autor),
    idioma: idiomaCompleto(acharIdioma(linhas.join("\n"), sobre.idioma)),
    ...estilos,
    secoes: uteis,
    listas: listas.listas,
    notas: notas.achadas.map((n) => ({ blocos: n.textos.map((t) => ({ ...paraParagrafo(t.cru, t.lugar, cxDe(0)), papel: "texto" as const, recuo: { esquerda: 0, primeira: 0 }, alinhamento: null })) })),
    numeracaoDasNotas: { inicio: notas.inicio, porPagina: notas.porPagina },
    comentarios,
    conferir: semRepetir(conferir),
  };
}

/** O que alguns programas põem no título e no autor quando ninguém os escreveu. */
const semValor = (t: string | null) => (t && /^(untitled|sem t[íi]tulo|anonymous|unspecified|unknown|.*\.(docx?|pdf|html?))$/i.test(t) ? null : t);

/** Um motivo por página, na ordem das páginas. */
export function semRepetir(lista: ValeConferir[]): ValeConferir[] {
  const vistos = new Set<string>();
  return lista
    .filter((v) => {
      const k = `${v.pagina} ${v.motivo}`;
      return !vistos.has(k) && !!vistos.add(k);
    })
    .sort((a, b) => a.pagina - b.pagina);
}

function idiomaCompleto(i: string): string {
  const m = i.trim().replace("_", "-").match(/^([a-z]{2,3})(?:-([A-Za-z]{2}))?\b/i);
  if (!m) return "pt-BR";
  const lingua = m[1]!.toLowerCase();
  const pais = m[2]?.toUpperCase() ?? { pt: "BR", en: "US", es: "ES", fr: "FR", it: "IT", de: "DE" }[lingua];
  return pais ? `${lingua}-${pais}` : lingua;
}

/** O comentário que não está num grifo se prende ao texto mais perto dele. */
function prenderComentarios(paginas: PaginaSeparada[], comentarios: Comentario[]): void {
  for (const c of comentarios) {
    if (!c.ponto || c.pagina === undefined) continue;
    const i = paginas.findIndex((p) => p.numero === c.pagina);
    if (i < 0) continue;
    const { x, y } = c.ponto;
    const perto = paginas[i]!.textos.filter((p) => !p.torto).map((p) => {
      const k = caixaDo(p);
      return { p, d: Math.max(0, k.y1 - y, y - k.y2) * 4 + Math.max(0, k.x1 - x, x - k.x2) };
    });
    let alvo = perto.length ? perto.reduce((a, b) => (b.d < a.d ? b : a)).p : undefined;
    if (!alvo) {
      const f = paginas[i]!.figuras[0];
      if (f) {
        f.comentarios = [...(f.comentarios ?? []), c.numero];
        continue;
      }
      // Página sem nada: vai para o texto mais perto, nas páginas vizinhas.
      for (let d = 1; d < paginas.length && !alvo; d++) alvo = paginas[i - d]?.textos.at(-1) ?? paginas[i + d]?.textos[0];
    }
    if (alvo) alvo.comentarios = [...(alvo.comentarios ?? []), c.numero];
  }
}

/** De onde até onde vai o texto em cada página. */
function acharLimites(paginas: PaginaSeparada[], abertura: ReadonlySet<number>): Limites[] {
  const daMesmaFolha = (pg: PaginaSeparada) => Math.abs(pg.largura - paginas[0]!.largura) < 3;
  const medidas = paginas.map((pg, i) => {
    const segs = segmentar(pg.textos.filter((p) => !p.torto));
    const cheia = segs.length >= LINHAS_DE_PAGINA && !abertura.has(i);
    // Numa página de poucas linhas, quem diz a margem é o texto: o logotipo de uma capa passa dela.
    const doTexto = pg.figuras.filter((f) => !f.solta && (f.formula || cheia || !segs.length || !daMesmaFolha(pg)));
    const caixas: Caixa[] = [...segs, ...pg.grades, ...doTexto, ...doTexto.flatMap((f) => (f.formula?.numero ?? []).map(caixaDo))];
    if (!caixas.length) return null;
    return { x1: Math.min(...caixas.map((c) => c.x1)), x2: Math.max(...caixas.map((c) => c.x2)), cheia };
  });
  const boas = medidas.filter((m) => m?.cheia);
  const base = boas.length ? boas : medidas.filter((m) => m);
  const larguras = base.map((m) => m!.x2 - m!.x1).sort((a, b) => a - b);
  const comum = larguras[Math.round((larguras.length - 1) * 0.9)] ?? 400;
  const esquerda = mediana(base.map((m) => m!.x1));
  return paginas.map((pg, i) => {
    const m = medidas[i];
    // Uma página com pouco texto não diz sozinha onde é a margem.
    const x1 = m && (m.cheia || !boas.length) ? m.x1 : Math.min(m?.x1 ?? esquerda, esquerda);
    const x2 = Math.max(m?.x2 ?? 0, daMesmaFolha(pg) ? Math.min(x1 + comum, pg.largura - 10) : (m?.x2 ?? pg.largura - x1));
    return { x1, x2 };
  });
}

function usaRecuo(paginas: PaginaEmBlocos[]): boolean {
  const longos = paginas.flatMap((p) => p.colocados).filter((c): c is TextoColocado => c.tipo === "texto" && c.papel === "texto" && c.cru.linhas.length > 1);
  return longos.filter((t) => t.cru.recuado).length > longos.length * 0.4;
}

const ehFormula = (c: Colocado) => c.tipo === "figura" && !!c.figura.formula;

function ultimoTexto(fila: NaFila[]): NaFila | undefined {
  for (let i = fila.length - 1; i >= Math.max(0, fila.length - 4); i--) {
    const c = fila[i]!.c;
    if (c.tipo === "texto" && c.papel !== "legenda") return fila[i];
    // A frase passa por uma figura, mas não por uma fórmula: ela é um pedaço da frase.
    if (ehFormula(c)) return undefined;
  }
  return undefined;
}

const seguidas = (a: NaFila, i: number, paginas: PaginaSeparada[]) => paginas[i]!.numero - paginas[a.pagina]!.numero <= 1 && paginas[i]!.numero >= paginas[a.pagina]!.numero;

/** O segundo texto é a continuação do primeiro, que a página ou a coluna cortou. */
function continua(a: TextoColocado, b: TextoColocado, recuaPrimeira: boolean, longe: boolean): boolean {
  if (a.papel === "titulo" || b.papel !== "texto" && !(b.papel === "lista" && !b.rotulo && !b.cru.marcador)) return false;
  if (a.papel === "legenda" || a.papel === "sumario" || !!a.quadro !== !!b.quadro) return false;
  if (a.dito && b.dito && a.pagina === b.pagina) return false;
  const fim = a.cru.linhas[a.cru.linhas.length - 1]!;
  const comeco = b.cru.linhas[0]!;
  if (Math.abs(fim.tamanho - comeco.tamanho) > 0.6) return false;
  const ta = textoDaLinha(fim);
  const tb = textoDaLinha(comeco);
  if (PARTIDA.test(ta) && /^\p{Ll}/u.test(tb)) return true;
  if (b.cru.marcador || b.cru.alinhamento === "centro" || a.cru.alinhamento === "centro") return false;
  const minuscula = /^[\p{Ll}\d(,]/u.test(tb);
  if (longe && !/^\p{Ll}/u.test(tb)) return false;
  if (FIM.test(ta)) return !longe && recuaPrimeira && a.cru.cheio && !b.cru.recuado && a.cru.linhas.length > 1 && b.cru.linhas.length > 1;
  return a.cru.cheio || (minuscula && /[\p{L},]$/u.test(ta));
}

const mesmasColunas = (a: Tabela, b: Tabela) => a.larguras.length === b.larguras.length && a.larguras.every((l, i) => Math.abs(l - b.larguras[i]!) < 5);

function emendarTabela(a: Tabela, b: Tabela): void {
  const textoDa = (l: Tabela["linhas"][number]) => l.celulas.map((c) => c.blocos.map((k) => (k.tipo === "paragrafo" ? textoDo(k) : "")).join(" ")).join("|");
  let linhas = b.linhas;
  // O cabeçalho que se repete em cada página: no Word, a primeira linha se repete sozinha.
  if (linhas.length > 1 && textoDa(a.linhas[0]!) === textoDa(linhas[0]!) && textoDa(linhas[0]!).replace(/\|/g, "").trim()) {
    a.linhas[0]!.cabecalho = true;
    linhas = linhas.slice(1);
  } else if (linhas[0]) linhas[0].cabecalho = false;
  a.linhas.push(...linhas);
}

function corpoDaPagina(pg: PaginaSeparada, b: PaginaEmBlocos): { y1: number; y2: number } | null {
  const cs = b.colocados.filter((c) => (c.tipo !== "regua" || c.assinar) && c.caixa.y2 < pg.altura - 0.9);
  return cs.length ? { y1: Math.min(...cs.map(topoDe)), y2: Math.max(...cs.map((c) => c.caixa.y2)) } : null;
}

interface Moldura {
  largura: number;
  altura: number;
  margens: Secao["margens"];
  /** Até onde o texto pode ir. */
  fundo: number;
}

function moldura(paginas: PaginaSeparada[], corpos: ({ y1: number; y2: number } | null)[], limites: Limites[], margens: MargemDaPagina[]): Moldura {
  const { largura: l, altura: a } = paginas[0]!;
  const cheios = corpos.filter((c) => c !== null);
  const alto = Math.max(...margens.map((m) => (m.cabecalho.length ? m.alto! + m.cabecalho.length * 12 : 0)));
  const cima = Math.max(14, alto + 4, cheios.length ? Math.min(...cheios.map((c) => c.y1)) : 72);
  const ultimo = cheios.length ? Math.max(...cheios.map((c) => c.y2)) : a - 72;
  const pes = margens.filter((m) => m.pe !== null).map((m) => m.pe! + m.rodape.length * 12);
  const pe = pes.length ? Math.max(...pes) + 8 : 0;
  // Se nenhuma página está cheia, o PDF não mostra a margem de baixo: vale uma comum.
  const comum = Math.max(pe, Math.min(cima, 72));
  const sobra = a - ultimo;
  // Com uma folha de texto só também: não há outra que precise começar no mesmo lugar, e assim uma linha a mais ainda cabe.
  const baixo = Math.max(pe, 14, sobra > comum * 1.5 + 24 || cheios.length === 1 ? Math.min(comum, Math.max(sobra - 7, 0)) : sobra - 7);
  const comTexto = limites.filter((_, i) => corpos[i]);
  const usados = comTexto.length ? comTexto : limites;
  const esquerda = Math.max(0, mediana(usados.map((k) => k.x1)));
  const direitaReal = l - Math.max(...usados.map((k) => k.x2)) - 1.5;
  // Só confia na margem direita se várias linhas chegam até ela.
  let chegam = 0;
  paginas.forEach((pg, i) => {
    for (const s of segmentar(pg.textos)) if (s.x2 > limites[i]!.x2 - corpoDe(pg) * 2.5) chegam++;
    if (pg.grades.some((g) => g.x2 > limites[i]!.x2 - 4)) chegam += 3;
  });
  const direita = Math.max(0, chegam >= 3 ? direitaReal : Math.min(direitaReal, Math.max(esquerda, 40)));
  const altos = margens.filter((m) => m.alto !== null).map((m) => m.alto!);
  const doPe = margens.filter((m) => m.pe !== null).map((m) => m.pe!);
  return { largura: l, altura: a, margens: { cima, baixo, esquerda, direita, cabecalho: altos.length ? Math.max(0, Math.min(...altos)) : Math.min(36, cima / 2), rodape: doPe.length ? Math.max(0, Math.min(...doPe)) : Math.min(36, baixo / 2) }, fundo: a - baixo };
}
const corpoDe = (pg: PaginaSeparada) => mediana(pg.textos.map((p) => p.tamanho)) || 10;

/** O que está lado a lado na página, em larguras diferentes ou sobre uma cor, fica lado a lado no Word: numa tabela sem bordas. */
function porLadoALado(blocos: Bloco[], medidos: Medido[], limites: Limites[]): Bloco[] {
  const de = new Map(medidos.map((m) => [m.bloco, m]));
  const saida: Bloco[] = [];
  for (let i = 0; i < blocos.length; ) {
    const lado = de.get(blocos[i]!)?.c.lugar.lado;
    let j = i + 1;
    while (lado && j < blocos.length && de.get(blocos[j]!)?.c.lugar.lado?.conjunto === lado.conjunto) j++;
    if (!lado) {
      saida.push(blocos[i]!);
      i = j;
      continue;
    }
    const ms = blocos.slice(i, j).map((b) => de.get(b)!);
    i = j;
    const topo = Math.min(...ms.map((m) => topoDe(m.c)));
    const lados = [...new Map(ms.map((m) => [m.c.lugar.indice, m.c.lugar])).values()].sort((a, b) => a.indice - b.indice);
    const primeiro = ms[0]!.bloco;
    const xs = [...lados.map((l) => l.lado!.x1), lados[lados.length - 1]!.lado!.x2];
    const tabela: Tabela = {
      tipo: "tabela",
      soLugar: true,
      larguras: xs.slice(1).map((x, k) => x - xs[k]!),
      recuo: xs[0]! - limites[ms[0]!.pagina]!.x1,
      folga: { cima: 0, baixo: 0, lado: 0 },
      antes: Math.max(0, (primeiro.antes ?? 0) - (topoDe(ms[0]!.c) - topo)),
      pagina: primeiro.pagina,
      ...(primeiro.novaPagina ? { novaPagina: true } : {}),
      linhas: [{
        altura: 1,
        cabecalho: false,
        celulas: lados.map((l, k) => {
          const dela = ms.filter((m) => m.c.lugar.indice === l.indice);
          dela[0]!.bloco.antes = Math.max(0, topoDe(dela[0]!.c) - topo);
          return { blocos: dela.map((m) => m.bloco), colunas: 1, linhas: 1, bordas: { cima: null, baixo: null, esquerda: null, direita: null }, folga: { esquerda: Math.max(0, l.lado!.texto.x1 - xs[k]!), direita: Math.max(0, xs[k + 1]! - l.lado!.texto.x2 - 1.5) }, ...(l.lado!.cor ? { fundo: l.lado!.cor } : {}) };
        }),
      }],
    };
    delete primeiro.novaPagina;
    saida.push(tabela);
  }
  return saida;
}

/** O mínimo que tem de caber no fim da página para o bloco não passar inteiro para a seguinte. */
function precisa(c: Colocado, corpo: number): number {
  if (c.tipo === "texto") {
    const l = c.cru.linhas[0]!;
    const passo = (c.cru.passo ?? 1.3) * l.tamanho;
    return passo * Math.min(2, c.cru.linhas.length) + (c.papel === "titulo" ? corpo * 5 : 0);
  }
  if (c.tipo === "tabela") return c.tabela.linhas.slice(0, 2).reduce((s, l) => s + l.altura, 0);
  return altura(c.caixa);
}

/** Este é o primeiro bloco de uma coluna, e a anterior acabou antes do fim: sem dizer isso, o Word o subiria para ela. */
function acabouAColuna(todos: Colocado[], c: Colocado, fundoDaPagina: number, corpo: number): boolean {
  const { colunas, indice } = c.lugar;
  if (colunas < 2 || indice === 0 || !c.lugar.iguais) return false;
  const i = todos.indexOf(c);
  const a = todos[i - 1];
  if (!a || a.lugar.colunas !== colunas || a.lugar.indice !== indice - 1) return false;
  const lado = todos.filter((o) => o.lugar.colunas === colunas);
  const fim = Math.max(...lado.map((o) => o.caixa.y2));
  const seguem = todos.some((o) => o.lugar.colunas !== colunas && o.caixa.y1 > fim - 2);
  return (seguem ? fim : fundoDaPagina) - a.caixa.y2 > precisa(c, corpo) + corpo * 1.5;
}

interface Grupo {
  de: number;
  ate: number;
  numeracao: Secao["numeracao"];
  cabecalho: Margem | null;
  rodape: Margem | null;
}

const intervalo = (de: number, ate: number) => Array.from({ length: ate - de + 1 }, (_, k) => de + k);

/** `sozinhas`: as páginas que não se juntam a nenhuma outra. */
function agruparPaginas(paginas: PaginaSeparada[], margens: MargemDaPagina[], sozinhas: ReadonlySet<number> = new Set()): Grupo[] {
  const chaves = margens.map((m) => `${chaveDaMargem(m.cabecalho)}\u0001${chaveDaMargem(m.rodape)}`);
  const par = (i: number) => (margens[i]!.numero ?? i + 1) % 2 === 0;
  const grupos: Grupo[] = [];
  const combina = (de: number, ate: number): boolean => {
    if (sozinhas.has(de) || sozinhas.has(ate)) return false;
    const [p0, p] = [paginas[de]!, paginas[ate]!];
    if (Math.abs(p0.largura - p.largura) > 2 || Math.abs(p0.altura - p.altura) > 2) return false;
    const comNumero = intervalo(de, ate).filter((i) => margens[i]!.numero !== null);
    const u = comNumero[0];
    if (u !== undefined) {
      const inicio = margens[u]!.numero! - (u - de);
      if (inicio < 0 || comNumero.some((i) => margens[i]!.numero! - (i - de) !== inicio || margens[i]!.formato !== margens[u]!.formato)) return false;
    }
    const meio = intervalo(de + 1, ate);
    if (new Set(meio.map((i) => chaves[i])).size <= 1) return true;
    const pares = new Set(meio.filter(par).map((i) => chaves[i]));
    const impares = new Set(meio.filter((i) => !par(i)).map((i) => chaves[i]));
    // Lados diferentes só com prova: pelo menos quatro páginas, e nenhuma vazia de um lado só por acaso.
    return pares.size === 1 && impares.size === 1 && (meio.length >= 3 || ate === paginas.length - 1 || meio.length === 2);
  };
  let de = 0;
  for (let i = 1; i <= paginas.length; i++) {
    if (i < paginas.length && combina(de, i)) continue;
    const ate = i - 1;
    const meio = intervalo(de + 1, ate);
    const impar = meio.find((k) => !par(k)) ?? meio[0] ?? de;
    const oPar = meio.find((k) => par(k));
    const temPares = oPar !== undefined && chaves[oPar] !== chaves[impar];
    const esperada = temPares && par(de) ? oPar! : impar;
    const primeira = chaves[de] !== chaves[esperada];
    const margem = (qual: "cabecalho" | "rodape"): Margem | null => {
      const m: Margem = { todas: margens[impar]![qual], pares: temPares ? margens[oPar!]![qual] : null, primeira: primeira ? margens[de]![qual] : null };
      return m.todas.length || m.pares?.length || m.primeira?.length ? m : null;
    };
    const u = intervalo(de, ate).find((k) => margens[k]!.numero !== null);
    const inicio = u === undefined ? null : margens[u]!.numero! - (u - de);
    grupos.push({ de, ate, numeracao: u === undefined ? null : { inicio, formato: margens[u]!.formato }, cabecalho: margem("cabecalho"), rodape: margem("rodape") });
    de = i;
  }
  return grupos;
}

/** A cara do marcador, sem o valor: "2." e "3." são iguais, "b)" é outra. */
const forma = (s: string) => (/\d/.test(s) ? s.replace(/\d+/, "1") : s.replace(/[A-Za-z]+/, "a"));

/** Quais dos textos com marcador são mesmo itens de lista. Um "1." solto no meio do texto não é. */
function decidirListas(fila: NaFila[]): Set<TextoColocado> {
  const textos = fila.map((f) => f.c).filter((c): c is TextoColocado => c.tipo === "texto" && c.papel !== "titulo");
  const sim = new Set<TextoColocado>();
  const comMarca = textos.filter((t) => t.cru.marcador || (t.papel === "lista" && t.rotulo));
  comMarca.forEach((t, i) => {
    if (t.papel === "lista") {
      if (t.rotulo || t.cru.marcador) sim.add(t);
      return;
    }
    // A estrutura disse que é um parágrafo comum: o número faz parte do texto.
    if (t.dito) return;
    const m = t.cru.marcador!;
    const pos = posicaoDoMarcador(t.cru)!;
    const longe = (o: TextoColocado) => Math.abs(textos.indexOf(o) - textos.indexOf(t));
    const vizinhos = [comMarca[i - 1], comMarca[i + 1]].filter((o) => o?.cru.marcador?.tipo === m.tipo && longe(o) <= 4);
    if (m.tipo === "sinal") {
      if (/[-–]/.test(m.escrito) ? vizinhos.length > 0 || (pos.pendura && t.cru.linhas.length > 1) : true) sim.add(t);
      return;
    }
    if (!pos.pendura) return;
    // Os irmãos são os de mesma cara ("1." e "2."), mesmo com itens de dentro ("a)", "b)") no meio.
    const irmao = (o: TextoColocado) => o.cru.marcador?.tipo === "numero" && forma(o.cru.marcador.escrito) === forma(m.escrito) && longe(o) <= 10;
    const irmaos = [comMarca.slice(0, i).findLast(irmao), comMarca.slice(i + 1).find(irmao)].filter((o) => o !== undefined);
    // Um item que não acompanha o texto no meio de outros que acompanham: melhor nenhum virar lista do que metade.
    if (irmaos.length ? irmaos.every((o) => posicaoDoMarcador(o.cru)!.pendura) : vizinhos.length > 0 && comMarca.some((o) => sim.has(o) && longe(o) <= 6)) sim.add(t);
  });
  return sim;
}

function paraTexto(c: TextoColocado, cx: Contexto, limites: Limites, listas: Listas | null, distancia: number): Paragrafo {
  const papel = c.papel === "nota" || c.papel === "lista" ? "texto" : c.papel;
  const p = paraParagrafo(c.cru, c.lugar, cx, { papel, nivel: papel === "titulo" ? c.nivel : 0, dito: c.dito });
  if (c.quadro?.fundo) p.fundo = c.quadro.fundo;
  if (c.quadro?.moldura) p.moldura = c.quadro.moldura;
  if (c.quadro?.folga) {
    const fora = c.lugar.lado?.texto ?? (c.lugar.colunas > 1 ? c.quadro : limites);
    p.quadro = { esquerda: Math.max(0, c.quadro.x1 - fora.x1), direita: Math.max(0, fora.x2 - c.quadro.x2), ...c.quadro.folga };
  }
  if (papel === "titulo") p.recuo = p.recuo.esquerda < 3 ? { esquerda: 0, primeira: 0 } : p.recuo;
  if (!listas) return p;
  const pos = posicaoDoMarcador(c.cru);
  const escrito = c.rotulo ?? pos?.marcador.escrito;
  if (!escrito) return p;
  const separado = c.rotulo !== null;
  const xTexto = separado ? c.cru.linhas[0]!.x1 : pos!.xTexto;
  const xMarca = separado ? Math.min(c.xRotulo ?? xTexto - 18, xTexto - 6) : pos!.xMarca;
  const numerado = /[\dA-Za-z]/.test(escrito) && !(escrito === "o" && !separado);
  const { lista, nivel } = listas.entrar({ escrito, numerado, xMarca: xMarca - c.lugar.x1, xTexto: xTexto - c.lugar.x1, nivel: c.dito && c.papel === "lista" ? c.nivel : null, distancia });
  if (!separado) tirarMarcador(p, pos!.marcador.letras);
  p.papel = "lista";
  p.lista = lista;
  p.nivel = nivel;
  p.recuo = { esquerda: 0, primeira: 0 };
  if (p.alinhamento === "centro" || p.alinhamento === "direita") p.alinhamento = null;
  delete p.paradas;
  return p;
}

// ---- As âncoras dos links de dentro ----
function porAncoras(medidos: Medido[], paginas: PaginaSeparada[]): void {
  const pedidas = new Map<number, Set<number | null>>();
  const olhar = (e: Estilo) => {
    if (!e.link || !("dentro" in e.link)) return;
    const d = e.link.dentro;
    if (!pedidas.has(d.pagina)) pedidas.set(d.pagina, new Set());
    pedidas.get(d.pagina)!.add(d.y);
  };
  const descer = (b: Bloco) => {
    if (b.tipo === "paragrafo") for (const t of b.trechos) temEstilo(t) && olhar(t.estilo);
    if (b.tipo === "tabela") for (const l of b.linhas) for (const c of l.celulas) c.blocos.forEach(descer);
  };
  for (const m of medidos) descer(m.bloco);
  for (const [numero, ys] of pedidas) {
    const i = paginas.findIndex((p) => p.numero === numero);
    if (i < 0) continue;
    const dela = medidos.filter((m) => m.pagina === i);
    const seguinte = dela.length ? dela : medidos.filter((m) => m.pagina >= i).slice(0, 1);
    if (!seguinte.length) continue;
    for (const y of ys) {
      const alvo = y === null ? seguinte[0]! : (seguinte.find((m) => m.c.caixa.y2 > y + 3) ?? seguinte[seguinte.length - 1]!);
      alvo.bloco.ancoras = [...(alvo.bloco.ancoras ?? []), nomeDaAncora(numero, y)];
    }
  }
}

// ---- Os estilos e os espaços ----
interface Medido {
  c: Colocado;
  bloco: Bloco;
  pagina: number;
  /** O espaço branco acima dele, na página. Nulo quando o de cima está noutro lugar. */
  vao: number | null;
  noAlto: boolean;
  anterior: Bloco | null;
}

/** Numa linha do Word, quanto fica acima da base das letras. O que a entrelinha tem a mais vai para baixo da linha. */
const SOBE = 0.9;
const quadroDe = (c: Colocado) => (c.tipo === "texto" ? c.quadro : null);
const topoDe = (c: Colocado) => (c.tipo === "texto" ? c.cru.linhas[0]!.base - c.cru.linhas[0]!.tamanho * SOBE : c.caixa.y1);

/** `passoDoTexto` é a entrelinha que o parágrafo de uma linha só ganha do estilo. */
function distanciaEntre(a: Colocado, b: Colocado, passoDoTexto: number, traco = 0): number {
  const [qa, qb] = [quadroDe(a), quadroDe(b)];
  const topo = qb && qb !== qa ? qb.y1 : topoDe(b);
  let fundo = qa && qa !== qb ? qa.y2 : a.caixa.y2;
  if (a.tipo === "texto" && (!qa || qa === qb)) {
    const l = a.cru.linhas[a.cru.linhas.length - 1]!;
    fundo = l.base + ((a.cru.passo ?? (a.papel === "titulo" ? 1.15 : passoDoTexto)) - SOBE) * l.tamanho;
  }
  return Math.max(0, topo - fundo - traco);
}

/** Onde acaba, mais adiante, o bloco que se emendou com o começo de outra página ou coluna. */
interface Ponta {
  c: Colocado;
  pagina: number;
}

/** O que há entre dois blocos, para achar outros dois iguais. */
const especie = ({ c, bloco }: Medido) => (bloco.tipo === "paragrafo" ? (bloco.papel === "legenda" || bloco.papel === "titulo" ? bloco.papel : "texto") : ehFormula(c) ? "formula" : bloco.tipo);

/** Entre dois parágrafos, o espaço que a virada da página escondeu é o do estilo. Uma fórmula, uma figura e uma tabela não
 * têm espaço de estilo: sem isto, quando o Word põe os dois na mesma página, um encosta no outro. */
function medirNaVirada(medidos: Medido[], primeiros: ReadonlySet<Bloco | undefined>, pontas: ReadonlyMap<Colocado, Ponta>, passoDoTexto: number, corpo: number): void {
  const vistos = new Map<string, number[]>();
  medidos.forEach((m, k) => {
    if (m.vao === null || m.noAlto || !m.anterior || m.anterior !== medidos[k - 1]?.bloco) return;
    const par = `${especie(medidos[k - 1]!)} ${especie(m)}`;
    vistos.set(par, [...(vistos.get(par) ?? []), m.vao]);
  });
  medidos.forEach((m, k) => {
    const a = medidos[k - 1];
    if (!a || m.vao !== null || m.bloco.novaPagina || m.bloco.novaColuna || primeiros.has(m.bloco)) return;
    if (a.bloco.tipo === "paragrafo" && m.bloco.tipo === "paragrafo") return;
    m.anterior = a.bloco;
    const p = pontas.get(a.c);
    // O de cima acaba nesta mesma página: a distância está nela.
    if (p && p.pagina === m.pagina && p.c.lugar.indice === m.c.lugar.indice && p.c.lugar.colunas === m.c.lugar.colunas && m.c.caixa.y1 > p.c.caixa.y2 - 2) {
      const fim = p.c.tipo === "texto" && a.c.tipo === "texto" ? { ...p.c, cru: { ...p.c.cru, passo: a.c.cru.passo } } : p.c;
      m.vao = distanciaEntre(fim, m.c, passoDoTexto);
      return;
    }
    // Senão, o espaço que o mesmo par tem no resto do documento; o do par ao contrário; ou quase uma linha.
    const [x, y] = [especie(a), especie(m)];
    if (x === "titulo" || y === "titulo") return; // O título tem o espaço dele no estilo.
    const iguais = vistos.get(`${x} ${y}`) ?? vistos.get(`${y} ${x}`);
    m.vao = iguais ? Math.min(mediana(iguais), corpo * 2) : corpo * 0.8;
  });
}

type Estilos = Pick<Documento, "normal" | "titulos" | "legenda" | "lista">;

function acharEstilos(medidos: Medido[], corpo: number): Estilos {
  const pars = medidos.filter((m): m is Medido & { bloco: Paragrafo } => m.bloco.tipo === "paragrafo");
  const celulas = medidos.flatMap((m) => (m.bloco.tipo === "tabela" ? m.bloco.linhas.flatMap((l) => l.celulas.flatMap((c) => c.blocos.filter((b): b is Paragrafo => b.tipo === "paragrafo"))) : []));
  const letras = (p: Paragrafo) => textoDo(p).length;
  const estiloMaisComum = (ps: Paragrafo[]): Estilo | null => {
    const vistos: { e: Estilo; n: number }[] = [];
    for (const p of ps) for (const t of p.trechos) if (t.tipo === "texto" && !t.estilo.link) {
      const { fundo: _f, grifo: _g, comentarios: _c, posicao: _p, sublinhado: _s, riscado: _r, ...e } = t.estilo;
      const v = vistos.find((o) => mesmoEstilo(o.e, e));
      if (v) v.n += t.texto.length;
      else vistos.push({ e, n: t.texto.length });
    }
    return vistos.length ? vistos.reduce((a, b) => (b.n > a.n ? b : a)).e : null;
  };
  const fazer = (ms: (Medido & { bloco: Paragrafo })[], passoDeUmaLinha: number | null): EstiloDoParagrafo | null => {
    const ps = ms.map((m) => m.bloco);
    const estilo = estiloMaisComum(ps);
    if (!estilo) return null;
    const alinhamento = maisComum(ps.filter((p) => p.alinhamento).map((p) => [p.alinhamento!, letras(p)] as [NonNullable<Paragrafo["alinhamento"]>, number])) ?? "esquerda";
    const passo = maisComum(ps.filter((p) => p.entrelinha).map((p) => [Math.round(p.entrelinha! * 50) / 50, letras(p)] as [number, number])) ?? passoDeUmaLinha;
    return { estilo, alinhamento, entrelinha: passo, antes: 0, depois: 0 };
  };
  const textos = pars.filter((m) => m.bloco.papel === "texto");
  const vazio: EstiloDoParagrafo = { estilo: { letra: { nome: "", negrito: false, italico: false, serifa: false, mono: false }, tamanho: corpo, cor: "000000" }, alinhamento: "esquerda", entrelinha: null, antes: 0, depois: 0 };
  const quaseTudo = textos.length ? textos : pars.length ? pars : [];
  let normal = fazer(quaseTudo, null);
  if (!normal && celulas.length) {
    const e = estiloMaisComum(celulas);
    if (e) normal = { ...vazio, estilo: e };
  }
  normal ??= vazio;
  normal.estilo = { ...normal.estilo, letra: { ...normal.estilo.letra, negrito: false, italico: false } };
  // O espaço entre dois parágrafos comuns seguidos é o do estilo.
  const vaos = medidos.filter((m) => m.vao !== null && !m.noAlto && m.bloco.tipo === "paragrafo" && m.bloco.papel === "texto" && m.anterior?.tipo === "paragrafo" && m.anterior.papel === "texto").map((m) => m.vao!);
  normal.depois = vaos.length ? meio(mediana(vaos)) : 0;

  const niveis = pars.filter((m) => m.bloco.papel === "titulo");
  const titulos: Documento["titulos"] = [];
  for (let n = 1; n <= 6; n++) {
    const ms = niveis.filter((m) => m.bloco.nivel === n);
    // O estilo é o do título que mais se repete, e não o do mais comprido.
    const vezes = maisComum(ms.map((m) => [m.c.tipo === "texto" ? meio(m.c.cru.linhas[0]!.tamanho) : 0, 1] as [number, number]));
    const e = fazer(ms.filter((m) => m.c.tipo === "texto" && meio(m.c.cru.linhas[0]!.tamanho) === vezes), null);
    if (e) {
      const acima = ms.filter((m) => m.vao !== null && !m.noAlto).map((m) => m.vao!);
      e.antes = acima.length ? meio(mediana(acima)) : 12;
      const abaixo = medidos.filter((m) => m.vao !== null && !m.noAlto && m.anterior?.tipo === "paragrafo" && ms.some((o) => o.bloco === m.anterior)).map((m) => m.vao!);
      e.depois = abaixo.length ? meio(mediana(abaixo)) : 6;
    }
    titulos.push(e);
  }
  const deLista = pars.filter((m) => m.bloco.papel === "lista");
  const lista = fazer(deLista, normal.entrelinha);
  if (lista) {
    const entre = deLista.filter((m) => m.vao !== null && m.anterior?.tipo === "paragrafo" && m.anterior.papel === "lista").map((m) => m.vao!);
    lista.depois = entre.length ? meio(mediana(entre)) : normal.depois;
  }
  const legenda = fazer(pars.filter((m) => m.bloco.papel === "legenda"), normal.entrelinha);
  if (legenda) legenda.depois = normal.depois;
  return { normal, titulos, legenda, lista };
}

export function estiloDe(p: Paragrafo, d: Pick<Documento, "normal" | "titulos" | "legenda" | "lista">): EstiloDoParagrafo {
  if (p.papel === "titulo") return d.titulos[p.nivel - 1] ?? d.normal;
  if (p.papel === "lista") return d.lista ?? d.normal;
  if (p.papel === "legenda") return d.legenda ?? d.normal;
  return d.normal;
}

/** Só escreve um espaço à mão quando o do estilo daria uma página bem diferente. */
function espacar(medidos: Medido[], estilos: Estilos): void {
  for (const m of medidos) {
    const b = m.bloco;
    if (m.vao === null) continue;
    // Depois de um branco grande, um pouco de folga: a letra do Word pode ocupar mais, e o que está no pé cairia na outra página.
    if (m.vao > 60) m.vao -= Math.min(24, m.vao * 0.1);
    if (m.noAlto) {
      const doEstilo = b.tipo === "paragrafo" ? estiloDe(b, estilos).antes : 0;
      if (m.vao > 8 || doEstilo > 0) b.antes = m.vao > 8 ? m.vao : 0;
      continue;
    }
    const a = m.anterior;
    const deCima = a?.tipo === "paragrafo" ? (a.depois ?? estiloDe(a, estilos).depois) : 0;
    const daqui = b.tipo === "paragrafo" ? estiloDe(b, estilos).antes : 0;
    const folga = b.tipo === "paragrafo" && a?.tipo === "paragrafo" ? 3 : 1;
    // O Word não soma o espaço de baixo de um com o de cima do outro: vale o maior.
    if (Math.abs(Math.max(deCima, daqui) - m.vao) <= folga) continue;
    if (m.vao > Math.max(deCima, daqui)) b.antes = m.vao;
    else {
      if (deCima > m.vao && a?.tipo === "paragrafo") a.depois = m.vao;
      if (daqui > m.vao) b.antes = m.vao;
    }
  }
}
