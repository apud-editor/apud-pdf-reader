// @vitest-environment node
// AS MEDIDAS DO INÍCIO COM POUCOS PDFs num Chrome de verdade: o cartaz não muda de altura, os três andares cabem na janela
// sem rolar, e o jardim nunca passa por baixo do texto. Os PDFs são os de `prova/de-mentira.ts`.
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

async function medir(pedido: string, width: number, height: number, lateral: "aberta" | "fina" = "aberta") {
  const pagina = await telas.abrir(pedido, { largura: width, altura: height });
  await pagina.getByRole("button", { name: /^(Começar|Continuar) a ler/ }).waitFor();
  if (lateral === "fina") await pagina.getByRole("button", { name: "Recolher a barra lateral" }).click();
  const medidas = await pagina.evaluate(() => {
    const main = document.querySelector("main")!;
    const caixa = (x?: Element | null) => x?.getBoundingClientRect();
    const botao = (nome: string) => main.querySelector(`button[aria-label^="${nome}"]`);
    const titulo = [...main.querySelectorAll("h2")].find((h) => /Arraste/.test(h.textContent!));
    const pecas = [...(titulo?.closest("section")!.querySelectorAll("svg[viewBox='0 0 1290 560'] > g") ?? [])].map((g) => caixa(g)!).filter((c) => c.width);
    const cartoes = [...main.querySelectorAll("section button")].filter((b) => b.querySelector("svg[viewBox='0 0 72 72']")).map((b) => caixa(b)!);
    return {
      cartaz: caixa(botao("Começar a ler") ?? botao("Continuar a ler"))!.height,
      faixa: caixa(botao("Escolher um PDF"))?.height,
      rola: main.scrollHeight - main.clientHeight,
      // Quanto sobra entre o texto e a abelha ou a flor que está mais à esquerda. O voo pode ser cortado.
      folga: titulo && pecas.length ? Math.min(...pecas.map((c) => c.left)) - caixa(titulo)!.right : undefined,
      fileiras: new Set(cartoes.map((c) => c.top)).size,
      cartao: cartoes[0]?.height,
      nomes: [...main.querySelectorAll("li button > span:nth-child(2)")].map((n) => n.getBoundingClientRect().height),
    };
  });
  await pagina.context().close();
  expect(telas.erros).toEqual([]);
  return medidas;
}

it("com um PDF, os três andares cabem em 1278 × 754 sem rolar, com a barra lateral aberta ou não", async () => {
  for (const lateral of ["aberta", "fina"] as const)
    expect(await medir("abertos=1", 1278, 754, lateral), lateral).toMatchObject({ cartaz: 300, faixa: 120, rola: 0, fileiras: 1, cartao: 106 });
});

it("o cartaz tem sempre a mesma altura", async () => {
  const casos = ["abertos=1&parou=2", "abertos=1&paginas=1", "abertos=3", "abertos=6", "estante=cheia"];
  const alturas = await Promise.all(casos.map((c) => medir(c, 1278, 754)));
  expect(alturas.map((m) => m.cartaz)).toEqual(casos.map(() => 300));
  expect(alturas.map((m) => m.faixa)).toEqual([120, 120, 120, undefined, undefined]);
});

it("em janela estreita, três cartões por fileira, e o jardim não chega ao texto", async () => {
  const medidas = await Promise.all([800, 900, 960, 1000, 1100, 1278].map((l) => medir("abertos=1", l, 600)));
  expect(medidas.map((m) => m.fileiras)).toEqual([2, 2, 2, 2, 2, 1]);
  for (const m of medidas) {
    expect(m.folga ?? 0).toBeGreaterThanOrEqual(0);
    expect(m.rola).toBeGreaterThan(0);
  }
});

it("nos Recentes, o nome em duas linhas não se espreme quando tem o fio embaixo", async () => {
  const { nomes } = await medir("abertos=2", 1278, 754);
  // "Manual da máquina de lavar": duas linhas de 14 px, a 1,35.
  expect(nomes[0]).toBeGreaterThan(37);
});

// Com o mouse de verdade: o clique vai para quem está por cima naquele ponto, e não para quem o teste nomeia.
it("a estrela favorita com o mouse, sem abrir o PDF: no cartaz, com e sem a capa, e nos Recentes", async () => {
  for (const [pedido, qual] of [["abertos=3&parou=2", 0], ["abertos=3&paginas=1", 0], ["abertos=3&parou=2", 1]] as const) {
    const pagina = await telas.abrir(pedido, { largura: 1278, altura: 754 });
    const cartaz = pagina.getByRole("button", { name: /^(Começar|Continuar) a ler/ });
    await cartaz.waitFor();
    // A página ao lado chega depois, e na página 1 a estrela muda de lugar com ela.
    await pagina.locator("main h2 ~ span:last-child > img").waitFor({ state: "attached" });
    const estrela = pagina.getByRole("button", { name: /^(Favoritar|Tirar dos favoritos): / }).nth(qual);
    const antes = await estrela.getAttribute("aria-label");
    // Primeiro em cima dela, depois o clique: é com o mouse por cima que a capa sobe.
    const { x, y, width, height } = (await estrela.boundingBox())!;
    await pagina.mouse.move(x + width / 2, y + height / 2, { steps: 4 });
    await pagina.waitForTimeout(300);
    await pagina.mouse.down();
    await pagina.mouse.up();
    await expect.poll(() => estrela.getAttribute("aria-label"), { message: `${pedido} ${qual}` }).not.toBe(antes);
    expect(await cartaz.isVisible(), `${pedido} ${qual}: abriu o PDF`).toBe(true);
    await pagina.context().close();
  }
  expect(telas.erros).toEqual([]);
});
