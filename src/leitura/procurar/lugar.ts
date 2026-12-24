// ONDE FICA UM ACHADO NA PÁGINA, para a tela ir até ele.
import type { Lugar } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { pontoNaTela } from "../medidas.ts";
import { emVolta, faixas } from "../texto/linhas.ts";
import { regua } from "../texto/regua.ts";
import { selecaoDe } from "../texto/selecao.ts";
import type { Escolhido } from "./busca.ts";

/** O canto do achado que aparece mais alto na tela, seja qual for o giro da página. */
export async function lugarDoAchado(leitura: Pick<Leitura, "pdf">, { pagina: numero, de, ate }: Escolhido): Promise<Lugar> {
  const [texto, pagina] = await Promise.all([selecaoDe(leitura.pdf).texto(numero), leitura.pdf.pagina(numero)]);
  const [faixa] = faixas(texto, de, ate, regua);
  if (!faixa) return { pagina: numero };
  const q = emVolta(faixa);
  const cantos = [
    { x: q.x1, y: q.y1 },
    { x: q.x2, y: q.y1 },
    { x: q.x1, y: q.y2 },
    { x: q.x2, y: q.y2 },
  ];
  const alto = cantos.reduce((a, b) => (pontoNaTela(pagina, 1, b).y < pontoNaTela(pagina, 1, a).y ? b : a));
  return { pagina: numero, ...alto };
}
