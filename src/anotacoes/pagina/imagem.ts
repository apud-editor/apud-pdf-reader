// NÃO DESENHAR DUAS VEZES. A imagem da página já vem com as anotações e os campos do arquivo. Os que a tela desenha por
// cima, e as anotações que a pessoa apagou, saem da imagem; tudo o mais que há no PDF fica nela.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import { naTela } from "../../formulario/ordem.ts";
import type { LojaDaAba } from "./loja-da-aba.ts";

/** `antes` é como estava no arquivo; `agora`, como está na loja (nada, se foi apagada). */
function ficaNaImagem(antes: Anotacao, agora: Anotacao | undefined): boolean {
  // Os grifos têm de trocar de cor com a página e acender com o mouse; a nota, nem todo programa desenha.
  if (antes.tipo === "grifo" || antes.tipo === "nota") return false;
  // Um carimbo, um desenho à mão, um riscado: quem sabe a forma deles é o arquivo.
  return antes.deFora && !!agora;
}

/** Os nomes que saem da imagem de cada página. */
export function foraDaImagem(loja: Pick<LojaDaAba, "lidas" | "lista" | "campos" | "noPdfJs">): Map<number, string[]> {
  const agora = new Map(loja.lista().map((a) => [a.id, a]));
  const fora = new Map<number, string[]>();
  const tira = (pagina: number, nome: string) => void fora.set(pagina, [...(fora.get(pagina) ?? []), nome]);
  for (const a of loja.lidas()) {
    const nome = loja.noPdfJs(a.id);
    if (nome === undefined || ficaNaImagem(a, agora.get(a.id))) continue;
    // A nota do PDF todo mora na primeira página do arquivo.
    tira(a.pagina ?? 1, nome);
  }
  for (const c of loja.campos().filter(naTela)) for (const l of c.lugares) tira(l.pagina, l.noPdfJs);
  return fora;
}
