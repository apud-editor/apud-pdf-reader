// A CÓPIA DO PDF QUE ESTÁ ABERTO: vale o que está na tela, e não só o que já se gravou.
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { perguntaAntesDeSalvar } from "../configuracoes/escolhas.ts";
import type { Leitura } from "../encaixes/index.ts";
import { salvarCopia, type CopiaSalva, type ParaCopiar } from "../ponte/copia.ts";
import { foiRemontado } from "./remontado.ts";

/** Se uma gravação está no meio, espera por ela, mas não muito: o disco pode estar preso. */
const ESPERA = 3000;

/** Rejeita como `salvarCopia`. É esta que as outras partes chamam (a "PDF com as anotações…", da 3e). */
export async function copiarDaLeitura(leitura: Leitura, qual: Pick<ParaCopiar, "pasta" | "nome" | "anotacoes" | "parar">): Promise<CopiaSalva> {
  const { pdf, caminho } = leitura;
  const loja = leitura.anotacoes instanceof LojaDaAba ? leitura.anotacoes : null;
  // Em "perguntar", só há uma gravação no meio se a pessoa mandou salvar. Aqui não se manda.
  if (loja?.estado() === "gravando") await Promise.race([perguntaAntesDeSalvar() ? loja.assentar() : loja.tentarDeNovo(), new Promise((r) => setTimeout(r, ESPERA))]);
  qual.parar?.throwIfAborted();
  const { faltam, faltamNaMemoria } = loja?.paraCopiar() ?? { faltam: [], faltamNaMemoria: [] };
  return salvarCopia(caminho, loja?.senha ?? "", {
    ...qual,
    faltam,
    marca: loja?.marca() || undefined,
    daMemoria: pdf.bytes && (async () => ({ pdf: await pdf.bytes!(), faltam: faltamNaMemoria })),
    soDaMemoria: foiRemontado(pdf),
  });
}
