// As tabelas que só o alinhamento mostra: o extrato do banco, a lista de preços sem linha nenhuma. O Word só as aceita com
// muita certeza (`acharGradesSemTraco`); quem pede uma planilha quer todas, e confere.
import type { Caixa, Pedaco } from "../ler/tipos.ts";
import { juntarTodas } from "../ler/tipos.ts";
import { pareceProsa, vaosDoTexto, type CelulaDaGrade, type Grade } from "../entender/grades.ts";
import { emLinhas, mediana, segmentar, type Linha, type Segmento } from "../entender/linhas.ts";
import { textoDaLinha } from "../entender/paragrafos.ts";
import { pareceValor } from "./valores.ts";

interface LinhaPartida {
  linha: Linha;
  segs: Segmento[];
}

/** Menos que isto, em letras, é o espaço entre duas palavras. */
const VAO = 0.9;

export function acharColunas(textos: Pedaco[], anteriores: number[][] = []): Grade[] {
  const direitos = textos.filter((p) => !p.torto && p.texto.trim());
  const linhas = emLinhas(segmentar(direitos, VAO)).map((linha) => ({ linha, segs: segmentar(linha.pedacos, VAO) }));
  return emGrupos(linhas).flatMap((g) => {
    const t = umaTabela(g, anteriores);
    return t ? [t] : [];
  });
}

/** Linhas perto umas das outras. Um texto largo, de um lado a outro, separa duas tabelas. */
function emGrupos(linhas: LinhaPartida[]): LinhaPartida[][] {
  const varias = linhas.filter((l) => l.segs.length > 1);
  if (varias.length < 3) return [];
  const toda = juntarTodas(varias.map((l) => l.linha));
  const larga = (l: LinhaPartida) => l.segs.length === 1 && l.linha.x2 - l.linha.x1 > (toda.x2 - toda.x1) * 0.5;
  const grupos: LinhaPartida[][] = [[]];
  for (const l of linhas) {
    const g = grupos.at(-1)!;
    const u = g.at(-1);
    if (larga(l)) {
      if (g.length) grupos.push([]);
      continue;
    }
    if (u && l.linha.base - u.linha.base > Math.max(l.linha.tamanho, u.linha.tamanho) * 3.6) grupos.push([l]);
    else g.push(l);
  }
  return grupos.filter((g) => g.filter((l) => l.segs.length > 1).length >= 3);
}

function umaTabela(grupo: LinhaPartida[], anteriores: number[][]): Grade | null {
  let linhas = grupo;
  let divisas: number[] = [];
  // O título e o endereço em cima da tabela também têm coisas lado a lado: saem as linhas das pontas que não cabem nas colunas.
  for (let volta = 0; volta < 6; volta++) {
    const varias = linhas.filter((l) => l.segs.length > 1);
    if (varias.length < 3) return null;
    const caixa = juntarTodas(linhas.map((l) => l.linha));
    const corpo = mediana(linhas.map((l) => l.linha.tamanho));
    divisas = vaosDoTexto(varias.map((l) => l.segs), caixa.x1, caixa.x2, Math.max(3, corpo * 0.5));
    // A mesma tabela na página de antes: uma coluna que aqui está vazia continua a existir.
    const antes = anteriores.find((d) => d.length > divisas.length && linhas.every((l) => cabe(l, d)));
    if (antes) divisas = antes;
    if (!divisas.length) return null;
    const serve = (l: LinhaPartida) => cabe(l, divisas) && cheias(l, divisas).size >= Math.max(2, Math.ceil((divisas.length + 1) * 0.4));
    let de = linhas.findIndex(serve);
    const ate = linhas.findLastIndex(serve);
    if (de < 0 || ate - de < 2) return null;
    // Uma linha que cabe mas está longe, ou acima de outras que não cabem, é do cabeçalho da página.
    const ruim = linhas.slice(de, ate + 1).findLastIndex((l, i) => i < (ate - de) / 2 && !cabe(l, divisas));
    if (ruim >= 0) de = linhas.findIndex((l, i) => i > de + ruim && serve(l));
    // O passo entre as linhas da tabela é quase sempre o mesmo: o que está solto em cima não é dela.
    const passo = mediana(linhas.slice(de + 1, ate + 1).map((l, i) => l.linha.base - linhas[de + i]!.linha.base));
    while (ate - de > 3 && linhas[de + 1]!.linha.base - linhas[de]!.linha.base > passo * 1.9) de++;
    const novas = linhas.slice(de, ate + 1);
    if (novas.length === linhas.length) break;
    linhas = novas;
  }
  if (linhas.filter((l) => cabe(l, divisas)).length < linhas.length * 0.85) return null;
  const n = divisas.length + 1;
  const colunas = Array.from({ length: n }, (_, c) => linhas.flatMap((l) => l.segs.filter((s) => naColuna(s, divisas) === c)));
  const textosDa = colunas.map((ss) => ss.map(textoDaLinha));
  if (textosDa.some((t) => t.length > 2 && t.filter((x) => /[._]{5}/.test(x)).length > t.length / 2)) return null; // Um sumário.
  const deValor = textosDa.map((t) => t.filter(pareceValor).length / Math.max(1, t.length));
  const limites = [Math.min(...linhas.map((l) => l.linha.x1)), ...divisas, Math.max(...linhas.map((l) => l.linha.x2))];
  if (pareceProsa(colunas.map((ss, c) => ss.map((s) => ({ texto: textoDaLinha(s), ocupa: (s.x2 - s.x1) / (limites[c + 1]! - limites[c]!) }))))) return null;
  const marcadores = textosDa[0]!.filter((t) => t.length <= 3).length > textosDa[0]!.length / 2;
  if (n === 2 ? marcadores || deValor[1]! < 0.6 : !deValor.some((v) => v >= 0.5) && (linhas.length < 4 || textosDa.some((t) => mediana(t.map((x) => x.length)) > 30))) return null;
  const saida = grade(linhas, divisas);
  // Numa página em colunas (um currículo, um folheto), cada uma segue o seu passo, e quase nunca há texto nas duas na mesma linha.
  const comDuas = linhas.filter((l) => cheias(l, divisas).size > 1).length;
  return comDuas < (saida.ys.length - 1) * 0.6 ? null : saida;
}

const naColuna = (s: Caixa, divisas: number[]) => divisas.filter((x) => x < (s.x1 + s.x2) / 2).length;
const cheias = (l: LinhaPartida, divisas: number[]) => new Set(l.segs.map((s) => naColuna(s, divisas)));
const cabe = (l: LinhaPartida, divisas: number[]) => l.segs.every((s) => divisas.every((x) => x <= s.x1 + 1.5 || x >= s.x2 - 1.5));

function grade(linhas: LinhaPartida[], divisas: number[]): Grade {
  const n = divisas.length + 1;
  const passo = mediana(linhas.slice(1).map((l, i) => l.linha.base - linhas[i]!.linha.base));
  // A continuação de um texto que não coube na coluna: começa sem nada na primeira, sem número, e mais perto da de cima.
  const fileiras: LinhaPartida[][] = [];
  linhas.forEach((l, i) => {
    const u = linhas[i - 1];
    const deCima = fileiras.at(-1);
    const c = cheias(l, divisas);
    const continua = !!u && !!deCima && !c.has(0) && c.size <= Math.max(1, n / 3) && [...c].every((k) => cheias(u, divisas).has(k)) && !l.segs.some((s) => pareceValor(textoDaLinha(s))) && l.linha.base - u.linha.base < Math.min(l.linha.tamanho * 1.6, passo * 1.05);
    if (continua) deCima.push(l);
    else fileiras.push([l]);
  });
  const caixas = fileiras.map((f) => juntarTodas(f.map((l) => l.linha)));
  const toda = juntarTodas(caixas);
  const ys = [toda.y1 - 1, ...caixas.slice(1).map((c, i) => (caixas[i]!.y2 + c.y1) / 2), toda.y2 + 1];
  const xs = [Math.min(toda.x1 - 3, divisas[0]! - 4), ...divisas, Math.max(toda.x2 + 3, divisas.at(-1)! + 4)];
  const celulas: CelulaDaGrade[] = ys.slice(1).flatMap((_, linha) => Array.from({ length: n }, (_, coluna) => ({ linha, coluna, linhas: 1, colunas: 1, bordas: { cima: null, baixo: null, esquerda: null, direita: null } })));
  return { x1: xs[0]!, x2: xs.at(-1)!, y1: ys[0]!, y2: ys.at(-1)!, xs, ys, celulas, certa: false, tracos: [], fundos: [] };
}
