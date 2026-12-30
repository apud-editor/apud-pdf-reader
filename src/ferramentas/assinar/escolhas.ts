// O QUE FOI POSTO NAS PÁGINAS, com o que se fez antes, para desfazer e refazer. Só contas: não conhece a tela.
import type { Folha } from "../../anotacoes/area/quadro-novo.ts";
import type { Caixa } from "../../leitura/medidas.ts";
import { ancorar, CANTO, naFolha, type Ancora } from "./conta.ts";
import type { Imagem, Qual } from "./imagem.ts";

/** Uma que a pessoa pôs numa página, com o lugar na folha como ela a vê (ver conta.ts). */
export interface Posta {
  id: number;
  qual: Qual;
  imagem: Imagem;
  /** A partir de 1. */
  pagina: number;
  caixa: Caixa;
}

/** A rubrica que vai sozinha em todas as páginas em que a pessoa não pôs nada. */
export interface NasOutras {
  imagem: Imagem;
  lugar: Ancora;
  /** De onde a pessoa a tirou. */
  menos: readonly number[];
}

export interface NasPaginas {
  postas: readonly Posta[];
  nasOutras: NasOutras | null;
}

export interface Escolhas {
  /** "Pelo gov.br", quem assina é a pessoa, no site do governo: o que está abaixo é só de "Na página", e espera por ela. */
  como: "na-pagina" | "gov-br";
  /** O tamanho do arquivo no disco, que é o que vai para o site. Nulo enquanto não se sabe. */
  bytes: number | null;
  /** A página no meio da tela. Nula enquanto a pessoa não escolheu: começa na que ela lia, ou na última. */
  aberta: number | null;
  nasPaginas: NasPaginas;
  antes: readonly NasPaginas[];
  depois: readonly NasPaginas[];
  /** O que se mexeu por último: levar com as setas, passo a passo, se desfaz de uma vez. */
  mexendo: string | null;
  /** A que tem a moldura. */
  escolhida: number | null;
  /** O lugar escolhido no painel. */
  lugar: Qual;
  /** Vai para a página aberta assim que se souber o tamanho dela. */
  pedida: { qual: Qual; imagem: Imagem } | null;
}

export const COMECO: Escolhas = { como: "na-pagina", bytes: null, aberta: null, nasPaginas: { postas: [], nasOutras: null }, antes: [], depois: [], mexendo: null, escolhida: null, lugar: "assinatura", pedida: null };

/** A rubrica das outras páginas se escolhe e se leva como as outras, e é uma só. */
export const DAS_OUTRAS = 0;

export function comOutras({ nasPaginas, antes, mexendo: ultima }: Escolhas, novas: NasPaginas, mexendo: string | null = null): Partial<Escolhas> {
  if (novas === nasPaginas) return {};
  return { nasPaginas: novas, antes: mexendo && mexendo === ultima ? antes : [...antes, nasPaginas], depois: [], mexendo };
}

export function desfazer({ nasPaginas, antes, depois }: Escolhas): Partial<Escolhas> {
  return antes.length ? { nasPaginas: antes.at(-1)!, antes: antes.slice(0, -1), depois: [nasPaginas, ...depois], mexendo: null } : {};
}

export function refazer({ nasPaginas, antes, depois }: Escolhas): Partial<Escolhas> {
  return depois.length ? { nasPaginas: depois[0]!, antes: [...antes, nasPaginas], depois: depois.slice(1), mexendo: null } : {};
}

const temRubricaSozinha = ({ postas, nasOutras }: NasPaginas, pagina: number) => !!nasOutras && !nasOutras.menos.includes(pagina) && !postas.some((p) => p.pagina === pagina);

/** Tudo o que há numa página, a rubrica das outras também. */
export function daPagina(nasPaginas: NasPaginas, pagina: number, folha: Folha): readonly Posta[] {
  if (!temRubricaSozinha(nasPaginas, pagina)) return nasPaginas.postas.filter((p) => p.pagina === pagina);
  const { imagem, lugar } = nasPaginas.nasOutras!;
  return [{ id: DAS_OUTRAS, qual: "rubrica", imagem, pagina, caixa: naFolha(lugar, imagem, folha) }];
}

export const temAlguma = (nasPaginas: NasPaginas, paginas: readonly number[]) => paginas.some((n) => temRubricaSozinha(nasPaginas, n) || nasPaginas.postas.some((p) => p.pagina === n));

/** Entre uma e outra, quando a nova cairia em cima. */
const ENTRE = 12;

const seTocam = (a: Caixa, b: Caixa) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/** Em cima de outra não daria para ler nenhuma das duas: a nova vai para logo embaixo. Sem espaço, fica um pouco para o lado. */
function semCobrir(caixa: Caixa, outras: readonly Caixa[], folha: Folha): Caixa {
  const cabe = (c: Caixa) => c.left + c.width <= folha.largura && c.top + c.height <= folha.altura;
  for (let c = caixa; cabe(c); ) {
    const embaixo = outras.filter((o) => seTocam(o, c)).map((o) => o.top + o.height);
    if (!embaixo.length) return c;
    c = { ...c, top: Math.max(...embaixo) + ENTRE };
  }
  let c = caixa;
  while (outras.some((o) => Math.abs(o.left - c.left) < 2 && Math.abs(o.top - c.top) < 2)) {
    const doLado = { ...c, left: c.left + ENTRE, top: c.top + ENTRE };
    if (!cabe(doLado)) break;
    c = doLado;
  }
  return c;
}

export function por(nasPaginas: NasPaginas, nova: Omit<Posta, "id">, folha: Folha): { nasPaginas: NasPaginas; id: number } {
  const id = Math.max(DAS_OUTRAS, ...nasPaginas.postas.map((p) => p.id)) + 1;
  const outras = nasPaginas.postas.filter((p) => p.pagina === nova.pagina).map((p) => p.caixa);
  return { nasPaginas: { ...nasPaginas, postas: [...nasPaginas.postas, { ...nova, caixa: semCobrir(nova.caixa, outras, folha), id }] }, id };
}

/** A rubrica das outras páginas muda de lugar em todas. */
export const levar = ({ postas, nasOutras }: NasPaginas, id: number, caixa: Caixa, folha: Folha): NasPaginas =>
  id === DAS_OUTRAS
    ? { postas, nasOutras: nasOutras && { ...nasOutras, lugar: ancorar(caixa, folha) } }
    : { postas: postas.map((p) => (p.id === id ? { ...p, caixa } : p)), nasOutras };

/** A rubrica das outras páginas sai só desta. */
export const tirar = ({ postas, nasOutras }: NasPaginas, id: number, pagina: number): NasPaginas =>
  id === DAS_OUTRAS
    ? { postas, nasOutras: nasOutras && { ...nasOutras, menos: [...nasOutras.menos, pagina] } }
    : { postas: postas.filter((p) => p.id !== id), nasOutras };

export const marcarAsOutras = ({ postas }: NasPaginas, rubrica: Imagem | null): NasPaginas => ({ postas, nasOutras: rubrica && { imagem: rubrica, lugar: CANTO, menos: [] } });

/** A rubrica nova toma o lugar da antiga nas páginas em que ela vai sozinha. O que a pessoa pôs à mão fica. */
export const trocarNasOutras = (nasPaginas: NasPaginas, imagem: Imagem): NasPaginas => (nasPaginas.nasOutras ? { ...nasPaginas, nasOutras: { ...nasPaginas.nasOutras, imagem } } : nasPaginas);
