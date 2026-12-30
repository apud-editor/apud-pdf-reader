// Das páginas às tabelas: acha cada uma, emenda a que passa de uma página para outra e lê o que está em cada célula. Usa o
// que o PDF em Word já sabe (as linhas desenhadas, a estrutura do PDF), e não o caminho todo dele: aqui o texto corrido não
// interessa, a não ser para dar nome à tabela.
import type { ValeConferir } from "../../contratos/conversor.ts";
import { acharIdioma } from "../../reconhecer/idiomas.ts";
import type { SobreOPdf } from "../ler/tipos.ts";
import { area, caixaDo, contem, intersecao } from "../ler/tipos.ts";
import { blocosDaPagina, type TextoColocado } from "../entender/blocos.ts";
import type { Celula, Paragrafo, Tabela } from "../entender/documento.ts";
import { emFila, temEstilo, textoDo } from "../entender/documento.ts";
import { estruturaServe, lerEstrutura, type Dito } from "../entender/estrutura.ts";
import { maisComum, meio, segmentar } from "../entender/linhas.ts";
import type { Contexto } from "../entender/montar.ts";
import { textoDaLinha } from "../entender/paragrafos.ts";
import type { PaginaSeparada } from "../entender/separar.ts";
import { Vocabulario } from "../entender/trechos.ts";
import { acharColunas } from "./colunas.ts";
import { costumeDe, ehQuando, valoresDaColuna, type Costume, type Valor } from "./valores.ts";

export interface CelulaDaPlanilha {
  valor: Valor;
  colunas: number;
  linhas: number;
  negrito: boolean;
  fundo?: string;
  cor?: string;
  lado: "esquerda" | "centro" | "direita" | null;
  bordas: { cima: boolean; baixo: boolean; esquerda: boolean; direita: boolean };
  /** O nome da tabela, quando estão todas numa aba: passa por cima das colunas ao lado, sem as alargar. */
  solta?: true;
}

export interface TabelaDaPlanilha {
  nome: string | null;
  pagina: number;
  /** Em pontos. */
  larguras: number[];
  cabecalhos: number;
  /** Uma por casa. `null`: está coberta por uma célula que ocupa mais de uma. */
  linhas: (CelulaDaPlanilha | null)[][];
}

export interface Planilhas {
  tabelas: TabelaDaPlanilha[];
  conferir: ValeConferir[];
}

interface Achada {
  tabela: Tabela;
  xs: number[];
  folha: number;
  certa: boolean;
  /** O texto que vem antes dela na página, e o que vem depois. */
  antes: string[];
  depois: string[];
  nome: string | null;
}

export function planilhar(paginas: PaginaSeparada[], sobre: Pick<SobreOPdf, "idioma">, conferir: ValeConferir[] = []): Planilhas {
  const saida = [...conferir];
  const corpo = maisComum(paginas.flatMap((pg) => pg.textos.map((p) => [meio(p.tamanho), p.texto.length] as [number, number]))) ?? 11;
  const vocabulario = new Vocabulario();
  const ditos = paginas.map((pg): Dito[] | null => (pg.estrutura && !pg.reconhecida && pg.textos.length ? lerEstrutura(pg.estrutura, pg.textos) : null));

  const achadas: Achada[] = [];
  paginas.forEach((pg, folha) => {
    const daEstrutura = ditos[folha] && ditos[folha].some((d) => d.tipo === "tabela") && estruturaServe([{ ditos: ditos[folha], textos: pg.textos }]) ? ditos[folha] : null;
    if (!daEstrutura) {
      const livres = pg.textos.filter((p) => {
        const c = caixaDo(p);
        return ![...pg.grades, ...pg.figuras.filter((f) => !f.solta)].some((g) => contem(g, (c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2, 1));
      });
      const antes = achadas.filter((a) => a.folha === folha - 1).map((a) => a.xs.slice(1, -1));
      for (const g of acharColunas(livres, antes)) if (!pg.grades.some((o) => area(intersecao(o, g)) > 0)) pg.grades.push(g);
    }
    const cx: Contexto = { pagina: pg.numero, corpo, passo: 1.2, vocabulario };
    const { colocados } = blocosDaPagina(pg, daEstrutura, { x1: 0, x2: pg.largura }, cx);
    const naOrdem = [...colocados].sort((a, b) => a.caixa.y1 - b.caixa.y1);
    let textos: TextoColocado[] = [];
    let ultima: Achada | null = null;
    for (const c of naOrdem) {
      if (c.tipo === "texto") {
        textos.push(c);
        ultima?.depois.push(chave(c));
      } else if (c.tipo === "tabela" && temConteudo(c.tabela)) {
        const xs = c.tabela.larguras.reduce((v, l) => [...v, v.at(-1)! + l], [c.caixa.x1]);
        const g = pg.grades.find((o) => o.x1 === c.caixa.x1 && o.y1 === c.caixa.y1);
        ultima = { tabela: c.tabela, xs, folha, certa: g ? g.certa : true, antes: textos.map(chave), depois: [], nome: nomeDe(textos, c.caixa.y1, corpo) };
        achadas.push(ultima);
        textos = [];
      }
    }
    if (pg.reconhecida && achadas.some((a) => a.folha === folha)) saida.push({ pagina: pg.numero, motivo: "texto-reconhecido" });
  });

  const juntas: Achada[] = [];
  for (const b of achadas) {
    const a = juntas.at(-1);
    if (a && continua(a, b, paginas)) emendar(a, b);
    else juntas.push(b);
    if (!b.certa) saida.push({ pagina: paginas[b.folha]!.numero, motivo: "tabela-incerta" });
  }

  const lidas = juntas.map((a) => ({ a, casas: emCasas(a.tabela) }));
  const idioma = acharIdioma(paginas.flatMap((pg) => segmentar(pg.textos).map(textoDaLinha)).join("\n"), sobre.idioma);
  const padrao: Costume = idioma.startsWith("en") ? { decimal: ".", ordem: "mes" } : { decimal: ",", ordem: "dia" };
  const costume = costumeDe(lidas.flatMap(({ casas }) => casas.flatMap((l) => l.map((c) => (c ? textoDaCelula(c) : "")))), padrao);
  return { tabelas: lidas.map(({ a, casas }) => acabada(a, casas, costume)), conferir: saida };
}

const semNumeros = (t: string) => t.replace(/\d+/g, "#");
const chave = (c: TextoColocado) => c.cru.linhas.map((l) => textoDaLinha(l)).join(" ");
const textoDaCelula = (c: Celula) => emFila(c.blocos).map((b) => (b.tipo === "paragrafo" ? textoDo(b).trim() : "")).filter(Boolean).join("\n");
const temConteudo = (t: Tabela) => !t.soLugar && t.larguras.length > 1 && t.linhas.length > 1 && t.linhas.some((l) => l.celulas.some((c) => textoDaCelula(c)));

/** A legenda ou o título logo acima. */
function nomeDe(textos: TextoColocado[], y: number, corpo: number): string | null {
  const t = textos.at(-1);
  if (!t || y - t.caixa.y2 > corpo * 4) return null;
  const legenda = textos.findLast((o) => o.papel === "legenda" && y - o.caixa.y1 < corpo * 6);
  const curto = t.cru.linhas.length === 1 && (t.papel === "titulo" || t.cru.linhas[0]!.tamanho > corpo * 1.15 || t.cru.linhas[0]!.pedacos.every((p) => p.letra.negrito || !p.texto.trim()));
  const nome = legenda ? chave(legenda) : curto ? chave(t) : null;
  return nome && nome.length <= 90 ? nome.trim() : null;
}

// ---- A tabela que passa de uma página para outra ----
const primeiraLinha = (t: Tabela, i = 0) => t.linhas[i]?.celulas.map(textoDaCelula).join("|") ?? "";

function continua(a: Achada, b: Achada, paginas: PaginaSeparada[]): boolean {
  if (b.folha !== a.folha + 1 || paginas[b.folha]!.numero !== paginas[a.folha]!.numero + 1 || a.xs.length !== b.xs.length) return false;
  // O que se repete de uma página para outra é cabeçalho e rodapé, e não assunto novo.
  const daFolha = (i: number) => new Set(segmentar(paginas[i]!.textos).map((s) => semNumeros(textoDaLinha(s))));
  const [antes, agora] = [daFolha(a.folha), daFolha(b.folha)];
  const repetido = (t: string) => t.split(/\s{2,}/).every((x) => antes.has(semNumeros(x)) && agora.has(semNumeros(x))) || /^\D{0,12}\d+\D{0,12}\d*$/.test(t);
  const mesmoCabecalho = primeiraLinha(a.tabela).replaceAll("|", "") !== "" && primeiraLinha(a.tabela) === primeiraLinha(b.tabela);
  const soRepete = [...a.depois, ...b.antes].every(repetido);
  if (mesmoCabecalho) return true;
  const perto = a.xs.every((x, i) => Math.abs(x - a.xs[0]! - (b.xs[i]! - b.xs[0]!)) < Math.max(6, (a.xs.at(-1)! - a.xs[0]!) * 0.04));
  return soRepete && perto;
}

function emendar(a: Achada, b: Achada): void {
  let iguais = 0;
  while (iguais < Math.min(3, b.tabela.linhas.length - 1, a.tabela.linhas.length) && primeiraLinha(a.tabela, iguais).replaceAll("|", "") && primeiraLinha(a.tabela, iguais) === primeiraLinha(b.tabela, iguais)) iguais++;
  a.tabela.linhas.slice(0, iguais).forEach((l) => (l.cabecalho = true));
  a.tabela.linhas.push(...b.tabela.linhas.slice(iguais).map((l) => ({ ...l, cabecalho: false })));
  a.folha = b.folha;
  a.depois = b.depois;
  a.certa &&= b.certa;
}

// ---- As células ----
function emCasas(t: Tabela): (Celula | null)[][] {
  const casas: (Celula | null | undefined)[][] = t.linhas.map(() => []);
  t.linhas.forEach((l, i) => {
    let c = 0;
    for (const cel of l.celulas) {
      while (casas[i]![c] !== undefined) c++;
      for (let a = 0; a < cel.linhas && i + a < casas.length; a++) for (let b = 0; b < cel.colunas; b++) casas[i + a]![c + b] = a || b ? null : cel;
      c += cel.colunas;
    }
  });
  return casas.map((l) => Array.from({ length: t.larguras.length }, (_, c) => l[c] ?? null));
}

function acabada(a: Achada, casas: (Celula | null)[][], costume: Costume): TabelaDaPlanilha {
  const n = a.tabela.larguras.length;
  const valores = Array.from({ length: n }, (_, c) => valoresDaColuna(casas.map((l) => (l[c] ? textoDaCelula(l[c]) : "")), costume));
  // Numa coluna de contas, o cabeçalho e o traço de "não houve" ficam do lado dos números.
  const deContas = valores.map((v) => v.filter((x) => x.tipo === "numero" && !ehQuando(x)).length > v.filter((x) => x.tipo !== "vazio").length / 2);
  const linhas = casas.map((l, i) => l.map((cel, c): CelulaDaPlanilha | null => {
    if (!cel) return null;
    const p = emFila(cel.blocos).find((b): b is Paragrafo => b.tipo === "paragrafo" && !!textoDo(b).trim());
    const trechos = p?.trechos.filter(temEstilo) ?? [];
    const cor = trechos[0]?.estilo.cor;
    return {
      valor: valores[c]![i]!, colunas: cel.colunas, linhas: Math.min(cel.linhas, casas.length - i),
      negrito: trechos.length > 0 && trechos.every((t) => t.estilo.letra.negrito),
      ...(cel.fundo ? { fundo: cel.fundo } : {}), ...(cor && cor !== "000000" ? { cor } : {}),
      lado: p?.alinhamento === "centro" ? "centro" : p?.alinhamento === "direita" || (deContas[c] && cel.colunas === 1) ? "direita" : ehQuando(valores[c]![i]!) ? "esquerda" : null,
      bordas: { cima: !!cel.bordas.cima, baixo: !!cel.bordas.baixo, esquerda: !!cel.bordas.esquerda, direita: !!cel.bordas.direita },
    };
  }));
  // Uma coluna e uma linha sem nada dentro só atrapalham quem vai fazer contas.
  const cheia = (k: CelulaDaPlanilha | null) => !k || k.valor.tipo !== "vazio";
  const ficam = a.tabela.larguras.map((_, c) => linhas.some((l) => l[c] && cheia(l[c])) || linhas.some((l) => !l[c]));
  const uteis = linhas.filter((l) => l.some(cheia));
  let cabecalhos = a.tabela.linhas.findIndex((l) => !l.cabecalho);
  if (cabecalhos < 0) cabecalhos = 0;
  // Sem ninguém dizer, as primeiras linhas todas em negrito são o cabeçalho. Um "Receitas" sozinho já é da tabela.
  const forte = (l: (CelulaDaPlanilha | null)[]) => l.every((k) => !k || k.valor.tipo === "vazio" || k.negrito);
  const escritas = (l: (CelulaDaPlanilha | null)[]) => l.filter((k) => k && k.valor.tipo !== "vazio").length;
  if (!cabecalhos) {
    let i = 0;
    while (i < 3 && i < uteis.length && forte(uteis[i]!)) i++;
    while (i > 0 && escritas(uteis[i - 1]!) < 2) i--;
    if (i < uteis.length && !uteis.every(forte)) cabecalhos = i;
  }
  return { nome: a.nome, pagina: a.tabela.pagina, larguras: a.tabela.larguras.filter((_, c) => ficam[c]), cabecalhos, linhas: uteis.map((l) => l.filter((_, c) => ficam[c])) };
}
