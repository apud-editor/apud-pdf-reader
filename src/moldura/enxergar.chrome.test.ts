// @vitest-environment node
// QUEM ENXERGA POUCO, OU NÃO PODE VER NADA ANDAR, num Chrome de verdade: o alto contraste do Windows, a tela ampliada e o
// movimento reduzido.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
type Jeito = Parameters<Telas["abrir"]>[1];
async function ler(jeito?: Jeito) {
  const p = await telas.abrir("pdf=horta.pdf", jeito);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  return p;
}
async function naEspera(jeito?: Jeito) {
  const p = await ler(jeito);
  await botao(p, "Mais").click();
  for (const nome of ["Ferramentas", "Exemplo…"]) await p.getByRole("menuitem", { name: nome }).click();
  await botao(p, "Fazer o exemplo").click();
  await p.getByText(/Página 1 de/).waitFor();
  return p;
}

/** O texto e os desenhos dos botões que não se distinguem do que está atrás deles. O PDF e as capas têm as cores deles. */
const apagados = (p: Page) =>
  p.evaluate(() => {
    const cor = (c: string) => c.match(/[\d.]+/g)!.map(Number);
    const luz = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** O que está pintado atrás, também quando é de um vizinho: o "Fechar" mora em cima da aba, e não dentro dela. */
    const fundo = (e: Element, r: DOMRect) => {
      const pilha = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const desde = pilha.slice(Math.max(0, pilha.indexOf(e)));
      return [...desde, document.body].map((x) => cor(getComputedStyle(x).backgroundColor)).find((c) => (c[3] ?? 1) > 0.5)!;
    };
    const achados: string[] = [];
    let vistos = 0;
    for (const e of document.querySelectorAll("*")) {
      const texto = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if ((!texto && !(e.localName === "svg" && e.closest("button"))) || e.closest("[data-folha], [inert], option, :disabled, [aria-disabled=true], [data-desligado]")) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom > innerHeight || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      vistos++;
      const [a, b] = [luz(cor(getComputedStyle(e).color)), luz(fundo(e, r))];
      const contraste = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (contraste < (texto ? 4.5 : 3)) achados.push(`${contraste.toFixed(1)}: ${e.textContent!.trim() || e.closest("button")!.getAttribute("aria-label")}`);
    }
    return { achados, vistos };
  });

const EM_ALTO_CONTRASTE: Record<string, (jeito: Jeito) => Promise<Page>> = {
  "o Início": async (jeito) => {
    const p = await telas.abrir("estante=cheia", jeito);
    await botao(p, "Continuar a ler").or(p.getByText("Continuar a ler")).first().waitFor();
    return p;
  },
  "a leitura, com os painéis e a Aparência": async (jeito) => {
    const p = await ler(jeito);
    await botao(p, "Páginas e sumário").click();
    await botao(p, /^Anotações/).click();
    await botao(p, "Aparência").click();
    return p;
  },
  "a espera de uma ferramenta": naEspera,
};

for (const altoContraste of ["claro", "escuro"] as const)
  it.concurrent.each(Object.entries(EM_ALTO_CONTRASTE))(`no alto contraste ${altoContraste}, tudo se lê: %s`, { timeout: 60_000 }, async (_, abrir) => {
    const p = await abrir({ altoContraste });
    const { achados, vistos } = await apagados(p);
    expect(vistos).toBeGreaterThan(10);
    expect(achados).toEqual([]);
    await p.context().close();
  });

it.concurrent("no alto contraste, a escolhida se distingue das outras, e a página e o nome do programa continuam à vista", { timeout: 60_000 }, async () => {
  const p = await ler({ altoContraste: "escuro" });
  await botao(p, "Aparência").click();
  const fundos = await p.evaluate(() =>
    ["Branca", "Papel"].map((nome) => {
      const opcao = [...document.querySelectorAll("[role=dialog] label")].find((l) => l.textContent === nome)!;
      return getComputedStyle(opcao.querySelector("span")!).backgroundColor;
    }),
  );
  expect(fundos[0]).not.toBe(fundos[1]);
  const [doAtivo, doOutro] = await p.evaluate(() => [...document.querySelectorAll("[role=tab]")].map((t) => getComputedStyle(t.closest("[aria-selected=true]") ?? t).backgroundColor).reverse());
  expect(doAtivo).not.toBe(doOutro);
  // A folha é branca, como no PDF, mesmo com o Windows todo preto.
  const papel = await p.evaluate(() => {
    const tela = document.querySelector<HTMLCanvasElement>("[data-folha='1'] canvas")!;
    return getComputedStyle(tela).filter + " " + [...tela.getContext("2d")!.getImageData(2, tela.height - 2, 1, 1).data.slice(0, 3)].map((v) => v > 200);
  });
  expect(papel).toBe("none true,true,true");
  await p.keyboard.press("Escape");
  await p.getByRole("tab", { name: "Início" }).click();
  const marca = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--marca").trim());
  expect(marca).toBe("CanvasText");
  await p.context().close();
});

// 800 × 600 é a menor janela. Com o Windows em 150% e em 200%, sobram estes pontos dela.
it.concurrent.each([[1400], [1000], [800], [640], [533], [400]])("com %i px de largura, nada da barra fica por cima de nada", { timeout: 60_000 }, async (largura) => {
  const p = await ler({ largura, altura: Math.max(300, Math.round(largura * 0.6)) });
  const choques = await p.evaluate(() => {
    const barra = document.querySelector("[role=tabpanel]:not([inert]) [role=toolbar]")!;
    const pecas = [...barra.querySelectorAll("button, input")].map((e) => ({ nome: e.getAttribute("aria-label") ?? e.textContent!, r: e.getBoundingClientRect() })).filter((x) => x.r.width > 1);
    const ruins = pecas.filter((x) => x.r.left < 0 || x.r.right > innerWidth + 0.5 || x.r.top < 0).map((x) => `fora da janela: ${x.nome}`);
    for (const [i, a] of pecas.entries())
      for (const b of pecas.slice(i + 1))
        if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) ruins.push(`${a.nome} e ${b.nome}`);
    return { ruins, quantas: pecas.length };
  });
  expect(choques.quantas).toBeGreaterThan(10);
  expect(choques.ruins).toEqual([]);
  await p.context().close();
});

it.concurrent.each([["150%", 1.5, 1536], ["175%", 1.75, 1391]])("com o Windows em %s e um tema de contraste, a página que cabe não rola para o lado", { timeout: 60_000 }, async (_, ampliado, largura) => {
  const p = await ler({ largura, altura: 860, ampliado, altoContraste: "escuro" });
  const barras = await p.locator("[role=region][aria-label^='Páginas de']").evaluate((m: HTMLElement) => ({ doLado: m.offsetWidth > m.clientWidth, embaixo: m.offsetHeight > m.clientHeight }));
  expect(barras).toEqual({ doLado: true, embaixo: false });
  await p.context().close();
});

it.concurrent("dois PDFs lado a lado com o Windows em 150%: nenhum rola para o lado, onde quer que esteja o divisor", { timeout: 60_000 }, async () => {
  const p = await ler({ largura: 1280, altura: 720, ampliado: 1.5 });
  await p.evaluate(() => history.replaceState(0, "", "?pdf=colunas.pdf"));
  await botao(p, "Mais").click();
  await p.getByRole("menuitem", { name: "Abrir outro PDF ao lado…" }).click();
  const mesas = p.locator("[data-lado] [role=region][aria-label^='Páginas de']");
  await mesas.nth(1).locator("[data-folha]").first().waitFor();
  const divisor = p.getByRole("separator", { name: /./ }).first();
  await divisor.focus();
  const comBarra: string[] = [];
  for (let i = 0; i < 12; i++) {
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const altos = await mesas.evaluateAll((m) => (m as HTMLElement[]).map((e) => e.offsetHeight - e.clientHeight));
    if (altos.some(Boolean)) comBarra.push(`${await divisor.getAttribute("aria-valuenow")}%: ${altos}`);
    await p.keyboard.press("ArrowRight");
  }
  expect(comBarra).toEqual([]);
  await p.context().close();
});

it.concurrent("com o movimento reduzido, nada anda, e a espera ainda mostra até onde foi", { timeout: 60_000 }, async () => {
  const p = await naEspera();
  const agora = () =>
    p.evaluate(() => ({
      // As que andam sozinhas: o fio de mel da barra de leitura só se mexe com a rolagem.
      andam: document.getAnimations().filter((a) => a.playState === "running" && a.timeline === document.timeline).length,
      fio: new DOMMatrix(getComputedStyle(document.querySelector("main canvas, main img")!.closest("[style*='--feito'] *")!.parentElement!.querySelector("i")!).transform).f,
      conta: document.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow"),
    }));
  const antes = await agora();
  await p.getByText(/Página 4 de/).waitFor();
  const depois = await agora();
  expect([antes.andam, depois.andam]).toEqual([0, 0]);
  expect(depois.fio).toBeGreaterThan(antes.fio);
  expect(Number(depois.conta)).toBeGreaterThan(Number(antes.conta));
  await p.context().close();
});
