// O QUE A PESSOA FAZ com as anotações: grifar, comentar, trocar a cor, apagar. Cada gesto é um passo só do desfazer.
// O painel (parte 3b) pode chamar os mesmos, para as duas telas darem o mesmo resultado.
import { codigoDaParte, ficouVazia, irmas, NOME_DA_COR, type Anotacao, type Area, type Cor, type Grifo, type LojaDeAnotacoes, type Sublinhado, type TextoNaPagina } from "../../contratos/anotacoes.ts";
import type { Quadro } from "../../contratos/pdf.ts";
import { autor } from "../../configuracoes/escolhas.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { selecaoDe } from "../../leitura/texto/selecao.ts";
import { emendar } from "../../leitura/texto/copiar.ts";
import { avisar, tirarAviso } from "../../pecas/Aviso.tsx";
import { falar } from "../../pecas/falar.tsx";
import { focoDe, SEM_FOCO } from "../foco.ts";
import { apagarDaLoja } from "../apagar.ts";
import { conversasDe } from "../conversas.ts";
import { marcaDe, type Marca } from "./marca.ts";
import { contem, tocam } from "./quadros.ts";
import { sessaoDe } from "./sessao.ts";
import { textoEmbaixo, type ParteDoTrecho } from "./trecho.ts";

type Onde = Pick<Leitura, "pdf" | "anotacoes">;

/** O arquivo guarda até os segundos. */
const agora = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
const juntar = (loja: LojaDeAnotacoes, faz: () => void, chave?: string) => (loja.juntar ? loja.juntar(faz, chave) : faz());

/** As partes de uma anotação: as da loja ou, se ela está sem nada escrito, as que o cartão segura. */
export function partesDe({ pdf, anotacoes }: Onde, id: string): readonly Anotacao[] {
  const a = anotacoes.lista().find((x) => x.id === id);
  if (a) return irmas(anotacoes.lista(), a);
  const { aberta } = sessaoDe({ pdf }).ler();
  return aberta.some((x) => x.id === id) && aberta.every(ficouVazia) ? aberta : [];
}

/** As respostas ao trecho inteiro. */
export function respostasDe({ anotacoes }: Pick<Leitura, "anotacoes">, id: string) {
  const a = anotacoes.lista().find((x) => x.id === id);
  return a ? conversasDe(anotacoes.lista()).doTrecho(a) : [];
}

export const comentarioDe = (a: Anotacao) => ("comentario" in a ? a.comentario : a.texto);

/** Troca as partes na loja, ou as põe lá se ainda não estavam. A que ficou sem nada não entra. */
function guardar(loja: LojaDeAnotacoes, partes: readonly Anotacao[]) {
  const la = new Set(loja.lista().map((a) => a.id));
  for (const a of partes) {
    if (la.has(a.id)) loja.mudar(a);
    else if (!ficouVazia(a)) loja.criar(a);
  }
}

/** O que toda anotação nova tem. */
function nova() {
  const criadaEm = agora();
  return { id: crypto.randomUUID(), autor: autor(), criadaEm, mudadaEm: criadaEm, deFora: false };
}

function comoAnotacao(partes: readonly ParteDoTrecho[], marca: Marca | null, comentario: string): Anotacao[] {
  const desta = nova();
  return partes.map(({ pagina, texto, quadros }, i) => {
    const comum = { ...desta, id: partes.length > 1 ? codigoDaParte(desta.id, i + 1) : desta.id, pagina, quadros, trecho: texto, comentario };
    return marca === "sublinhado" ? { ...comum, tipo: "sublinhado" } : { ...comum, tipo: "grifo", cor: marca };
  });
}

/**
 * Marca o trecho. O que já estava marcado ali dá lugar ao novo, que fica com os comentários. O sublinhado de outro
 * programa fica: pode ser um riscado, e quem o desenha é a imagem da página.
 */
export function grifar({ anotacoes: loja }: Onde, partes: readonly ParteDoTrecho[], marca: Marca) {
  if (!partes.length) return;
  juntar(loja, () => {
    const trechos = trechosEmbaixo(loja.lista(), partes);
    const { comentario, ...deQuem } = comentariosJuntos(trechos);
    const novas = comoAnotacao(partes, marca, comentario).map((a) => ({ ...a, ...deQuem }));
    guardar(loja, novas);
    darLugar(loja, trechos.flat(), novas);
  });
  falar(ditoDa(marca));
}

type Trecho = Grifo | Sublinhado;
const eTrecho = (a: Anotacao): a is Trecho => a.tipo === "grifo" || a.tipo === "sublinhado";
/** Na ordem em que se leem. */
const naOrdem = (a: Trecho, b: Trecho) => a.pagina - b.pagina || b.quadros[0]!.y2 - a.quadros[0]!.y2 || a.quadros[0]!.x1 - b.quadros[0]!.x1;

/** Os trechos já marcados que têm letras em comum com este. O que atravessa páginas vem inteiro, e uma vez só. */
function trechosEmbaixo(lista: readonly Anotacao[], partes: readonly ParteDoTrecho[]): Trecho[][] {
  const cobertas = lista
    .filter(eTrecho)
    .filter((a) => (a.tipo === "grifo" || !a.deFora) && partes.some((p) => p.pagina === a.pagina && tocam(p.quadros, a.quadros)))
    .sort(naOrdem);
  return [...new Map(cobertas.map((a) => irmas(lista, a) as Trecho[]).map((t) => [t[0]!.id, t])).values()];
}

/** O que está escrito em vários trechos, e de quem é, se é de uma pessoa só: trocar a cor de quem comentou não muda isso. */
function comentariosJuntos(trechos: readonly Trecho[][]): { comentario: string; autor?: string } {
  const escritos = trechos.map((t) => t[0]!).filter((a) => a.comentario.trim());
  const autores = new Set(escritos.map((a) => a.autor));
  return { comentario: escritos.map((a) => a.comentario.trim()).join("\n"), ...(autores.size === 1 && { autor: [...autores][0]! }) };
}

/** Umas saem, e as novas ficam no lugar. As respostas ao que sai passam para elas antes, para não saírem com ele. */
function darLugar(loja: LojaDeAnotacoes, saem: readonly Anotacao[], novas: readonly Anotacao[]) {
  const { respostas } = conversasDe(loja.lista());
  for (const a of saem) {
    const nova = novas.find((n) => n.pagina === a.pagina) ?? novas[0]!;
    for (const r of respostas(a.id)) loja.mudar({ ...r, respondeA: nova.id });
    loja.apagar(a.id);
  }
}

/** Um trecho do texto marcado aqui pode começar e acabar em outro lugar. O de outro programa não muda. */
export const seAjusta = (a: Anotacao | undefined): a is Trecho => !!a && eTrecho(a) && !a.deFora;

/**
 * As partes de um trecho já marcado, indo agora de outro lugar até outro. A página que já tinha uma parte fica com a mesma.
 * Quem só estava numa página e passou a atravessar duas ganha os códigos das partes.
 */
export function noTrechoNovo(antes: readonly Trecho[], partes: readonly ParteDoTrecho[]): Trecho[] {
  const { id } = antes[0]!;
  const numero = (x: string) => Number(/^.+~(\d+)$/.exec(x)?.[1] ?? 0);
  const codigo = numero(id) ? id.slice(0, id.lastIndexOf("~")) : id;
  const inteiro = !numero(id) && partes.length === 1;
  let ultimo = Math.max(...antes.map((a) => numero(a.id)));
  const mudadaEm = agora();
  return partes.map(({ pagina, texto, quadros }) => {
    const era = antes.find((a) => a.pagina === pagina);
    const mesmo = inteiro ? id : era && numero(era.id) ? era.id : codigoDaParte(codigo, ++ultimo);
    return { ...(era ?? antes[0]!), id: mesmo, pagina, quadros, trecho: texto, mudadaEm };
  });
}

/**
 * Muda de onde até onde vai um trecho já marcado: a cor, o comentário e as respostas ficam. O marcado que ele passou a
 * cobrir dá lugar a ele, como ao grifar por cima; o só comentado não toma o lugar de ninguém. Com a mesma `chave`, vários
 * toques numa seta são um passo só. Devolve o código da parte em que a pessoa estava, que pode ser outro.
 */
export function ajustar(leitura: Onde, id: string, partes: readonly ParteDoTrecho[], chave?: string): string {
  const antes = partesDe(leitura, id).filter(seAjusta);
  if (!antes.length || !partes.length) return id;
  if (antes.length === partes.length && antes.every((a, i) => a.pagina === partes[i]!.pagina && a.trecho === partes[i]!.texto)) return id;
  const { anotacoes: loja } = leitura;
  const lista = loja.lista();
  const eram = new Set(antes.map((a) => a.id));
  const jaTocava = (t: Trecho[]) => t.some((a) => eram.has(a.id) || antes.some((b) => b.pagina === a.pagina && tocam(b.quadros, a.quadros)));
  const cobertos = marcaDe(antes[0]!) ? trechosEmbaixo(lista, partes).filter((t) => !jaTocava(t)) : [];
  const juntos = cobertos.length ? comentariosJuntos([antes, ...cobertos].sort((a, b) => naOrdem(a[0]!, b[0]!))) : null;
  const novas = noTrechoNovo(antes, partes).map((a) => ({ ...a, ...juntos }));
  const estava = novas.some((a) => a.id === id) ? id : novas.at(-1)!.id;

  sessaoDe(leitura).mudar((s) => (s.aberta.some((a) => eram.has(a.id)) ? { ...s, aberta: novas } : s));
  const troca = (x: string | null) => (x !== null && eram.has(x) && !novas.some((a) => a.id === x) ? estava : x);
  focoDe(leitura).mudar((f) => ({ escolhida: troca(f.escolhida), olhada: troca(f.olhada), escrevendo: f.escrevendo && { ...f.escrevendo, id: troca(f.escrevendo.id)! } }));

  const la = new Set(lista.map((a) => a.id));
  // O trecho que o cartão segura sem nada escrito continua fora da loja.
  if (!antes.some((a) => la.has(a.id))) return estava;
  juntar(
    loja,
    () => {
      for (const a of novas) if (!la.has(a.id)) loja.criar(a);
      for (const a of novas) if (la.has(a.id)) loja.mudar(a);
      darLugar(loja, [...antes.filter((a) => !novas.some((n) => n.id === a.id)), ...cobertos.flat()], novas);
    },
    // Cobrir outro é um passo à parte: desfazê-lo devolve o outro sem levar o resto.
    cobertos.length ? undefined : chave,
  );
  return estava;
}

/** O que se vê na página quando a marca chega. */
const ditoDa = (marca: Marca) => (marca === "sublinhado" ? "Sublinhado" : `Grifo ${NOME_DA_COR[marca]}`);

/** Abre o cartão para comentar o trecho. Nada vai para a loja enquanto a pessoa não escreve. */
export function comentar(leitura: Onde, partes: readonly ParteDoTrecho[]) {
  if (!partes.length) return;
  // Dentro de um grifo que já existe, o comentário é dele.
  const uma = partes.length === 1 ? partes[0]! : null;
  const ja =
    uma &&
    leitura.anotacoes.lista().findLast((a) => !a.deFora && (a.tipo === "grifo" || a.tipo === "sublinhado") && a.pagina === uma.pagina && contem(a.quadros, uma.quadros));
  abrirCartao(leitura, ja ? irmas(leitura.anotacoes.lista(), ja) : comoAnotacao(partes, null, ""));
}

/** Um pedaço da página. */
type Pedaco = Pick<Area, "pagina" | "quadro">;
const comoArea = ({ pagina, quadro }: Pedaco, cor: Cor | null): Area => ({ ...nova(), tipo: "area", pagina, quadro, cor, comentario: "" });

export function marcarArea({ anotacoes }: Onde, onde: Pedaco, cor: Cor) {
  anotacoes.criar(comoArea(onde, cor));
  falar(`Área em ${NOME_DA_COR[cor]}`);
}
/** Como no trecho: comentar não pinta, e o comentário vazio não deixa nada. */
export const comentarArea = (leitura: Onde, onde: Pedaco) => abrirCartao(leitura, [comoArea(onde, null)]);

/** Abre a caixa de escrever na página, vazia. Se a pessoa não escrever nada, ela some. */
export const escreverNaPagina = (leitura: Onde, { pagina, quadro }: Pedaco) => abrirCartao(leitura, [{ ...nova(), tipo: "texto", pagina, quadro, texto: "" }]);

/** O que a pessoa escreveu na página se muda ali mesmo. O de outro programa abre o cartão, que só copia e apaga. */
export const eTextoNosso = (a: Anotacao): a is TextoNaPagina => a.tipo === "texto" && !a.deFora;

function abrirCartao(leitura: Onde, partes: readonly Anotacao[]) {
  // O cartão fica embaixo do fim do trecho.
  const { id } = partes.at(-1)!;
  sessaoDe(leitura).mudar((s) => ({ ...s, aberta: partes, vez: s.vez + 1 }));
  focoDe(leitura).mudar((f) => ({ ...f, escolhida: id, escrevendo: { id, onde: "pagina" } }));
}

/** Um clique na anotação. */
export function abrir(leitura: Onde, id: string) {
  const partes = partesDe(leitura, id);
  if (partes.length) abrirCartao(leitura, partes);
}

export function fecharCartao(leitura: Onde) {
  if (focoDe(leitura).ler().escrevendo?.onde !== "pagina") return;
  focoDe(leitura).mudar((f) => ({ ...SEM_FOCO, olhada: f.olhada }));
  sessaoDe(leitura).mudar((s) => ({ ...s, aberta: [] }));
}

/** O cartão desta anotação está aberto: ele segura a forma nova dela. */
function segurar(leitura: Onde, partes: readonly Anotacao[]) {
  sessaoDe(leitura).mudar((s) => (s.aberta.some((a) => a.id === partes[0]?.id) ? { ...s, aberta: partes } : s));
}

/** Guarda o comentário (ou o texto, nas notas e no que está escrito na página, onde `quadro` é a caixa que cresceu com ele). */
export function escrever(leitura: Onde, id: string, texto: string, quadro?: Quadro) {
  const mudadaEm = agora();
  const partes = partesDe(leitura, id).map(
    (a): Anotacao => ("comentario" in a ? { ...a, comentario: texto, mudadaEm } : a.tipo === "texto" ? { ...a, texto, quadro: quadro ?? a.quadro, mudadaEm } : { ...a, texto, mudadaEm }),
  );
  if (!partes.length || partes[0]!.deFora) return;
  segurar(leitura, partes);
  juntar(leitura.anotacoes, () => guardar(leitura.anotacoes, partes), `comentario ${partes[0]!.id} ${sessaoDe(leitura).ler().vez}`);
}

/** Muda de lugar ou de tamanho o que está escrito na página. Com a mesma `chave`, vários toques numa seta são um passo só. */
export function porNoLugar(leitura: Onde, id: string, quadro: Quadro, chave?: string) {
  const a = partesDe(leitura, id)[0];
  if (!a || !eTextoNosso(a)) return;
  const partes = [{ ...a, quadro, mudadaEm: agora() }];
  segurar(leitura, partes);
  juntar(leitura.anotacoes, () => guardar(leitura.anotacoes, partes), chave);
}

/** Troca a cor. Na mesma cor de novo, o marca-texto sai e fica o comentário, se há um. */
export function pintar(leitura: Onde, id: string, marca: Marca) {
  const antes = partesDe(leitura, id);
  const primeira = antes[0];
  if (!primeira || primeira.deFora || !("comentario" in primeira)) return;
  const tira = marcaDe(primeira) === marca;
  if (tira && !primeira.comentario.trim() && !respostasDe(leitura, id).length) return;
  const mudadaEm = agora();
  const partes = antes.map((a): Anotacao => {
    if (a.tipo === "area") return marca === "sublinhado" ? a : { ...a, cor: tira ? null : marca, mudadaEm };
    if (a.tipo !== "grifo" && a.tipo !== "sublinhado") return a;
    const { id, autor, criadaEm, deFora, pagina, quadros, trecho, comentario } = a;
    const comum = { id, autor, criadaEm, mudadaEm, deFora, pagina, quadros, trecho, comentario };
    if (marca === "sublinhado" && !tira) return { ...comum, tipo: "sublinhado" };
    return { ...comum, tipo: "grifo", cor: tira ? null : (marca as Grifo["cor"]) };
  });
  segurar(leitura, partes);
  juntar(leitura.anotacoes, () => guardar(leitura.anotacoes, partes));
  falar(tira ? "Sem cor" : primeira.tipo === "area" && marca !== "sublinhado" ? `Área em ${NOME_DA_COR[marca]}` : ditoDa(marca));
}

const APAGADA = "anotacao-apagada";

/** Apaga, e oferece desfazer. */
export function apagar(leitura: Onde, id: string) {
  fecharCartao(leitura);
  const apagado = apagarDaLoja(leitura.anotacoes, id);
  if (apagado) avisar({ id: APAGADA, texto: apagado.aviso, passa: true, acoes: [{ nome: "Desfazer", icone: "desfazer", aoClicar: apagado.desfazer }] });
}

export const desfazer = (leitura: Onde) => voltarUmPasso(leitura, "desfazer", "Desfeito");
export const refazer = (leitura: Onde) => voltarUmPasso(leitura, "refazer", "Refeito");

function voltarUmPasso({ anotacoes }: Onde, para: "desfazer" | "refazer", feito: string) {
  tirarAviso(APAGADA);
  const [lista, campos] = [anotacoes.lista(), anotacoes.campos?.()];
  anotacoes[para]();
  falar(anotacoes.lista() === lista && anotacoes.campos?.() === campos ? `Nada para ${para}` : feito);
}

async function paraAAreaDeTransferencia(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    avisar({ id: "copiado", texto: "Trecho copiado" });
  } catch (erro) {
    console.error(erro);
    avisar({ id: "copiado", texto: "Não deu para copiar o trecho" });
  }
}

export const trechoDe = (partes: readonly Anotacao[]) => partes.reduce((s, a) => ("trecho" in a ? (s ? emendar(s, a.trecho) : a.trecho) : "texto" in a ? a.texto : s), "");

export async function copiarTrecho(leitura: Onde, id: string) {
  const partes = partesDe(leitura, id);
  let trecho = trechoDe(partes);
  if (!trecho)
    for (const a of partes) {
      if (!("quadros" in a)) continue;
      const t = await selecaoDe(leitura.pdf).texto(a.pagina).catch(() => null);
      if (t) trecho = [trecho, textoEmbaixo(t, a.quadros)].filter(Boolean).join(" ");
    }
  await paraAAreaDeTransferencia(trecho);
}
export const copiarSelecao = async (leitura: Onde) => paraAAreaDeTransferencia(await selecaoDe(leitura.pdf).copiar());
