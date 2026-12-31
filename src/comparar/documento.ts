// UM PDF INTEIRO, PRONTO PARA COMPARAR: as palavras dele em três correntes, porque uma quebra de página não pode misturá-las.
// O alto e o pé das páginas, que se repetem; o texto; e as notas de rodapé.
import { comPoucoTexto, folhasDeAbertura } from "../conversor/entender/abertura.ts";
import { emLinhas, maisComum, meio, segmentar } from "../conversor/entender/linhas.ts";
import { acharMargens, lerRomano } from "../conversor/entender/margens.ts";
import { textoDaLinha } from "../conversor/entender/paragrafos.ts";
import type { PaginaSeparada } from "../conversor/entender/separar.ts";
import type { Foto, Ligacao } from "../conversor/ler/index.ts";
import { semNome } from "../conversor/ler/letras.ts";
import type { Caixa, PaginaLida, Pedaco } from "../conversor/ler/tipos.ts";
import { emOrdem, type Paragrafo } from "./em-ordem.ts";
import { DE_PAGINA, palavrasDe, type Palavra } from "./palavras.ts";
import type { Figura } from "./figuras.ts";
import type { FotoGuardada } from "./foto.ts";
import { devolverAsDaLista, devolverAsDoTexto, linhasDasMargens, repetidasNoTexto, semRepetir, type NumeroEscrito } from "./margens.ts";
import type { MotivoDeFora } from "./tipos.ts";

/** Uma página como chega da leitura. */
export interface Folha {
  lida: Pick<PaginaLida, "numero" | "textos">;
  separada: PaginaSeparada;
  /** Das medidas da leitura para as da página: x' = a·x + c·y + e, y' = b·x + d·y + f. */
  naPagina: readonly number[];
  /** Quanto foi virada para se ler: a que se vê de lado, um quarto de volta. */
  virada?: number;
  /** Não se leu, ou é uma imagem que ninguém reconheceu. */
  fora?: MotivoDeFora;
  /** As figuras dela, já desenhadas. Sem isto, não deu para comparar as figuras. */
  figuras?: readonly Omit<Figura, "pagina">[];
  /** O que alguém comentou, grifou, riscou ou carimbou na página: cada anotação, com tudo o que a faz ser ela. */
  anotacoes?: readonly string[];
  /** Para onde levam os links e os botões dela. */
  links?: readonly Ligacao[];
  /** A página como se vê. */
  foto?: Foto | FotoGuardada;
  /** Onde estão os campos de preencher. */
  campos?: readonly Caixa[];
  /** Leu-se, mas não se sabe se inteira. */
  duvidas?: readonly MotivoDeFora[];
}

/** No lugar da página que não se leu: o que houver nele, do outro lado, não se sabe se mudou. */
export const FORA = "\u0002";

export interface Documento {
  palavras: Palavra[];
  /** Onde cada corrente começa e acaba: margens, texto, notas. */
  correntes: [de: number, ate: number][];
  folhas: readonly Folha[];
  /** As linhas do alto e do pé de cada página. */
  margens: Palavra[][][];
  /** O cabeçalho da tabela que continua, em cada página a mais: conta uma vez só. */
  cabecalhos: Palavra[][];
  /** O número impresso em cada página. */
  numeros: (NumeroEscrito | null)[];
  /** Os arquivos que vão dentro do PDF. */
  anexos: readonly string[];
  /** As que têm letras que ninguém sabe quais são. */
  letras: number[];
}

const FIM_DE_FRASE = /[.!?:;…][)"”»’'\]]*$/u;

/** O que num dos dois é do texto também é no outro. */
export function osDois(...dois: readonly [Lidas, Lidas]): [Documento, Documento] {
  const doTexto = repetidasNoTexto(...dois.map((l) => l.folhas.map((f) => f.separada)));
  return dois.map((l) => documentoDe(l.folhas, l.anexos, doTexto)) as [Documento, Documento];
}
interface Lidas {
  folhas: readonly Folha[];
  anexos?: readonly string[];
}

export function documentoDe(folhas: readonly Folha[], anexos: readonly string[] = [], doTexto?: ReadonlySet<string>): Documento {
  const paginas = folhas.map((f) => f.separada);
  const repetidas = doTexto ?? repetidasNoTexto(paginas);
  const antes = paginas.map((p) => p.textos);
  const margens = acharMargens(paginas, folhas.length, folhasDeAbertura(comPoucoTexto(paginas)));
  const daMargem = paginas.map((p, i) => {
    const ficou = new Set(p.textos);
    return antes[i]!.filter((t) => !ficou.has(t));
  });
  devolverAsDaLista(paginas, daMargem);
  devolverAsDoTexto(paginas, daMargem, repetidas);
  numerosSozinhos(paginas, daMargem);
  const corpo = maisComum(paginas.flatMap((p) => p.textos.map((t) => [meio(t.tamanho), t.texto.length] as [number, number]))) ?? 11;
  soltarCarimbos(paginas, daMargem);

  const corrido: Paragrafo[] = [];
  const notas: Paragrafo[] = [];
  const cabecalhos: Paragrafo[][] = [];
  folhas.forEach((f, i) => {
    const o = f.fora ? { corrido: [], notas: [] } : emOrdem(f.lida, f.separada, i, corpo, daMargem[i]!);
    if (f.fora) corrido.push({ linhas: [] });
    cabecalhos.push(juntarPagina(corrido, o.corrido));
    notas.push(...o.notas);
  });

  const texto = corrido.flatMap((p): Palavra[] => (p.linhas.length ? palavrasDe(p) : []));
  // As páginas de fora entram no lugar delas, como uma palavra que não se parece com nenhuma.
  folhas.forEach((f, i) => {
    if (!f.fora) return;
    const n = texto.findIndex((p) => p.pagina > i);
    texto.splice(n < 0 ? texto.length : n, 0, { chave: `${FORA}${i}`, texto: "", pagina: i, caixas: [{ pagina: i, x1: 0, y1: 0, x2: f.separada.largura, y2: f.separada.altura }], colada: false, abre: true, letras: false });
  });
  sumario(texto);
  const margensDe = linhasDasMargens(daMargem, margens.map((m) => m.numero));
  const partes = [semRepetir(margensDe.linhas), texto, notas.flatMap((p) => palavrasDe(p))];
  const correntes: Documento["correntes"] = [];
  let de = 0;
  for (const p of partes) correntes.push([de, (de += p.length)]);
  return { palavras: partes.flat(), correntes, folhas, margens: margensDe.linhas, cabecalhos: cabecalhos.map((ps) => ps.flatMap((p) => palavrasDe(p))).filter((l) => l.length), numeros: margensDe.numeros, anexos, letras: folhas.flatMap((f, i) => (!f.fora && f.lida.textos.some((t) => !t.invisivel && semNome(t.texto)) ? [i] : [])) };
}

/**
 * "Do prazo ........ 5": o número é o da página, e muda quando o texto anda. Mas "Café ........ 5" é um preço. É da página quando
 * o título está mesmo lá adiante, e a distância até ele é a mesma nas outras linhas.
 */
function sumario(texto: Palavra[]): void {
  const comecos = new Map<string, number[]>();
  const chave = (i: number, ate: number) => texto.slice(i, Math.min(ate, i + 6)).map((p) => p.chave.toLowerCase()).join(" ");
  const linhas = texto.flatMap((p, fim) => {
    if (p.dePagina === undefined) return [];
    let de = fim;
    while (de > 0 && !texto[de]!.abre) de--;
    return fim > de ? [{ p, fim, de, n: Number(p.dePagina) || lerRomano(p.dePagina) || 0 }] : [];
  });
  if (linhas.length < 2) return;
  const daLista = new Set(linhas.map((l) => l.de));
  texto.forEach((p, i) => {
    if (!p.abre || daLista.has(i)) return;
    for (let n = 1; n <= 6 && i + n <= texto.length; n++) {
      const c = chave(i, i + n);
      comecos.set(c, [...(comecos.get(c) ?? []), p.pagina + 1]);
    }
  });
  const distancias = linhas.map((l) => (comecos.get(chave(l.de, l.fim)) ?? []).map((pagina) => pagina - l.n));
  const vezes = new Map<number, number>();
  for (const ds of distancias) for (const d of new Set(ds)) vezes.set(d, (vezes.get(d) ?? 0) + 1);
  const [distancia, quantas] = [...vezes].reduce((x, y) => (y[1] > x[1] ? y : x), [NaN, 0]);
  if (quantas < Math.max(2, linhas.length * 0.5)) return;
  linhas.forEach((l, i) => distancias[i]!.includes(distancia) && (l.p.chave = DE_PAGINA));
}

/** O que a página nova continua da anterior: um parágrafo, a linha de uma tabela, o cabeçalho dela que se repete. Devolve esse cabeçalho. */
function juntarPagina(corrido: Paragrafo[], novos: Paragrafo[]): Paragrafo[] {
  for (const p of novos) {
    const u = corrido.at(-1);
    if (p.noAlto && u?.linhas.length) {
      if (!p.casa && !u.casa && continua(u, p)) {
        u.linhas.push(...p.linhas);
        u.cheio = p.cheio;
        continue;
      }
      if (p.casa && u.casa && u.linhas[0]!.pagina !== p.linhas[0]!.pagina) {
        return emendarTabela(corrido, novos, u.casa.tabela, p.casa.tabela);
      }
    }
    corrido.push(p);
  }
  return [];
}

function continua(a: Paragrafo, b: Paragrafo): boolean {
  const [fim, comeco] = [textoDaLinha(a.linhas.at(-1)!), textoDaLinha(b.linhas[0]!)];
  if (/\p{L}[-\u2010\u00ad]$/u.test(fim) && /^\p{Ll}/u.test(comeco)) return true;
  // Uma linha de sumário acaba no número dela.
  if (/(?:[.·…]\s*){4,}[\dIVXLCivxlc]{1,6}\s*$/.test(fim)) return false;
  return !FIM_DE_FRASE.test(fim) && (/^\p{Ll}/u.test(comeco) || !!a.cheio);
}

function emendarTabela(corrido: Paragrafo[], novos: Paragrafo[], antiga: number, nova: number): Paragrafo[] {
  const daNova = novos.filter((p) => p.casa?.tabela === nova);
  const daAntiga = corrido.filter((p) => p.casa?.tabela === antiga);
  const linha = (ps: Paragrafo[], n: number) => ps.filter((p) => p.casa!.linha === n);
  const escrita = (ps: Paragrafo[]) => ps.map((p) => `${p.casa!.coluna}:${p.linhas.map(textoDaLinha).join(" ")}`).join("|");
  const numeros = (ps: Paragrafo[]) => [...new Set(ps.map((p) => p.casa!.linha))].sort((a, b) => a - b);
  let [primeira, segunda] = numeros(daNova);
  /** A mesma linha está também no meio da tabela: não é o cabeçalho dela, é mais uma. */
  const noMeio = (n: number) => [...numeros(daAntiga).slice(1).map((k) => linha(daAntiga, k)), ...numeros(daNova).slice(1).map((k) => linha(daNova, k))].some((ps) => escrita(ps) === escrita(linha(daNova, n)));
  const ultima = linha(daAntiga, numeros(daAntiga).at(-1)!);
  const fora = new Set<Paragrafo>();
  // O cabeçalho que se repete em cada página é um só.
  let cabecalho: Paragrafo[] = [];
  if (escrita(linha(daNova, primeira!)) === escrita(linha(daAntiga, numeros(daAntiga)[0]!)) && segunda !== undefined && !noMeio(primeira!)) {
    cabecalho = linha(daNova, primeira!);
    for (const p of cabecalho) fora.add(p);
    primeira = segunda;
  }
  // As casas que não couberam na página de antes: nem todas as colunas têm o que continuar.
  const resto = linha(daNova, primeira!);
  const colunas = new Set(daNova.map((p) => p.casa!.coluna)).size;
  if (resto.length < Math.min(colunas, ultima.length) && resto.every((p) => ultima.some((u) => u.casa!.coluna === p.casa!.coluna))) {
    for (const p of resto) {
      ultima.find((u) => u.casa!.coluna === p.casa!.coluna)!.linhas.push(...p.linhas);
      fora.add(p);
    }
  }
  // Daqui em diante são uma tabela só: na página seguinte, o cabeçalho a comparar é o da primeira.
  const depois = numeros(daAntiga).at(-1)! + 1;
  for (const p of daNova) p.casa = { ...p.casa!, tabela: antiga, linha: p.casa!.linha + depois };
  corrido.push(...novos.filter((p) => !fora.has(p)));
  return cabecalho;
}

const DIZ_A_PAGINA = /^(?:(?:p[áa]gina|p[áa]g|page|p)\s*\.?\s*)?(\d+)\s*(?:de|of|\/)\s*(\d+)$|^(?:p[áa]gina|p[áa]g\.?|page)\s*(\d+)$/i;

/** "Página 1 de 1": num PDF de uma página nada se repete, e o conversor deixa o número no texto. */
function numerosSozinhos(paginas: PaginaSeparada[], daMargem: Pedaco[][]): void {
  paginas.forEach((pg, i) => {
    const linhas = emLinhas(segmentar(pg.textos.filter((p) => !p.torto)));
    for (const l of new Set([linhas[0], linhas.at(-1)])) {
      const m = l && DIZ_A_PAGINA.exec(textoDaLinha(l).trim());
      if (!m || Number(m[1] ?? m[3]) !== i + 1 || (m[2] && Number(m[2]) !== paginas.length)) continue;
      const dela = pg.textos.filter((p) => !p.torto && Math.abs(p.base - l.base) < l.tamanho / 2);
      daMargem[i]!.push(...dela);
      pg.textos = pg.textos.filter((p) => !dela.includes(p));
    }
  });
}

const chaveDoCarimbo = (p: Pedaco) => p.texto.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/** O que está de lado, ou atravessado, e se repete em várias páginas: um carimbo, uma marca-d'água. É como o cabeçalho. */
function soltarCarimbos(paginas: PaginaSeparada[], daMargem: Pedaco[][]): void {
  const vezes = new Map<string, number>();
  for (const pg of paginas) for (const k of new Set(pg.textos.filter((p) => p.torto).map(chaveDoCarimbo))) vezes.set(k, (vezes.get(k) ?? 0) + 1);
  paginas.forEach((pg, i) => {
    const fora = pg.textos.filter((p) => p.torto && vezes.get(chaveDoCarimbo(p))! > 1);
    if (!fora.length) return;
    daMargem[i]!.push(...fora);
    pg.textos = pg.textos.filter((p) => !fora.includes(p));
  });
}
