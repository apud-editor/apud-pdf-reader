// A PÁGINA REPETIDA: a mesma folha duas vezes no PDF. Comparada como texto, ela se casa aos pedaços, um com cada cópia, e a lista
// diz que cláusulas mudaram de lugar. Aqui a cópia a mais sai antes da conta, e volta à lista como o que ela é: uma página que entrou.
import type { Folha } from "./documento.ts";
import { identicas } from "./foto.ts";
import type { Lado, Mudanca, Qual, Resultado } from "./tipos.ts";

export interface Copia {
  em: Qual;
  folha: Folha;
  /** A página do outro PDF que é igual a ela ou, de uma em branco, a que está onde ela estaria. */
  igual: Folha;
  emBranco?: true;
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

/** As páginas em branco que só um dos dois tem: nelas não há palavra que diga que faltam. `brancas`: de cada PDF, quais são. */
export function acharEmBranco(folhas: Record<Qual, readonly Folha[]>, brancas: Record<Qual, ReadonlySet<Folha>>): Copia[] {
  const em: Qual = brancas.novo.size > brancas.antigo.size ? "novo" : "antigo";
  // A que não abriu no outro pode ser uma delas.
  const aMais = brancas[em].size - brancas[outro(em)].size - folhas[outro(em)].filter((f) => f.fora).length;
  if (aMais <= 0) return [];
  // Cada uma, pelas páginas escritas que vêm antes dela.
  const antes = (q: Qual) => folhas[q].flatMap((f, i) => (brancas[q].has(f) ? [{ folha: f, n: folhas[q].slice(0, i).filter((o) => !brancas[q].has(o)).length }] : []));
  const dela = antes(outro(em)).map((o) => o.n);
  const [soltas, outras] = [[] as Copia[], [] as Copia[]];
  for (const { folha, n } of antes(em)) {
    const escritas = folhas[outro(em)].filter((f) => !brancas[outro(em)].has(f));
    const copia: Copia = { em, folha, igual: escritas[Math.min(n, escritas.length - 1)] ?? folhas[outro(em)][0]!, emBranco: true };
    const k = dela.indexOf(n);
    if (k < 0) soltas.push(copia);
    else {
      dela.splice(k, 1);
      outras.push(copia);
    }
  }
  return [...soltas, ...outras].slice(0, aMais).sort((x, y) => x.folha.lida.numero - y.folha.lida.numero);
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
  for (const { em, folha, igual, emBranco } of copias) {
    const [cheio, vazio]: [Lado, Lado] = [lado(folha), { texto: "", marcas: [], lugar: { pagina: igual.lida.numero } }];
    const tipo = emBranco ? "em-branco" : em === "novo" ? "entrou" : "saiu";
    const nova: Mudanca = em === "novo" ? { tipo, antigo: vazio, novo: cheio, em } : { tipo, antigo: cheio, novo: vazio, em };
    const i = mudancas.findIndex((m) => m[em].lugar.pagina > folha.lida.numero);
    mudancas.splice(i < 0 ? mudancas.length : i, 0, nova);
  }
  return { ...r, mudancas };
}
