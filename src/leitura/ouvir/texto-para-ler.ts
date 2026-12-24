// O QUE SE LÊ EM VOZ ALTA de cada página: o texto em frases, sem o cabeçalho que se repete e sem o número da página.
import type { PdfAberto } from "../../contratos/pdf.ts";
import { pontoNaTela, tamanhoNaTela } from "../medidas.ts";
import { juntar } from "../texto/copiar.ts";
import { arrumar, type Linha, type TextoDaPagina } from "../texto/linhas.ts";

/** A beirada de cima e a de baixo, em pedaço da altura da folha: é onde moram o cabeçalho e o número. */
const BEIRADA = 0.08;
/** Quantas páginas para cada lado se olham para saber se uma linha se repete (2: cabeçalhos que alternam). */
const VIZINHAS = 2;
/** O maior pedaço que se entrega à voz de uma vez. */
export const MAIOR_PEDACO = 220;

const SO_NUMERO = /^[\W_]*((p[aá]gina|p[aá]g\.?|p\.|page)\s*)?(\d{1,4}|[ivxl]{1,6})(\s*(de|of|\/|\|)\s*\d{1,4})?[\W_]*$/i;
/** Iguais a menos do número: "Relatório — 3" e "Relatório — 4". */
const chave = (texto: string) => texto.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

interface Pagina {
  texto: TextoDaPagina;
  /** As linhas que estão na beirada de cima ou na de baixo. */
  naBeirada: ReadonlySet<Linha>;
}

export function leitorDePaginas(pdf: PdfAberto) {
  const lidas = new Map<number, Promise<Pagina | null>>();
  const le = (numero: number) => {
    let pedido = lidas.get(numero);
    if (!pedido) lidas.set(numero, (pedido = lerPagina(pdf, numero).catch(() => null)));
    return pedido;
  };

  /** Os pedaços de texto de uma página, na ordem. */
  return async function pedacos(numero: number): Promise<string[]> {
    for (const velha of lidas.keys()) if (velha < numero - VIZINHAS) lidas.delete(velha);
    const pagina = await le(numero);
    if (!pagina) return [];
    const numeros = [];
    for (let n = numero - VIZINHAS; n <= numero + VIZINHAS; n++) if (n !== numero && n >= 1 && n <= pdf.paginas) numeros.push(n);
    const vizinhas = pagina.naBeirada.size ? await Promise.all(numeros.map(le)) : [];
    const repetidas = new Set(vizinhas.flatMap((v) => (v ? [...v.naBeirada].map((l) => chave(l.texto)) : [])));

    const linhas = pagina.texto.linhas.filter((l) => !pagina.naBeirada.has(l) || !(SO_NUMERO.test(l.texto.trim()) || repetidas.has(chave(l.texto))));
    const corrido = juntar(
      linhas.map((linha) => ({ linha, texto: linha.texto })),
      pagina.texto.blocos,
    );
    return emPedacos(corrido);
  };
}

async function lerPagina(pdf: PdfAberto, numero: number): Promise<Pagina> {
  const [pagina, trechos] = await Promise.all([pdf.pagina(numero), pdf.texto(numero)]);
  const texto = arrumar(trechos);
  const { altura } = tamanhoNaTela(pagina, 1);
  const naBeirada = new Set(
    texto.linhas.filter((l) => {
      // O meio da linha, como a pessoa o vê: vale para a folha girada também.
      const [meio, alto] = [(l.de + l.ate) / 2, (l.baixo + l.alto) / 2];
      const [cos, sen] = [Math.cos(l.angulo), Math.sin(l.angulo)];
      const y = pontoNaTela(pagina, 1, { x: meio * cos - alto * sen, y: meio * sen + alto * cos }).y / altura;
      return y < BEIRADA || y > 1 - BEIRADA;
    }),
  );
  return { texto, naBeirada };
}

/** Um pedaço por parágrafo; parágrafo comprido vai de frase em frase, e frase comprida, de palavra em palavra. */
export function emPedacos(corrido: string): string[] {
  const frases = new Intl.Segmenter("pt-BR", { granularity: "sentence" });
  return corrido.split("\n").flatMap((paragrafo) => {
    const saida: string[] = [];
    let atual = "";
    const fecha = () => {
      if (atual.trim()) saida.push(atual.trim());
      atual = "";
    };
    for (const { segment } of frases.segment(paragrafo)) {
      if (atual.length + segment.length > MAIOR_PEDACO) fecha();
      if (segment.length <= MAIOR_PEDACO) {
        atual += segment;
        continue;
      }
      for (const palavra of segment.split(/(?<=\s)/)) {
        if (atual.length + palavra.length > MAIOR_PEDACO) fecha();
        atual += palavra;
      }
    }
    fecha();
    return saida;
  });
}
