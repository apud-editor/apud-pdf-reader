// DO PAINEL PARA A PÁGINA: ir até onde a anotação está, se ela já não está à vista.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Pagina, Quadro } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { pontoNaPagina, quadroNaTela } from "../../leitura/medidas.ts";
import { mesaDe } from "../../leitura/mesa.ts";
import { saltar } from "../../leitura/saltar.ts";
import { quadrosDe } from "./ordem.ts";
import { paginasDe } from "./paginas.ts";

/** Entre o alto da janela e a anotação, para se ver o que vem antes dela. */
const FOLGA = 200;

/** O pedaço mais alto da anotação, como a pessoa vê a página. */
const oPrimeiro = (pagina: Pagina, quadros: readonly Quadro[]) =>
  quadros.map((q) => ({ q, caixa: quadroNaTela(pagina, 1, q) })).reduce((a, b) => (b.caixa.top < a.caixa.top ? b : a));

/** `aba` é onde procurar as folhas: a mesma página pode estar aberta em outra aba. */
export function estaAVista(leitura: Leitura, aba: ParentNode, pagina: Pagina, quadros: readonly Quadro[]): boolean {
  const folha = aba.querySelector(`[data-folha="${pagina.numero}"]`);
  const janela = folha?.closest("[data-foco]");
  const { escala } = mesaDe(leitura.pdf).cena();
  if (!folha || !janela || !escala) return false;
  const j = janela.getBoundingClientRect();
  const c = quadroNaTela(pagina, escala, oPrimeiro(pagina, quadros).q);
  const alto = folha.getBoundingClientRect().top + c.top - j.top;
  return alto >= 20 && (alto + c.height <= j.height - 40 || alto <= j.height * 0.4);
}

export async function irAte(leitura: Leitura, a: Anotacao, aba: ParentNode) {
  if (a.pagina === null) return;
  const quadros = quadrosDe(a);
  const da = await paginasDe(leitura.pdf).ler(a.pagina);
  if (!da || !quadros.length) {
    if (mesaDe(leitura.pdf).vista().pagina !== a.pagina) saltar(leitura, { pagina: a.pagina });
    return;
  }
  if (estaAVista(leitura, aba, da.pagina, quadros)) return;
  const { caixa } = oPrimeiro(da.pagina, quadros);
  saltar(leitura, { pagina: a.pagina, ...pontoNaPagina(da.pagina, 1, { x: caixa.left, y: caixa.top }) }, { folga: FOLGA, manso: true });
}
