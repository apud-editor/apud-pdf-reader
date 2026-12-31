// @vitest-environment node
// A JANELA "NOVA ASSINATURA" num Chrome de verdade: a foto sem o papel, o desenho e o nome digitado. As fotos são inventadas
// (testes/fotos/LEIA-ME.md).
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../../moldura/prova/exame.ts";
import { FOLGA } from "./letras.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const jeito = (p: Page, nome: string) => p.getByRole("radio", { name: nome }).check({ force: true });

async function noAssinar(p: Page) {
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: "Ferramentas" }).click();
  await p.getByRole("menuitem", { name: "Assinar…" }).click();
  await p.getByRole("navigation", { name: "Páginas do PDF" }).waitFor();
}
async function naJanela(qual = "Assinatura…") {
  const p = await telas.abrir("pdf=dia-a-dia/contrato.pdf");
  await noAssinar(p);
  await botao(p, qual).click();
  return p;
}
async function usarFoto(p: Page, bytes: Buffer, name = "foto.jpg") {
  await jeito(p, "Usar uma foto");
  const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, /^Escolher/).click()]);
  await escolha.setFiles({ name, mimeType: "image/jpeg", buffer: bytes });
}
/** A imagem que ficou: o tamanho, a cor, e quanto há de tinta em cada beirada e no todo. */
const olhar = (p: Page, onde: string) =>
  p.locator(onde).evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const [largura, altura] = [img.naturalWidth, img.naturalHeight];
    const pincel = Object.assign(document.createElement("canvas"), { width: largura, height: altura }).getContext("2d")!;
    pincel.drawImage(img, 0, 0);
    const { data } = pincel.getImageData(0, 0, largura, altura);
    let [cheios, forte] = [0, 0];
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]! > 127) cheios++;
      if (data[i]! > data[forte + 3]!) forte = i - 3;
    }
    return { largura, altura, cheios: cheios / (largura * altura), cor: [...data.slice(forte, forte + 3)] };
  });
const DA_FOTO = "[role=dialog] img";
const foto = (nome: string) => readFileSync(`testes/fotos/${nome}.jpg`);
const perto = (n: number, folga = 6) => ({ asymmetricMatch: (x: unknown) => Math.abs((x as number) - n) <= folga });

it.concurrent.each([
  ["1-boa", 969, 308, true],
  ["2-sombra", 969, 308, true],
  ["3-lapis-amarelada", 964, 303, false],
  ["4-mesa", 969, 308, false],
  ["5-pauta", 969, 308, true],
] as const)("a foto %s dá a assinatura inteira, sem sombra, mesa, linhas nem pontinhos", { timeout: 60_000 }, async (nome, largura, altura, azul) => {
  const p = await naJanela();
  await usarFoto(p, foto(nome));
  const { cor, cheios, ...tamanho } = await olhar(p, DA_FOTO);
  expect(tamanho).toEqual({ largura: perto(largura), altura: perto(altura) });
  // Um pedaço de sombra ou de mesa encheria a imagem.
  expect([cheios > 0.02, cheios < 0.12]).toEqual([true, true]);
  // Azul onde a caneta é azul; o lápis e a caneta preta saem escuros, sem a cor da luz.
  const [r, g, b] = cor as [number, number, number];
  if (azul) expect(b - r).toBeGreaterThan(30);
  else expect([Math.max(r, g, b) - Math.min(r, g, b) < 24, r < 110]).toEqual([true, true]);
  await p.context().close();
});

it("uma foto deitada pela câmera sai em pé, e a vazia diz o que fazer", { timeout: 60_000 }, async () => {
  const p = await naJanela("Rubrica…");
  // O que o celular escreve no começo do arquivo quando a pessoa o segura em pé: "gire 90° para a direita".
  const exif = Buffer.from("ffe1002245786966000049492a00080000000100120103000100000006000000000000000000", "hex").subarray(0, 36);
  const boa = foto("1-boa");
  await usarFoto(p, Buffer.concat([boa.subarray(0, 2), exif, boa.subarray(2)]));
  expect(await olhar(p, DA_FOTO)).toMatchObject({ largura: perto(308), altura: perto(969) });
  await usarFoto(p, foto("6-vazia"));
  await p.getByText("Não encontrei a rubrica nesta foto. Tire outra, num papel branco e com mais luz.").waitFor();
  expect(await botao(p, "Pôr na página").isDisabled()).toBe(true);
  await usarFoto(p, Buffer.from("isto não é uma foto"));
  await p.getByRole("dialog").getByText("estragada").waitFor();
  await p.context().close();
});

it("desenhar: o traço sai liso, um ponto vale, e Ctrl+Z tira só o último", { timeout: 60_000 }, async () => {
  const p = await naJanela();
  const papel = p.getByRole("img", { name: "Lugar de desenhar a assinatura" });
  const { x, y } = (await papel.boundingBox())!;
  const usar = botao(p, "Pôr na página");
  expect(await usar.isDisabled()).toBe(true);
  await p.mouse.move(x + 100, y + 100);
  await p.mouse.down();
  for (let i = 1; i <= 40; i++) await p.mouse.move(x + 100 + 5 * i, y + 100 + 40 * Math.sin(i / 4));
  await p.mouse.up();
  await p.mouse.click(x + 200, y + 30);
  await p.mouse.click(x + 400, y + 30);
  const tracos = papel.locator("path");
  expect(await tracos.count()).toBe(3);
  await p.keyboard.press("Control+z");
  expect(await tracos.count()).toBe(2);
  expect(await tracos.first().getAttribute("d")).toContain("Q");
  await botao(p, "Tinta preta").click();
  await usar.click();
  // Rente ao que se riscou: da onda ao pingo, e nada do ponto que se desfez.
  const { largura, altura, cor } = await olhar(p, "[data-posta] img");
  expect([largura / altura, cor]).toEqual([perto(203 / 113, 0.05), [0x26, 0x26, 0x26]]);

  // Na página, o mouse a leva para outro lugar, e um canto muda o tamanho na proporção.
  const posta = p.locator("[data-posta]");
  const onde = async () => (await posta.boundingBox())!;
  const puxar = async (de: { x: number; y: number }, dx: number, dy: number) => {
    await p.mouse.move(de.x, de.y);
    await p.mouse.down();
    await p.mouse.move(de.x + dx, de.y + dy, { steps: 4 });
    await p.mouse.up();
  };
  const antes = await onde();
  await puxar({ x: antes.x + antes.width / 2, y: antes.y + antes.height / 2 }, -60, 40);
  const levada = await onde();
  expect([levada.x - antes.x, levada.y - antes.y, levada.width]).toEqual([-60, 40, antes.width].map((n) => perto(n, 1)));
  const canto = (await p.locator("[data-canto='1 1']").boundingBox())!;
  await puxar({ x: canto.x + 12, y: canto.y + 12 }, antes.width / 2, antes.height / 2);
  const maior = await onde();
  expect([maior.x, maior.y, maior.width, maior.height]).toEqual([levada.x, levada.y, antes.width * 1.5, antes.height * 1.5].map((n) => perto(n, 1.5)));
  await p.context().close();
});

it("digitar: nas três letras, o nome aparece inteiro, e o que vai para a página é o que se via", { timeout: 60_000 }, async () => {
  const p = await naJanela();
  await jeito(p, "Digitar");
  const letras = p.getByRole("radiogroup", { name: "Letra" });
  /** O miolo de cada cartão, sem a moldura dele. */
  const cartoes = async () => {
    const fotos: string[] = [];
    for (const cartao of await letras.locator("label").all()) {
      const r = (await cartao.boundingBox())!;
      fotos.push((await p.screenshot({ clip: { x: r.x + 4, y: r.y + 4, width: r.width - 8, height: r.height - 8 } })).toString("base64"));
    }
    return fotos;
  };
  for (const nome of ["Jô", "Fernão Gonçalves de Albuquerque y Figueiroa Júnior", "Ünal Győző Şahin"]) {
    await p.getByLabel("Seu nome").fill(nome);
    await p.waitForFunction((n) => [...document.querySelectorAll("[role=radiogroup] text")].filter((t) => t.textContent === n).length === 3, nome);
    // O que sai da caixa da letra seria cortado: solto, o desenho tem de ser o mesmo. No GitHub, que acerta as letras aos
    // pontos da tela, a ponta do "J" já se cortou.
    const antes = await cartoes();
    const solto = await p.addStyleTag({ content: "[role=radiogroup] * { overflow: visible }" });
    expect(await cartoes(), nome).toEqual(antes);
    await solto.evaluate((e) => (e as Element).remove());
  }
  await p.getByLabel("Seu nome").fill("Joana Prates");
  await p.getByRole("radio", { name: "Letra 1" }).check({ force: true });
  const visto = await letras.locator("svg").first().evaluate((s: SVGSVGElement, folga) => (s.viewBox.baseVal.width - folga) / (s.viewBox.baseVal.height - folga), 2 * FOLGA);
  await botao(p, "Pôr na página").click();
  const { largura, altura } = await olhar(p, "[data-posta] img");
  expect(largura / altura).toEqual(perto(visto, 0.05));
  // A rubrica já começa pelas iniciais.
  await botao(p, "Rubrica…").click();
  await jeito(p, "Digitar");
  expect(await p.getByLabel("Suas iniciais").inputValue()).toBe("JP");
  await p.context().close();
});

it("guardada, está lá quando o programa abre de novo; sem guardar, não", { timeout: 60_000 }, async () => {
  const p = await naJanela();
  await usarFoto(p, foto("1-boa"));
  await botao(p, "Pôr na página").click();
  await botao(p, "Rubrica…").click();
  await jeito(p, "Digitar");
  await p.getByLabel("Suas iniciais").fill("JP");
  await p.getByRole("checkbox", { name: /^Guardar/ }).uncheck({ force: true });
  await botao(p, "Pôr na página").click();
  await botao(p, "Pôr a rubrica na página").waitFor();
  const guardado = await p.evaluate(() => ({ rubrica: localStorage.getItem("leitor:rubrica"), tamanho: localStorage.getItem("leitor:assinatura")!.length }));
  // Os dois lugares, juntos, têm de caber nos 5 MB do navegador com folga.
  expect([guardado.rubrica, guardado.tamanho < 150_000]).toEqual([null, true]);
  await p.reload();
  await p.waitForSelector("[role=tab]");
  await noAssinar(p);
  await botao(p, "Pôr a assinatura na página").waitFor();
  expect(await botao(p, "Rubrica…").isVisible()).toBe(true);
  expect(telas.erros).toEqual([]);
  await p.context().close();
});

it("feita enquanto o PDF ainda abre, a assinatura espera por ele e vai para a página", { timeout: 60_000 }, async () => {
  const p = await telas.abrir("pdf=dia-a-dia/contrato.pdf");
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  let abrir!: () => void;
  const aberto = new Promise<void>((r) => (abrir = r));
  await p.route("**/*.pdf", async (rota) => (await aberto, rota.continue()));
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: "Ferramentas" }).click();
  await p.getByRole("menuitem", { name: "Assinar…" }).click();
  await botao(p, "Assinatura…").click();
  await jeito(p, "Digitar");
  await p.getByLabel("Seu nome").fill("Joana Prates");
  await p.waitForSelector("[role=radiogroup] text");
  await botao(p, "Pôr na página").click();
  await botao(p, "Nova assinatura…").waitFor();
  expect(await p.getByRole("navigation", { name: "Páginas do PDF" }).count()).toBe(0);
  abrir();
  await p.locator("[data-posta]").waitFor();
  expect(await p.locator("[data-posta]").count()).toBe(1);
  await p.context().close();
});

it("com uma assinatura guardada, o painel não rola para o lado, nem com o Windows em 150%", { timeout: 60_000 }, async () => {
  const p = await telas.abrir("pdf=dia-a-dia/contrato.pdf", { ampliado: 1.5 });
  await noAssinar(p);
  await botao(p, "Assinatura…").click();
  await jeito(p, "Digitar");
  await p.getByLabel("Seu nome").fill("Joana Prates");
  await p.waitForSelector("[role=radiogroup] text");
  await botao(p, "Pôr na página").click();
  await botao(p, "Apagar").waitFor();
  const sobra = await botao(p, "Apagar").evaluate((e) => {
    let rola = e.parentElement!;
    while (!["auto", "scroll"].includes(getComputedStyle(rola).overflowX)) rola = rola.parentElement!;
    return rola.scrollWidth - rola.clientWidth;
  });
  expect(sobra).toBe(0);
  await p.context().close();
});
