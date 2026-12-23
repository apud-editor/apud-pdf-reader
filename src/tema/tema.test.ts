import { expect, it } from "vitest";
import { lerGuardada, mudarAparencia, temaNaTela } from "./tema.ts";

it("sem nada guardado, ou com algo que não serve, vale o de sempre", () => {
  const padrao = { tema: "claro", pagina: "branca" };
  for (const texto of [null, "", "{", "3", '{"tema":"roxo"}']) expect(lerGuardada(texto)).toEqual(padrao);
  expect(lerGuardada('{"tema":"escuro"}')).toEqual({ tema: "escuro", pagina: "branca" });
});

it("igual ao Windows segue o Windows; claro e escuro, não", () => {
  expect(temaNaTela({ tema: "windows", pagina: "branca" }, true)).toBe("escuro");
  expect(temaNaTela({ tema: "windows", pagina: "branca" }, false)).toBe("claro");
  expect(temaNaTela({ tema: "claro", pagina: "branca" }, true)).toBe("claro");
});

it("mudar vale na hora, fica guardado, e o tema e a página não mexem um no outro", () => {
  mudarAparencia({ tema: "escuro" });
  mudarAparencia({ pagina: "papel" });
  expect(document.documentElement.dataset).toMatchObject({ tema: "escuro", pagina: "papel" });
  expect(lerGuardada(localStorage.getItem("leitor:aparencia"))).toEqual({ tema: "escuro", pagina: "papel" });
});
