// O QUE A PESSOA ESTÁ FAZENDO com as anotações de um PDF agora: não vai para o arquivo.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";

/** O botão da barra que está ligado. Ligar um desliga o outro. */
export type Ferramenta = "grifar" | "area" | "escrever";

/** O pedaço que a pessoa está marcando e que ainda não virou nada. */
export interface AreaNova {
  pagina: number;
  quadro: Quadro;
  /** Ela soltou o mouse: a barrinha e as alças aparecem. */
  pronta: boolean;
}

export interface Sessao {
  ferramenta: Ferramenta | null;
  area: AreaNova | null;
  /** O botão foi apertado pelo teclado: a área, ou a caixa do texto, já nasce no meio do que se vê. */
  noMeio: boolean;
  /**
   * As partes da anotação que o cartão (ou a caixa de escrever) mostra, como estavam da última vez. É o que segura o
   * trecho que se acabou de escolher para comentar e o comentário que a pessoa esvaziou para escrever de novo: nenhum
   * dos dois está na loja.
   */
  aberta: readonly Anotacao[];
  /** A pessoa está puxando uma ponta de um trecho marcado: as partes que ele tinha e como ele está ficando. */
  puxada: { eram: readonly Anotacao[]; partes: readonly Anotacao[] } | null;
  /** Cada vez que o cartão abre é outra: o que se escreve numa abertura é um passo só do desfazer. */
  vez: number;
}

const sessoes = new WeakMap<Leitura["pdf"], Loja<Sessao>>();

export function sessaoDe(leitura: Pick<Leitura, "pdf">): Loja<Sessao> {
  let s = sessoes.get(leitura.pdf);
  if (!s) sessoes.set(leitura.pdf, (s = criarLoja<Sessao>({ ferramenta: null, area: null, noMeio: false, aberta: [], puxada: null, vez: 0 })));
  return s;
}

/** Liga um botão da barra, ou desliga o que houver. O pedaço que se marcava some. */
export function ligar(leitura: Pick<Leitura, "pdf">, ferramenta: Ferramenta | null, noMeio = false) {
  sessaoDe(leitura).mudar((s) => (s.ferramenta || ferramenta || s.area ? { ...s, ferramenta, area: null, noMeio } : s));
}
