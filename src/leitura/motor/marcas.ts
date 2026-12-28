// As marcas que o Word e o Google Docs põem sozinhos no texto ("_Hlk45902232", "_gjdgxs"). Alguns programas, como o
// InDesign, as gravam no sumário do PDF como se fossem títulos. Não são: ninguém as escreveu, e não dizem nada.
import type { ItemDoSumario } from "../../contratos/pdf.ts";

const CERTA = /^_(?:(?:Toc|Ref|Hlk|Hlt)\d+|GoBack|gjdgxs|heading=h\.\w+)$/i;
/** O código sorteado do Google Docs. Sozinho não basta: "_thread" pode ser um título de verdade. */
const TALVEZ = /^_[a-z0-9]{5,7}$/;

export function semMarcas(sumario: ItemDoSumario[]): ItemDoSumario[] {
  const titulos: string[] = [];
  const junta = (itens: readonly ItemDoSumario[]) => itens.forEach((i) => (titulos.push(i.titulo), junta(i.filhos)));
  junta(sumario);
  if (!titulos.some((t) => CERTA.test(t))) return sumario;
  const limpa = (itens: readonly ItemDoSumario[]): ItemDoSumario[] =>
    itens.flatMap((i) => {
      const filhos = limpa(i.filhos);
      return CERTA.test(i.titulo) || TALVEZ.test(i.titulo) ? filhos : [{ ...i, filhos }];
    });
  return limpa(sumario);
}
