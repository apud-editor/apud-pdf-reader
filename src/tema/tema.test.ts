import { expect, it } from "vitest";
import { lerGuardada, mudarAparencia, mudarPrograma, PADRAO, temaNaTela } from "./tema.ts";

it("sem nada guardado, ou com algo que não serve, vale o de sempre", () => {
  for (const texto of [null, "", "{", "3", '{"tema":"roxo","margens":1,"juntas":3,"letra":"22"}']) expect(lerGuardada(texto)).toEqual(PADRAO);
  expect(lerGuardada('{"tema":"escuro"}')).toEqual({ ...PADRAO, tema: "escuro" });
});

it("igual ao Windows segue o Windows; claro e escuro, não", () => {
  expect(temaNaTela({ tema: "windows" }, true)).toBe("escuro");
  expect(temaNaTela({ tema: "windows" }, false)).toBe("claro");
  expect(temaNaTela({ tema: "claro" }, true)).toBe("claro");
});

it("mudar vale na hora, fica guardado, e o tema e a página não mexem um no outro", () => {
  mudarAparencia({ tema: "escuro" });
  mudarAparencia({ pagina: "papel" });
  mudarAparencia({ margens: "cortadas", juntas: 2, letra: 27 });
  expect(document.documentElement.dataset).toMatchObject({ tema: "escuro", pagina: "papel" });
  expect(lerGuardada(localStorage.getItem("leitor:aparencia"))).toEqual({ tema: "escuro", pagina: "papel", margens: "cortadas", juntas: 2, letra: 27 });
});

it("o programa escuro traz a página escura; voltar ao claro a tira, e não mexe na página papel", () => {
  const passa = (tema: "claro" | "escuro") => (mudarPrograma(tema), document.documentElement.dataset.pagina);
  mudarAparencia({ pagina: "branca" });
  expect([passa("escuro"), passa("claro")]).toEqual(["escura", "branca"]);
  mudarAparencia({ pagina: "papel" });
  expect(passa("claro")).toBe("papel");
});
