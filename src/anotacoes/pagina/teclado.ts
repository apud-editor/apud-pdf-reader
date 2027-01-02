// SELECIONAR SÓ COM O TECLADO. Com o foco nas folhas e nada selecionado, Shift e uma seta pegam a primeira palavra que
// se vê, ou a que a pessoa acabou de achar em "Procurar". Daí, as setas sozinhas vão para a palavra do lado ou da linha vizinha; com Shift, a seleção estica (e com Ctrl,
// de palavra em palavra). Quem seleciona com o mouse continua rolando a página com as setas.
import type { Leitura } from "../../encaixes/index.ts";
import { quadroNaTela } from "../../leitura/medidas.ts";
import { mesaDe } from "../../leitura/mesa.ts";
import { emVolta, faixas, letraNoPonto, type Linha, type TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { regua } from "../../leitura/texto/regua.ts";
import { selecaoDe, type Posicao } from "../../leitura/texto/selecao.ts";
import { falar } from "../../pecas/falar.tsx";

export type Seta = "←" | "→" | "↑" | "↓";
/** De onde a seleção começou e a ponta que anda. */
export interface Andando {
  ancora: Posicao;
  ponta: Posicao;
}
type TextoDe = (pagina: number) => Promise<TextoDaPagina | null>;
type Palavra = [de: number, ate: number];

const palavrasDe = new WeakMap<TextoDaPagina, Palavra[]>();
/** De que letra até que letra vai cada palavra da página. */
export function palavras(t: TextoDaPagina): Palavra[] {
  let lista = palavrasDe.get(t);
  if (!lista) {
    const separa = new Intl.Segmenter("pt-BR", { granularity: "word" });
    lista = t.linhas.flatMap((l) => [...separa.segment(l.texto)].filter((p) => p.isWordLike).map((p): Palavra => [l.desvio + p.index, l.desvio + p.index + p.segment.length]));
    palavrasDe.set(t, lista);
  }
  return lista;
}

/** A página seguinte (ou a anterior) que tem palavras. */
async function vizinha(textoDe: TextoDe, paginas: number, de: number, passo: 1 | -1): Promise<{ pagina: number; t: TextoDaPagina } | null> {
  for (let pagina = de + passo; pagina >= 1 && pagina <= paginas; pagina += passo) {
    const t = await textoDe(pagina);
    if (t && palavras(t).length) return { pagina, t };
  }
  return null;
}

const linhaDe = (t: TextoDaPagina, letra: number) => t.linhas.findLast((l) => l.desvio <= letra && l.tamanho > 0) ?? t.linhas[0]!;
const daPagina = (pagina: number, [de, ate]: Palavra): Andando => ({ ancora: { pagina, letra: de }, ponta: { pagina, letra: ate } });

/** A letra da outra linha que está logo acima ou abaixo desta. */
function naOutraLinha(t: TextoDaPagina, letra: number, outra: Linha): number {
  const l = linhaDe(t, Math.max(0, letra - 1));
  const ate = Math.max(l.desvio, Math.min(letra, l.desvio + l.tamanho));
  const antes = faixas(t, l.desvio, ate, regua)[0];
  const x = l.de + (antes?.comprimento ?? 0);
  const [cos, sen, y] = [Math.cos(outra.angulo), Math.sin(outra.angulo), (outra.baixo + outra.alto) / 2];
  return letraNoPonto(t, { x: x * cos - y * sen, y: x * sen + y * cos }, regua) ?? outra.desvio;
}

/** Vai de uma palavra para outra. Nulo: não há mais nenhuma para lá. */
export async function outraPalavra(textoDe: TextoDe, paginas: number, { ancora }: Andando, seta: Seta): Promise<Andando | null> {
  const { pagina, letra } = ancora;
  const t = await textoDe(pagina);
  if (!t) return null;
  const lista = palavras(t);
  const passo = seta === "→" || seta === "↓" ? 1 : -1;
  if (seta === "→" || seta === "←") {
    const esta = passo > 0 ? lista.findLastIndex(([de]) => de <= letra) : lista.findIndex(([, ate]) => ate > letra);
    const nova = esta < 0 ? undefined : lista[esta + passo];
    if (nova) return daPagina(pagina, nova);
  } else {
    const l = linhaDe(t, letra);
    for (let i = t.linhas.indexOf(l) + passo; t.linhas[i]; i += passo) {
      const outra = t.linhas[i]!;
      const nela = lista.filter(([de]) => de >= outra.desvio && de < outra.desvio + outra.tamanho);
      if (!nela.length) continue;
      const alvo = naOutraLinha(t, letra + 1, outra);
      return daPagina(pagina, nela.find(([, ate]) => ate >= alvo) ?? nela.at(-1)!);
    }
  }
  const outra = await vizinha(textoDe, paginas, pagina, passo);
  return outra && daPagina(outra.pagina, palavras(outra.t).at(passo > 0 ? 0 : -1)!);
}

/** Leva a ponta da seleção uma letra, uma palavra ou uma linha para lá. */
export async function esticar(textoDe: TextoDe, paginas: number, { ancora, ponta }: Andando, seta: Seta, porPalavra: boolean): Promise<Andando | null> {
  const { pagina, letra } = ponta;
  const t = await textoDe(pagina);
  if (!t) return null;
  const passo = seta === "→" || seta === "↓" ? 1 : -1;
  let nova: number | undefined;
  if (seta === "↑" || seta === "↓") {
    const l = linhaDe(t, Math.max(0, letra - 1));
    const outra = t.linhas[t.linhas.indexOf(l) + passo];
    if (outra) nova = naOutraLinha(t, letra, outra);
  } else if (porPalavra) {
    const lista = palavras(t);
    nova = passo > 0 ? lista.find(([, ate]) => ate > letra)?.[1] : lista.findLast(([de]) => de < letra)?.[0];
  } else if (letra + passo >= 0 && letra + passo <= t.tamanho) nova = letra + passo;
  if (nova !== undefined) return { ancora, ponta: { pagina, letra: nova } };
  const outra = await vizinha(textoDe, paginas, pagina, passo);
  if (!outra) return null;
  const [de, ate] = palavras(outra.t).at(passo > 0 ? 0 : -1)!;
  return { ancora, ponta: { pagina: outra.pagina, letra: passo > 0 ? ate : de } };
}

/** Liga as contas de cima às folhas de um PDF aberto. */
export class SelecaoPeloTeclado {
  #andando: Andando | null = null;
  #vez: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly leitura: Pick<Leitura, "pdf">,
    private readonly folhas: HTMLElement,
  ) {}

  /** A seleção de agora foi feita com o teclado. */
  andando(): boolean {
    const s = selecaoDe(this.leitura.pdf).atual();
    const a = this.#andando;
    if (!s || !a) return false;
    const eh = (p: Posicao, q: Posicao) => p.pagina === q.pagina && p.letra === q.letra;
    return (eh(s.de, a.ancora) && eh(s.ate, a.ponta)) || (eh(s.de, a.ponta) && eh(s.ate, a.ancora));
  }

  ir = (seta: Seta) =>
    this.#depois(async () => {
      const nova = this.#andando && (await outraPalavra(this.#texto, this.#paginas, this.#andando, seta));
      await this.#poe(nova);
      if (nova) falar(await this.#escrito(nova.ancora, nova.ponta));
    });

  esticar = (seta: Seta, porPalavra: boolean) =>
    this.#depois(async () => {
      const s = selecaoDe(this.leitura.pdf).atual();
      const andando = !s ? null : this.andando() ? this.#andando! : { ancora: s.de, ponta: s.ate };
      const nova = andando ? await esticar(this.#texto, this.#paginas, andando, seta, porPalavra) : await this.#primeiraAVista();
      await this.#poe(nova);
      if (!nova) return;
      const [de, ate] = [andando ? andando.ponta : nova.ancora, nova.ponta];
      const longe = (p: Posicao) => Math.abs(p.pagina - nova.ancora.pagina) * 1e9 + Math.abs(p.letra - nova.ancora.letra);
      falar(`${await this.#escrito(de, ate)} ${longe(ate) >= longe(de) ? "selecionado" : "fora da seleção"}`);
    });

  /** O que está escrito entre uma ponta e outra, para dizer. De uma página a outra, só o que é da última. */
  async #escrito(a: Posicao, b: Posicao): Promise<string> {
    const t = await this.#texto(b.pagina);
    if (!t) return "";
    const de = a.pagina === b.pagina ? a.letra : a.pagina < b.pagina ? 0 : t.tamanho;
    const [comeco, fim] = [Math.min(de, b.letra), Math.max(de, b.letra)];
    const linhas = t.linhas.filter((l) => l.desvio < fim && l.desvio + l.tamanho > comeco);
    return linhas.map((l) => l.texto.slice(Math.max(0, comeco - l.desvio), fim - l.desvio)).join(" ").trim() || "espaço";
  }

  // Uma tecla de cada vez: segurar a seta manda muitas, e cada uma parte de onde a outra parou.
  #depois(faz: () => Promise<void>) {
    this.#vez = this.#vez.then(faz, faz);
  }
  #texto = (pagina: number) => selecaoDe(this.leitura.pdf).texto(pagina).catch(() => null);
  get #paginas() {
    return this.leitura.pdf.paginas;
  }

  async #primeiraAVista(): Promise<Andando | null> {
    const { montadas, escala } = mesaDe(this.leitura.pdf).cena();
    const janela = this.folhas.getBoundingClientRect();
    const selecao = selecaoDe(this.leitura.pdf);
    const { olhava } = selecao;
    selecao.olhava = null;
    let primeira: Andando | undefined;
    for (const { pagina } of montadas) {
      const folha = this.#folha(pagina.numero);
      const t = folha && folha.bottom > janela.top && folha.top < janela.bottom ? await this.#texto(pagina.numero) : null;
      if (!t) continue;
      const alto = ([de, ate]: Palavra) => folha!.top + quadroNaTela(pagina, escala, emVolta(faixas(t, de, ate, regua)[0]!)).top;
      const achada = olhava?.pagina === pagina.numero ? palavras(t).find(([, ate]) => ate > olhava.letra) : undefined;
      if (achada && alto(achada) >= janela.top && alto(achada) < janela.bottom) return daPagina(pagina.numero, achada);
      primeira ??= ((p) => p && daPagina(pagina.numero, p))(palavras(t).find((p) => alto(p) >= janela.top));
    }
    return primeira ?? null;
  }

  #folha = (numero: number) => this.folhas.querySelector(`[data-folha="${numero}"]`)?.getBoundingClientRect() ?? null;

  async #poe(novo: Andando | null) {
    if (!novo) return;
    const mesa = mesaDe(this.leitura.pdf);
    // As duas pontas precisam estar na tela para o navegador as segurar.
    mesa.segurar("teclado", [novo.ancora.pagina, novo.ponta.pagina]);
    const falta = () => [novo.ancora, novo.ponta].some((p) => !this.folhas.querySelector(`[data-texto-da-pagina="${p.pagina}"]`));
    for (let i = 0; i < 60 && falta(); i++) await new Promise((r) => setTimeout(r, 16));
    selecaoDe(this.leitura.pdf).selecionar(novo.ancora, novo.ponta);
    mesa.segurar("teclado", []);
    this.#andando = novo;
    await mostrar(this.leitura, this.folhas, novo.ponta);
  }
}

/** Rola o que faltar para a ponta ficar à vista. */
export async function mostrar(leitura: Pick<Leitura, "pdf">, folhas: HTMLElement, { pagina, letra }: Posicao) {
  const mesa = mesaDe(leitura.pdf);
  const { montadas, escala } = mesa.cena();
  const [folha, montada, t] = [folhas.querySelector(`[data-folha="${pagina}"]`)?.getBoundingClientRect(), montadas.find((m) => m.pagina.numero === pagina), await selecaoDe(leitura.pdf).texto(pagina).catch(() => null)];
  const faixa = t && faixas(t, Math.max(0, letra - 1), Math.max(1, letra), regua)[0];
  if (!folha || !montada || !faixa) return;
  const janela = folhas.getBoundingClientRect();
  const c = quadroNaTela(montada.pagina, escala, emVolta(faixa));
  const [alto, pe] = [folha.top + c.top, folha.top + c.top + c.height];
  const FOLGA = 60;
  if (alto < janela.top + FOLGA) mesa.rolarPor(0, alto - janela.top - FOLGA);
  else if (pe > janela.bottom - FOLGA) mesa.rolarPor(0, pe - janela.bottom + FOLGA);
}
