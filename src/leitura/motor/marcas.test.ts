// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ItemDoSumario } from "../../contratos/pdf.ts";
import { semMarcas } from "./marcas.ts";
import { motorDosTestes, pdfDeProva } from "./para-testes.ts";

const item = (titulo: string, ...filhos: ItemDoSumario[]): ItemDoSumario => ({ titulo, lugar: { pagina: 1 }, filhos });

describe("as marcas do Word e do Google Docs no sumário", () => {
  it("um sumário só de marcas fica vazio", () => {
    const marcas = ["_Toc12345", "_Ref987", "_Hlk45902232", "_Hlt1", "_GoBack", "_gjdgxs", "_heading=h.3znysh7", "_30j0zll"];
    expect(semMarcas(marcas.map((t) => item(t)))).toEqual([]);
  });

  it("no meio de títulos de verdade, somem só as marcas, e o que estava dentro de uma sobe um nível", () => {
    const sumario = [item("_gjdgxs", item("Introdução", item("_Hlk45902232"), item("O vaso"))), item("Método", item("_1fob9te", item("A rega"))), item("_30j0zll")];
    expect(semMarcas(sumario)).toEqual([item("Introdução", item("O vaso")), item("Método", item("A rega"))]);
  });

  it("sem nenhuma marca certa, nada muda: um nome com traço baixo pode ser um título", () => {
    const sumario = [item("_thread", item("__init__")), item("_select")];
    expect(semMarcas(sumario)).toEqual(sumario);
  });

  it("marcas-do-word.pdf: o motor entrega o sumário vazio", async () => {
    const pdf = await (await motorDosTestes()).abrir(pdfDeProva("marcas-do-word.pdf"));
    expect(await pdf.sumario()).toEqual([]);
    await pdf.fechar();
  });
});
