// A FIGURA INTEIRA, PARA A PÁGINA ESCURA. Uma figura costuma ser uma foto com setas, linhas e nomes desenhados por cima. Se só
// a foto volta às cores dela, o que passa da beirada fica metade claro, metade escuro. Aqui se acha até onde a figura vai.
//
// O PDF não diz o que é de quem. Vale o que encosta: o traço que atravessa a beirada da foto é da figura, e o que está
// ligado a ele também. Parágrafo e legenda nunca são. A foto que ninguém atravessa fica como estava.
import { doTexto, justo, type Caixa, type Corrida, type Tinta } from "../navegar/recorte.ts";

/** Um branco até este tamanho não separa: há linhas tracejadas, e nomes um pouco longe da seta. Em pontos da página. */
const PERTO = 4;
/** O respiro em volta do que se achou, para o nome não ficar colado na divisa. */
const FOLGA = 5;
/** A beira de uma tabela, ou de um quadro pintado, corre ao lado da foto. O que atravessa ocupa só um pedaço do lado dela. */
const ATRAVESSA = 0.35;
/** Mais que isto da folha não é uma figura no meio do texto. */
const QUASE_TODA = 0.6;

/** A linha que diz de onde a figura veio é da legenda. */
const FONTE = /^\s*(?:fonte|source|cr[ée]dito|foto|nota)s?\s*:/i;

const area = (c: Caixa) => Math.max(0, c.x2 - c.x1) * Math.max(0, c.y2 - c.y1);
const encosta = (a: Caixa, b: Caixa) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const contem = (a: Caixa, b: Caixa) => a.x1 <= b.x1 && a.y1 <= b.y1 && a.x2 >= b.x2 && a.y2 >= b.y2;
const cresce = (c: Caixa, v: number): Caixa => ({ x1: c.x1 - v, y1: c.y1 - v, x2: c.x2 + v, y2: c.y2 + v });
const unir = (a: Caixa, b: Caixa): Caixa => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) });

export interface ParaAcharFiguras {
  largura: number;
  altura: number;
  trechos: readonly (Caixa & { texto: string })[];
  tinta: Tinta;
  fotos: readonly Caixa[];
}

/** Cada foto, ou a figura inteira de que ela faz parte. Tudo com a página de pé, 1 ponto por ponto e o zero no alto. */
export function figurasInteiras({ largura, altura, trechos, tinta, fotos }: ParaAcharFiguras): Caixa[] {
  const { linhas, corpo, legendas } = doTexto(trechos);
  for (const l of estreitas(linhas)) corpo.add(l);
  // A perna do "p" e o acento passam do quadro da linha.
  const daLegenda = [...legendas, ...linhas.filter((l) => FONTE.test(l.texto))];
  const fora = [...corpo, ...daLegenda].map((c) => cresce(c, 1.5));
  const nomes = linhas.filter((l) => !corpo.has(l) && !daLegenda.some((d) => encosta(d, l)));
  const desenhos = desenhosDe(tinta, fotos, fora, nomes);

  const prontas = fotos.map((foto): Caixa => {
    const sementes = atravessam(tinta, foto, fotos, fora);
    for (const n of nomes) if (encosta(n, foto) && !contem(foto, n)) sementes.push(n);
    if (!sementes.length) return foto;
    let figura = foto;
    const suas = new Set<Caixa>();
    for (let mudou = true; mudou; ) {
      mudou = false;
      for (const d of desenhos) {
        if (suas.has(d.caixa) || !((suas.size && d.passaPor(cresce(figura, 1))) || sementes.some((s) => d.passaPor(cresce(s, 1))))) continue;
        suas.add(d.caixa);
        figura = unir(figura, d.caixa);
        mudou = true;
      }
      // O nome solto logo embaixo do desenho, sem seta, também é dele.
      const vizinhos = [...fotos.filter((f) => encosta(f, figura)), ...(suas.size ? nomes.filter((n) => encosta(cresce(n, (n.y2 - n.y1) * 0.7), figura)) : [])];
      for (const v of vizinhos) if (!contem(figura, v)) {
        figura = unir(figura, v);
        mudou = true;
      }
    }
    if (!suas.size || area(figura) > QUASE_TODA * largura * altura) return foto;
    const folgada = cresce(figura, FOLGA);
    return semTexto({ x1: Math.max(0, folgada.x1), y1: Math.max(0, folgada.y1), x2: Math.min(largura, folgada.x2), y2: Math.min(altura, folgada.y2) }, foto, fora);
  });
  // A foto que ficou dentro da figura de outra não se repete.
  return prontas.filter((c, i) => !prontas.some((o, k) => k !== i && contem(o, c) && (k < i || !contem(c, o))));
}

/**
 * O parágrafo que corre ao lado de uma figura é estreito, e `doTexto` não o reconhece pela largura. São três linhas
 * compridas, ou mais, uma embaixo da outra, com a mesma letra e o mesmo começo; e a última, que pode ser curta.
 */
function estreitas(linhas: readonly Corrida[]): Corrida[] {
  const alta = (l: Corrida) => l.y2 - l.y1;
  const deBaixo = (l: Corrida) => linhas.find((o) => o.y1 > l.y1 + alta(l) * 0.5 && o.y1 - l.y2 < alta(l) && Math.abs(o.x1 - l.x1) < 2 && Math.abs(alta(o) - alta(l)) < 0.1 * alta(l));
  const achadas = new Set<Corrida>();
  for (const primeira of linhas) {
    const pilha: Corrida[] = [];
    for (let l: Corrida | undefined = primeira; l && !achadas.has(l); l = deBaixo(l)) {
      pilha.push(l);
      if (l.texto.length < 25) break;
    }
    if (pilha.filter((l) => l.texto.length >= 25).length >= 3) for (const l of pilha) achadas.add(l);
  }
  return [...achadas];
}

/** Recua a figura até não pegar parágrafo nem legenda, cortando sempre onde se perde menos dela. A foto não se corta. */
function semTexto(figura: Caixa, foto: Caixa, fora: readonly Caixa[]): Caixa {
  let c = figura;
  for (const t of fora) {
    if (!encosta(t, c)) continue;
    const cortes = [{ ...c, y1: t.y2 }, { ...c, y2: t.y1 }, { ...c, x1: t.x2 }, { ...c, x2: t.x1 }].filter((o) => contem(o, foto));
    if (cortes.length) c = cortes.reduce((a, b) => (area(b) > area(a) ? b : a));
  }
  return c;
}

/** Os pedaços de tinta que saem da foto para fora, achados num fio em volta dela. */
function atravessam(t: Tinta, foto: Caixa, fotos: readonly Caixa[], fora: readonly Caixa[]): Caixa[] {
  const achados: Caixa[] = [];
  const outras = fotos.filter((f) => f !== foto);
  const passo = 1 / t.escala;
  const livre = (c: Caixa) => ![...outras, ...fora].some((o) => encosta(o, c));
  const lado = (deitado: boolean, naBeirada: number, sentido: 1 | -1) => {
    const [de, ate] = deitado ? [foto.x1, foto.x2] : [foto.y1, foto.y2];
    // Os cantos não contam: a linha de uma tabela passa rente a eles.
    let desde: number | null = null;
    for (let v = de + 3; v <= ate - 3 + passo; v += passo) {
      const fio = (longe: number): Caixa => {
        const [a, b] = [naBeirada + sentido * longe, naBeirada + sentido * (longe + 1.5)].sort((x, y) => x - y) as [number, number];
        return deitado ? { x1: v, x2: v + passo * 0.5, y1: a, y2: b } : { x1: a, x2: b, y1: v, y2: v + passo * 0.5 };
      };
      const ha = v <= ate - 3 && [1, 2.5].every((longe) => livre(fio(longe)) && justo(t, fio(longe)));
      if (ha) desde ??= v;
      else if (desde !== null) {
        if (v - desde <= ATRAVESSA * (ate - de)) {
          const [a, b] = [naBeirada, naBeirada + sentido * 4].sort((x, y) => x - y) as [number, number];
          achados.push(deitado ? { x1: desde, x2: v, y1: a, y2: b } : { x1: a, x2: b, y1: desde, y2: v });
        }
        desde = null;
      }
    }
  };
  lado(true, foto.y1, -1);
  lado(true, foto.y2, 1);
  lado(false, foto.x1, -1);
  lado(false, foto.x2, 1);
  return achados;
}

interface Desenho {
  caixa: Caixa;
  /** Há tinta dele dentro deste retângulo? */
  passaPor: (c: Caixa) => boolean;
}

/** Tudo o que há desenhado fora das fotos e do texto corrido, junto pelo que está perto. Um nome é uma coisa só. */
function desenhosDe(t: Tinta, fotos: readonly Caixa[], fora: readonly Caixa[], nomes: readonly Caixa[]): Desenho[] {
  // De dois em dois pontos: uma casa cheia se liga às que estão a duas casas dela.
  const LADO = PERTO / 2;
  const [colunas, filas] = [Math.ceil(t.largura / t.escala / LADO), Math.ceil(t.altura / t.escala / LADO)];
  const casas = new Int32Array(colunas * filas);
  for (let y = 0, i = 0; y < t.altura; y++) {
    const fila = Math.min(filas - 1, Math.floor(y / t.escala / LADO)) * colunas;
    for (let x = 0; x < t.largura; x++, i++) if (t.pontos[i]) casas[fila + Math.min(colunas - 1, Math.floor(x / t.escala / LADO))] = -1;
  }
  const encher = (c: Caixa, valor: number, inteiras: boolean) => {
    const [baixo, alto] = inteiras ? [Math.ceil, Math.floor] : [Math.floor, Math.ceil];
    for (let y = Math.max(0, baixo(c.y1 / LADO)); y < Math.min(filas, alto(c.y2 / LADO)); y++) casas.fill(valor, y * colunas + Math.max(0, baixo(c.x1 / LADO)), y * colunas + Math.max(0, Math.min(colunas, alto(c.x2 / LADO))));
  };
  for (const n of nomes) encher(n, -1, false);
  for (const c of fora) encher(c, 0, false);
  for (const f of fotos) encher(f, 0, false);

  const desenhos: Desenho[] = [];
  for (let i = 0; i < casas.length; i++) {
    if (casas[i] !== -1) continue;
    const suas = [i];
    casas[i] = 1;
    let [x1, y1, x2, y2] = [colunas, filas, 0, 0];
    for (let k = 0; k < suas.length; k++) {
      const [x, y] = [suas[k]! % colunas, Math.floor(suas[k]! / colunas)];
      [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x + 1), Math.max(y2, y + 1)];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= colunas || ny >= filas || casas[ny * colunas + nx] !== -1) continue;
        casas[ny * colunas + nx] = 1;
        suas.push(ny * colunas + nx);
      }
    }
    const caixa = { x1: x1 * LADO, y1: y1 * LADO, x2: x2 * LADO, y2: y2 * LADO };
    const passaPor = (c: Caixa) => encosta(caixa, c) && suas.some((s) => {
      const [x, y] = [(s % colunas) * LADO, Math.floor(s / colunas) * LADO];
      return x < c.x2 && x + LADO > c.x1 && y < c.y2 && y + LADO > c.y1;
    });
    desenhos.push({ caixa, passaPor });
  }
  return desenhos;
}
