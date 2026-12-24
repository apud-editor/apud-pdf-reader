// IR A UM CAMPO, esteja a página dele na tela ou não. As folhas longe da vista não existem no documento: a página vem, e o
// foco entra no campo assim que ele aparece.
import type { LugarDoCampo } from "../contratos/formulario.ts";
import type { PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { comandosDe } from "../leitura/comandos.ts";
import { mesaDe } from "../leitura/mesa.ts";

interface Sessao {
  /** O último lugar em que a pessoa esteve. */
  ultimo: string | null;
  /** Quantas vezes ela entrou num campo. O que se escreve numa visita é um passo só do desfazer. */
  visitas: number;
  /** O lugar que recebe o foco quando aparecer. */
  esperado: string | null;
  naTela: Map<string, HTMLElement>;
  /** Ela já sabe que as senhas não ficam no PDF. */
  soubeDaSenha: boolean;
}

const sessoes = new WeakMap<PdfAberto, Sessao>();

export function sessaoDoFormulario({ pdf }: Pick<Leitura, "pdf">): Sessao {
  let s = sessoes.get(pdf);
  if (!s) sessoes.set(pdf, (s = { ultimo: null, visitas: 0, esperado: null, naTela: new Map(), soubeDaSenha: false }));
  return s;
}

function entra(el: HTMLElement, onde: ScrollLogicalPosition, seleciona: boolean) {
  el.focus({ preventScroll: true });
  // Como o Tab do navegador: o que já está escrito fica selecionado, e a primeira letra o substitui.
  if (seleciona && el instanceof HTMLInputElement && !/^(checkbox|radio)$/.test(el.type)) el.select();
  mostrar(el, onde);
}

/** Traz o campo para a vista. O foco faz a mesa se refazer, no lugar em que ela estava: só depois disso vale rolar. */
export const mostrar = (el: HTMLElement, onde: ScrollLogicalPosition = "nearest") =>
  void requestAnimationFrame(() => document.activeElement === el && el.scrollIntoView({ block: onde, inline: "nearest" }));

/** `peloTab`: a página só anda o que for preciso. Pelo botão do recado, o campo vem para o meio. */
export function irAoCampo(leitura: Leitura, { noPdfJs, pagina, quadro }: LugarDoCampo, peloTab = false) {
  const sessao = sessaoDoFormulario(leitura);
  const el = sessao.naTela.get(noPdfJs);
  sessao.esperado = null;
  if (el) return entra(el, peloTab ? "nearest" : "center", peloTab);
  sessao.esperado = noPdfJs;
  void comandosDe(leitura).voltarAPagina().then(() => mesaDe(leitura.pdf).irPara({ pagina, x: quadro.x1, y: quadro.y2 }));
}

/** Cada campo que entra na tela se apresenta; ao sair, a função devolvida o tira daqui. */
export function apresentar(leitura: Leitura, noPdfJs: string, el: HTMLElement): () => void {
  const sessao = sessaoDoFormulario(leitura);
  sessao.naTela.set(noPdfJs, el);
  if (sessao.esperado === noPdfJs) {
    sessao.esperado = null;
    // Depois de a mesa rolar até a página: antes disso, o lugar dele na janela ainda é o antigo.
    requestAnimationFrame(() => el.isConnected && entra(el, "center", false));
  }
  return () => {
    if (sessao.naTela.get(noPdfJs) === el) sessao.naTela.delete(noPdfJs);
  };
}
