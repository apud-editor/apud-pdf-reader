// SALTAR: ir a outro ponto do PDF deixando o caminho de volta. Link, sumário, miniatura, busca e painel de anotações
// passam por aqui; rolar e virar a página, não. Quem mostra "Voltar para a p. N" é a parte 2a.
import type { Lugar } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { criarLoja, type Loja } from "../pecas/loja.ts";
import { comandosDe, type Ida } from "./comandos.ts";

/** De onde a pessoa saiu. */
export interface Volta {
  pagina: number;
  lugar: Lugar;
}

const voltas = new WeakMap<Leitura["pdf"], Loja<Volta | null>>();

export function voltaDe(leitura: Pick<Leitura, "pdf">): Loja<Volta | null> {
  let loja = voltas.get(leitura.pdf);
  if (!loja) voltas.set(leitura.pdf, (loja = criarLoja<Volta | null>(null)));
  return loja;
}

/** Na mesma página não há o que voltar, e a volta que já existia continua valendo. */
export function saltar(leitura: Pick<Leitura, "pdf">, para: Lugar, ida?: Ida) {
  const comandos = comandosDe(leitura);
  const { pagina, lugar } = comandos.vista();
  if (para.pagina !== pagina) voltaDe(leitura).mudar(() => ({ pagina, lugar }));
  comandos.irPara(para, ida);
}
