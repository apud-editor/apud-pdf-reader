// O que o painel precisa saber de cada página (o giro e o texto, para a ordem) e do sumário (o título do capítulo).
// Uma página só é lida quando a lista chega perto dela: num PDF de 700 páginas, o painel abre sem esperar nenhuma.
import { useEffect, useSyncExternalStore } from "react";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { ItemDoSumario, PdfAberto } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { regua } from "../../leitura/texto/regua.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { queAparecem } from "./filtro.ts";
import { emOrdem, trechoNosQuadros, type DaPagina } from "./ordem.ts";

export interface Capitulo {
  titulo: string;
  pagina: number;
}

/** Os títulos de cima do sumário. Se o PDF inteiro está dentro de um só (o nome do livro), valem os de dentro dele. */
export function capitulosDe(sumario: readonly ItemDoSumario[]): Capitulo[] {
  let nivel = sumario;
  while (nivel.length === 1 && nivel[0]!.filhos.length > 1) nivel = nivel[0]!.filhos;
  return nivel
    .flatMap((i) => (i.lugar && i.titulo.trim() ? [{ titulo: i.titulo.trim(), pagina: i.lugar.pagina }] : []))
    .sort((a, b) => a.pagina - b.pagina);
}

/** O capítulo que começa nesta página ou, se nenhum começa, o que vinha de antes. */
export const capituloDa = (capitulos: readonly Capitulo[], pagina: number): string | null =>
  (capitulos.find((c) => c.pagina === pagina) ?? capitulos.findLast((c) => c.pagina < pagina))?.titulo ?? null;

class PaginasDoPainel {
  readonly #prontas = new Map<number, DaPagina>();
  readonly #pedidas = new Map<number, Promise<DaPagina | null>>();
  #capitulos: readonly Capitulo[] = [];
  #sumario: Promise<readonly Capitulo[]> | null = null;
  readonly #ouvintes = new Set<() => void>();

  constructor(private readonly pdf: PdfAberto) {
    selecaoDe(pdf).aoMudarTexto((numero) => {
      if (this.#pedidas.delete(numero)) void this.ler(numero);
    });
  }

  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };
  pronta = (numero: number | null) => (numero === null ? null : (this.#prontas.get(numero) ?? null));
  capitulos = () => this.#capitulos;

  ler(numero: number): Promise<DaPagina | null> {
    let pedido = this.#pedidas.get(numero);
    if (!pedido) {
      pedido = Promise.all([this.pdf.pagina(numero), selecaoDe(this.pdf).texto(numero)]).then(
        ([pagina, texto]) => {
          const da = { pagina, texto };
          if (this.#pedidas.get(numero) !== pedido) return da;
          this.#prontas.set(numero, da);
          this.#avisa();
          return da;
        },
        // Uma página que não abriu: as anotações dela continuam na lista, pela altura.
        () => null,
      );
      this.#pedidas.set(numero, pedido);
    }
    return pedido;
  }

  lerSumario(): Promise<readonly Capitulo[]> {
    return (this.#sumario ??= this.pdf.sumario().then(
      (s) => {
        this.#capitulos = capitulosDe(s);
        this.#avisa();
        return this.#capitulos;
      },
      () => [],
    ));
  }

  #avisa() {
    for (const f of [...this.#ouvintes]) f();
  }
}

const todas = new WeakMap<PdfAberto, PaginasDoPainel>();
export function paginasDe(pdf: PdfAberto): PaginasDoPainel {
  let p = todas.get(pdf);
  if (!p) todas.set(pdf, (p = new PaginasDoPainel(pdf)));
  return p;
}

export function usarPagina(pdf: PdfAberto, numero: number | null, precisa: boolean): DaPagina | null {
  const paginas = paginasDe(pdf);
  useEffect(() => {
    if (precisa && numero !== null) void paginas.ler(numero);
  }, [paginas, numero, precisa]);
  return useSyncExternalStore(paginas.ouvir, () => paginas.pronta(numero));
}

export function usarCapitulos(pdf: PdfAberto): readonly Capitulo[] {
  const paginas = paginasDe(pdf);
  useEffect(() => void paginas.lerSumario(), [paginas]);
  return useSyncExternalStore(paginas.ouvir, paginas.capitulos);
}

export interface Grupo {
  /** Nula para "Sobre o PDF", que vem primeiro. */
  pagina: number | null;
  anotacoes: Anotacao[];
}

/** Uma parte por página, na ordem do PDF. Dentro delas, ainda na ordem da loja. */
export function porPagina(anotacoes: readonly Anotacao[]): Grupo[] {
  const grupos = new Map<number | null, Anotacao[]>();
  for (const a of anotacoes) {
    const grupo = grupos.get(a.pagina);
    if (grupo) grupo.push(a);
    else grupos.set(a.pagina, [a]);
  }
  return [...grupos].map(([pagina, lista]) => ({ pagina, anotacoes: lista })).sort((a, b) => (a.pagina ?? 0) - (b.pagina ?? 0));
}

/** O trecho de um grifo ou sublinhado, também dos que outro programa fez sem escrevê-lo. Vazio quando não se sabe. */
export function trechoDe(a: Anotacao, da: DaPagina | null): string {
  if (a.tipo !== "grifo" && a.tipo !== "sublinhado") return "";
  return a.trecho.trim() || (da ? trechoNosQuadros(da.texto, a.quadros, regua) : "");
}

/** Para exportar (3e): o que está aparecendo no painel, na mesma ordem e com os mesmos títulos. */
export async function queAparecemEmOrdem(
  leitura: Pick<Leitura, "pdf" | "anotacoes">,
): Promise<{ pagina: number | null; capitulo: string | null; anotacoes: { anotacao: Anotacao; trecho: string }[] }[]> {
  const paginas = paginasDe(leitura.pdf);
  const capitulos = await paginas.lerSumario();
  return Promise.all(
    porPagina(queAparecem(leitura)).map(async ({ pagina, anotacoes }) => {
      const da = pagina === null ? null : await paginas.ler(pagina);
      return {
        pagina,
        capitulo: pagina === null ? null : capituloDa(capitulos, pagina),
        anotacoes: emOrdem(anotacoes, da, regua).map((anotacao) => ({ anotacao, trecho: trechoDe(anotacao, da) })),
      };
    }),
  );
}
