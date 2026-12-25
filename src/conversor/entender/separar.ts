// Separa, numa página, o que é texto do que é desenho: as tabelas, as caixas coloridas, as figuras, os sublinhados,
// os marcadores de lista desenhados e o fundo da página.
import type { Caixa, Fundo, No, PaginaLida, Pedaco, Traco } from "../ler/tipos.ts";
import { altura, area, caixaDo, contem, encostam, intersecao, juntar, juntarTodas, largura, mudarDentro } from "../ler/tipos.ts";
import type { FolhaLida, Imagem } from "../ler/index.ts";
import type { Borda } from "./documento.ts";
import { formulasNaLinha, formulasSozinhas } from "./formulas.ts";
import { acharGrades, acharGradesDeitadas, type Grade } from "./grades.ts";
import { arrumarCapitular, maisComum, meio, segmentar, type Segmento } from "./linhas.ts";

/** Um pedaço da página que vai para o Word como imagem. */
export interface FiguraPedida extends Caixa {
  oQue: { ops: Set<number> } | { anotacao: string } | "tudo";
  densidade: number;
  temFoto: boolean;
  /** As palavras que estão dentro do desenho. */
  palavras: string;
  alt: string;
  /** Fica atrás do texto, ou por cima, no lugar exato da página. */
  solta: "atras" | "frente" | null;
  /** Um desenho feito de linhas, e não uma foto: a pessoa precisa saber que virou imagem. */
  avisa: boolean;
  /** Chega depois de separar: é quem lê o PDF que desenha. */
  imagem?: Imagem;
  comentarios?: number[];
  /** É uma fórmula: até onde procurar a tinta dela, e o número, que continua texto. */
  formula?: { procurar: Caixa; numero?: Pedaco[] };
}

/** Tudo o que vai como imagem: as figuras, as que estão nas tabelas e as fórmulas do meio do texto. */
export const imagensDa = (p: PaginaSeparada): FiguraPedida[] => [...p.figuras, ...p.figurasDaGrade, ...p.textos.flatMap((t) => (t.formula ? [t.formula] : []))];

/** Desenha as imagens da página. Devolve quantas não deram certo. */
export async function desenharImagens(folha: Pick<FolhaLida, "desenhar" | "desenharJusto">, figuras: FiguraPedida[], fundo: (f: FiguraPedida) => { transparente: boolean }, seguir: () => boolean = () => true): Promise<number> {
  let falhas = 0;
  const uma = async (f: FiguraPedida) => {
    const como = { densidade: f.densidade, temFoto: f.temFoto, ...fundo(f) };
    try {
      if (!f.formula) f.imagem = await folha.desenhar(f, f.oQue, como);
      else {
        const justa = await folha.desenharJusto(f.formula.procurar, f.oQue, como);
        if (justa) Object.assign(f, justa.caixa, { imagem: justa.imagem });
        else falhas++;
      }
    } catch {
      falhas++;
    }
  };
  for (const f of figuras) {
    if (!seguir()) return falhas;
    if (!f.formula) await uma(f);
  }
  // O PDF.js espera a tela piscar a cada desenho: as fórmulas, pequenas e muitas, vão juntas.
  const formulas = figuras.filter((f) => f.formula);
  for (let i = 0; i < formulas.length && seguir(); i += 16) await Promise.all(formulas.slice(i, i + 16).map(uma));
  return falhas;
}

/** Uma faixa colorida em pé, de quase toda a altura da folha: a lateral de um currículo, um lado de um folheto. */
export interface Painel extends Caixa {
  cor: string;
}

/** Um quadro com texto dentro. */
export interface Quadro extends Caixa {
  fundo?: string;
  moldura?: Borda;
  /** Do quadro até o texto. */
  folga?: { lado: number; cima: number; baixo: number };
}

export interface PaginaSeparada {
  numero: number;
  largura: number;
  altura: number;
  textos: Pedaco[];
  grades: Grade[];
  quadros: Quadro[];
  paineis: Painel[];
  /** Traços compridos sozinhos, que separam um assunto do outro. */
  reguas: Traco[];
  figuras: FiguraPedida[];
  /** As que ficam dentro de uma tabela: o código de barras, o logotipo. */
  figurasDaGrade: FiguraPedida[];
  estrutura: No | null;
  /** Todos os traços e fundos da página, para medir as tabelas que a estrutura descreve. */
  tracosDaPagina: Traco[];
  fundosDaPagina: Fundo[];
  /** A página inteira é uma imagem, sem texto que se leia. */
  ehImagem: boolean;
  /** O texto veio de reconhecimento, e não do próprio PDF. */
  reconhecida: boolean;
}

const LEGENDA = /^\s*(figura|fig\.|gráfico|gráf\.|tabela|tab\.|quadro|imagem|foto|mapa|ilustração|esquema|diagrama|figure|chart|table|graph|cuadro|tabla|tableau|graphique|fonte:|source:|fuente:)/iu;
export const ehLegenda = (t: string) => LEGENDA.test(t);

const textoDe = (ps: Pedaco[]) => ps.map((p) => p.formula?.palavras ?? p.texto).join(" ").replace(/\s+/g, " ").trim();
const opsDo = (p: Pedaco) => [p.op, ...(p.outrosOps ?? [])];
const meioDe = (c: Caixa): [number, number] => [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
const dentroDe = (textos: Pedaco[], c: Caixa, folga = 0) => textos.filter((p) => contem(c, ...meioDe(caixaDo(p)), folga));

interface Pintura extends Caixa {
  tipo: "traco" | "fundo" | "desenho" | "imagem";
  op: number;
  marca: string | null;
  cor?: string;
  densidade?: number;
}

export function separar(lida: PaginaLida): PaginaSeparada {
  const folha: Caixa = { x1: 0, y1: 0, x2: lida.largura, y2: lida.altura };
  let textos = lida.textos.filter((p) => !p.invisivel);
  const escondidos = lida.textos.filter((p) => p.invisivel);
  const saida: PaginaSeparada = { numero: lida.numero, largura: lida.largura, altura: lida.altura, textos, grades: [], quadros: [], paineis: [], reguas: [], figuras: [], figurasDaGrade: [], estrutura: lida.estrutura, tracosDaPagina: lida.tracos, fundosDaPagina: lida.fundos, ehImagem: false, reconhecida: false };
  const letras = (ps: Pedaco[]) => ps.reduce((s, p) => s + p.texto.length, 0);

  // ---- Página que é imagem ----
  const cobertura = lida.imagens.length ? area(intersecao(juntarTodas(lida.imagens), folha)) / area(folha) : 0;
  const somaDasImagens = lida.imagens.reduce((s, i) => s + area(i), 0) / area(folha);
  if (cobertura > 0.7 && somaDasImagens > 0.6 && letras(textos) < 200) {
    if (letras(escondidos) >= 20) {
      saida.textos = [...escondidos.map((p) => ({ ...p, invisivel: false, cor: "000000" })), ...textos.filter((p) => !escondidos.some((e) => e.texto === p.texto))];
      saida.reconhecida = true;
      return saida;
    }
    // Uma foto de página inteira com um título por cima não é página escaneada.
    if (letras(textos) < 30 || somaDasImagens > 0.85) {
      saida.ehImagem = true;
      saida.figuras = [{ ...folha, oQue: "tudo", densidade: Math.min(3.2, Math.max(1.5, ...lida.imagens.map((i) => i.densidade))), temFoto: true, palavras: textoDe(textos), alt: "", solta: "frente", avisa: false }];
      return saida;
    }
  }
  textos = [...textos, ...escondidos.filter((p) => lida.imagens.some((i) => contem(i, ...meioDe(caixaDo(p))))).map((p) => ({ ...p, invisivel: false }))];
  if (textos.length > lida.textos.length - escondidos.length) saida.reconhecida = true;

  arrumarCapitular(textos);
  const corpo = maisComum(textos.map((p) => [meio(p.tamanho), p.texto.length] as [number, number])) ?? 11;

  let tracos = [...lida.tracos];
  let fundos = lida.fundos.filter((f) => f.cor !== "ffffff" || lida.fundos.some((o) => o !== f && o.cor !== "ffffff" && area(intersecao(o, f)) > area(f) * 0.9));
  let desenhos = lida.desenhos.filter((d) => !d.branco || lida.fundos.some((f) => f.cor !== "ffffff" && f.op < d.op && area(intersecao(f, d)) > area(d) * 0.5 && altura(f) < folha.y2 * 0.6));
  let imagens = [...lida.imagens];

  // ---- O fundo da página ----
  const paginaToda = (c: Caixa) => area(intersecao(c, folha)) > area(folha) * 0.85;
  const deTras: Pintura[] = [
    ...fundos.filter((f) => paginaToda(f) && f.cor !== "ffffff").map((f): Pintura => ({ ...f, tipo: "fundo" })),
    ...imagens.filter(paginaToda).map((f): Pintura => ({ ...f, tipo: "imagem" })),
    ...desenhos.filter(paginaToda).map((f): Pintura => ({ ...f, tipo: "desenho" })),
  ];
  fundos = fundos.filter((f) => !paginaToda(f));
  imagens = imagens.filter((f) => !paginaToda(f));
  desenhos = desenhos.filter((f) => !paginaToda(f));
  if (deTras.length) {
    const lisa = deTras.every((d) => d.tipo === "fundo");
    saida.figuras.push({ ...folha, oQue: { ops: new Set(deTras.map((d) => d.op)) }, densidade: lisa ? 0.5 : Math.min(2.5, Math.max(1.5, ...deTras.map((d) => d.densidade ?? 1.5))), temFoto: !lisa, palavras: "", alt: "", solta: "atras", avisa: false });
  }

  // ---- O que a estrutura já diz que é figura ----
  const figurasDitas: { marcas: Set<string>; alt: string }[] = [];
  const procurar = (n: No) => {
    if (n.papel === "Figure") {
      const marcas = new Set<string>();
      let alt = n.alt ?? "";
      const juntaMarcas = (m: No) => {
        for (const f of m.filhos) {
          if ("marca" in f) marcas.add(f.marca);
          else if (f.papel !== "Caption") {
            alt ||= f.alt ?? "";
            juntaMarcas(f);
          }
        }
      };
      juntaMarcas(n);
      if (marcas.size) figurasDitas.push({ marcas, alt });
      return;
    }
    for (const f of n.filhos) if (!("marca" in f)) procurar(f);
  };
  if (lida.estrutura) procurar(lida.estrutura);
  for (const f of figurasDitas) {
    const dela = (o: { marca: string | null }) => o.marca !== null && f.marcas.has(o.marca);
    const ps = textos.filter(dela);
    const pinturas = [...tracos.filter(dela).map((t) => ({ ...t, temFoto: false })), ...fundos.filter(dela), ...desenhos.filter(dela), ...imagens.filter(dela)];
    if (!pinturas.length || letras(ps) > 1500) continue;
    const caixa = juntarTodas([...pinturas, ...ps.map(caixaDo)]);
    const fotos = imagens.filter(dela);
    if (largura(caixa) < 4 && altura(caixa) < 4) continue;
    saida.figuras.push(figura(caixa, new Set([...pinturas.map((o) => o.op), ...ps.flatMap(opsDo)]), fotos, ps, f.alt, fotos.length < pinturas.length || ps.length > 0, folha));
    textos = textos.filter((p) => !dela(p));
    tracos = tracos.filter((p) => !dela(p));
    fundos = fundos.filter((p) => !dela(p));
    desenhos = desenhos.filter((p) => !dela(p));
    imagens = imagens.filter((p) => !dela(p));
  }

  // ---- Fórmulas no meio do texto: antes dos sublinhados, que ficariam com os traços de fração ----
  const naLinha = formulasNaLinha(textos, tracos, fundos, corpo, lida.largura);
  textos = naLinha.textos;
  tracos = tracos.filter((t) => !naLinha.usados.has(t));
  fundos = fundos.filter((f) => !naLinha.usados.has(f));

  // ---- Sublinhado e riscado ----
  const segs = segmentar(textos.filter((p) => !p.torto), 1);
  tracos = tracos.filter((t) => {
    if (t.y1 !== t.y2 || t.grossura > 2.5) return true;
    const sobre = segs.find((s) => t.x1 >= s.x1 - 3 && t.x2 <= s.x2 + 3 && t.x2 - t.x1 > 1.5 && t.y1 > s.base - s.tamanho * 0.45 && t.y1 < s.base + s.tamanho * 0.3);
    if (!sobre) return true;
    const risca = t.y1 < sobre.base - sobre.tamanho * 0.12;
    textos = mudarDentro(textos, { x1: t.x1 - 1, x2: t.x2 + 1, y1: sobre.base - sobre.tamanho * 0.7, y2: sobre.base + 0.5 }, (p) => {
      if (risca) p.riscado = true;
      else p.sublinhado = true;
    });
    return false;
  });

  // ---- Marcadores de lista desenhados, e quadradinhos de marcar ----
  const pequenas: Pintura[] = [...desenhos.map((d): Pintura => ({ ...d, tipo: "desenho" })), ...fundos.map((f): Pintura => ({ ...f, tipo: "fundo" })), ...imagens.map((f): Pintura => ({ ...f, tipo: "imagem" }))].filter((d) => largura(d) <= corpo * 0.8 && altura(d) <= corpo * 0.8 && largura(d) > 0.8 && altura(d) > 0.8 && largura(d) / altura(d) < 1.8 && altura(d) / largura(d) < 1.8);
  const usadas = new Set<number>();
  for (const d of pequenas) {
    if (usadas.has(d.op)) continue;
    const [x, y] = meioDe(d);
    const s = segs.find((o) => o.x1 > x && o.x1 - d.x2 < corpo * 3.5 && y < o.base + 0.5 && y > o.base - o.tamanho * 0.75);
    if (!s || segs.some((o) => o !== s && o.x2 < s.x1 && o.x2 > d.x1 - corpo * 2 && Math.abs(o.base - s.base) < 2)) continue;
    const p = s.pedacos[0]!;
    const sinal = d.tipo === "fundo" ? "▪" : "•";
    // Logo antes do texto dele, e não no fim: a estrutura do PDF segue esta ordem.
    textos.splice(Math.max(0, textos.indexOf(p)), 0, { ...p, texto: sinal, xs: [d.x1, d.x2], base: s.base, tamanho: s.tamanho, op: d.op, marca: p.marca, letra: { ...p.letra, negrito: false, italico: false } });
    usadas.add(d.op);
  }
  desenhos = desenhos.filter((d) => !usadas.has(d.op));
  fundos = fundos.filter((d) => !usadas.has(d.op));
  imagens = imagens.filter((d) => !usadas.has(d.op));

  // ---- Tabelas e quadros ----
  const usados = new Set<object>();
  const candidatas = acharGrades(tracos, fundos);
  for (const g of candidatas) {
    const dentro = dentroDe(textos, g, 1);
    const curvas = desenhos.filter((d) => contem(g, ...meioDe(d)) && largura(d) + altura(d) > 12);
    const cheias = g.celulas.filter((c) => dentroDe(dentro, { x1: g.xs[c.coluna]!, x2: g.xs[c.coluna + c.colunas]!, y1: g.ys[c.linha]!, y2: g.ys[c.linha + c.linhas]! }).length > 0).length;
    if (g.celulas.length === 1) {
      const l = largura(g);
      const a = altura(g);
      if (l <= 16 && a <= 16 && l / a < 1.6 && a / l < 1.6) {
        // Um quadradinho ao lado de uma palavra é para marcar.
        const s = segs.find((o) => o.base > g.y1 && o.base < g.y2 + o.tamanho * 0.4 && (Math.abs(o.x1 - g.x2) < 25 || Math.abs(g.x1 - o.x2) < 25));
        if (s && !dentro.length) {
          textos.push({ ...s.pedacos[0]!, texto: curvas.length || tracos.some((t) => !g.tracos.includes(t) && encostam(t, g)) ? "☒" : "☐", xs: [g.x1, g.x2], base: s.base, tamanho: s.tamanho });
          for (const t of g.tracos) usados.add(t);
        }
        continue;
      }
      // Um quadro com texto corrido dentro. Vários quadros ligados por linhas são um esquema, e ficam para as figuras.
      const ligado = tracos.some((t) => !g.tracos.includes(t) && encostam(t, g, 2) && !(t.x1 > g.x1 && t.x2 < g.x2 && t.y1 > g.y1 && t.y2 < g.y2)) || desenhos.some((d) => encostam(d, g, 2) && !contem(g, ...meioDe(d)));
      if (cheias && !ligado && !curvas.length && l > corpo * 5) {
        const c = g.celulas[0]!;
        const b = c.bordas.cima ?? c.bordas.baixo ?? c.bordas.esquerda;
        if (!paginaToda({ x1: g.x1 - 60, x2: g.x2 + 60, y1: g.y1 - 60, y2: g.y2 + 60 })) saida.quadros.push({ x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, ...(c.fundo ? { fundo: c.fundo } : {}), ...(b ? { moldura: b } : {}) });
        for (const t of [...g.tracos, ...g.fundos]) usados.add(t);
      }
      continue;
    }
    const soVazia = !dentro.length && !curvas.length && !g.fundos.length;
    if (!soVazia && (cheias < g.celulas.length * 0.25 || (curvas.length > 1 && cheias < g.celulas.length * 0.6))) continue;
    if (soVazia && (g.xs.length < 4 || g.ys.length < 4)) continue;
    // Uma grade que passa por cima de texto corrido em colunas é moldura de página.
    if (g.celulas.some((c) => (g.xs[c.coluna + c.colunas]! - g.xs[c.coluna]!) * (g.ys[c.linha + c.linhas]! - g.ys[c.linha]!) > area(folha) * 0.5)) {
      for (const t of g.tracos) usados.add(t);
      continue;
    }
    saida.grades.push(g);
    for (const t of [...g.tracos, ...g.fundos]) usados.add(t);
  }
  tracos = tracos.filter((t) => !usados.has(t));
  fundos = fundos.filter((f) => !usados.has(f));
  const curvasGrandes = desenhos.filter((d) => largura(d) + altura(d) > 12);
  for (const g of acharGradesDeitadas(tracos, fundos, textos, lida.altura)) {
    if (curvasGrandes.some((d) => encostam(d, g)) || saida.grades.some((o) => area(intersecao(o, g)) > 0)) continue;
    saida.grades.push(g);
    for (const t of [...g.tracos, ...g.fundos]) usados.add(t);
  }
  tracos = tracos.filter((t) => !usados.has(t));
  fundos = fundos.filter((f) => !usados.has(f));
  // Dentro de uma tabela, um fundo que sobrou já está na célula.
  fundos = fundos.filter((f) => !saida.grades.some((g) => area(intersecao(f, g)) > area(f) * 0.9));

  // ---- Quadros de cantos redondos ----
  const linhaDeFora = (c: Caixa) => tracos.some((t) => encostam(t, c, 2) && !(t.x1 > c.x1 && t.x2 < c.x2 && t.y1 > c.y1 && t.y2 < c.y2));
  const redondos = desenhos.filter((d) => d.redondo).sort((a, b) => area(b) - area(a));
  for (const d of redondos) {
    if (usados.has(d)) continue;
    // O fundo e a linha vêm em pedidos separados; e há quem desenhe a linha como um quadro dentro do outro.
    const mesmos = redondos.filter((o) => !usados.has(o) && Math.abs(o.x1 - d.x1) < 4 && Math.abs(o.x2 - d.x2) < 4 && Math.abs(o.y1 - d.y1) < 4 && Math.abs(o.y2 - d.y2) < 4);
    const deDentro = mesmos.find((o) => o !== d && o.op === d.op && d.redondo!.cor && o.redondo!.cor && o.x1 - d.x1 > 0.1);
    const linha = deDentro ? { cor: d.redondo!.cor!, grossura: deDentro.x1 - d.x1 } : mesmos.find((o) => o.redondo!.linha)?.redondo!.linha;
    const cor = mesmos.findLast((o) => o.redondo!.cor && !(deDentro && o.op === d.op))?.redondo!.cor;
    const outros = desenhos.filter((o) => !mesmos.includes(o) && largura(o) + altura(o) > 12);
    if (!dentroDe(textos, d).some((p) => !p.torto) || linhaDeFora(d) || outros.some((o) => encostam(o, d, 2) && !contem(o, ...meioDe(d))) || paginaToda(d)) continue;
    if (linha && largura(d) > corpo * 5) saida.quadros.push({ x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, moldura: linha, ...(cor && cor !== "ffffff" ? { fundo: cor } : {}) });
    else if (cor && !linha) fundos.push({ x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, cor, op: d.op, marca: d.marca });
    else continue;
    for (const o of mesmos) usados.add(o);
  }
  desenhos = desenhos.filter((d) => !usados.has(d));

  // ---- Faixas coloridas que vão de um lado a outro da folha: ficam atrás do texto, presas à página ----
  const largas: Fundo[] = [];
  for (const f of fundos) {
    const [l, a] = [largura(f) / folha.x2, altura(f) / folha.y2];
    if (f.cor === "ffffff" || (a < 0.6 && l < 0.6)) continue;
    const tem = letras(dentroDe(textos, f).filter((p) => !p.torto)) > 0;
    const dentro = desenhos.filter((d) => contem(f, ...meioDe(d)) && largura(d) + altura(d) > 12);
    const inteiros = dentro.every((d) => d.x1 >= f.x1 && d.x2 <= f.x2 && d.y1 >= f.y1 && d.y2 <= f.y2);
    if (a >= 0.6 ? !tem && dentro.length > 0 : tem ? !dentro.length && !imagens.some((i) => encostam(i, f)) || !inteiros || linhaDeFora(f) : l < 0.85 || dentro.length > 0) continue;
    largas.push(f);
    if (a >= 0.6 && tem) saida.paineis.push({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2, cor: f.cor });
    if (tem) textos = mudarDentro(textos, f, (p) => (p.sobreFaixa = true));
    saida.figuras.push({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2, oQue: { ops: new Set([f.op]) }, densidade: 0.5, temFoto: false, palavras: "", alt: "", solta: "atras", avisa: false });
  }
  fundos = fundos.filter((f) => !largas.includes(f));
  /** Em que lado das faixas em pé está: o que é de um lado não se mistura com o do outro. */
  const divisas = saida.paineis.flatMap((p) => [p.x1, p.x2]);
  const ladoDe = (c: Caixa) => divisas.filter((x) => x < (c.x1 + c.x2) / 2).length;

  // ---- Fundos com texto por cima ----
  const restantes: Fundo[] = [];
  const porCimaDe = new Set<Fundo>();
  for (const f of fundos) {
    const ds = dentroDe(textos, f, 0.5).filter((p) => !p.torto);
    // Outras cores por cima, e só umas palavras: é um desenho feito de retângulos (um mapa, uma planta), e não um quadro de texto.
    const porCima = [...lida.fundos, ...desenhos.filter((d) => d.branco)].filter((o) => o !== f && o.op > f.op && !saida.grades.some((g) => area(intersecao(g, o)) > 0) && area(o) > corpo * corpo * 2 && area(o) < area(f) * 0.9 && area(intersecao(o, f)) > area(o) * 0.9);
    if (ds.length && porCima.length >= 2 && letras(ds) < 60) {
      porCimaDe.add(f);
      restantes.push(f, ...lida.fundos.filter((o) => porCima.includes(o) && !fundos.includes(o)));
      continue;
    }
    if (restantes.some((r) => r !== f && area(r) > area(f) && area(intersecao(r, f)) > area(f) * 0.9 && porCimaDe.has(r))) {
      restantes.push(f);
      continue;
    }
    const ligado = desenhos.some((d) => encostam(d, f, 1) && largura(d) + altura(d) > 12);
    if (!ds.length || ligado || f.cor === "ffffff") {
      if (f.cor !== "ffffff") restantes.push(f);
      continue;
    }
    const c = juntarTodas(ds.map(caixaDo));
    const linhaSo = altura(f) <= Math.max(...ds.map((p) => p.tamanho)) * 1.75;
    if (linhaSo && largura(f) <= largura(c) + corpo * 2.2) {
      textos = mudarDentro(textos, f, (p) => (p.fundo = f.cor));
      continue;
    }
    const outro = saida.quadros.find((q) => area(intersecao(q, f)) > area(f) * 0.8);
    if (outro && area(f) > area(outro) * 0.6) outro.fundo = f.cor;
    else saida.quadros.push({ x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2, fundo: f.cor });
  }
  // Uma barra colorida ao lado do quadro é a moldura dele.
  fundos = restantes.filter((f) => !saida.quadros.some((q) => largura(f) < 8 && altura(f) >= altura(q) * 0.8 && encostam(f, q, 2)));

  // ---- Traços soltos ----
  const soltos: Traco[] = [];
  for (const t of tracos) {
    const vizinhos = [...desenhos, ...fundos, ...tracos.filter((o) => o !== t && (o.y1 !== o.y2 || Math.abs(o.x2 - o.x1 - (t.x2 - t.x1)) > 2 || Math.abs(o.y1 - t.y1) > 6))];
    // O que passa por cima de uma foto é da figura: a seta, a linha tracejada.
    const sobreFoto = imagens.some((i) => t.y1 > i.y1 && t.y2 < i.y2 && t.x1 < i.x2 && t.x2 > i.x1);
    const sozinho = !sobreFoto && !vizinhos.some((o) => encostam(o, t, 4));
    if (sozinho && t.y1 === t.y2 && t.x2 - t.x1 > 30) saida.reguas.push(t);
    else if (!sozinho || t.x2 - t.x1 + t.y2 - t.y1 < 30) soltos.push(t);
    // Um traço comprido em pé, sozinho, separa colunas: o Word não precisa dele.
  }

  // ---- Figuras: o que sobrou, junto do que está perto ----
  const pinturas: Pintura[] = [...soltos.map((t): Pintura => ({ ...t, tipo: "traco" })), ...fundos.map((f): Pintura => ({ ...f, tipo: "fundo" })), ...desenhos.map((d): Pintura => ({ ...d, tipo: "desenho" })), ...imagens.map((i): Pintura => ({ ...i, tipo: "imagem" }))];
  const segsDaFolha = segmentar(textos.filter((p) => !p.torto), 1);
  for (const grupo of Array.from({ length: divisas.length + 1 }, (_, i) => pinturas.filter((p) => ladoDe(p) === i)).flatMap((ps) => ladoALado(aglomerar(ps, 7), segsDaFolha))) {
    let caixa: Caixa = juntarTodas(grupo);
    const todosSegs = segsDaFolha.filter((s) => ladoDe(s) === ladoDe(caixa));
    const esq = todosSegs.length ? Math.min(...todosSegs.map((s) => s.x1)) : 0;
    const dir = todosSegs.length ? Math.max(...todosSegs.map((s) => s.x2)) : lida.largura;
    const fotos = grupo.filter((p) => p.tipo === "imagem");
    const soFoto = fotos.length === grupo.length;
    if (largura(caixa) < 5 && altura(caixa) < 5) continue;
    if (!soFoto && grupo.length < 3 && area(caixa) < 60) continue; // Um risquinho perdido.
    const naTabela = saida.grades.find((g) => area(intersecao(g, caixa)) > area(caixa) * 0.9);
    if (naTabela) {
      // Restos de linha e de fundo já estão nas bordas da tabela. Um desenho de verdade, ou uma foto, vai para a célula.
      const vale = fotos.length > 0 || (largura(caixa) > 8 && altura(caixa) > 8 && (grupo.length >= 6 || grupo.some((p) => p.tipo === "desenho")));
      if (vale && naTabela.celulas.some((c) => contemTodo({ x1: naTabela.xs[c.coluna]!, x2: naTabela.xs[c.coluna + c.colunas]!, y1: naTabela.ys[c.linha]!, y2: naTabela.ys[c.linha + c.linhas]! }, caixa))) {
        const ps = dentroDe(textos, caixa);
        const f = figura(caixa, new Set([...grupo.map((p) => p.op), ...(soFoto ? [] : ps.flatMap(opsDo))]), fotos, soFoto ? [] : ps, "", !soFoto && ps.length > 0, folha);
        saida.figurasDaGrade.push(f);
        if (!soFoto) textos = textos.filter((p) => !ps.includes(p));
        continue;
      }
      if (!fotos.length) continue;
    }
    let ps = dentroDe(textos, caixa);
    const alt = "";
    if (ps.length && (soFoto || letras(ps) > 300 || (area(caixa) > area(folha) * 0.5 && letras(ps) > 100))) {
      saida.figuras.push({ ...figura(caixa, new Set(grupo.map((p) => p.op)), fotos, [], alt, false, folha), solta: "atras" });
      continue;
    }
    // Uma barrinha sozinha (de progresso, de enfeite) não tem rótulo dentro dela.
    const barrinha = altura(caixa) < corpo && grupo.every((p) => p.tipo === "fundo");
    if (!soFoto && !barrinha) {
      // Os nomes ao redor do desenho fazem parte dele: rótulos, números dos eixos.
      const deDentro = new Set(ps);
      let cresceu = true;
      while (cresceu) {
        cresceu = false;
        for (const s of todosSegs) {
          if (s.pedacos.every((p) => deDentro.has(p)) || !ehRotulo(s, caixa, todosSegs, corpo, dir - esq)) continue;
          if (saida.grades.some((g) => encostam(g, s)) || saida.quadros.some((q) => encostam(q, s))) continue;
          for (const p of s.pedacos) deDentro.add(p);
          caixa = juntar(caixa, s);
          cresceu = true;
        }
      }
      for (const p of textos) if (p.torto && encostam(caixaDo(p), caixa, 25)) {
        deDentro.add(p);
        caixa = juntar(caixa, { x1: p.xs[0]! - p.tamanho, x2: p.xs[0]! + p.tamanho, y1: caixa.y1, y2: caixa.y2 });
      }
      ps = textos.filter((p) => deDentro.has(p) || contem(caixa, ...meioDe(caixaDo(p))));
    }
    saida.figuras.push(figura(caixa, new Set([...grupo.map((p) => p.op), ...ps.flatMap(opsDo)]), fotos, ps, alt, ps.length > 0 || (!soFoto && area(caixa) > area(folha) * 0.03), folha));
    const fora = new Set(ps);
    textos = textos.filter((p) => !fora.has(p));
  }
  for (const r of lida.rabiscos) saida.figuras.push({ x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, oQue: { anotacao: r.anotacao }, densidade: 3, temFoto: false, palavras: "", alt: "", solta: "frente", avisa: true });

  // ---- Fórmulas em linha própria ----
  const sozinhas = formulasSozinhas(textos, [...saida.grades, ...saida.quadros, ...saida.figuras.filter((f) => !f.solta)], lida.largura);
  saida.figuras.push(...sozinhas.figuras);
  saida.textos = sozinhas.textos;
  return saida;
}

const contemTodo = (fora: Caixa, c: Caixa) => c.x1 >= fora.x1 - 1.5 && c.x2 <= fora.x2 + 1.5 && c.y1 >= fora.y1 - 1.5 && c.y2 <= fora.y2 + 1.5;

function figura(caixa: Caixa, ops: Set<number>, fotos: { densidade?: number }[], ps: Pedaco[], alt: string, avisa: boolean, folha: Caixa): FiguraPedida {
  // Um ponto a mais de cada lado, para a linha da borda não sair cortada.
  const c = intersecao({ x1: caixa.x1 - 1, y1: caixa.y1 - 1, x2: caixa.x2 + 1, y2: caixa.y2 + 1 }, folha);
  const deFoto = Math.max(1, ...fotos.map((f) => f.densidade ?? 1));
  return { ...c, oQue: { ops }, densidade: ops.size > fotos.length ? Math.max(3, Math.min(4.2, deFoto)) : Math.min(4.2, deFoto), temFoto: fotos.length > 0, palavras: textoDe([...ps].sort((a, b) => a.op - b.op)), alt, solta: null, avisa };
}

/** Desenhos vizinhos, na mesma altura e sem texto entre eles, são um só: as barras de um gráfico, as peças de um esquema. */
function ladoALado(grupos: Pintura[][], segs: Segmento[]): Pintura[][] {
  const feitos = grupos.map((itens) => ({ itens, caixa: juntarTodas(itens), foto: itens.every((i) => i.tipo === "imagem") }));
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (let a = 0; a < feitos.length && !mudou; a++) for (let b = a + 1; b < feitos.length && !mudou; b++) {
      const [ga, gb] = [feitos[a]!, feitos[b]!];
      if (ga.foto || gb.foto) continue;
      const juntas = Math.min(ga.caixa.y2, gb.caixa.y2) - Math.max(ga.caixa.y1, gb.caixa.y1);
      const vao: Caixa = { x1: Math.min(ga.caixa.x2, gb.caixa.x2), x2: Math.max(ga.caixa.x1, gb.caixa.x1), y1: Math.max(ga.caixa.y1, gb.caixa.y1), y2: Math.min(ga.caixa.y2, gb.caixa.y2) };
      if (juntas < Math.min(altura(ga.caixa), altura(gb.caixa)) * 0.5 || largura(vao) > 45 || segs.some((s) => encostam(s, vao))) continue;
      feitos.splice(b, 1);
      feitos[a] = { itens: [...ga.itens, ...gb.itens], caixa: juntar(ga.caixa, gb.caixa), foto: false };
      mudou = true;
    }
  }
  return feitos.map((g) => g.itens);
}

/** Junta em grupos o que está a menos de `folga` pontos. */
export function aglomerar<T extends Caixa>(itens: T[], folga: number): T[][] {
  let grupos: { caixa: Caixa; itens: T[] }[] = [];
  for (const i of itens) {
    const perto = grupos.filter((g) => encostam(g.caixa, i, folga));
    const novo = { caixa: juntarTodas([i, ...perto.map((g) => g.caixa)]), itens: [...perto.flatMap((g) => g.itens), i] };
    grupos = [...grupos.filter((g) => !perto.includes(g)), novo];
  }
  // A caixa de um grupo cresce: dois grupos podem ter passado a se encostar.
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (let a = 0; a < grupos.length && !mudou; a++) for (let b = a + 1; b < grupos.length && !mudou; b++) if (encostam(grupos[a]!.caixa, grupos[b]!.caixa, folga)) {
      const [ga, gb] = [grupos[a]!, grupos[b]!];
      grupos = [...grupos.filter((g) => g !== ga && g !== gb), { caixa: juntar(ga.caixa, gb.caixa), itens: [...ga.itens, ...gb.itens] }];
      mudou = true;
    }
  }
  return grupos.map((g) => g.itens);
}

function ehRotulo(s: Segmento, caixa: Caixa, todos: Segmento[], corpo: number, colunaTexto: number): boolean {
  const texto = textoDe(s.pedacos);
  if (ehLegenda(texto) || s.x2 - s.x1 > colunaTexto * 0.45) return false;
  // Faz parte de um parágrafo quando há, logo acima ou abaixo, outra linha parecida começando no mesmo lugar.
  const irmas = todos.filter((o) => o !== s && Math.abs(o.x1 - s.x1) < 2 && Math.abs(o.tamanho - s.tamanho) < 0.3 && Math.abs(o.base - s.base) < s.tamanho * 1.8);
  const deParagrafo = irmas.some((o) => o.x2 - o.x1 > colunaTexto * 0.3) || (irmas.length > 0 && texto.length > 40);
  if (deParagrafo) return false;
  const y = s.base - s.tamanho * 0.3;
  const aoLado = y > caixa.y1 - s.tamanho && y < caixa.y2 + s.tamanho;
  if (aoLado) {
    const d = Math.max(s.x1 - caixa.x2, caixa.x1 - s.x2);
    return d < 65 && !todos.some((o) => o !== s && Math.abs(o.base - s.base) < 2 && o.x1 > Math.min(s.x2, caixa.x2) && o.x2 < Math.max(s.x1, caixa.x1));
  }
  const acimaOuAbaixo = s.x2 > caixa.x1 - 5 && s.x1 < caixa.x2 + 5 && Math.max(s.y1 - caixa.y2, caixa.y1 - s.y2) < s.tamanho * 0.9;
  if (acimaOuAbaixo && s.pedacos.every((p) => p.formula)) return true;
  return acimaOuAbaixo && s.tamanho < corpo * 0.96 && texto.length < 25 && todos.filter((o) => Math.abs(o.base - s.base) < 2).length >= 2;
}
