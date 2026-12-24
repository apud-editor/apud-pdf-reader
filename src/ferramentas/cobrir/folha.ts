// O TEXTO DE UMA PÁGINA, para clicar nas palavras e procurar dados. As letras vêm da oficina (src/ponte/cobrir.ts), na ordem
// de leitura e com o lugar de cada uma: é pela posição, contada nela, que se diz o que cobrir.
import type { Quadro } from "../../contratos/pdf.ts";
import type { Letras } from "../../ponte/cobrir.ts";

export interface Palavra {
  /** Da primeira letra à última, que não entra. A vírgula depois dela fica de fora. */
  de: number;
  ate: number;
  /** Até onde ela vai contando a pontuação. */
  fim: number;
  /** O que a separa da anterior: nada, um espaço, o que diz `Folha.texto` ou a pontuação que ficou de fora. */
  vao: string;
  /** As palavras da mesma linha têm o mesmo número. */
  linha: number;
  quadro: Quadro;
}

export interface Folha {
  letras: Letras;
  palavras: readonly Palavra[];
  /**
   * O texto para as buscas: os sinais simples no lugar dos enfeitados ("fi" no lugar de "ﬁ") e a palavra cortada no fim da
   * linha já emendada. O espaço também diz o que há ali: `\t` é um vão grande (a coluna de uma tabela), `\n` é uma linha que
   * pode continuar na outra, e `\f` é uma que acabou antes da margem.
   */
  texto: string;
  /** O mesmo, sem maiúscula nem acento. Os dois têm o mesmo comprimento. */
  simples: string;
  /** Para cada posição de `texto`, a letra de onde ela veio. */
  onde: Uint32Array;
}

const VAZIO = /[\s\u0000-\u0001\u0003-\u001f]/;
/** O acento escrito como outro sinal, que alguns programas põem antes ou depois da letra. */
const ACENTO = /[\p{M}\u00a8\u00b4\u00b8\u02c6-\u02c7\u02d8-\u02dd]/u;
const HIFEN = /[-\u0002\u00ad\u2010\u2011]/;
/** Escrita sem espaço entre as palavras: cada sinal se escolhe sozinho. */
const SEM_ESPACO = /[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

/** Uma letra sem maiúscula nem acento, sempre com um código só. */
function semEnfeite(letra: string): string {
  const s = letra.normalize("NFD")[0]!.toLowerCase();
  return s.length === 1 ? s : letra;
}
export const semAcento = (texto: string) => Array.from(texto, semEnfeite).join("");

/** Os códigos com que uma letra entra no texto das buscas. */
function daBusca(sinal: number): string {
  if (sinal < 128) return String.fromCharCode(sinal);
  const inteira = String.fromCodePoint(sinal);
  // Sem isto, "½" viraria "1⁄2" e o "º" viraria "o".
  const simples = /\p{No}|[ºª]/u.test(inteira) ? inteira : inteira.normalize("NFKC");
  return simples.replace(/[\u2010\u2011]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\ud800-\udfff]+/g, "\ufffd");
}

interface Lugar {
  /** Ao longo da linha. */
  de: number;
  ate: number;
  /** De uma linha para a outra: cresce para baixo. */
  alto: number;
  pe: number;
}

const altura = (l: Lugar) => l.pe - l.alto;
const mesmaLinha = (a: Lugar, b: Lugar) => Math.min(a.pe, b.pe) - Math.max(a.alto, b.alto) > 0.4 * Math.min(altura(a), altura(b));

/** As letras que se veem, com o lugar contado no sentido em que se lê: a página pode estar deitada. */
function lugares({ sinais, quadros }: Letras, visiveis: readonly number[]): Lugar[] {
  const meio = (i: number) => [quadros[4 * i]! + quadros[4 * i + 2]!, quadros[4 * i + 1]! + quadros[4 * i + 3]!] as const;
  const anda = [0, 0];
  for (const [k, i] of visiveis.entries()) {
    if (!k || visiveis[k - 1] !== i - 1 || VAZIO.test(String.fromCodePoint(sinais[i]!))) continue;
    const [x, y] = meio(i);
    const [antesX, antesY] = meio(i - 1);
    // Cada passo vale um: uma linha comprida que volta ao começo não desfaz as letras dela.
    if (Math.abs(x - antesX) >= Math.abs(y - antesY)) anda[0]! += Math.sign(x - antesX);
    else anda[1]! += Math.sign(y - antesY);
  }
  const emPe = Math.abs(anda[1]!) > Math.abs(anda[0]!);
  const volta = (emPe ? anda[1]! : anda[0]!) < 0;
  return visiveis.map((i) => {
    const [x1, y1, x2, y2] = quadros.subarray(4 * i, 4 * i + 4) as unknown as [number, number, number, number];
    if (emPe) return volta ? { de: -y2, ate: -y1, alto: -x2, pe: -x1 } : { de: y1, ate: y2, alto: x1, pe: x2 };
    return volta ? { de: -x2, ate: -x1, alto: y1, pe: y2 } : { de: x1, ate: x2, alto: -y2, pe: -y1 };
  });
}

export function lerFolha(letras: Letras): Folha {
  const { sinais, quadros } = letras;
  const visiveis: number[] = [];
  const sinal = (i: number) => String.fromCodePoint(sinais[i]!);
  for (let i = 0; i < sinais.length; i++) if (!VAZIO.test(sinal(i))) visiveis.push(i);
  const lugar = lugares(letras, visiveis);

  // As linhas, e o que separa cada letra da anterior.
  const linhas: { de: number; ate: number; primeira: number }[] = [];
  const antes: string[] = [];
  for (const [k, a] of lugar.entries()) {
    const anterior = lugar[k - 1];
    if (!anterior || !mesmaLinha(anterior, a) || a.de < anterior.de - 3 * altura(a)) {
      antes.push("\n");
      linhas.push({ de: a.de, ate: a.ate, primeira: k });
      continue;
    }
    const vao = (a.de - anterior.ate) / Math.max(altura(a), 0.1);
    const espaco = visiveis[k]! - visiveis[k - 1]! > 1;
    antes.push(vao > 1.5 ? "\t" : espaco ? " " : "");
    linhas.at(-1)!.ate = Math.max(linhas.at(-1)!.ate, a.ate);
  }
  for (const [n, linha] of linhas.entries()) if (n && !continua(n, linhas, lugar, antes)) antes[linha.primeira] = "\f";

  const palavras = palavrasDe(visiveis, antes, sinal, quadros);

  // O texto das buscas.
  let texto = "";
  const onde: number[] = [];
  const poe = (s: string, k: number) => {
    texto += s;
    for (let i = 0; i < s.length; i++) onde.push(visiveis[k]!);
  };
  for (let k = 0; k < visiveis.length; k++) {
    const este = sinal(visiveis[k]!);
    if (ACENTO.test(este)) continue;
    if (antes[k] && texto) poe(antes[k]!, k);
    const proxima = k + 1 < visiveis.length ? sinal(visiveis[k + 1]!) : "";
    if (HIFEN.test(este) && proxima && antes[k + 1] !== " ") {
      // "Pitan-" e "gueiras" são uma palavra só; "guarda-" e "Chuva", ou "247-" e "25", ficam com o hífen.
      const cortada = antes[k + 1] === "\n" || antes[k + 1] === "\f" || este === "\u0002";
      if (cortada && /\p{L}$/u.test(texto) && /\p{L}/u.test(proxima)) {
        if (!/\p{Ll}/u.test(proxima)) poe("-", k);
        antes[k + 1] = "";
        continue;
      }
      if (este === "\u00ad") continue;
    }
    poe(HIFEN.test(este) ? "-" : daBusca(sinais[visiveis[k]!]!), k);
  }

  return { letras, palavras, texto, simples: Array.from({ length: texto.length }, (_, i) => semEnfeite(texto[i]!)).join(""), onde: Uint32Array.from(onde) };
}

/** Se a linha de cima foi até onde dava: a palavra que começa esta não caberia nela. */
function continua(n: number, linhas: { de: number; ate: number; primeira: number }[], lugar: readonly Lugar[], antes: readonly string[]): boolean {
  const [de, para] = [linhas[n - 1]!, linhas[n]!];
  const comeco = lugar[para.primeira]!;
  const alta = altura(comeco);
  if (comeco.alto - lugar[para.primeira - 1]!.pe > 2 * alta || comeco.alto < lugar[para.primeira - 1]!.alto) return false;
  let fim = para.primeira;
  while (fim + 1 < lugar.length && !antes[fim + 1]) fim++;
  const palavra = lugar[fim]!.ate - comeco.de;
  const margem = Math.max(...linhas.slice(Math.max(0, n - 6), n + 6).filter((l) => l.de < de.ate && l.ate > de.de).map((l) => l.ate));
  return de.ate + 0.2 * alta + palavra > margem;
}

const FIM = /[.,;:!?…)\]}"'”’»]/;
const COMECO = /[([{"'“‘«]/;

function palavrasDe(visiveis: readonly number[], antes: readonly string[], sinal: (i: number) => string, quadros: Float32Array): Palavra[] {
  const palavras: Palavra[] = [];
  let linha = 0;
  for (let k = 0; k < visiveis.length; ) {
    if (antes[k] === "\n" || antes[k] === "\f") linha++;
    let fim = k + 1;
    const cola = (n: number) => {
      if (antes[n] || SEM_ESPACO.test(sinal(visiveis[n]!)) || SEM_ESPACO.test(sinal(visiveis[n - 1]!))) return false;
      // "CPF:529.982.247-25" são duas; "10:30" e "https://", uma.
      return !(sinal(visiveis[n - 1]!) === ":" && /[\p{L}\p{N}]/u.test(sinal(visiveis[n]!)) && /\p{L}/u.test(sinal(visiveis[n - 2] ?? 0)));
    };
    while (fim < visiveis.length && cola(fim)) fim++;
    let [a, b] = [k, fim];
    // Os parênteses de "(51)" e de "casa(s)" ficam; os de "(texto)" saem.
    const escrita = () => visiveis.slice(a, b).map(sinal).join("");
    while (b - a > 1 && FIM.test(sinal(visiveis[b - 1]!)) && !/^\(\d+\)$|.\(.*\)$/u.test(escrita())) b--;
    while (b - a > 1 && COMECO.test(sinal(visiveis[a]!)) && !/^\(.*\)/u.test(escrita())) a++;
    // Só pontuação ("—", "...") vale inteira.
    if (!/[\p{L}\p{N}]/u.test(escrita())) [a, b] = [k, fim];
    const quadro = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (const i of visiveis.slice(a, b)) {
      quadro.x1 = Math.min(quadro.x1, quadros[4 * i]!);
      quadro.y1 = Math.min(quadro.y1, quadros[4 * i + 1]!);
      quadro.x2 = Math.max(quadro.x2, quadros[4 * i + 2]!);
      quadro.y2 = Math.max(quadro.y2, quadros[4 * i + 3]!);
    }
    palavras.push({ de: visiveis[a]!, ate: visiveis[b - 1]! + 1, fim: visiveis[fim - 1]! + 1, vao: a > k ? sinal(visiveis[k]!) : antes[k]!, linha, quadro });
    k = fim;
  }
  return palavras;
}

/** As palavras em que cai um pedaço do `texto`. A última não entra. */
export function palavrasEm({ palavras, onde }: Folha, de: number, ate: number): [de: number, ate: number] {
  const [a, b] = [onde[de]!, onde[ate - 1]! + 1];
  const primeira = palavras.findIndex((p) => p.ate > a);
  if (primeira < 0) return [0, 0];
  let fim = primeira;
  while (fim < palavras.length && palavras[fim]!.de < b) fim++;
  return [primeira, fim];
}
