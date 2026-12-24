// NÃO DESENHAR DUAS VEZES. A imagem da página já vem com as anotações do arquivo. As que a tela desenha por cima, e as
// que a pessoa apagou, saem da imagem; tudo o mais que há no PDF fica nela.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { LojaDaAba } from "./loja-da-aba.ts";

/** `antes` é como estava no arquivo; `agora`, como está na loja (nada, se foi apagada). */
function ficaNaImagem(antes: Anotacao, agora: Anotacao | undefined): boolean {
  // Os grifos têm de trocar de cor com a página e acender com o mouse; a nota, nem todo programa desenha.
  if (antes.tipo === "grifo" || antes.tipo === "nota") return false;
  // Um carimbo, um desenho à mão, um riscado: quem sabe a forma deles é o arquivo.
  if (antes.deFora) return !!agora;
  // O texto que não mudou já está na imagem, com a letra certa.
  return antes.tipo === "texto" && agora === antes;
}

/** Os nomes que saem da imagem de cada página. */
export function foraDaImagem(loja: Pick<LojaDaAba, "lidas" | "lista" | "noPdfJs">): Map<number, string[]> {
  const agora = new Map(loja.lista().map((a) => [a.id, a]));
  const fora = new Map<number, string[]>();
  for (const a of loja.lidas()) {
    const nome = loja.noPdfJs(a.id);
    if (nome === undefined || ficaNaImagem(a, agora.get(a.id))) continue;
    // A nota do PDF todo mora na primeira página do arquivo.
    const pagina = a.pagina ?? 1;
    fora.set(pagina, [...(fora.get(pagina) ?? []), nome]);
  }
  return fora;
}
