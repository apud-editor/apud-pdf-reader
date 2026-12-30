// @vitest-environment node
// ATUALIZAR COM ALGO PELA METADE, num Chrome de verdade e no programa inteiro: o que se grava sozinho é gravado, e o que
// só a pessoa pode decidir segura a instalação, com o motivo na tela. A ordem e o disco estão em atualizador.test.tsx.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servirTelas, type Telas } from "../moldura/prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(async () => {
  expect(telas.erros).toEqual([]);
  await telas.fechar();
});

const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const item = (p: Page, name: string | RegExp) => p.getByRole("menuitem", { name }).click();
const aviso = (p: Page) => p.locator("[data-aviso]");
/** O que se lê quando nada segurou: no navegador, é até aqui que se vai. */
const INSTALOU = "no navegador não se instala a 0.1.700";

/** Quem salva sempre. A pergunta de quem não salva está em src/anotacoes/pagina/perguntar.chrome.test.ts. */
const SEMPRE = { escolhas: { salvar: "sempre" } } as const;

async function ler(pdf = "horta.pdf", caso = "nova") {
  const p = await telas.abrir(`pdf=${pdf}&atualizacao=${caso}`, SEMPRE);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector("[data-texto-da-pagina='1'] span");
  return p;
}
const naFerramenta = async (p: Page, nome: RegExp) => {
  await botao(p, "Mais").click();
  await item(p, "Ferramentas");
  await item(p, nome);
};
/** Espera o programa achar a versão nova e clica no "Atualizar" do aviso. */
async function atualizar(p: Page) {
  await aviso(p).getByText("Há uma versão nova do Apud PDF Reader").waitFor();
  await aviso(p).getByRole("button", { name: "Atualizar" }).click();
}
const diz = (p: Page, texto: string) => aviso(p).getByText(texto).waitFor();

it.concurrent("um comentário pela metade é gravado, e continua lá", async () => {
  const p = await ler();
  await p.locator("[data-texto-da-pagina='1'] span").first().dblclick();
  await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: /Comentar/ }).click();
  const campo = p.getByRole("dialog", { name: "Anotação" }).getByRole("textbox");
  await campo.fill("Regar às se");
  await atualizar(p);
  await diz(p, INSTALOU);
  await botao(p, /^Anotações/).click();
  await p.getByText("Regar às se").filter({ visible: true }).first().waitFor();
});

it.concurrent("a ficha preenchida é gravada", async () => {
  const p = await telas.abrir("pdf=ficha.pdf&atualizacao=nova", SEMPRE);
  await botao(p, "Abrir outro PDF").click();
  const campo = p.locator("[data-folha] input:not([type=checkbox], [type=radio])").first();
  await campo.fill("Joana");
  await atualizar(p);
  await diz(p, INSTALOU);
  expect(await campo.inputValue()).toBe("Joana");
});

it.concurrent("a anotação começada no painel segura a instalação", async () => {
  const p = await ler();
  await botao(p, /^Anotações/).click();
  await botao(p, /Anotar$/).click();
  await p.getByRole("textbox", { name: "Nova anotação" }).fill("Comprar terra");
  await atualizar(p);
  await diz(p, "O programa não foi atualizado. Falta salvar a anotação que você começou em “horta”.");
  await botao(p, "Salvar").click();
  await botao(p, "Tentar de novo").click();
  await diz(p, INSTALOU);
});

it.concurrent("as páginas organizadas e não salvas seguram a instalação", async () => {
  const p = await ler();
  await naFerramenta(p, /Organizar páginas/);
  await botao(p, /^Página 1, horta/).click();
  await p.keyboard.press("Delete");
  await atualizar(p);
  await diz(p, "O programa não foi atualizado. Falta salvar as páginas que você organizou em “horta”.");
});

it.concurrent("uma ferramenta no meio segura a instalação, e sair dela solta", async () => {
  const p = await ler();
  await naFerramenta(p, /Dividir/);
  await atualizar(p);
  await diz(p, "O programa não foi atualizado. Falta terminar “Dividir”, ou sair dessa ferramenta.");
  await botao(p, "Ferramentas").click();
  await botao(p, "Tentar de novo").click();
  await diz(p, INSTALOU);
});

it.concurrent("uma impressão no meio segura a instalação", async () => {
  const p = await ler("horta.pdf", "devagar");
  await atualizar(p);
  await botao(p, "Imprimir").click();
  await diz(p, "O programa não foi atualizado. Falta imprimir, ou sair da impressão.");
  await p.getByRole("main", { name: "Imprimir" }).getByRole("button", { name: "Voltar à leitura" }).click();
  await botao(p, "Tentar de novo").click();
  await diz(p, INSTALOU);
});

it.concurrent("a janela da cópia, aberta enquanto a versão nova desce, segura a instalação", async () => {
  const p = await ler("horta.pdf", "devagar");
  await atualizar(p);
  await botao(p, "Mais").click();
  await item(p, /Salvar uma cópia/);
  await p.getByRole("dialog").waitFor();
  await diz(p, "O programa não foi atualizado. Falta terminar o que está na janela aberta.");
  expect(await p.getByRole("dialog").getByRole("textbox").inputValue()).toBe("horta (cópia)");
});

it.concurrent("quem não recebe versões de teste não vê nada delas", async () => {
  const [pessoa, teste] = await Promise.all([telas.abrir("pdf=horta.pdf"), telas.abrir("pdf=horta.pdf&testes=sim")]);
  for (const [p, sim] of [[pessoa, 0], [teste, 1]] as const) {
    await botao(p, "Configurações").click();
    await p.getByText(/^Versão/).waitFor();
    await p.waitForTimeout(300);
    expect(await p.getByText("Recebe versões de teste").count()).toBe(sim);
    // O ponto entre os dois é só desenho: na janela estreita, não pode sobrar solto no fim da linha.
    expect(await p.getByText(/^Versão/).innerText()).not.toContain("·");
    await botao(p, "Abrir outro PDF").click();
    await p.waitForSelector("[data-texto-da-pagina='1'] span");
    await botao(p, "Mais").click();
    await p.getByRole("menuitem", { name: /Imprimir|Salvar uma cópia/ }).first().waitFor();
    expect(await p.getByRole("menuitem", { name: "Medir este PDF" }).count()).toBe(sim);
  }
});

it.concurrent("em Configurações: procurar, a resposta, e o andamento até atualizar", async () => {
  const p = await telas.abrir("atualizacao=devagar");
  await botao(p, "Configurações").click();
  await botao(p, "Procurar atualização").click();
  await botao(p, "Atualizar para a 0.1.700").click();
  await p.getByText(/^Baixando: [1-9]\d*%$/).waitFor();
  await diz(p, INSTALOU);
  await botao(p, "Atualizar para a 0.1.700").waitFor();

  const fora = await telas.abrir("atualizacao=sem-internet");
  await botao(fora, "Configurações").click();
  await botao(fora, "Procurar atualização").click();
  await fora.getByText("Não consegui procurar: confira a internet").first().waitFor();
  await botao(fora, "Procurar de novo").waitFor();

  const emDia = await telas.abrir();
  await botao(emDia, "Configurações").click();
  await botao(emDia, "Procurar atualização").click();
  await emDia.getByText("Você tem a versão mais nova").first().waitFor();
});
