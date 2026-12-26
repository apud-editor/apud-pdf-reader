// As fórmulas de uma página: quais são, o que delas o texto do Word consegue mostrar, e o que vira imagem.
//
// O PDF não diz onde há uma fórmula. Contam três sinais: a letra (há as que só servem para contas), os traços de fração e
// de raiz, e o que está fora da linha. Na dúvida é texto: um preço, uma data e "H₂O" continuam letras.
import { deMatematica, deSinaisGrandes, ehAcento, semNome } from "../ler/letras.ts";
import type { Caixa, Fundo, Pedaco, Traco } from "../ler/tipos.ts";
import { altura, contem, juntar, juntarTodas, largura, recortar } from "../ler/tipos.ts";
import { segmentar, type Segmento } from "./linhas.ts";
import { ordenar } from "./ordem.ts";
import type { FiguraPedida } from "./separar.ts";

/** Quantos pontos da imagem para cada ponto da página: a fórmula é letra, e se imprime. */
const DENSIDADE = 5;

/** Uma palavra, um número ou um sinal: o menor pedaço que se olha. */
interface Sinal extends Caixa {
  p: Pedaco;
  de: number;
  ate: number;
  t: string;
  base: number;
  tamanho: number;
  /** É da frase, e não da conta. */
  palavra: boolean;
  /** Está numa letra que só serve para contas. */
  semente: boolean;
  /** "=", "+": na conta, tem espaço dos dois lados. */
  opera: boolean;
  acento: boolean;
  /** O somatório, a raiz e o parêntese grande do LaTeX: a linha de base deles é no alto do desenho. */
  pendurado: boolean;
  /** Índice, expoente ou limite de outro sinal: não diz onde passa a linha. */
  indice?: boolean;
}

/** Um traço de fração, de raiz, ou por cima das letras. */
interface Barra {
  x1: number;
  x2: number;
  y: number;
  de: Traco | Fundo;
}

interface Grupo {
  sinais: Sinal[];
  barras: Barra[];
  /** O que o texto não consegue mostrar, além dos traços. Sem nada aqui, a fórmula continua texto. */
  duros: Set<Sinal>;
}

const RELACAO = /^[=<>≤≥≠≈≃≅∼∝≡→←↦⇒⇔∈∉⊂⊆≪≫≲≳⩽⩾]$/;
const OPERA = /^[=<>≤≥≠≈≃≅∼∝≡→←↦⇒⇔∈∉⊂⊆≪≫≲≳⩽⩾+\-−–±∓×·⋅∗÷⊗⊕∧∨∪∩]$/;
/** Numa letra de contas, mas também de uso comum: a bolinha da lista, a chamada da nota, a chave. */
const COMUM = /^[•∙·∗*†‡§¶|{}\\<>()[\].,:;'"\-–—°→←⇒◦▪■□●○◆♦✓►▶➢\d]+$/;
const FUNCAO = /^(?:sen|sin|cos|tan|tg|cot|cotg|sec|csc|cossec|arc\p{L}+|sen?h|sinh|cosh|tanh|tgh|log|ln|lim|max|min|mod|det|exp|sup|inf|dim|ker|gcd|mdc|mmc|arg|div|rot|grad)$/u;
const SINAIS = /\d+(?:[.,]\d+)*|\p{L}[\p{L}\p{M}]*|\S/gu;
const PONTUACAO = /^[.,;:!?…]$/;
const NUMERO_DA_FORMULA = /^[([]\s*(?:\p{Lu}{1,3}[.\-]?)?\d{1,3}(?:[.\-–]\d{1,3})*\s?\p{Ll}?['′]?\s*[)\]]$/u;

/** Até onde desce o sinal pendurado, em alturas da letra. No LaTeX, a largura diz o tamanho: é sempre a mesma escada. */
function quantoDesce(t: string, l: number): number {
  if (/[∫∮]/.test(t)) return l > 0.52 ? 2.25 : 1.15;
  if (semNome(t)) return 1.8;
  const degraus = /[()]/.test(t) ? [0.5, 0.65, 0.76] : /[[\]⌊⌋⌈⌉]/.test(t) ? [0.44, 0.5, 0.55] : /[{}⟨⟩]/.test(t) ? [0.6, 0.7, 0.78] : null;
  if (degraus) return 1.2 + 0.6 * degraus.filter((d) => l > d).length;
  return l > 1.1 ? 1.4 : 1;
}

function sinaisDe(textos: Pedaco[]): Sinal[] {
  return textos.flatMap((p): Sinal[] => {
    if (p.torto) return [];
    if (p.formula) return [{ ...soCaixa(p.formula), p, de: 0, ate: p.texto.length, t: p.texto, base: p.base, tamanho: p.tamanho, palavra: false, semente: true, opera: false, acento: false, pendurado: false }];
    const [conta, grande] = [deMatematica(p.letra), deSinaisGrandes(p.letra)];
    return [...p.texto.matchAll(grande ? /\S/gu : SINAIS)].map((m) => {
      const [t, de, ate] = [m[0], m.index, m.index + m[0].length];
      const [x1, x2, s] = [p.xs[de]!, p.xs[ate]!, p.tamanho];
      const acento = ehAcento(t) || /^[˙⃗]$/.test(t);
      const pendurado = grande && !acento;
      const letras = /^\p{L}/u.test(t) && !grande;
      const palavra = letras && !FUNCAO.test(t) && [...t].length > (conta ? 3 : 1);
      const desce = pendurado ? s * quantoDesce(t, (x2 - x1) / s) : 0;
      // Depois de voltar para a linha, o sinal pendurado fica com o meio dele no meio das letras.
      const y1 = !pendurado ? p.base - s * (acento ? 0.95 : 0.75) : p.deFormula ? p.base - s * 0.25 - desce / 2 : p.base - s * 0.04;
      const y2 = pendurado ? y1 + desce : p.base + s * (acento ? -0.45 : 0.22);
      return { x1, x2, y1, y2, p, de, ate, t, base: p.base, tamanho: s, palavra, semente: conta && !palavra && !COMUM.test(t), opera: OPERA.test(t), acento, pendurado };
    });
  });
}

const soCaixa = ({ x1, y1, x2, y2 }: Caixa): Caixa => ({ x1, y1, x2, y2 });
const eixo = (s: { base: number; tamanho: number }) => s.base - s.tamanho * 0.25;
const meioX = (c: { x1: number; x2: number }) => (c.x1 + c.x2) / 2;
const maior = (ss: Sinal[]) => Math.max(...ss.map((s) => s.tamanho));
const mesmaBase = (a: Sinal, b: Sinal) => Math.abs(a.base - b.base) <= Math.max(a.tamanho, b.tamanho) * 0.08;
/** O vão entre os dois, um ao lado do outro. Negativo quando um passa por cima do outro. */
const vaoEntre = (a: { x1: number; x2: number }, b: { x1: number; x2: number }) => Math.max(b.x1 - a.x2, a.x1 - b.x2);

/** Os traços que podem ser de fórmula: finos, deitados e curtos. */
function barrasDe(tracos: Traco[], fundos: Fundo[], larguraDaFolha: number): Barra[] {
  return [
    ...tracos.filter((t) => t.y1 === t.y2 && t.grossura <= 1.8).map((t): Barra => ({ x1: t.x1, x2: t.x2, y: t.y1, de: t })),
    // O traço de uma fração pequena é tão curto que chega como um retângulo pintado.
    ...fundos.filter((f) => f.cor !== "ffffff" && altura(f) <= 1.2 && largura(f) >= 1.5).map((f): Barra => ({ x1: f.x1, x2: f.x2, y: (f.y1 + f.y2) / 2, de: f })),
  ].filter((b) => b.x2 - b.x1 < larguraDaFolha * 0.75);
}

/** A raiz cujo traço começa onde ela acaba. */
const raizDe = (b: Barra, sinais: Sinal[]) => sinais.find((s) => s.t === "√" && Math.abs(b.x1 - s.x2) <= s.tamanho * 0.15 + 0.5 && b.y > s.base - s.tamanho * 1.1 && b.y < s.base + s.tamanho * 0.3);

/** A raiz pendurada se reconhece antes das frações: sem isto, a de "1/√2" ainda parece uma letra comum fora do lugar. */
function pendurarRaizes(sinais: Sinal[], barras: Barra[]): void {
  for (const b of barras) {
    const r = raizDe(b, sinais);
    if (r && !r.pendurado && Math.abs(r.base - b.y) < r.tamanho * 0.35) Object.assign(r, { pendurado: true, y1: b.y, y2: r.base + r.tamanho });
  }
}

/** O que está em cima e embaixo do traço, quando ele é mesmo o de uma fração. */
function fracao(b: Barra, sinais: Sinal[]): Sinal[] | null {
  const dentro = sinais.filter((s) => meioX(s) > b.x1 - 0.5 && meioX(s) < b.x2 + 0.5 && !s.pendurado);
  const cima = dentro.filter((s) => s.base <= b.y + s.tamanho * 0.02 && s.base > b.y - s.tamanho * 0.95);
  const baixo = dentro.filter((s) => s.base > b.y + s.tamanho * 0.4 && s.base < b.y + s.tamanho * 1.4);
  if (!cima.length || !baixo.length) return null;
  const l = b.x2 - b.x1;
  const larguras: number[] = [];
  let temRaiz = false;
  for (const parte of [cima, baixo]) {
    const s = maior(parte);
    const ladoCerto = (o: Sinal) => (parte === cima ? o.y2 <= b.y + s * 0.35 : o.y1 >= b.y - s * 0.35);
    // O sinal grande é desta parte se o meio dele está na altura das letras dela: o da linha vizinha não entra.
    const grandes = sinais.filter((o) => o.pendurado && meioX(o) > b.x1 && meioX(o) < b.x2 && ladoCerto(o) && parte.some((k) => Math.abs((o.y1 + o.y2) / 2 - eixo(k)) < k.tamanho * 0.6));
    // O expoente e o índice também ocupam lugar: sem eles, a conta parece fora do meio, ou partida em colunas.
    const indices = sinais.filter((o) => !o.pendurado && !parte.includes(o) && o.tamanho <= s * 0.86 && meioX(o) > b.x1 - 0.5 && meioX(o) < b.x2 + 0.5 && (parte === cima ? o.base < b.y : o.base > b.y) && parte.some((k) => o.base > k.base - k.tamanho * 0.95 && o.base < k.base + k.tamanho * 0.5));
    const comGrandes = [...new Set([...parte, ...grandes, ...indices])];
    temRaiz ||= grandes.some((o) => o.t === "√");
    const c = { x1: Math.min(...comGrandes.map((o) => o.x1)), x2: Math.max(...comGrandes.map((o) => o.x2)) };
    // Os dois ficam no meio do traço, e não passam dele.
    if (Math.abs(meioX(c) - meioX(b)) > l * 0.06 + s * 0.2 || c.x1 < b.x1 - s * 0.2 || c.x2 > b.x2 + s * 0.2) return null;
    // Uma palavra da mesma linha logo ao lado: é um sublinhado, ou a borda de uma tabela.
    if (sinais.some((o) => o.palavra && !parte.includes(o) && parte.some((k) => mesmaBase(k, o)) && vaoEntre(o, c) < s * 0.7)) return null;
    // Colunas separadas em cima do mesmo traço: é uma tabela.
    const emOrdem = comGrandes.sort((x, y) => x.x1 - y.x1);
    let fim = emOrdem[0]!.x2;
    for (const o of emOrdem) {
      if (o.x1 - fim > s * 0.8) return null;
      fim = Math.max(fim, o.x2);
    }
    larguras.push(c.x2 - c.x1);
  }
  if (Math.max(...larguras) < l * 0.55) return null;
  const partes = [...cima, ...baixo];
  if (partes.some((s) => s.semente) || temRaiz) return partes;
  // No meio de uma conta: há uma letra dela na mesma linha, bem perto.
  if (sinais.some((o) => o.semente && !o.pendurado && !partes.includes(o) && Math.abs(eixo(o) - b.y) <= o.tamanho * 0.14 && vaoEntre(o, b) > -1 && vaoEntre(o, b) < o.tamanho * 3)) return partes;
  // Só números: vale se estiver na altura de uma linha de texto, no meio dela, em letra menor ou logo depois de um "=".
  const naLinha = sinais.filter((o) => !partes.includes(o) && !o.pendurado && Math.abs(eixo(o) - b.y) <= o.tamanho * 0.14 && vaoEntre(o, b) > -1);
  return naLinha.some((o) => (maior(partes) <= o.tamanho * 0.86 && (partes.length <= 6 || vaoEntre(o, b) < o.tamanho * 0.8)) || (o.opera && vaoEntre(o, b) < o.tamanho * 0.8)) ? partes : null;
}

/** Junta o que é da mesma fórmula. Só volta o que tem prova de ser uma: uma letra de contas, uma fração, uma raiz. */
function agrupar(sinais: Sinal[], barras: Barra[]): Grupo[] {
  const pai = new Map<Sinal | Barra, Sinal | Barra>();
  const raiz = (o: Sinal | Barra): Sinal | Barra => {
    const p = pai.get(o);
    if (!p || p === o) return o;
    const r = raiz(p);
    pai.set(o, r);
    return r;
  };
  const ligados = new Set<Sinal | Barra>();
  const ligar = (a: Sinal | Barra, b: Sinal | Barra) => {
    pai.set(raiz(a), raiz(b));
    ligados.add(a).add(b);
  };
  const duros = new Set<Sinal | Barra>();
  const endurecer = (a: Sinal | Barra, b: Sinal | Barra) => {
    ligar(a, b);
    duros.add(a);
  };

  // ---- Os traços ----
  const usadas: Barra[] = [];
  for (const b of barras) {
    const antes = usadas.length;
    // A raiz: o sinal acaba onde o traço começa, e o que está debaixo dele é dela.
    const r = raizDe(b, sinais);
    if (r) {
      endurecer(r, b);
      const debaixo = sinais.filter((s) => s !== r && meioX(s) > b.x1 && meioX(s) < b.x2 && (s.pendurado ? s.base >= b.y - 1 && s.base < b.y + s.tamanho : s.base > b.y + s.tamanho * 0.3 && s.base < b.y + s.tamanho * 1.7));
      for (const s of debaixo) ligar(s, b);
      for (const o of barras) if (o !== b && o.x1 >= b.x1 - 0.5 && o.x2 <= b.x2 + 0.5 && o.y > b.y && o.y - b.y < r.tamanho * 2.4 && fracao(o, sinais)) ligar(o, b);
      // O 3 da raiz cúbica.
      for (const s of sinais) if (s.tamanho <= r.tamanho * 0.86 && s.x1 >= r.x1 - s.tamanho && s.x2 <= r.x2 && s.base > r.y1 - r.tamanho * 0.3 && s.base < r.y1 + r.tamanho * 0.75) ligar(s, b);
      usadas.push(b);
      continue;
    }
    const partes = fracao(b, sinais);
    if (partes) for (const s of partes) endurecer(b, s);
    else {
      // Um traço por cima das letras, sem nada em cima dele.
      const debaixo = sinais.filter((s) => meioX(s) > b.x1 - 0.5 && meioX(s) < b.x2 + 0.5 && !s.pendurado && s.base > b.y + s.tamanho * 0.45 && s.base < b.y + s.tamanho * 1.2);
      const c = debaixo.length ? juntarTodas(debaixo) : null;
      if (c && debaixo.some((s) => s.semente) && Math.abs(largura(c) - (b.x2 - b.x1)) < 3 && Math.abs(meioX(c) - meioX(b)) < 2 && !sinais.some((s) => s.x1 < b.x2 && s.x2 > b.x1 && s.base <= b.y + 1 && s.base > b.y - s.tamanho * 0.6)) for (const s of debaixo) endurecer(b, s);
      else continue;
    }
    if (usadas.length === antes) usadas.push(b);
  }

  // ---- Os sinais, lado a lado e um acima do outro ----
  const cs = sinais.filter((s) => !s.palavra || [...s.t].length <= 6).sort((a, b) => a.x1 - b.x1);
  /** De quem cada número pequeno é índice ou expoente. */
  const indiceDe = new Map<Sinal, Sinal>();
  const pares = (f: (a: Sinal, b: Sinal, vao: number) => void) => {
    for (let i = 0; i < cs.length; i++) for (let k = i + 1; k < cs.length; k++) {
      const [a, b] = [cs[i]!, cs[k]!];
      if (b.x1 - a.x2 > Math.max(a.tamanho, b.tamanho) * 0.7) {
        if (b.x1 - a.x1 > 60) break; // Nenhum sinal é tão largo: daqui em diante tudo está longe.
        continue;
      }
      f(a, b, b.x1 - a.x2);
    }
  };
  // Em cima e embaixo do somatório, como numa linha só dele. Entre duas linhas de conta, o limite é do mais perto.
  const limites = new Set<Sinal>();
  for (const c of cs) {
    if (c.pendurado || c.acento) continue;
    const perto = cs.filter((g) => g.pendurado && !semNome(g.t) && !/[()[\]{}√]/.test(g.t) && c.tamanho <= g.tamanho * 0.86 && meioX(c) > g.x1 - largura(g) * 0.5 && meioX(c) < g.x2 + largura(g) * 0.5)
      .map((g) => ({ g, vao: Math.max(g.y1 - (c.base + c.tamanho * 0.1), c.base - c.tamanho * 0.7 - g.y2) })).filter(({ vao }) => vao > -c.tamanho * 0.35 && vao < c.tamanho).sort((a, b) => a.vao - b.vao)[0];
    if (!perto) continue;
    endurecer(perto.g, c);
    limites.add(c);
  }
  const curta = (s: Sinal) => [...s.t].length <= 3;
  pares((a, b, vao) => {
    const s = Math.max(a.tamanho, b.tamanho);
    if (a.acento !== b.acento) {
      const [c, l] = a.acento ? [a, b] : [b, a];
      if (l.palavra && !curta(l)) return;
      if (Math.min(c.x2, l.x2) - Math.max(c.x1, l.x1) > Math.min(largura(c), largura(l)) * 0.5 && Math.abs(c.base - l.base) < s) endurecer(c, l);
      return;
    }
    if (a.pendurado || b.pendurado) return aoLadoDoGrande(a, b, vao, s);
    if (mesmaBase(a, b) && Math.min(a.tamanho, b.tamanho) > s * 0.88) {
      // "dr", "kg": letra comum só entra na conta quando encosta nela.
      if (a.palavra || b.palavra) return void (a.palavra !== b.palavra && (a.palavra ? b : a).semente && curta(a.palavra ? a : b) && Math.abs(vao) < s * 0.12 && ligar(a, b));
      if (vao > -s * 0.35 && vao < s * (a.opera || b.opera ? 0.62 : FUNCAO.test(a.t) || FUNCAO.test(b.t) ? 0.35 : 0.24)) ligar(a, b);
    } else if (b.tamanho <= a.tamanho * 0.86 && !a.palavra && ehIndice(b, a) && vao > -a.tamanho * 0.25 && vao < a.tamanho * 0.3 && !(b.p.link && !a.p.link)) {
      ligar(a, b);
      indiceDe.set(b, a);
    }
  });
  function ehIndice(b: Sinal, a: Sinal): boolean {
    return b.base > a.base - a.tamanho * 0.95 && b.base < a.base + a.tamanho * 0.5 && !mesmaBase(a, b);
  }
  function aoLadoDoGrande(a: Sinal, b: Sinal, vao: number, s: number): void {
    if (a.pendurado && b.pendurado) {
      // Os parênteses de quatro linhas vêm em pedaços, um em cima do outro.
      const empilhados = semNome(a.t) && semNome(b.t) && Math.abs(a.x1 - b.x1) < s * 0.15 && Math.max(b.y1 - a.y2, a.y1 - b.y2) < s;
      if (empilhados || (vao > -s * 0.5 && vao < s * 0.3 && Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1))) ligar(a, b);
      return;
    }
    const [g, c] = a.pendurado ? [a, b] : [b, a];
    if (c.palavra && c.tamanho > g.tamanho * 0.86) return;
    if (limites.has(c)) return;
    const y = eixo(c);
    if (vao < -s * 0.6 || vao > s * (c.opera ? 0.62 : 0.4) || y < g.y1 - s * 0.15 || y > g.y2 + s * 0.2) return;
    ligar(g, c);
    if (c === b && c.tamanho <= g.tamanho * 0.86 && !/[([{]/.test(g.t)) indiceDe.set(c, g);
  }
  // O que vem depois do expoente ou do índice, na linha.
  pares((a, b, vao) => {
    if (a.tamanho <= b.tamanho * 0.86 && !b.palavra && !b.acento && !b.pendurado && ligados.has(a) && ehIndice(a, b) && vao > -b.tamanho * 0.15 && vao < b.tamanho * (b.opera ? 0.62 : 0.24)) ligar(a, b);
  });
  // O que está dos lados do traço de fração.
  for (const b of usadas) {
    for (const s of cs) {
      if (s.palavra || raiz(s) === raiz(b)) continue;
      const v = vaoEntre(s, b);
      const naAltura = s.pendurado ? b.y > s.y1 && b.y < s.y2 : Math.abs(eixo(s) - b.y) <= s.tamanho * 0.14 || (indiceDe.has(s) && ligados.has(s) && b.y > s.y1 - s.tamanho * 0.6 && b.y < s.y2 + s.tamanho * 0.6);
      if (naAltura && v > -1 && v < s.tamanho * (s.opera ? 0.62 : 0.35)) ligar(s, b);
    }
    for (const o of usadas) if (o !== b && Math.abs(o.y - b.y) < 0.6 && vaoEntre(o, b) > -0.5 && vaoEntre(o, b) < 4) ligar(o, b);
  }

  const grupos = new Map<Sinal | Barra, Grupo>();
  const doGrupo = (o: Sinal | Barra) => {
    const r = raiz(o);
    if (!grupos.has(r)) grupos.set(r, { sinais: [], barras: [], duros: new Set() });
    return grupos.get(r)!;
  };
  // O índice de vários sinais ("i = 1") só tem o primeiro preso à letra: os outros seguem ao lado dele.
  for (const s of cs) s.indice = limites.has(s) || indiceDe.has(s) || cs.some((o) => (indiceDe.has(o) || limites.has(o)) && mesmaBase(o, s) && Math.abs(o.tamanho - s.tamanho) < 0.5 && raiz(o) === raiz(s));
  for (const s of cs) if (!s.palavra || ligados.has(s)) doGrupo(s).sinais.push(s);
  for (const b of usadas) doGrupo(b).barras.push(b);
  for (const o of duros) if ("t" in o) doGrupo(o).duros.add(o);
  const provados = [...grupos.values()].filter((g) => g.barras.length || g.sinais.some((s) => s.semente));
  for (const g of provados) for (const s of [...g.sinais.filter((s) => semNome(s.t) || (s.pendurado && s.t === "√")), ...indicesDeIndice(g), ...empilhados(g)]) g.duros.add(s);
  return provados;

  /** O expoente que tem expoente: o Word só sabe subir uma vez. */
  function indicesDeIndice(g: Grupo): Sinal[] {
    const naLinha = g.sinais.filter((s) => !s.pendurado);
    if (!naLinha.length) return [];
    const s = maior(naLinha);
    return naLinha.filter((b) => {
      const a = indiceDe.get(b);
      return !!a && !a.pendurado && a.tamanho <= s * 0.86 && b.tamanho <= a.tamanho * 0.86;
    });
  }
  /** Um em cima do outro sem traço entre eles: as combinações, uma matriz pequena. */
  function empilhados(g: Grupo): Sinal[] {
    const ss = g.sinais.filter((s) => !s.pendurado && !s.acento && !indiceDe.has(s) && !limites.has(s) && /[\p{L}\p{N}]/u.test(s.t));
    return ss.filter((a) => ss.some((b) => a !== b && Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > Math.min(largura(a), largura(b)) * 0.5 && Math.abs(a.base - b.base) > Math.max(a.tamanho, b.tamanho) * 0.5 && !(a.indice && b.indice)));
  }
}

/** De "√a = 2,76", só a raiz precisa ser imagem: o que fica do outro lado do "=", quando é simples, continua texto. */
function nasRelacoes(g: Grupo): Grupo[] {
  const debaixo = (s: Sinal) => g.barras.some((b) => meioX(s) > b.x1 && meioX(s) < b.x2);
  const emOrdem = [...g.sinais].sort((a, b) => a.x1 - b.x1);
  const linha = maior(g.sinais);
  const partes: Sinal[][] = [[]];
  let abertos = 0;
  for (const s of emOrdem) {
    if (/^[([{]$/.test(s.t)) abertos++;
    if (/^[)\]}]$/.test(s.t)) abertos--;
    if (!abertos && RELACAO.test(s.t) && s.tamanho > linha * 0.88 && !debaixo(s)) partes.push([s], []);
    else partes[partes.length - 1]!.push(s);
  }
  if (partes.length < 3) return [g];
  const dura = (ss: Sinal[]) => ss.some((s) => g.duros.has(s) || debaixo(s));
  const duras = partes.map(dura);
  const [de, ate] = [duras.indexOf(true), duras.lastIndexOf(true)];
  if (de < 0) return [g];
  const mole = (ss: Sinal[]): Grupo[] => (ss.length ? [{ sinais: ss, barras: [], duros: new Set() }] : []);
  return [...mole(partes.slice(0, de).flat()), { ...g, sinais: partes.slice(de, ate + 1).flat() }, ...mole(partes.slice(ate + 1).flat())];
}

/** Tira das pontas o que é da frase: o ponto final, o parêntese que não fecha, o "=" sozinho. */
function aparar(g: Grupo): Grupo {
  let sinais = [...g.sinais];
  for (let mudou = true; mudou && sinais.length > 1; ) {
    mudou = false;
    const conta = (r: RegExp) => sinais.filter((s) => r.test(s.t)).length;
    const [abre, fecha] = [conta(/^[([]$/), conta(/^[)\]]$/)];
    const [esq, dir] = [sinais.reduce((a, b) => (b.x1 < a.x1 ? b : a)), sinais.reduce((a, b) => (b.x2 > a.x2 ? b : a))];
    const passa = (s: Sinal) => !g.barras.some((b) => meioX(s) > b.x1 && meioX(s) < b.x2);
    const fora = (passa(dir) && (PONTUACAO.test(dir.t) || RELACAO.test(dir.t) || (fecha > abre && /^[)\]]$/.test(dir.t))) && dir) || (passa(esq) && (PONTUACAO.test(esq.t) || RELACAO.test(esq.t) || (abre > fecha && /^[([]$/.test(esq.t))) && esq);
    if (fora) {
      sinais = sinais.filter((s) => s !== fora);
      mudou = true;
    }
  }
  return { ...g, sinais };
}

/** Em que linha de texto a fórmula se apoia, e o tamanho da letra dela. */
function linhaDo(g: Grupo, sinais: Sinal[], corpo: number): { base: number; tamanho: number } {
  const dela = new Set(g.sinais);
  const deTraco = new Set(g.barras.flatMap((b) => g.sinais.filter((s) => meioX(s) > b.x1 && meioX(s) < b.x2 && s.base <= b.y)));
  const soltos = g.sinais.filter((s) => !s.pendurado && !s.acento && !s.indice && !deTraco.has(s) && !g.barras.some((b) => meioX(s) > b.x1 && meioX(s) < b.x2 && deTracoTem(b, deTraco)));
  const s = soltos.length ? maior(soltos) : 0;
  const naLinha = soltos.filter((o) => o.tamanho > s * 0.88);
  // Sem letra na linha, quem diz onde ela passa é o traço da fração, ou o sinal grande: ficam no meio da altura das letras.
  const fracoes = g.barras.filter((b) => deTracoTem(b, deTraco)).sort((a, b) => b.x2 - b.x1 - (a.x2 - a.x1));
  const grande = g.sinais.find((o) => o.pendurado);
  const meio = naLinha.length ? eixo(naLinha[0]!) : fracoes.length ? fracoes[0]!.y : grande ? (grande.y1 + grande.y2) / 2 : (Math.min(...g.sinais.map((o) => o.y1)) + Math.max(...g.sinais.map((o) => o.y2))) / 2;
  const c = juntarTodas(g.sinais);
  const vizinhos = sinais.filter((o) => !dela.has(o) && !o.pendurado && !o.acento && !PONTUACAO.test(o.t) && Math.abs(eixo(o) - meio) <= o.tamanho * 0.16 && o.tamanho >= s * 0.95 && vaoEntre(o, c) < o.tamanho * 1.5);
  const v = vizinhos.sort((a, b) => vaoEntre(a, c) - vaoEntre(b, c))[0];
  if (v) return { base: v.base, tamanho: v.tamanho };
  if (naLinha.length) return { base: naLinha[0]!.base, tamanho: naLinha[0]!.tamanho };
  return { base: meio + corpo * 0.25, tamanho: corpo };
}
const deTracoTem = (b: Barra, cima: Set<Sinal>) => [...cima].some((s) => meioX(s) > b.x1 && meioX(s) < b.x2 && s.base <= b.y);

const opsDe = (sinais: Sinal[], barras: Barra[]) => new Set([...sinais.flatMap((s) => [s.p.op, ...(s.p.outrosOps ?? [])]), ...barras.map((b) => b.de.op)]);

/** As palavras da fórmula, na ordem em que o PDF as escreve: a de cima da fração antes da de baixo. */
function palavrasDe(sinais: Sinal[]): string {
  let t = "";
  let antes: Sinal | null = null;
  for (const s of [...sinais].sort((a, b) => a.p.op - b.p.op || a.de - b.de)) {
    const dela = s.p.formula?.palavras ?? s.t;
    if (semNome(dela)) continue;
    if (antes && (antes.p === s.p ? s.de > antes.ate : Math.abs(s.x1 - antes.x2) > Math.max(s.tamanho, antes.tamanho) * 0.16)) t += " ";
    t += dela;
    antes = s;
  }
  return t.replace(/\s+/g, " ").trim();
}

/** A imagem que se vai pedir. O desenho sai justo às letras: aqui só se diz até onde procurar a tinta. */
function pedirImagem(sinais: Sinal[], barras: Barra[], todos: Sinal[]): FiguraPedida {
  const c = juntarTodas([...sinais, ...barras.map((b) => ({ x1: b.x1, x2: b.x2, y1: b.y - 0.5, y2: b.y + 0.5 }))]);
  const s = Math.max(...sinais.map((o) => o.tamanho), 8);
  const dela = new Set(sinais);
  const aoLado = todos.filter((o) => !dela.has(o) && o.y1 < c.y2 && o.y2 > c.y1);
  const ate = (vaos: number[]) => Math.max(0, Math.min(s * 0.3, ...vaos.map((v) => v / 2)));
  const procurar: Caixa = {
    x1: c.x1 - ate(aoLado.filter((o) => meioX(o) < c.x1).map((o) => c.x1 - o.x2)),
    x2: c.x2 + ate(aoLado.filter((o) => meioX(o) > c.x2).map((o) => o.x1 - c.x2)),
    y1: c.y1 - s,
    y2: c.y2 + s,
  };
  const comentarios = [...new Set(sinais.flatMap((o) => o.p.comentarios ?? []))];
  return { ...c, oQue: { ops: opsDe(sinais, barras) }, densidade: DENSIDADE, temFoto: false, palavras: palavrasDe(sinais), alt: "", solta: null, avisa: false, formula: { procurar }, ...(comentarios.length ? { comentarios } : {}) };
}

/** Tira dos textos o que foi para as fórmulas e põe, no lugar de cada uma, o que ficou dela. */
function trocar(textos: Pedaco[], trocas: { sinais: Sinal[]; por: Pedaco | null }[]): Pedaco[] {
  const saem = new Map<Pedaco, Sinal[]>();
  const entram = new Map<Sinal, Pedaco>();
  for (const { sinais, por } of trocas) {
    const primeiro = sinais.reduce((a, b) => (textos.indexOf(b.p) < textos.indexOf(a.p) || (b.p === a.p && b.de < a.de) ? b : a));
    if (por) entram.set(primeiro, por);
    for (const s of sinais) saem.set(s.p, [...(saem.get(s.p) ?? []), s]);
  }
  return textos.flatMap((p) => {
    const ss = saem.get(p)?.sort((a, b) => a.de - b.de);
    if (!ss) return [p];
    const saida: Pedaco[] = [];
    let i = 0;
    const sobra = (ate: number) => {
      const t = p.texto.slice(i, ate);
      const [de, fim] = [i + (t.length - t.trimStart().length), i + t.trimEnd().length];
      if (fim > de) saida.push(recortar(p, de, fim));
    };
    for (const s of ss) {
      sobra(s.de);
      if (entram.has(s)) saida.push(entram.get(s)!);
      i = s.ate;
    }
    sobra(p.texto.length);
    return saida;
  });
}

/** O lugar da imagem no meio do texto: uma letra só, da largura dela. */
const NO_LUGAR = "\ufffc";

export interface ComFormulas {
  textos: Pedaco[];
  /** Os traços que eram de fração e de raiz: já estão nas fórmulas. */
  usados: Set<Traco | Fundo>;
}

/** No meio do texto: a que o texto não mostra vira uma imagem na linha; as outras ficam, com índices e expoentes. */
export function formulasNaLinha(textos: Pedaco[], tracos: Traco[], fundos: Fundo[], corpo: number, larguraDaFolha: number): ComFormulas {
  const nada: ComFormulas = { textos, usados: new Set() };
  const barras = barrasDe(tracos, fundos, larguraDaFolha);
  if (!textos.some((p) => deMatematica(p.letra)) && !barras.length) return nada;
  const sinais = sinaisDe(textos);
  pendurarRaizes(sinais, barras);
  if (!sinais.some((s) => s.semente) && !barras.some((b) => b.x2 - b.x1 < corpo * 12 && fracao(b, sinais))) return nada;
  const usados = new Set<Traco | Fundo>();
  const trocas: { sinais: Sinal[]; por: Pedaco | null }[] = [];
  const dura = (g: Grupo) => g.barras.length > 0 || g.duros.size > 0;
  for (const cru of agrupar(sinais, barras).flatMap((g) => (dura(g) ? nasRelacoes(g) : [g]))) {
    if (!dura(cru)) {
      noTexto(cru, sinais, corpo);
      continue;
    }
    const g = aparar(cru);
    const { base, tamanho } = linhaDo(g, sinais, corpo);
    const formula = pedirImagem(g.sinais, g.barras, sinais);
    for (const b of g.barras) usados.add(b.de);
    const p = g.sinais.reduce((a, b) => (b.p.op < a.p.op ? b : a)).p;
    trocas.push({ sinais: g.sinais, por: { ...p, texto: NO_LUGAR, xs: [formula.x1, formula.x2], base, tamanho, letra: { ...p.letra, negrito: false, italico: false }, op: p.op, outrosOps: [...(formula.oQue as { ops: Set<number> }).ops].filter((o) => o !== p.op), formula } });
  }
  return trocas.length ? { textos: trocar(textos, trocas), usados } : nada;
}

/** A que fica no texto: o sinal pendurado volta para a linha, e o que é dela não se confunde com chamada de nota. */
function noTexto(g: Grupo, sinais: Sinal[], corpo: number): void {
  desempilhar(g);
  const pendurados = g.sinais.filter((s) => s.pendurado);
  const linha = pendurados.length ? linhaDo(g, sinais, corpo) : null;
  const letras = new Map<Pedaco, number>();
  for (const s of g.sinais) letras.set(s.p, (letras.get(s.p) ?? 0) + s.ate - s.de);
  for (const [p, n] of letras) if (n === p.texto.replace(/\s/g, "").length) p.deFormula = true;
  for (const s of pendurados) Object.assign(s.p, linha!);
}

/** O expoente em cima do índice, no texto, vem depois dele: os dois repartem o lugar que ocupavam. */
function desempilhar(g: Grupo): void {
  const seguidos: Sinal[][] = [];
  for (const s of g.sinais.filter((o) => o.indice && !o.pendurado).sort((a, b) => a.x1 - b.x1)) {
    const antes = seguidos.find((ss) => mesmaBase(ss[0]!, s) && s.x1 - ss.at(-1)!.x2 < s.tamanho * 0.6);
    if (antes) antes.push(s);
    else seguidos.push([s]);
  }
  const deUmLadoSo = (ss: Sinal[]) => ss.every((s) => ss.filter((o) => o.p === s.p).reduce((n, o) => n + o.t.length, 0) === s.p.texto.replace(/\s/g, "").length);
  for (const cima of seguidos) for (const baixo of seguidos) {
    if (cima[0]!.base > baixo[0]!.base - 1 || vaoEntre(juntarTodas(cima), juntarTodas(baixo)) > -1 || !deUmLadoSo(cima) || !deUmLadoSo(baixo)) continue;
    const [c, b] = [juntarTodas(cima), juntarTodas(baixo)];
    const [x1, x2] = [Math.min(c.x1, b.x1), Math.max(c.x2, b.x2)];
    const divisa = x1 + ((x2 - x1) * largura(b)) / (largura(b) + largura(c));
    for (const [ss, de, para] of [[baixo, b, [x1, divisa]], [cima, c, [divisa, x2]]] as const)
      for (const p of new Set(ss.map((s) => s.p))) p.xs = p.xs.map((x) => para[0]! + ((x - de.x1) * (para[1]! - para[0]!)) / largura(de));
  }
}

/** As que têm a linha só para elas saem do texto. As de várias linhas com um número só são uma imagem só. */
export function formulasSozinhas(textos: Pedaco[], fora: Caixa[], larguraDaFolha: number): { textos: Pedaco[]; figuras: FiguraPedida[] } {
  const livres = textos.filter((p) => !p.torto && !p.enfeite && !fora.some((c) => contem(c, (p.xs[0]! + p.xs[p.xs.length - 1]!) / 2, p.base - p.tamanho * 0.3)));
  const sinais = sinaisDe(livres);
  if (!sinais.some((s) => s.semente)) return { textos, figuras: [] };
  // No LaTeX, o vão entre as duas colunas é só da largura de uma letra.
  const segs = segmentar(livres, 0.9);
  const letras = (ps: Pedaco[]) => sinaisDe(ps).filter((s) => s.palavra).reduce((n, s) => n + s.t.length, 0);
  const colunas = colunasDe(segs.filter((s) => letras(s.pedacos) >= 12), larguraDaFolha);

  let achadas: { ss: Set<Sinal>; coluna: Coluna }[] = [];
  for (const semente of sinais.filter((s) => s.semente).sort((a, b) => altura(b) - altura(a))) {
    if (achadas.some((f) => f.ss.has(semente))) continue;
    const nova = naMesmaAltura(semente, sinais, colunas);
    const mesmas = achadas.filter((f) => [...f.ss].some((s) => nova.ss.has(s)));
    for (const f of mesmas) for (const s of f.ss) nova.ss.add(s);
    achadas = [...achadas.filter((f) => !mesmas.includes(f)), nova];
  }
  const fileiras = achadas.map(({ ss, coluna }) => fileira(ss, coluna, sinais)).filter((f) => temALinhaToda(f, segs));
  if (!fileiras.length) return { textos, figuras: [] };

  // Fileiras seguidas, sem nenhum texto entre elas, são uma conta só, até o número que a fecha.
  fileiras.sort((a, b) => a.y1 - b.y1);
  const contas: Fileira[][] = [];
  for (const f of fileiras) {
    const c = contas[contas.length - 1];
    const u = c?.[c.length - 1];
    const s = maior(f.sinais);
    const seguida = u && f.y1 - u.y2 < s * 1.7 && f.x1 < u.x2 && u.x1 < f.x2 && !sinais.some((o) => !vistosEm([u, f], o) && o.base > u.y2 && o.base < f.y1);
    if (seguida) c!.push(f);
    else contas.push([f]);
  }
  const partes = contas.flatMap((c) => {
    // O número no meio da altura de duas linhas é das duas: elas são uma conta só.
    const divide = (i: number) => i + 1 < c.length && c[i]!.numero.length > 0 && c[i + 1]!.numero.includes(c[i]!.numero[0]!);
    const numeradas = c.filter((f, i) => f.numero.length && !divide(i)).length;
    if (numeradas < 2) return [c];
    const saida: Fileira[][] = [[]];
    let faltam = numeradas;
    for (const [i, f] of c.entries()) {
      saida[saida.length - 1]!.push(f);
      if (f.numero.length && !divide(i) && --faltam > 0) saida.push([]);
    }
    return saida;
  });
  const trocas: { sinais: Sinal[]; por: Pedaco | null }[] = [];
  const figuras = partes.map((c) => {
    const dela = c.flatMap((f) => f.sinais);
    const numero = [...new Set(c.flatMap((f) => f.numero))];
    trocas.push({ sinais: [...dela, ...numero], por: null });
    const f = pedirImagem(dela, [], [...dela, ...numero]);
    if (numero.length) f.formula!.numero = [...new Set(numero.map((s) => s.p))];
    return f;
  });
  return { textos: trocar(textos, trocas), figuras };
}

/** Tudo o que está na mesma altura, dentro da coluna. */
interface Fileira extends Caixa {
  sinais: Sinal[];
  /** "(1.3)", na beirada da coluna. */
  numero: Sinal[];
  coluna: Coluna;
}
/** Onde ficam as frases, de um lado a outro. */
interface Coluna extends Caixa {
  sozinha: boolean;
}
const vistosEm = (fs: Fileira[], s: Sinal) => fs.some((f) => f.sinais.includes(s) || f.numero.includes(s));

/** As colunas da página, pelas frases que há nela. */
function colunasDe(prosa: Segmento[], larguraDaFolha: number): Coluna[] {
  const { regioes } = ordenar(prosa.map((s) => ({ ...s, texto: s.pedacos.map((p) => p.texto).join(" ") })), larguraDaFolha);
  return regioes.length ? regioes.map((r) => ({ x1: r.x1, x2: r.x2, y1: r.y1, y2: r.y2, sozinha: r.colunas === 1 })) : [{ x1: 0, x2: larguraDaFolha, y1: 0, y2: 0, sozinha: true }];
}

function naMesmaAltura(semente: Sinal, sinais: Sinal[], colunas: Coluna[]): { ss: Set<Sinal>; coluna: Coluna } {
  const longe = (c: Coluna) => Math.max(0, c.y1 - semente.y2, semente.y1 - c.y2) + Math.max(0, vaoEntre(c, semente)) * 3;
  const coluna = colunas.reduce((a, b) => (longe(b) < longe(a) ? b : a));
  const folga = semente.tamanho * 1.2;
  const daColuna = sinais.filter((s) => meioX(s) > coluna.x1 - folga && meioX(s) < coluna.x2 + folga);
  const ss = new Set<Sinal>([semente]);
  let caixa = soCaixa(semente);
  const meioDentro = (a: Caixa, b: Caixa) => (a.y1 + a.y2) / 2 > b.y1 && (a.y1 + a.y2) / 2 < b.y2;
  for (let cresceu = true; cresceu; ) {
    cresceu = false;
    for (const s of daColuna) {
      if (ss.has(s) || (!meioDentro(s, caixa) && !meioDentro(caixa, s))) continue;
      ss.add(s);
      if (!s.palavra) caixa = juntar(caixa, s);
      cresceu = true;
    }
  }
  return { ss, coluna };
}

function fileira(ss: Set<Sinal>, coluna: Coluna, sinais: Sinal[]): Fileira {
  const emOrdem = [...ss].sort((a, b) => a.x1 - b.x1);
  let numero = numeroDa(emOrdem, coluna);
  const resto = emOrdem.filter((s) => !numero.includes(s));
  const c = juntarTodas(resto);
  // Numa folha com poucas frases, o número fica depois do fim da mais comprida.
  if (!numero.length && coluna.sozinha) {
    const aoLado = sinais.filter((s) => !ss.has(s) && s.x1 > c.x2 && s.base > c.y1 && s.y1 < c.y2 - s.tamanho * 0.2);
    if (aoLado.length && NUMERO_DA_FORMULA.test(aoLado.sort((a, b) => a.x1 - b.x1).map((s) => s.t).join(""))) numero = aoLado;
  }
  return { ...c, sinais: resto, numero, coluna };
}

/** O número da fórmula, "(1.3)": longe dela, ou na beirada da coluna. */
function numeroDa(emOrdem: Sinal[], coluna: Coluna): Sinal[] {
  for (const daDireita of [true, false]) {
    const lado = daDireita ? [...emOrdem].reverse() : emOrdem;
    const daPonta: Sinal[] = [];
    for (const [i, s] of lado.slice(0, 10).entries()) {
      if (s.p.formula || s.p.deFormula || (daPonta.length && !mesmaBase(daPonta[0]!, s))) break;
      daPonta.push(s);
      const seguinte = lado[i + 1];
      if (!seguinte) break;
      const vao = vaoEntre(s, seguinte);
      const naBeirada = Math.abs(daDireita ? lado[0]!.x2 - coluna.x2 : lado[0]!.x1 - coluna.x1) < 2;
      if (vao < s.tamanho * (naBeirada ? 0.25 : 1)) continue;
      return NUMERO_DA_FORMULA.test((daDireita ? [...daPonta].reverse() : daPonta).map((o) => o.t).join("")) ? daPonta : [];
    }
  }
  return [];
}

/** A linha é só da fórmula: não é a frase que passa por ela, nem uma linha de tabela. */
function temALinhaToda(f: Fileira, segs: Segmento[]): boolean {
  const { sinais: ss, coluna } = f;
  if (!ss.length || !ss.some((s) => s.semente)) return false;
  const s = maior(ss);
  const palavras = ss.filter((o) => o.palavra);
  const total = ss.reduce((n, o) => n + largura(o), 0);
  // "x², se x ≥ 0": umas palavras dentro da conta, e não uma conta dentro da frase.
  const chave = ss.some((o) => o.pendurado && altura(o) > s * 2) || ss.some((o) => o.p.formula && altura(o) > s * 2.6);
  const afastada = f.x1 > coluna.x1 + s && (f.numero.length > 0 || f.x2 < coluna.x2 - s);
  if (palavras.length && !(afastada && (chave || f.numero.length) && !ss[0]!.palavra && palavras.reduce((n, o) => n + largura(o), 0) < total * (chave ? 0.7 : 0.45))) return false;
  if (!f.numero.length) {
    if (!ss.some((o) => RELACAO.test(o.t) || o.p.formula || o.pendurado)) return false;
    let vaos = 0;
    let fim = ss[0]!.x2;
    for (const o of ss) {
      if (o.x1 - fim > s * 2.5) vaos++;
      fim = Math.max(fim, o.x2);
    }
    if (vaos > 1) return false;
    // A frase da linha de cima foi até a beirada, e esta começa onde ela começa: é a continuação dela.
    const deCima = segs.filter((o) => o.base < f.y1 + s * 0.5 && f.y2 - o.base < Math.max(altura(f) + s * 1.3, s * 2.6) && o.x1 < f.x2 && o.x2 > f.x1).at(-1);
    if (deCima && deCima.x2 > coluna.x2 - s * 2.5 && f.x1 < deCima.x1 + s * 0.8 && f.x1 > coluna.x1 - s * 0.8 && f.x1 < coluna.x1 + s * 0.8) return false;
  }
  return true;
}
