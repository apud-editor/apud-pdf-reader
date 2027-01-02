// MUDAR DE ONDE ATÉ ONDE VAI UM TRECHO JÁ MARCADO, puxando o começo ou o fim. A outra ponta não sai do lugar, e o trecho
// nunca vira do avesso nem some: sobra pelo menos a palavra dela. As palavras das pontas vão inteiras, como ao grifar.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import type { Ponto } from "../../leitura/medidas.ts";
import { antes, selecaoDe, type Posicao, type Selecionado } from "../../leitura/texto/selecao.ts";
import { falar } from "../../pecas/falar.tsx";
import { focoDe } from "../foco.ts";
import { ajustar, noTrechoNovo, partesDe, seAjusta } from "./gestos.ts";
import { sessaoDe } from "./sessao.ts";
import { esticar, mostrar, type Seta } from "./teclado.ts";
import { letrasDoTrecho, trechoEntre, type ParteDoTrecho } from "./trecho.ts";

export type Ponta = "comeco" | "fim";
type Onde = Pick<Leitura, "pdf" | "anotacoes">;

/** As letras em que um trecho marcado começa e acaba. Nulo se não há texto embaixo dele. */
export async function ondeEsta({ pdf }: Pick<Leitura, "pdf">, partes: readonly Anotacao[]): Promise<Selecionado | null> {
  const [primeira, ultima] = [partes[0], partes.at(-1)];
  if (!seAjusta(primeira) || !seAjusta(ultima)) return null;
  const letras = async ({ pagina, quadros }: typeof primeira) => {
    const t = await selecaoDe(pdf).texto(pagina).catch(() => null);
    return t && letrasDoTrecho(t, quadros);
  };
  const [de, ate] = [await letras(primeira), await letras(ultima)];
  return de && ate && { de: { pagina: primeira.pagina, letra: de[0] }, ate: { pagina: ultima.pagina, letra: ate[1] } };
}

/** O trecho com uma das pontas em outro lugar. */
export function comAPonta(leitura: Pick<Leitura, "pdf">, { de, ate }: Selecionado, ponta: Ponta, para: Posicao): Promise<ParteDoTrecho[]> {
  const naFixa = (p: Posicao, passo: number) => ({ ...p, letra: p.letra + passo });
  return trechoEntre(leitura, ponta === "fim" ? { de, ate: antes(para, de) > 0 ? para : naFixa(de, 1) } : { de: antes(para, ate) < 0 ? para : naFixa(ate, -1), ate });
}

/** Ao longo da linha, em quantos pixels a mão passa a valer por ela mesma. */
const AO_LONGO = 24;
/**
 * Para que lugar a mão aponta. Ela pegou a bolinha, que fica fora da linha: no começo vale o meio da alça, e o trecho não pula
 * para a linha ao lado. Saindo dali, vale cada vez mais o lugar do próprio mouse, que é para onde a pessoa olha.
 */
export function ondeAponta(meio: Ponto, pegou: Ponto, agora: Ponto, giro: number, altura: number): Ponto {
  const [cos, sen] = [Math.cos(giro), Math.sin(giro)];
  const quanto = (x: number, y: number, alcance: number) => {
    const [falta, andou] = [(meio.x - pegou.x) * x + (meio.y - pegou.y) * y, (agora.x - pegou.x) * x + (agora.y - pegou.y) * y];
    return falta * Math.max(0, 1 - Math.abs(andou) / alcance);
  };
  const [frente, baixo] = [quanto(cos, sen, AO_LONGO), quanto(-sen, cos, altura / 2)];
  return { x: agora.x + frente * cos - baixo * sen, y: agora.y + frente * sen + baixo * cos };
}

/** Começa a puxar uma ponta do trecho de que `id` faz parte. A página mostra como fica; a loja só sabe quando se solta. */
export function puxar(leitura: Onde, id: string, ponta: Ponta) {
  const sessao = sessaoDe(leitura);
  const eram = partesDe(leitura, id).filter(seAjusta);
  const onde = ondeEsta(leitura, eram);
  let ultima: Posicao | null = null;
  let novas: ParteDoTrecho[] = [];
  let vez = 0;
  let indo: Promise<void> | null = null;
  return {
    leva(para: Posicao | null) {
      if (!para || (ultima && !antes(para, ultima))) return;
      ultima = para;
      const esta = ++vez;
      indo = onde
        .then((o) => (o ? comAPonta(leitura, o, ponta, para) : []))
        .then((partes) => {
          // A pessoa já levou a ponta para outro lugar, ou desistiu.
          if (esta !== vez || !partes.length) return;
          novas = partes;
          sessao.mudar((s) => ({ ...s, puxada: { eram, partes: noTrechoNovo(eram, partes) } }));
        });
    },
    async solta(desistiu: boolean) {
      if (desistiu) vez++;
      else {
        await indo;
        ajustar(leitura, id, novas);
      }
      // Na mesma hora em que a loja muda: a página não mostra o trecho antigo no meio.
      sessao.mudar((s) => (s.puxada ? { ...s, puxada: null } : s));
    },
  };
}

const SETAS: Record<string, Seta> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
interface Tecla {
  seta: Seta;
  ponta: Ponta;
}

/** Shift e uma seta mudam o fim; com Ctrl também, o começo. */
export function daTecla(e: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): Tecla | null {
  const seta = SETAS[e.key];
  return seta && e.shiftKey && !e.altKey && !e.metaKey ? { seta, ponta: e.ctrlKey ? "comeco" : "fim" } : null;
}

// Uma tecla de cada vez: segurar a seta manda muitas, e cada uma parte de onde a outra parou.
let fila: Promise<unknown> = Promise.resolve();

/** Uma palavra, ou uma linha, para lá ou para cá. */
export function ajustarComATecla(leitura: Leitura, id: string, tecla: Tecla, folhas: HTMLElement): Promise<unknown> {
  return (fila = fila.then(() => umaTecla(leitura, id, tecla, folhas)).catch((erro) => console.error(erro)));
}

const doTrecho = (id: string) => id.replace(/~\d+$/, "");

async function umaTecla(leitura: Leitura, deQuem: string, { seta, ponta }: Tecla, folhas: HTMLElement) {
  // A tecla de antes pode ter levado o trecho para outra página, e com isso mudado os códigos das partes.
  const lista = leitura.anotacoes.lista();
  const { id } = lista.find((a) => a.id === deQuem) ?? lista.find((a) => doTrecho(a.id) === doTrecho(deQuem)) ?? { id: deQuem };
  const onde = await ondeEsta(leitura, partesDe(leitura, id));
  if (!onde) return;
  const [ancora, anda] = ponta === "fim" ? [onde.de, onde.ate] : [onde.ate, onde.de];
  const textoDe = (pagina: number) => selecaoDe(leitura.pdf).texto(pagina).catch(() => null);
  const nova = await esticar(textoDe, leitura.pdf.paginas, { ancora, ponta: anda }, seta, true);
  if (!nova) return;
  const partes = await comAPonta(leitura, onde, ponta, nova.ponta);
  if (!partes.length) return;
  const agora = ajustar(leitura, id, partes, `ajustar ${ponta} ${doTrecho(id)}`);
  // O trecho mudou de página, e a parte em que o foco estava não existe mais.
  await new Promise((r) => requestAnimationFrame(r));
  const peca = folhas.querySelector<HTMLElement>(`[data-anotacao="${CSS.escape(agora)}"]`);
  if (peca && peca !== document.activeElement) peca.focus({ preventScroll: true });
  if (focoDe(leitura).ler().olhada !== agora) focoDe(leitura).mudar((f) => ({ ...f, olhada: agora }));
  const ficou = await ondeEsta(leitura, partesDe(leitura, agora));
  if (ficou) await mostrar(leitura, folhas, ponta === "fim" ? ficou.ate : { ...ficou.de, letra: ficou.de.letra + 1 });
  falar(ponta === "fim" ? `Acaba em: ${partes.at(-1)!.texto.split(/\s+/).at(-1)}` : `Começa em: ${partes[0]!.texto.split(/\s+/)[0]}`);
}
