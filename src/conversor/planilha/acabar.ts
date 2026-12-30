// A SEGUNDA METADE DO CAMINHO, para o Excel. Não usa nada da janela.
import type { ExcelPronto } from "../../contratos/conversor.ts";
import type { Resto } from "../acabar.ts";
import { semRepetir } from "../entender/index.ts";
import type { PaginaSeparada } from "../entender/separar.ts";
import { planilhar } from "./tabelas.ts";
import { escreverExcel } from "./xlsx.ts";

export async function acabarPlanilha(paginas: PaginaSeparada[], { sobre, conferir, juntas }: Resto): Promise<ExcelPronto> {
  const achadas = planilhar(paginas, sobre, conferir);
  return { arquivo: achadas.tabelas.length ? escreverExcel(achadas.tabelas, juntas) : null, tabelas: achadas.tabelas.length, conferir: semRepetir(achadas.conferir) };
}
