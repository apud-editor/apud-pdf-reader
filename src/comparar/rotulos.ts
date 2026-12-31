// OS NÚMEROS QUE ANDAM. Uma cláusula nova na 21 muda o número de todas as seguintes, e o das frases que as citam. O texto delas
// é o mesmo: isso é uma mudança só. Aqui se acha quais números são assim, e o que cada um vale.
//
// O rótulo que abre o parágrafo entra na comparação sem o valor (a chave diz só o feitio, "#.#"): assim a cláusula 21 antiga
// encontra a 22 nova, que tem o mesmo texto. O valor se confere depois, em numeracao.ts.
import { lerRomano } from "../conversor/entender/margens.ts";
import type { Palavra } from "./palavras.ts";

export interface Rotulo {
  /** `abre` um parágrafo, `cita` outro ("conforme a cláusula 22"), ou `chama` uma nota de rodapé. */
  papel: "abre" | "cita" | "chama";
  /** "22.1" é [22, 1]; "b" é [2]. */
  valor: number[];
  /** O que se numera junto: só se compara um número com o de antes dele se a família é a mesma. */
  familia: string;
}

const NOMES = "cláusula|clausula|artigo|art|parágrafo|paragrafo|par|seção|secao|sec|capítulo|capitulo|cap|título|titulo|anexo|apêndice|item|subitem|inciso|inc|alínea|alinea|figura|fig|tabela|tab|quadro|gráfico|grafico|imagem|foto|mapa|equação|questão|questao|exercício|exercicio|exemplo|parte|etapa|passo|aula|unidade|nota|section|article|clause|figure|table|chapter|annex";
const NOME = new RegExp(`^(?:${NOMES}|§+)$`, "iu");
const NO_PLURAL = new RegExp(`^(?:${NOMES}|itens|arts|figs|tabs|caps|seções|equações|questões|par[áa]grafos)s?$|^§+$`, "iu");
const familiaDo = (nome: string) => (/^§/.test(nome) ? "§" : nome.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/(?:oes|ao|ens|em|s)$/, "").slice(0, 3));

const UNIDADES = ["", "primeir", "segund", "terceir", "quart", "quint", "sext", "sétim", "oitav", "non"];
const DEZENAS = ["", "décim", "vigésim", "trigésim", "quadragésim", "quinquagésim", "sexagésim", "septuagésim", "octogésim", "nonagésim"];
const semAcento = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const EXTENSO = new Map<string, number>();
UNIDADES.forEach((u, i) => u && ["a", "o"].forEach((f) => EXTENSO.set(semAcento(u + f), i)));
DEZENAS.forEach((d, i) => d && ["a", "o"].forEach((f) => EXTENSO.set(semAcento(d + f), i * 10)));

interface Numero {
  valor: number[];
  /** Quantas palavras ocupa. */
  quantas: number;
  feitio: string;
}

/** O número que começa em `i`: "22", "22.1", "XIV", "b", "vigésima segunda". */
function numeroEm(ps: readonly Palavra[], i: number): Numero | null {
  const p = ps[i];
  if (!p || !p.letras || p.chave.startsWith("^")) return null;
  if (/^\d{1,3}$/.test(p.chave)) {
    const valor = [Number(p.chave)];
    let n = 1;
    // "1.500" e "12.05.2024" não são números de cláusula.
    while (ps[i + n]?.chave === "." && ps[i + n]!.colada && ps[i + n + 1]?.colada && /^\d{1,2}$/.test(ps[i + n + 1]!.chave)) {
      valor.push(Number(ps[i + n + 1]!.chave));
      n += 2;
    }
    const [sinal, depois] = [ps[i + n], ps[i + n + 1]];
    if (sinal?.colada && /^[.,/:]$/.test(sinal.chave) && depois?.colada && /^\d/.test(depois.chave)) return null;
    return { valor, quantas: n, feitio: valor.map(() => "#").join(".") };
  }
  const extenso = EXTENSO.get(semAcento(p.chave));
  if (extenso) {
    const q = ps[i + 1];
    const mais = extenso >= 10 && q && q.pagina === p.pagina ? EXTENSO.get(semAcento(q.chave)) : undefined;
    return mais && mais < 10 ? { valor: [extenso + mais], quantas: 2, feitio: "por extenso" } : { valor: [extenso], quantas: 1, feitio: "por extenso" };
  }
  if (/^[IVXLC]{1,7}$/.test(p.chave) || /^[ivxlc]{1,7}$/.test(p.chave)) {
    const v = lerRomano(p.chave);
    if (v) return { valor: [v], quantas: 1, feitio: p.chave === p.chave.toUpperCase() ? "I" : "i" };
  }
  if (/^[a-zA-Z]$/.test(p.chave)) return { valor: [p.chave.toLowerCase().charCodeAt(0) - 96], quantas: 1, feitio: p.chave === p.chave.toUpperCase() ? "A" : "a" };
  return null;
}

/** Junta o número que abre o parágrafo numa palavra só, e anota os que citam e os que chamam uma nota. */
export function porRotulos(ps: Palavra[], { nota, continua }: { nota: boolean; continua: boolean }): Palavra[] {
  const saida = continua ? ps : abrir(ps, nota);
  for (let i = 0; i < saida.length; i++) {
    const p = saida[i]!;
    if (p.rotulo) continue;
    if (/^\^\d{1,3}$/.test(p.chave)) {
      // "10²" e "5 m²" são contas.
      const antes = saida[i - 1];
      if (!p.colada || !antes || /^\d+$/.test(antes.chave) || /^(?:[kcdmµn]?m|s|x|y|z|r|a|b|n)$/i.test(antes.chave)) continue;
      p.rotulo = { papel: "chama", valor: [Number(p.chave.slice(1))], familia: "nota de rodapé" };
      p.chave = "\u0001^#";
    } else if (NO_PLURAL.test(p.chave)) citar(saida, i);
  }
  return saida;
}

function abrir(ps: Palavra[], nota: boolean): Palavra[] {
  const juntar = (de: number, n: Numero, familia: string): Palavra[] => {
    const minhas = ps.slice(de, de + n.quantas);
    const texto = minhas.map((p, i) => (i && !p.colada ? " " : "") + p.texto).join("");
    const um: Palavra = { ...minhas[0]!, chave: `\u0001${n.feitio}`, texto, caixas: minhas.flatMap((p) => p.caixas), rotulo: { papel: "abre", valor: n.valor, familia: `${familia} ${n.feitio}` } };
    return [...ps.slice(0, de), um, ...ps.slice(de + n.quantas)];
  };
  const p0 = ps[0]!;
  if (nota) {
    const n = /^\^?\d{1,3}$/.test(p0.chave) ? Number(p0.chave.replace("^", "")) : null;
    return n === null ? ps : juntar(0, { valor: [n], quantas: 1, feitio: "nota" }, "nota de rodapé");
  }
  if (NOME.test(p0.chave)) {
    const de = ps[1]?.chave === "." ? 2 : 1;
    const n = numeroEm(ps, de);
    if (n && ps[de]?.pagina === p0.pagina) return juntar(de, n, familiaDo(p0.chave));
    return ps;
  }
  const de = p0.chave === "(" ? 1 : 0;
  const n = numeroEm(ps, de);
  if (!n) return ps;
  const [fecha, depois] = [ps[de + n.quantas], ps[de + n.quantas + 1]];
  const comecaTexto = (p: Palavra | undefined) => !!p && !p.colada && (p.letras || /^["'(]$/.test(p.chave));
  const fechado = !!fecha && (de ? fecha.chave === ")" : /^[.)-]$/.test(fecha.chave)) && comecaTexto(depois);
  // "22.1 O aluguel": com dois números, o ponto do fim é de quem quer.
  const solto = !de && n.valor.length > 1 && n.valor.length < 6 && comecaTexto(fecha) && !!fecha!.letras && /^\p{Lu}/u.test(fecha!.chave);
  // "A. Silva" é um nome.
  if ((!fechado && !solto) || (/^[AIi]$/.test(n.feitio) && fecha!.chave === "." && ps[de]!.chave.length === 1 && !/^[IVX]$/.test(ps[de]!.chave) && /^\p{Lu}/u.test(depois?.chave ?? "") && ps[de + 3]?.chave === ".")) return ps;
  return juntar(de, n, de ? "( )" : fechado ? fecha!.chave : "");
}

/** "a cláusula 22", "os itens 4, 5 e 7", "o art. 12". */
function citar(ps: Palavra[], nome: number): void {
  let i = nome + 1;
  if (ps[i]?.chave === "." && ps[i]!.colada) i++;
  if (ps[i] && /^n$/i.test(ps[i]!.chave) && ps[i + 1]?.chave === "^o") i += 2;
  for (;;) {
    const n = numeroEm(ps, i);
    if (!n || (n.feitio.length === 1 && n.feitio !== "#" && /^[aeo]$/i.test(ps[i]!.chave) && !/^[)"'.,;:]$/.test(ps[i + 1]?.chave ?? ""))) return;
    for (let k = i; k < i + n.quantas; k++) if (ps[k]!.letras) ps[k]!.rotulo ??= { papel: "cita", valor: n.valor, familia: familiaDo(ps[nome]!.chave) };
    i += n.quantas;
    if (ps[i]?.chave === "^o" || ps[i]?.chave === "^a") i++;
    if (!ps[i] || !/^(?:,|e|a|ou|-)$/.test(ps[i]!.chave)) return;
    i++;
    if (ps[i - 1]!.chave === "," && ps[i]?.chave === "e") i++;
  }
}
