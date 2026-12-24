import { expect, it } from "vitest";
import { mudarEscolhas } from "../../configuracoes/escolhas.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { leituraDeMentira } from "../pagina/para-testes.ts";
import { anotar, mudar } from "./acoes.ts";

it("a nota nova leva o nome das Configurações, e a que já existia fica com o dela", () => {
  const leitura = leituraDeMentira() as unknown as Leitura;
  const semNome = anotar(leitura, "comprar terra", null);
  mudarEscolhas({ nome: "João Conceição" });
  const comNome = anotar(leitura, "regar", 2);
  expect([semNome.autor, comNome.autor]).toEqual(["", "João Conceição"]);
  mudar(leitura, semNome.id, (a) => ({ ...a, texto: "comprar vasos" }) as typeof a);
  expect(leitura.anotacoes.lista().find((a) => a.id === semNome.id)).toMatchObject({ autor: "", texto: "comprar vasos" });
});
