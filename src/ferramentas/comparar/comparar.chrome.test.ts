// @vitest-environment node
// COMPARAR DO COMEÇO AO FIM, no programa inteiro e num Chrome de verdade: as marcas caem em cima das palavras certas, os
// dois lados vão juntos ao lugar, e quem não vê as cores também sabe o que saiu e o que entrou.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const PRAZO = { timeout: 60_000 };
type Jeito = Parameters<Telas["abrir"]>[1];

async function comparar(antigo: string, novo: string, jeito?: Jeito, lados = 2) {
  const p = await telas.abrir("", jeito);
  await p.getByRole("button", { name: "Ferramentas" }).first().click();
  await p.getByRole("main").getByRole("button", { name: "Comparar dois PDFs" }).click();
  for (const [lugar, nome] of [["O antigo", antigo], ["O novo", novo]] as const) {
    const [escolha] = await Promise.all([p.waitForEvent("filechooser"), p.getByRole("button", { name: `Escolher PDF… ${lugar}` }).click()]);
    await escolha.setFiles(`testes/pdfs/${nome}.pdf`);
  }
  await p.getByRole("button", { name: "Comparar", exact: true }).click();
  await painel(p).waitFor();
  await parada(p, lados);
  return p;
}
const painel = (p: Page) => p.getByRole("region", { name: "Mudanças" });
const itens = async (p: Page) => (await painel(p).getByRole("listitem").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
const NA_VEZ = "[data-lado] [data-jeito][data-atual]";
/** Espera as folhas pararem, com a marca da vez já desenhada nos `lados` em que ela existe. Numa máquina lenta isso demora. */
async function parada(p: Page, lados = 2) {
  const onde = () => p.evaluate((q) => [...document.querySelectorAll(q)].map((m) => [m.closest("[data-lado]")!.getAttribute("aria-label"), m.getBoundingClientRect().top] as const), NA_VEZ);
  let antes = "";
  await expect
    .poll(async () => {
      const agora = await onde();
      const parou = JSON.stringify(agora) === antes;
      antes = JSON.stringify(agora);
      return parou && new Set(agora.map(([lado]) => lado)).size;
    }, { timeout: 20_000, interval: 250 })
    .toBe(lados);
}

/** O texto que está debaixo das marcas da mudança em que a pessoa está, em cada lado, e a altura delas na tela. */
const debaixo = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll("[data-lado]")].map((lado) => {
      const marcas = [...lado.querySelectorAll("[data-jeito][data-atual]")].map((m) => m.getBoundingClientRect());
      const letras: string[] = [];
      for (const span of lado.querySelectorAll("[data-texto-da-pagina] span")) {
        const no = span.firstChild;
        if (!(no instanceof Text)) continue;
        for (let i = 0; i < no.length; i++) {
          const faixa = document.createRange();
          faixa.setStart(no, i);
          faixa.setEnd(no, i + 1);
          const r = faixa.getBoundingClientRect();
          const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
          if (marcas.some((m) => x > m.left && x < m.right && y > m.top && y < m.bottom)) letras.push(no.data[i]!);
        }
      }
      return { texto: letras.join("").replace(/\s+/g, " ").trim(), alto: marcas.length ? Math.round(Math.min(...marcas.map((m) => m.top))) : null, janela: lado.querySelector("[data-foco]")!.getBoundingClientRect().top };
    }),
  );

it("um valor trocado: a marca está em cima dele nos dois, na mesma altura, e o F8 leva ao próximo", PRAZO, async () => {
  const p = await comparar("comparar/contrato", "comparar/valor");
  expect(await itens(p)).toEqual(["p. 1 1.500,00 (mil e quinhentos virou 1.800,00 (mil e oitocentos", "p. 1 dez virou quinze"]);
  const [antigo, novo] = await debaixo(p);
  expect([antigo!.texto, novo!.texto]).toEqual(["1.500,00 (mil e quinhentos", "1.800,00 (mil e oitocentos"]);
  expect(Math.abs(antigo!.alto! - novo!.alto!)).toBeLessThan(3);
  expect(antigo!.alto! - antigo!.janela).toBeGreaterThan(40);
  await p.keyboard.press("F8");
  await parada(p);
  expect((await debaixo(p)).map((l) => l.texto)).toEqual(["dez", "quinze"]);
  await p.keyboard.press("Shift+F8");
  await parada(p);
  expect((await debaixo(p)).map((l) => l.texto)).toEqual(["1.500,00 (mil e quinhentos", "1.800,00 (mil e oitocentos"]);
  await p.context().close();
});

it("o que mudou de lugar aparece nos dois lados, cada um na sua página, e daí em diante eles rolam juntos", PRAZO, async () => {
  const p = await comparar("comparar/contrato", "comparar/mudou-de-lugar", { largura: 1000, altura: 700 });
  const vistos = await debaixo(p);
  expect(vistos.map((l) => l.texto)).toEqual(["19.2. Quem mudar de endereço avisará o outro em até sete dias.", "3.3. Quem mudar de endereço avisará o outro em até sete dias."]);
  expect(Math.abs(vistos[0]!.alto! - vistos[1]!.alto!)).toBeLessThan(3);
  const rolagem = () => p.evaluate(() => [...document.querySelectorAll("[data-lado] [data-foco]")].map((x) => Math.round(x.scrollTop)));
  const antes = await rolagem();
  await p.locator("[data-lado] [data-foco]").first().hover();
  await p.mouse.wheel(0, 200);
  await parada(p);
  const andou = (await rolagem()).map((y, i) => y - antes[i]!);
  expect(andou[0]).toBeGreaterThan(100);
  // Não é o mesmo tanto: quem manda são os pontos dos dois que se correspondem.
  expect(Math.abs(andou[0]! - andou[1]!)).toBeLessThan(40);
  // Nada sai para fora da janela com o painel aberto.
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await p.context().close();
});

it("com um tema de contraste do Windows, o risco e o sublinhado continuam à vista", PRAZO, async () => {
  const p = await comparar("comparar/contrato", "comparar/valor", { altoContraste: "escuro" });
  const tracos = await p.evaluate(() =>
    [...document.querySelectorAll("[data-lado]")].map((lado) => {
      const marca = lado.querySelector("[data-jeito][data-atual]")!;
      const { borderBottomWidth, borderBottomStyle, borderBottomColor, bottom, height } = getComputedStyle(marca, "::after");
      const folha = getComputedStyle(marca.closest("[data-folha]")!).backgroundColor;
      return { largo: parseFloat(borderBottomWidth) >= 1, estilo: borderBottomStyle, some: borderBottomColor === folha || borderBottomColor.endsWith(", 0)"), noMeio: parseFloat(bottom) > parseFloat(height) + 1 };
    }),
  );
  expect(tracos).toEqual([
    { largo: true, estilo: "solid", some: false, noMeio: true },
    { largo: true, estilo: "solid", some: false, noMeio: false },
  ]);
  await p.context().close();
});

it("uma linha riscada e um valor em outra coluna: o contorno e o tracejado ficam em cima deles, e a lista diz o que foi", PRAZO, async () => {
  const p = await comparar("comparar/disfarces/riscada-antigo", "comparar/disfarces/riscada-novo");
  expect(await itens(p)).toEqual(["p. 1 Está riscado no novo: A multa por atraso é de dois por cento ao mês."]);
  expect((await debaixo(p)).map((l) => l.texto)).toEqual(Array(2).fill("A multa por atraso é de dois por cento ao mês."));
  await p.context().close();
  const outro = await comparar("comparar/disfarces/coluna-antigo", "comparar/disfarces/coluna-novo", { largura: 1000, altura: 700 });
  expect(await itens(outro)).toEqual(["p. 1 Mudou de coluna: 450,00"]);
  expect((await debaixo(outro)).map((l) => l.texto)).toEqual(["450,00", "450,00"]);
  await outro.context().close();
});

it("escaneado contra digital: o texto se reconhece antes, e só a palavra trocada aparece", PRAZO, async () => {
  const p = await comparar("comparar/curto-antigo", "comparar/curto-escaneado");
  await expect.poll(() => itens(p)).toEqual(["O novo é escaneado, e alguma palavra pode ter sido lida errado", "As figuras: não foram comparadas", "p. 1 trinta virou vinte"]);
  expect((await debaixo(p))[0]!.texto).toBe("trinta");
  await p.context().close();
});

it("os dois escaneados: o recado de reconhecer, da leitura que ficou embaixo, não cobre o painel", PRAZO, async () => {
  const p = await comparar("comparar/disfarces/escaneado-em-branco-antigo", "comparar/disfarces/escaneado-em-branco-novo", { largura: 1000, altura: 700 });
  // Só se sabe que é escaneado um pouco depois de abrir.
  await p.waitForTimeout(2500);
  const recados = await p.locator("[data-recados] > *").evaluateAll((rs) => rs.filter((r) => r.getBoundingClientRect().width > 0).map((r) => r.textContent));
  expect(recados).toEqual([]);
  // De volta à leitura, ele está lá, e serve.
  await p.getByRole("button", { name: "Ver um só" }).click();
  await p.locator("[data-recados]").getByText("As páginas são imagens").first().waitFor();
  await p.context().close();
});

it("igual só se diz quando tudo se leu", PRAZO, async () => {
  const [igual, deOutraLetra] = await Promise.all([comparar("comparar/contrato", "comparar/salvo-de-novo", {}, 0), comparar("comparar/contrato", "comparar/letra-e-margens", {}, 0)]);
  await painel(igual).getByText("O texto dos dois é igual.").waitFor();
  // Com outra letra e outras margens, só as palavras se compararam: a tela diz isso, e não diz que é igual.
  await painel(deOutraLetra).getByText("As palavras dos dois são as mesmas.").waitFor();
  expect(await itens(deOutraLetra)).toEqual(["O novo tem outra letra ou outro arranjo, e só as palavras foram comparadas"]);
  const faltou = await comparar("horta", "pagina-estragada", { largura: 1000, altura: 700 }, 1);
  // A caixa aparece inteira logo ao abrir, mesmo com um item comprido embaixo dela.
  const caixa = painel(faltou).getByRole("region", { name: "Ficou fora da comparação" });
  expect(await caixa.evaluate((c) => c.getBoundingClientRect().top - c.parentElement!.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  await painel(faltou).getByText("O novo, p. 4: não abriu").waitFor();
  expect((await itens(faltou)).slice(1).map((t) => t.replace(/(Saiu: .{6}).*(?=Pode)/, "$1… "))).toEqual(["p. 5 do antigo e p. 4 do novo Saiu: A rega… Pode estar na página que não se leu.", "p. 6 do antigo e p. 4 do novo Saiu: Quando… Pode estar na página que não se leu."]);
  for (const p of [deOutraLetra, faltou]) expect(await painel(p).getByText(/igual/).count()).toBe(0);
  await Promise.all([igual, deOutraLetra, faltou].map((p) => p.context().close()));
});
