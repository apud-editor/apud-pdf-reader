// A PÁGINA REPETIDA: a mesma folha duas vezes no PDF. Comparada como texto, ela se casa aos pedaços, um com cada cópia, e a lista
// diz que cláusulas mudaram de lugar. Aqui a cópia a mais sai antes da conta, e volta à lista como o que ela é: uma página que entrou.
import type { Folha } from "./documento.ts";
import { identicas } from "./foto.ts";
import type { Lado, Mudanca, Qual, Resultado } from "./tipos.ts";

export interface Copia {
  em: Qual;
  folha: Folha;
  /** A página do outro PDF que é igual a ela. */
  igual: Folha;
}

/** Com menos palavras que isto, duas páginas iguais não são cópias: são duas folhas de rosto, duas fichas vazias. */
const PALAVRAS = 5;

const outro = (q: Qual): Qual => (q === "novo" ? "antigo" : "novo");

export function acharCopias(folhas: Record<Qual, readonly Folha[]>): Copia[] {
  const em: Qual = folhas.novo.length > folhas.antigo.length ? "novo" : "antigo";
  let aMais = folhas[em].length - folhas[outro(em)].length;
  if (!aMais) return [];
  const [chaves, dela] = [folhas[em].map(chaveDe), folhas[outro(em)].map(chaveDe)];
  const saida: Copia[] = [];
  for (const chave of new Set(chaves)) {
    if (!chave || !dela.includes(chave)) continue;
    const quais = chaves.flatMap((c, i) => (c === chave ? [i] : []));
    const foto = folhas[em][quais[0]!]!.foto;
    if (!quais.every((i) => mesmaFoto(foto, folhas[em][i]!.foto))) continue;
    const sobram = Math.min(aMais, quais.length - dela.filter((c) => c === chave).length);
    if (sobram <= 0) continue;
    // A que fica é a que tem as mesmas vizinhas que no outro.
    const la = dela.indexOf(chave);
    const vizinhas = (i: number) => Number(chaves[i - 1] === dela[la - 1]) + Number(chaves[i + 1] === dela[la + 1]);
    aMais -= sobram;
    for (const i of quais.sort((x, y) => vizinhas(x) - vizinhas(y) || y - x).slice(0, sobram)) saida.push({ em, folha: folhas[em][i]!, igual: folhas[outro(em)][la]! });
  }
  return saida.sort((x, y) => x.folha.lida.numero - y.folha.lida.numero);
}

/** O que está escrito na página, e onde. Vazia quando não dá para dizer que outra é a mesma. */
function chaveDe({ lida, fora, duvidas }: Folha): string {
  if (fora || duvidas?.includes("pela-metade")) return "";
  const texto = lida.textos.map((t) => t.texto).join(" ");
  if ((texto.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) < PALAVRAS) return "";
  return lida.textos.map((t) => `${t.texto} ${Math.round(t.xs[0] ?? 0)} ${Math.round(t.base)}`).join("\n");
}

const mesmaFoto = (a: Folha["foto"], b: Folha["foto"]) => !a || !b || ("apertada" in a && "apertada" in b ? identicas(a, b) : false);

/** Põe as cópias na lista. `lado`: a página inteira, com o texto dela e as marcas. */
export function comAsCopias(r: Resultado, copias: readonly Copia[], lado: (folha: Folha) => Lado): Resultado {
  if (!copias.length || r.nadaEmComum) return r;
  const mudancas = [...r.mudancas];
  for (const { em, folha, igual } of copias) {
    const [cheio, vazio]: [Lado, Lado] = [lado(folha), { texto: "", marcas: [], lugar: { pagina: igual.lida.numero } }];
    const nova: Mudanca = em === "novo" ? { tipo: "entrou", antigo: vazio, novo: cheio } : { tipo: "saiu", antigo: cheio, novo: vazio };
    const i = mudancas.findIndex((m) => m[em].lugar.pagina > folha.lida.numero);
    mudancas.splice(i < 0 ? mudancas.length : i, 0, nova);
  }
  return { ...r, mudancas };
}
