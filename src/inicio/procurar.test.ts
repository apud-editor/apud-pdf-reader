import { expect, it, vi } from "vitest";
import type { Trecho } from "../contratos/pdf.ts";
import { juntarPaginas, paginaCom, palavrasDe, procurarNosTextos, simplificar, textoDosTrechos } from "./procurar.ts";

it("não liga para maiúscula, acento, letra emendada e espaço", () => {
  expect(simplificar("Máquina  DE\nLAVAR")).toBe("maquina de lavar");
  expect(simplificar("o\ufb01cina")).toBe("oficina");
  expect(palavrasDe("  Vaso  vaso HORTA ")).toEqual(["vaso", "horta"]);
  expect(palavrasDe("   ")).toEqual([]);
});

it("acha a primeira página com todas as palavras, em qualquer ordem", () => {
  const texto = juntarPaginas(["Antes de plantar", "", "O sol da manhã", "Sol e água, de manhã"]);
  expect(paginaCom(texto, palavrasDe("manha sol"))).toBe(3);
  expect(paginaCom(texto, palavrasDe("agua sol"))).toBe(4);
  // Cada palavra numa página não conta: a pessoa procura um trecho.
  expect(paginaCom(texto, palavrasDe("plantar agua"))).toBe(0);
  expect(paginaCom(texto, [])).toBe(0);
});

it("emenda a palavra cortada no fim da linha", () => {
  const trecho = (texto: string, fimDaLinha: boolean) => ({ texto, fimDaLinha }) as Trecho;
  expect(simplificar(textoDosTrechos([trecho("a jabuti", false), trecho("ca-", true), trecho("beira madura", true)]))).toContain("jabuticabeira madura");
});

it("para quando a busca não interessa mais", async () => {
  const chaves = Array.from({ length: 100 }, (_, i) => `${i}`);
  let vale = true;
  const ler = vi.fn(async (cs: readonly string[]) => cs.map(() => "sol"));
  const achou = vi.fn(() => (vale = false));
  await procurarNosTextos(["sol"], chaves, ler, achou, () => vale);
  expect(ler).toHaveBeenCalledTimes(1);
  expect(achou).toHaveBeenCalledTimes(1);
});

it("um texto que sumiu do guardado não derruba a busca", async () => {
  const achou = vi.fn();
  await procurarNosTextos(["sol"], ["a", "b"], async () => [undefined, "o sol"], achou, () => true);
  expect(achou).toHaveBeenCalledWith([{ chave: "b", pagina: 1 }]);
});
