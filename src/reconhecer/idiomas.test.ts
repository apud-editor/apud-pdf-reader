import { expect, it } from "vitest";
import { idiomaDo } from "./idiomas.ts";

it("o idioma que o PDF diz ter; sem dizer, português", () => {
  expect(["pt-BR", "en", "ES_ar", " fr-CA ", "de", "", null, undefined].map(idiomaDo)).toEqual(["por", "eng", "spa", "fra", "por", "por", "por", "por"]);
});
