// O QUE SE FAZ DEPOIS DE LER AS PÁGINAS: num trabalhador, para a tela não parar.
import { documentoDe, osDois, type Documento, type Folha } from "./documento.ts";
import { acharCopias, acharEmBranco, comAsCopias } from "./copias.ts";
import { abrirFoto, contraste, type FotoGuardada } from "./foto.ts";
import { compararFiguras, type AbrirImagem, type Figura, type FiguraMudada } from "./figuras.ts";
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
  const folhas = { antigo: lidos.antigo.folhas, novo: lidos.novo.folhas };
  const brancas = { antigo: await emBranco(folhas.antigo), novo: await emBranco(folhas.novo) };
  const copias = [...acharCopias(folhas), ...acharEmBranco(folhas, brancas)];
  const aMais = new Set(copias.map((o) => o.folha));
  const semAsCopias = (l: PdfLido) => ({ folhas: l.folhas.filter((f) => !aMais.has(f)), anexos: l.anexos });
  const [antigo, novo] = osDois(semAsCopias(lidos.antigo), semAsCopias(lidos.novo));
  const c = new Comparacao(antigo, novo);
  const comFotos = [antigo, novo].every((d) => d.folhas.every((f) => f.foto || f.fora === "nao-abriu"));
  const vistas = c.casadas && comFotos ? await verAsPaginas(c.casadas, antigo, novo, c.ditas, andou) : null;
  const todas = [antigo, novo].map((d) => d.folhas.flatMap((folha, pagina) => (folha.figuras ?? []).map((o): Figura => ({ ...o, pagina })))) as [Figura[], Figura[]];
  // Uma página que se viu igual não precisa disto; uma de fora não tem figuras a comparar. De uma escaneada, ninguém sabe onde estão as
  // figuras: um selo trocado por outro passaria calado.
  const figuras = (d: Documento, qual: Qual): Figura[] | null => {
    const quais = d.folhas.flatMap((folha, pagina) => (folha.fora || vistas?.iguais[qual].has(pagina) ? [] : [{ folha, pagina }]));
    return quais.some(({ folha, pagina }) => !folha.figuras && (folha.separada.reconhecida || !vistas?.inteiras[qual].has(pagina))) ? null : todas[qual === "antigo" ? 0 : 1].filter((f) => quais.some((o) => o.pagina === f.pagina) && !vistas?.figuras.has(f.caixa));
  };
  const [a, b] = [figuras(antigo, "antigo"), figuras(novo, "novo")];
  const pares = (vistas?.noMesmoLugar ?? []).flatMap(([x, y]) => {
    const [f, g] = [a?.find((o) => o.caixa === x), b?.find((o) => o.caixa === y)];
    return f && g ? [[f, g] as const] : [];
  });
  const andaram: FiguraMudada[] = [];
  const mudaram = a && b && (await compararFiguras(a, b, abrir, { noMesmoLugar: pares, todas, paginas: [antigo.folhas.length, novo.folhas.length], mesmas: (antiga, nova) => andaram.push({ antiga, nova, outroLugar: true }) }));
  const mesma = ({ antiga, nova, duvida }: FiguraMudada) => !!duvida && !!antiga && !!nova && !!vistas?.porPedacos.has(antiga.caixa) && vistas.porPedacos.has(nova.caixa);
  const r = c.resultado(mudaram && [...mudaram.filter((f) => !mesma(f)), ...andaram], vistas);
  // As posições se contam em folhas do PDF inteiro, com as cópias.
  const lugar = (d: Documento, x: number) => (d.folhas[Math.floor(x)]?.lida.numero ?? 1) - 1 + (x % 1);
  return comAsCopias({ ...r, pares: r.pares.map(([x, y]) => [lugar(antigo, x), lugar(novo, y)] as const) }, copias, (folha) => (brancas.antigo.has(folha) || brancas.novo.has(folha) ? { texto: "", marcas: [], lugar: { pagina: folha.lida.numero } } : ladoInteiro(documentoDe([folha]))));
}

/** As que não têm nada: nem letra, nem figura, nem um ponto de tinta. */
async function emBranco(folhas: readonly Folha[]): Promise<Set<Folha>> {
  const saida = new Set<Folha>();
  for (const f of folhas) {
    if (f.fora || f.duvidas?.length || f.lida.textos.length || f.separada.figuras.length || f.anotacoes?.length) continue;
    if (f.foto && contraste(await abrirFoto(f.foto as FotoGuardada), { x1: 0, y1: 0, x2: f.separada.largura, y2: f.separada.altura }) > 8) continue;
    saida.add(f);
  }
  return saida;
}
