// @vitest-environment node
// DO COMEÇO AO FIM SEM MOUSE, num Chrome de verdade: abrir, achar uma palavra, grifar, comentar, mudar a cor, desfazer,
// preencher a ficha, exportar, juntar mudando a ordem, apagar uma página, cobrir um dado e imprimir. Aqui só há teclas, e
// cada coisa feita é dita ao leitor de tela.
import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { foco, servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas(14_330)), 120_000);
afterAll(() => telas?.fechar());

/** Aperta a tecla até o foco chegar em quem tem este nome. */
async function ate(p: Page, nome: RegExp, tecla = "Tab", maximo = 60) {
  const caminho: string[] = [];
  for (let i = 0; i < maximo; i++) {
    const agora = await foco(p);
    if (nome.test(agora)) return;
    caminho.push(agora.slice(0, 40));
    await p.keyboard.press(tecla);
  }
  throw new Error(`Com "${tecla}" não cheguei a ${nome}. Passei por: ${caminho.join(" | ")}`);
}
const teclas = async (p: Page, ...quais: string[]) => {
  for (const t of quais) await p.keyboard.press(t);
};
async function espera(p: Page, oque: string, ler: () => Promise<string>, serve: (agora: string) => boolean) {
  let agora = "";
  for (let i = 0; i < 160; i++) {
    if (serve((agora = await ler()))) return;
    await p.waitForTimeout(50);
  }
  throw new Error(`Esperei ${oque}, e ficou "${agora}"`);
}
/** Espera o foco chegar sozinho: algo abriu ou fechou. */
const focou = (p: Page, nome: RegExp) => espera(p, `o foco em ${nome}`, () => foco(p), (agora) => nome.test(agora));
/** O que o leitor de tela diz. */
const disse = (p: Page, texto: string) =>
  espera(
    p,
    `ouvir "${texto}"`,
    () => p.evaluate(() => [...document.querySelectorAll("[role=status], [role=alert]")].filter((x) => !x.closest("[inert]")).map((x) => x.textContent).join(" | ")),
    (agora) => agora.includes(texto),
  );

const NAS_FOLHAS = /^Páginas de /;
async function abrir(pdf: string) {
  const p = await telas.abrir(`pdf=${pdf}`);
  await ate(p, /^Escolher|^Abrir PDF/);
  await p.keyboard.press("Enter");
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  await focou(p, NAS_FOLHAS);
  return p;
}
/** O Tab para na barra uma vez só; dali, as setas. */
async function naBarra(p: Page, nome: RegExp) {
  const nela = () => p.evaluate(() => !!document.activeElement?.closest("[role=toolbar]"));
  for (let i = 0; i < 60 && !(await nela()); i++) await p.keyboard.press("Tab");
  await ate(p, nome, "ArrowRight", 25);
}
async function naFerramenta(p: Page, nome: RegExp) {
  await naBarra(p, /^Mais$/);
  await p.keyboard.press("Enter");
  await ate(p, /^Ferramentas/, "ArrowDown", 15);
  await p.keyboard.press("ArrowRight");
  await focou(p, /…/);
  await ate(p, nome, "ArrowDown", 15);
  await p.keyboard.press("Enter");
}

it.concurrent("abre, acha uma palavra, grifa, comenta, muda a cor, desfaz e exporta", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");

  await p.keyboard.press("Control+f");
  await p.keyboard.type("rúcula");
  await disse(p, "1 de 2");
  await p.keyboard.press("Enter");
  await disse(p, "2 de 2");
  await disse(p, "Página 4 de 6");
  await p.keyboard.press("Escape");
  await focou(p, NAS_FOLHAS);

  // A seleção começa na palavra que se achou, e não na primeira da tela.
  await p.keyboard.press("Shift+ArrowRight");
  await disse(p, "Rúcula selecionado");
  await p.keyboard.press("Control+Shift+ArrowRight");
  await disse(p, "15 selecionado");
  await p.keyboard.press("Enter");
  await focou(p, /^Amarelo$/);
  await p.keyboard.press("Enter");
  await disse(p, "Grifo amarelo");
  await focou(p, NAS_FOLHAS);

  await ate(p, /^Grifo amarelo: Rúcula/);
  await p.keyboard.press("Enter");
  await focou(p, /^Comentário$/);
  await p.keyboard.type("Plantar na sombra");
  await ate(p, /^Rosa$/);
  await p.keyboard.press("Enter");
  await disse(p, "Grifo rosa");
  await p.keyboard.press("Escape");
  await focou(p, NAS_FOLHAS);
  await p.keyboard.press("Control+z");
  await disse(p, "Desfeito");
  await ate(p, /^Grifo amarelo: Rúcula.*Plantar na sombra/);

  await naBarra(p, /^Anotações, 1$/);
  await p.keyboard.press("Enter");
  await ate(p, /^Exportar/);
  await p.keyboard.press("Enter");
  await focou(p, /^PDF com as anotações/);
  await p.keyboard.press("End");
  await focou(p, /^Copiar tudo/);
  await p.keyboard.press("Enter");
  await disse(p, "Anotações copiadas");
  await p.context().close();
});

it.concurrent("preenche a ficha", { timeout: 60_000 }, async () => {
  const p = await abrir("ficha.pdf");
  await ate(p, /^Nome completo$/);
  await p.keyboard.type("Ana Lua");
  await ate(p, /^Manhã$/);
  await teclas(p, "Space", "ArrowRight");
  await focou(p, /^Tarde$/);
  await ate(p, /^Serrote$/);
  await p.keyboard.press("Space");
  await ate(p, /^Forma de pagamento$/);
  await p.keyboard.press("ArrowDown");
  await focou(p, /^Nada escolhido$/);
  await teclas(p, "ArrowDown", "Enter");
  await focou(p, /^Forma de pagamento$/);
  await disse(p, "Faltam 10 campos");
  expect(await p.locator("[aria-label='Nome completo']").first().inputValue()).toBe("Ana Lua");
  await p.context().close();
});

it.concurrent("junta dois PDFs, com o segundo na frente", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");
  await naFerramenta(p, /^Juntar com/);
  // O botão principal ainda está desligado: quem segura o foco é a tela.
  await focou(p, /^Juntar PDFs$/);
  const janela = p.waitForEvent("filechooser");
  await ate(p, /^Adicionar/);
  await p.keyboard.press("Enter");
  await (await janela).setFiles(fileURLToPath(new URL("../../testes/pdfs/colunas.pdf", import.meta.url)));
  await p.getByRole("button", { name: "colunas, 2 de 2" }).waitFor();
  await ate(p, /^colunas, 2 de 2/);
  await p.keyboard.press("Control+ArrowLeft");
  await disse(p, "colunas: 1 de 2");
  await focou(p, /^colunas, 1 de 2/);
  await ate(p, /^Juntar num PDF só$/);
  await p.keyboard.press("Enter");
  await focou(p, /^Abrir/);
  await disse(p, "colunas e mais 1.pdf. 7 páginas");
  await p.context().close();
});

it.concurrent("apaga uma página, muda outra de lugar e salva", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");
  await naFerramenta(p, /^Organizar/);
  await focou(p, /^Página \d, horta/);
  await p.keyboard.press("Control+ArrowRight");
  await disse(p, " de 6");
  await p.keyboard.press("Delete");
  await disse(p, "Página apagada");
  await p.keyboard.press("Control+z");
  await disse(p, "Desfeito");
  await ate(p, /^Salvar uma cópia/);
  await p.keyboard.press("Enter");
  await disse(p, "está pronto");
  await p.context().close();
});

it.concurrent("cobre um dado: a palavra, todos os de um tipo e uma área", { timeout: 60_000 }, async () => {
  const p = await abrir("dia-a-dia/contrato.pdf");
  await naFerramenta(p, /^Cobrir/);
  await focou(p, /^Cobrir dados$/);
  await p.locator("[data-i]").first().waitFor();
  await ate(p, /^CONTRATO$/);
  await teclas(p, "ArrowRight", "Space");
  await ate(p, /^Palavras$/);
  await p.keyboard.press("ArrowRight");
  await ate(p, /^Pôr uma tarja na página 1$/, "Shift+Tab");
  await p.keyboard.press("Enter");
  await focou(p, /^Tirar esta tarja$/);
  await teclas(p, "ArrowDown", "Shift+ArrowRight");
  await ate(p, /^Cobrir 2 trechos$/);
  await ate(p, /^Tirar esta tarja$/, "Shift+Tab");
  await p.keyboard.press("Enter");
  // A tarja saiu com o botão dela: o foco não se perde.
  await focou(p, /^Pôr uma tarja na página 1$/);
  await ate(p, /^Cobrir 1 trecho$/);
  await p.context().close();
});

it.concurrent("imprime, e volta para a leitura", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");
  await p.keyboard.press("Control+p");
  await p.getByRole("main", { name: "Imprimir" }).waitFor();
  await ate(p, /^Frente e verso$/);
  await p.keyboard.press("Space");
  await ate(p, /^Imprimir$/);
  await p.keyboard.press("Enter");
  await disse(p, "Enviado para");
  await focou(p, NAS_FOLHAS);
  await p.context().close();
});

it.concurrent("marca uma área e escreve na página", { timeout: 60_000 }, async () => {
  const p = await abrir("horta.pdf");
  await naBarra(p, /^Selecionar área$/);
  await p.keyboard.press("Enter");
  await focou(p, /^Área selecionada$/);
  await teclas(p, "ArrowDown", "Enter");
  await focou(p, /^Amarelo$/);
  await p.keyboard.press("Enter");
  await disse(p, "Área em amarelo");
  await naBarra(p, /^Escrever$/);
  await p.keyboard.press("Enter");
  await p.keyboard.type("Regar cedo");
  await p.keyboard.press("Escape");
  await focou(p, /^Texto na página: Regar cedo/);
  await p.context().close();
});
