// O QUE SE FAZ DEPOIS DE LER AS PÁGINAS: num trabalhador, para a tela não parar.
import { documentoDe, type Documento, type Folha } from "./documento.ts";
import { acharCopias, comAsCopias } from "./copias.ts";
import { compararFiguras, type AbrirImagem, type Figura } from "./figuras.ts";
import { Comparacao, ladoInteiro } from "./mudancas.ts";
import { verAsPaginas } from "./pela-imagem.ts";
import type { Qual, Resultado } from "./tipos.ts";

export type ParaComparar = { qual: Qual; folha: Folha } | { qual: Qual; anexos: readonly string[] } | "acabou";
/** "andou": mais uma página do novo se conferiu com a do antigo. */
export type Comparado = "andou" | { pronto: Resultado } | { erro: string };

export interface PdfLido {
  folhas: Folha[];
  /** Os arquivos que vão dentro dele: um resumo de cada um. */
  anexos: readonly string[];
}

export async function compararLidos(lidos: Record<Qual, PdfLido>, abrir: AbrirImagem, andou?: () => void): Promise<Resultado> {
  const copias = acharCopias({ antigo: lidos.antigo.folhas, novo: lidos.novo.folhas });
  const aMais = new Set(copias.map((o) => o.folha));
  const [antigo, novo] = [lidos.antigo, lidos.novo].map((l) => documentoDe(l.folhas.filter((f) => !aMais.has(f)), l.anexos)) as [Documento, Documento];
  const c = new Comparacao(antigo, novo);
  const comFotos = [antigo, novo].every((d) => d.folhas.every((f) => f.foto || f.fora === "nao-abriu"));
  const vistas = c.casadas && comFotos ? await verAsPaginas(c.casadas, antigo, novo, c.ditas, andou) : null;
  // Uma página que se viu igual não precisa disto; uma de fora não tem figuras a comparar.
  const figuras = (d: Documento, qual: Qual): Figura[] | null => {
    const quais = d.folhas.flatMap((folha, pagina) => (folha.fora || vistas?.iguais[qual].has(pagina) ? [] : [{ folha, pagina }]));
    return quais.some(({ folha, pagina }) => !folha.figuras && !vistas?.inteiras[qual].has(pagina)) ? null : quais.flatMap(({ folha, pagina }) => (folha.figuras ?? []).filter((o) => !vistas?.figuras.has(o.caixa)).map((o) => ({ ...o, pagina })));
  };
  const [a, b] = [figuras(antigo, "antigo"), figuras(novo, "novo")];
  const r = c.resultado(a && b && (await compararFiguras(a, b, abrir)), vistas);
  // As posições se contam em folhas do PDF inteiro, com as cópias.
  const lugar = (d: Documento, x: number) => (d.folhas[Math.floor(x)]?.lida.numero ?? 1) - 1 + (x % 1);
  return comAsCopias({ ...r, pares: r.pares.map(([x, y]) => [lugar(antigo, x), lugar(novo, y)] as const) }, copias, (folha) => ladoInteiro(documentoDe([folha])));
}
