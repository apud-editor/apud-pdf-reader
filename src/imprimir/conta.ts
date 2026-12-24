// A CONTA DAS FOLHAS: que página vai em que folha, de que lado, onde e de que tamanho. É uma só, e serve à prévia e à
// impressão: o que a tela mostra é o que sai. Quem imprime (src-tauri/caixas/oficina/src/imprimir.rs) só cumpre.
//
// AS MEDIDAS: pontos (1/72 de polegada), a partir do canto de cima, à esquerda.

export interface Area {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface Papel {
  /** O papel em pé, como está na bandeja. */
  largura: number;
  altura: number;
  /** Onde a impressora consegue pôr tinta. */
  util: Area;
}

export interface Tamanho {
  largura: number;
  altura: number;
}

export interface NaFolha extends Area {
  /** A partir de 1. */
  numero: number;
}

/** Um lado de uma folha, como a pessoa o lê: com `deitada`, a folha está de lado. */
export interface Lado {
  /** A partir de 1. */
  folha: number;
  verso: boolean;
  deitada: boolean;
  paginas: NaFolha[];
}

export type PorFolha = 1 | 2 | 4;

export interface Pedido {
  /** O tamanho de cada página do PDF, já girada como a pessoa a vê. */
  tamanhos: readonly Tamanho[];
  /** As páginas que vão, na ordem. */
  quais: readonly number[];
  papel: Papel;
  porFolha: PorFolha;
  frenteEVerso: boolean;
}

/** O vão entre duas páginas na mesma folha. */
const VAO = 12;

/** A folha como a pessoa a segura para ler este lado. */
export const folhaLida = (papel: Papel, deitada: boolean): Tamanho =>
  deitada ? { largura: papel.altura, altura: papel.largura } : { largura: papel.largura, altura: papel.altura };

/**
 * Quantos quartos de volta, no sentido do relógio, o lado deitado dá para caber no papel em pé. No verso, para o outro
 * lado: assim a folha deitada se vira como a em pé, pela mesma beirada comprida, e o verso não sai de cabeça para baixo.
 */
const giroDo = (lado: Pick<Lado, "deitada" | "verso">) => (!lado.deitada ? 0 : lado.verso ? 1 : 3);

/** Onde a impressora consegue pôr tinta, na folha como a pessoa a lê. */
export function utilNoLado(papel: Papel, lado: Pick<Lado, "deitada" | "verso">): Area {
  const u = papel.util;
  const giro = giroDo(lado);
  if (giro === 3) return { x: papel.altura - u.y - u.altura, y: u.x, largura: u.altura, altura: u.largura };
  if (giro === 1) return { x: u.y, y: papel.largura - u.x - u.largura, largura: u.altura, altura: u.largura };
  return u;
}

/** Os jeitos de repartir a folha. Em empate, vale o primeiro. */
const JEITOS: Record<PorFolha, readonly { deitada: boolean; colunas: number; linhas: number }[]> = {
  1: [
    { deitada: false, colunas: 1, linhas: 1 },
    { deitada: true, colunas: 1, linhas: 1 },
  ],
  2: [
    { deitada: true, colunas: 2, linhas: 1 },
    { deitada: false, colunas: 1, linhas: 2 },
  ],
  4: [
    { deitada: false, colunas: 2, linhas: 2 },
    { deitada: true, colunas: 2, linhas: 2 },
  ],
};

/** Página que não abre não tem tamanho: guarda o lugar de uma do tamanho do papel. */
const tamanhoDe = (p: Pedido, numero: number): Tamanho => {
  const t = p.tamanhos[numero - 1];
  return t && t.largura > 0 && t.altura > 0 ? t : p.papel;
};

/** Nunca aumenta: a página sai do tamanho dela ou, se não cabe, menor. */
const quantoCabe = (t: Tamanho, em: Tamanho) => Math.min(1, em.largura / t.largura, em.altura / t.altura);

const entre = (v: number, de: number, ate: number) => Math.max(de, Math.min(v, ate));

function porNoLado(p: Pedido, quais: readonly number[], folha: number, verso: boolean): Lado {
  const { papel, porFolha } = p;
  let melhor: { lado: Lado; vale: number } | null = null;
  for (const { deitada, colunas, linhas } of JEITOS[porFolha]) {
    const lido = folhaLida(papel, deitada);
    const util = utilNoLado(papel, { deitada, verso });
    const vaga = { largura: (util.largura - VAO * (colunas - 1)) / colunas, altura: (util.altura - VAO * (linhas - 1)) / linhas };
    let vale = 0;
    const paginas = quais.map((numero, i): NaFolha => {
      const t = tamanhoDe(p, numero);
      const escala = quantoCabe(t, vaga);
      vale += escala;
      const [largura, altura] = [t.largura * escala, t.altura * escala];
      if (porFolha === 1) {
        // Sozinha, no meio do papel, e não no meio do que a impressora alcança: as margens dela podem ser desiguais.
        const x = entre((lido.largura - largura) / 2, util.x, util.x + util.largura - largura);
        const y = entre((lido.altura - altura) / 2, util.y, util.y + util.altura - altura);
        return { numero, x, y, largura, altura };
      }
      const x = util.x + (i % colunas) * (vaga.largura + VAO) + (vaga.largura - largura) / 2;
      const y = util.y + Math.floor(i / colunas) * (vaga.altura + VAO) + (vaga.altura - altura) / 2;
      return { numero, x, y, largura, altura };
    });
    if (!melhor || vale > melhor.vale + 1e-6) melhor = { lado: { folha, verso, deitada, paginas }, vale };
  }
  return melhor!.lado;
}

/** Os lados de uma cópia, na ordem em que se leem. */
export function repartir(p: Pedido): Lado[] {
  const lados: Lado[] = [];
  for (let i = 0; i < p.quais.length; i += p.porFolha) {
    const n = lados.length;
    const [folha, verso] = p.frenteEVerso ? [(n >> 1) + 1, n % 2 === 1] : [n + 1, false];
    lados.push(porNoLado(p, p.quais.slice(i, i + p.porFolha), folha, verso));
  }
  return lados;
}

export const quantasFolhas = (lados: readonly Lado[]) => lados.at(-1)?.folha ?? 0;

/** Uma página no papel em pé, como a impressora a recebe. O `giro` é em quartos de volta, no sentido do relógio. */
export interface NoPapel extends NaFolha {
  giro: 0 | 1 | 3;
}

function noPapelEmPe(papel: Papel, lado: Lado): NoPapel[] {
  const giro = giroDo(lado);
  return lado.paginas.map((p) => {
    if (giro === 0) return { ...p, giro };
    const virada = { numero: p.numero, largura: p.altura, altura: p.largura, giro } as const;
    return giro === 3 ? { ...virada, x: p.y, y: papel.altura - p.x - p.largura } : { ...virada, x: papel.largura - p.y - p.altura, y: p.x };
  });
}

/** Tudo o que sai, com as cópias prontas, uma inteira depois da outra. Cada cópia começa numa folha nova. */
export function paraAImpressora(papel: Papel, lados: readonly Lado[], copias: number, frenteEVerso: boolean): NoPapel[][] {
  const uma = lados.map((l) => noPapelEmPe(papel, l));
  const faltaOVerso = frenteEVerso && lados.length % 2 === 1;
  return Array.from({ length: copias }, (_, i) => (faltaOVerso && i < copias - 1 ? [...uma, []] : uma)).flat();
}

export type Escolhidas = { paginas: number[] } | { erro: string };

const COMO = "Escreva assim: 2-4, 9";

/** O que a pessoa escreveu em "Quais páginas": "2-4, 9". Ao contrário também vale, e "5-" vai até o fim. */
export function lerPaginas(texto: string, total: number): Escolhidas {
  const partes = texto.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
  if (!partes.length) return { erro: COMO };
  const quais = new Set<number>();
  for (const parte of partes) {
    const m = /^(\d+)(?:\s*(?:[-–—]|a)\s*(\d+)?)?$/i.exec(parte);
    if (!m) return { erro: COMO };
    const um = Number(m[1]);
    const outro = m[2] !== undefined ? Number(m[2]) : /\d$/.test(parte) ? um : Math.max(um, total);
    const [de, ate] = [Math.min(um, outro), Math.max(um, outro)];
    if (ate < 1 || de > total) return { erro: total === 1 ? "Este PDF só tem 1 página." : `Este PDF tem ${total} páginas.` };
    for (let n = Math.max(1, de); n <= Math.min(ate, total); n++) quais.add(n);
  }
  return { paginas: [...quais].sort((a, b) => a - b) };
}
