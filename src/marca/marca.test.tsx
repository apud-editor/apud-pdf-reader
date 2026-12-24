import { expect, it } from "vitest";
import { mostrar } from "../pecas/para-testes.tsx";
import { Abelha, qualAbelha } from "./Abelha.tsx";
import { vestir } from "./desenho.tsx";
import { Flor } from "./Flor.tsx";
import { JardimDeitado } from "./Jardim.tsx";
import florInteira from "./desenhos/flor.svg?raw";

it("cada tamanho usa o desenho feito para ele", () => {
  expect([16, 24, 25, 47, 48, 200].map(qualAbelha)).toEqual(["pequena", "pequena", "media", "media", "grande", "grande"]);
});

it("as cores vêm do tema, e não do arquivo", () => {
  mostrar(
    <>
      <Abelha tamanho={26} titulo="Apud PDF Reader" />
      <Flor />
      <Flor estado="cena" />
      <Flor estado="nao-deu-certo" />
      <JardimDeitado />
    </>,
  );
  expect(document.body.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  expect(document.querySelector("[role=img]")!.getAttribute("aria-label")).toBe("Apud PDF Reader");
});

it("um desenho trocado por outro com mais ou menos cores não passa calado", () => {
  expect(() => vestir(florInteira, ["var(--mel)"])).toThrow(/mais cores/);
  expect(() => vestir(florInteira, Array<string>(50).fill("var(--mel)"))).toThrow(/o combinado são 50/);
});

it("o quadro da flor vai até a ponta das pétalas de baixo", () => {
  expect(florInteira).toContain('viewBox="-356 -356 712 690"');
});
