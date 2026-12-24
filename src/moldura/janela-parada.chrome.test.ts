// @vitest-environment node
// A JANELA NÃO DESLIZA: no Windows, rolar além do fim com o touchpad puxava o programa inteiro e deixava uma faixa cinza.
// O puxão não se repete num Chrome sem tela, então aqui se confere o que o desliga (o Chrome só olha o `html`) e que não
// há o que rolar na janela, enquanto o que rola por dentro continua rolando.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const janela = (p: Page) =>
  p.evaluate(() => {
    const raiz = document.documentElement;
    const { overscrollBehaviorX: x, overscrollBehaviorY: y } = getComputedStyle(raiz);
    return { x, y, sobraDeLado: raiz.scrollWidth - raiz.clientWidth, sobraEmbaixo: raiz.scrollHeight - raiz.clientHeight };
  });
const PARADA = { x: "none", y: "none", sobraDeLado: 0, sobraEmbaixo: 0 };

it("no Início e nas Ferramentas, a janela fica parada e o conteúdo do Início ainda rola", { timeout: 60_000 }, async () => {
  const p = await telas.abrir("estante=cheia", { altura: 600 });
  await p.getByText("Continuar a ler").first().waitFor();
  expect(await janela(p)).toEqual(PARADA);
  await p.mouse.move(640, 400);
  await p.mouse.wheel(0, 500);
  await p.waitForFunction(() => [...document.querySelectorAll("*")].some((e) => e.scrollTop > 0 && e !== document.documentElement));
  expect(await p.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
  await p.getByRole("button", { name: "Ferramentas", exact: true }).first().click();
  await p.getByRole("heading", { name: "Ferramentas" }).first().waitFor();
  expect(await janela(p)).toEqual(PARADA);
  await p.context().close();
});

it("na leitura, a janela fica parada", { timeout: 60_000 }, async () => {
  const p = await telas.abrir("pdf=horta.pdf");
  await p.getByRole("button", { name: "Abrir outro PDF", exact: true }).first().click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  expect(await janela(p)).toEqual(PARADA);
  await p.context().close();
});
