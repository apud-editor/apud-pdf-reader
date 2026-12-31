// @vitest-environment node
// AS TELAS PRINCIPAIS num Chrome de verdade: tudo tem nome, o nome tem o que está escrito, nenhum clique é menor que
// 24 × 24 px, e o Tab nunca para em algo coberto, fora da vista ou sem sinal de foco.
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { examinar, percorrer, servirTelas, type Telas } from "./prova/exame.ts";

let telas: Telas;
beforeAll(async () => void (telas = await servirTelas()), 120_000);
afterAll(() => telas?.fechar());

const NA_FRENTE = "[role=tabpanel]:not([inert])";
const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const item = (p: Page, name: string | RegExp) => p.getByRole("menuitem", { name }).click();

async function ler(pdf = "horta.pdf", pronto = "[data-texto-da-pagina='1'] span") {
  const p = await telas.abrir(`pdf=${pdf}`);
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector(pronto);
  await p.waitForTimeout(300);
  return p;
}
async function naFerramenta(nome: RegExp, pdf?: string) {
  const p = await ler(pdf);
  await botao(p, "Mais").click();
  await item(p, "Ferramentas");
  await item(p, nome);
  await p.waitForTimeout(500);
  return p;
}
async function exemplo(errado: boolean) {
  const p = await naFerramenta(/Exemplo/);
  if (errado) await p.getByText("Dar errado na página 2").click();
  await botao(p, "Fazer o exemplo").click();
  return p;
}
async function comWords(...nomes: string[]) {
  const p = await telas.abrir();
  await p.getByRole("link", { name: "Ferramentas" }).or(botao(p, "Ferramentas")).first().click();
  await p.getByRole("main").getByRole("button", { name: /^Word.em.PDF/ }).click();
  const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, "Escolher arquivo…").click()]);
  await escolha.setFiles(nomes.map((n) => `testes/words/${n}`));
  await p.getByText(/^Word, \d+ KB$/).first().waitFor();
  return p;
}
async function comparar(...nomes: string[]) {
  const p = await telas.abrir();
  await botao(p, "Ferramentas").click();
  await p.getByRole("main").getByRole("button", { name: "Comparar dois PDFs" }).click();
  for (const [i, nome] of nomes.entries()) {
    const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, `Escolher PDF… ${i ? "O novo" : "O antigo"}`).click()]);
    await escolha.setFiles(`testes/pdfs/comparar/${nome}.pdf`);
    await p.locator(`[data-lugar="${i}"]`).getByText(/^\d+ páginas/).waitFor();
  }
  return p;
}
async function digitar(p: Page) {
  await botao(p, "Assinatura…").click();
  await p.getByRole("radio", { name: "Digitar" }).check({ force: true });
  await p.getByLabel("Seu nome").fill("Joana Prates");
  await p.waitForSelector("[role=radiogroup] text");
}
async function comEstragado(nome: string) {
  const p = await telas.abrir();
  await p.getByRole("link", { name: "Ferramentas" }).or(botao(p, "Ferramentas")).first().click();
  await p.getByRole("main").getByRole("button", { name: /^Consertar.PDF/ }).click();
  const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, "Escolher PDF…").click()]);
  await escolha.setFiles(`testes/pdfs/${nome}`);
  await botao(p, "Consertar").click();
  return p;
}
async function emPdfA(...nomes: string[]) {
  const p = await telas.abrir();
  await p.getByRole("link", { name: "Ferramentas" }).or(botao(p, "Ferramentas")).first().click();
  await p.getByRole("main").getByRole("button", { name: /^Converter.em.PDF\/A/ }).click();
  const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, "Escolher PDFs…").or(botao(p, "Escolher PDF…")).first().click()]);
  await escolha.setFiles(nomes.map((n) => `testes/pdfs/pdf-a/${n}`));
  await botao(p, "Converter em PDF/A").click();
  return p;
}
async function comAssinatura() {
  const p = await naFerramenta(/Assinar/, "dia-a-dia/contrato.pdf");
  await digitar(p);
  await botao(p, "Pôr na página").click();
  await p.locator("[data-barrinha]").waitFor();
  return p;
}
async function doisAbertos(pedido = "") {
  const p = await ler(`colunas.pdf${pedido}`);
  await p.evaluate(() => history.replaceState(0, "", "?pdf=horta.pdf"));
  await botao(p, "Abrir outro PDF").click();
  await p.waitForSelector(`${NA_FRENTE} [data-texto-da-pagina='1'] span`);
  return p;
}
/** Grifa a primeira palavra do PDF que está na frente. */
async function grifar(p: Page) {
  await p.locator(`${NA_FRENTE} [data-texto-da-pagina='1'] span`).first().dblclick();
  await p.getByRole("toolbar", { name: "Trecho selecionado" }).getByRole("button", { name: "Amarelo" }).click();
}

const TELAS: Record<string, () => Promise<Page>> = {
  "o Início cheio": () => telas.abrir("estante=cheia"),
  "o Início com poucos PDFs": () => telas.abrir("abertos=3"),
  "o Início em lista": async () => {
    const p = await telas.abrir("estante=cheia");
    await botao(p, "Em lista").click();
    return p;
  },
  "a primeira vez": () => telas.abrir(),
  "Ferramentas": async () => {
    const p = await telas.abrir();
    await botao(p, "Ferramentas").click();
    return p;
  },
  "as Configurações": async () => {
    const p = await telas.abrir();
    await botao(p, "Configurações").click();
    await botao(p, "Tornar o leitor padrão…").waitFor();
    return p;
  },
  "as Configurações, com a versão nova achada": async () => {
    const p = await telas.abrir("atualizacao=nova&testes=sim");
    await botao(p, "Configurações").click();
    await botao(p, "Procurar atualização").click();
    await botao(p, "Atualizar para a 0.1.700").waitFor();
    return p;
  },
  "o aviso de versão nova": async () => {
    const p = await telas.abrir("estante=cheia&atualizacao=nova");
    await p.locator("[data-aviso]").getByRole("button", { name: "Atualizar" }).waitFor();
    return p;
  },
  "a leitura": () => ler(),
  "a leitura com os dois painéis": async () => {
    const p = await ler();
    await botao(p, "Páginas e sumário").click();
    await botao(p, /^Anotações/).click();
    return p;
  },
  "as respostas, no painel e no cartão": async () => {
    const p = await ler("respostas.pdf");
    await botao(p, /^Anotações/).click();
    await botao(p, /^Resposta de Rui Torres/).click();
    // O trecho na página, e não a linha dele no painel.
    await p.locator("[data-folha='2'] button[aria-label*='Resposta de Ana Prado']").first().focus();
    await p.keyboard.press("Enter");
    await p.getByRole("dialog", { name: "Anotação" }).getByRole("list", { name: "Respostas" }).waitFor();
    return p;
  },
  "Procurar": async () => {
    const p = await ler();
    await p.keyboard.press("Control+f");
    await p.keyboard.type("terra");
    await p.getByRole("dialog").getByText(/^\d+ de \d+$/).first().waitFor();
    return p;
  },
  "Aparência": async () => {
    const p = await ler();
    await botao(p, "Aparência").click();
    return p;
  },
  "o menu Mais, com as ferramentas": async () => {
    const p = await ler();
    await botao(p, "Mais").click();
    await item(p, "Ferramentas");
    return p;
  },
  "a ficha": () => ler("ficha.pdf"),
  "a senha": () => ler("senha.pdf", "input[type=password]"),
  "o PDF que não abre": () => ler("estragado.pdf", "main [role=alert]"),
  "Imprimir": async () => {
    const p = await ler();
    await botao(p, "Imprimir").click();
    await p.getByRole("main", { name: "Imprimir" }).waitFor();
    await p.waitForTimeout(500);
    return p;
  },
  "Salvar uma cópia": async () => {
    const p = await ler();
    await botao(p, "Mais").click();
    await item(p, /Salvar uma cópia/);
    await p.getByRole("dialog").waitFor();
    return p;
  },
  "a pergunta ao fechar um PDF": async () => {
    const p = await ler();
    await grifar(p);
    await p.keyboard.press("Control+w");
    await p.getByRole("dialog", { name: /^Salvar as alterações em “horta”/ }).waitFor();
    return p;
  },
  "a pergunta sobre vários PDFs": async () => {
    const p = await doisAbertos("&atualizacao=nova");
    await grifar(p);
    await p.getByRole("tab", { name: /colunas/ }).click();
    await p.waitForSelector(`${NA_FRENTE} [data-texto-da-pagina='1'] span`);
    await grifar(p);
    await p.locator("[data-aviso]").getByRole("button", { name: "Atualizar" }).click();
    await p.getByRole("dialog", { name: "Salvar as alterações em 2 PDFs?" }).waitFor();
    return p;
  },
  "o que voltou depois de uma queda": async () => {
    const p = await ler();
    await grifar(p);
    await p.waitForFunction(() => Object.keys(sessionStorage).some((c) => c.startsWith("rascunho:")));
    await p.reload();
    await p.waitForSelector("[role=tab]");
    if (!(await p.locator("[data-folha]").count())) await botao(p, "Abrir outro PDF").click();
    await p.locator("[data-aviso]").getByRole("button", { name: "Descartar" }).waitFor();
    return p;
  },
  "dois PDFs lado a lado": async () => {
    const p = await doisAbertos();
    await botao(p, "Mais").click();
    await item(p, /ao lado/);
    await p.getByRole("dialog").getByRole("button", { name: /colunas/ }).click();
    await p.getByRole("heading", { name: "Dois PDFs lado a lado" }).waitFor();
    await p.waitForTimeout(500);
    return p;
  },
  "Organizar páginas": () => naFerramenta(/Organizar páginas/),
  "Juntar, com um PDF": () => naFerramenta(/Juntar com outro/),
  "Dividir, com um PDF": () => naFerramenta(/Dividir/),
  "Cobrir dados, com um PDF": async () => {
    const p = await naFerramenta(/Cobrir/, "dia-a-dia/contrato.pdf");
    await p.locator("[data-i]").first().waitFor();
    return p;
  },
  "Assinar, com a assinatura na página": async () => {
    const p = await comAssinatura();
    await p.getByRole("checkbox", { name: "Rubricar as outras páginas" }).waitFor();
    return p;
  },
  "Marca-d'água": async () => {
    const p = await naFerramenta(/marca-d'água/, "dia-a-dia/contrato.pdf");
    await p.locator("[data-marca]").first().waitFor();
    return p;
  },
  "Marca-d'água, com uma imagem": async () => {
    const p = await naFerramenta(/marca-d'água/, "dia-a-dia/contrato.pdf");
    await p.getByRole("radio", { name: "Imagem" }).check({ force: true });
    const [escolha] = await Promise.all([p.waitForEvent("filechooser"), botao(p, "Escolher imagem…").click()]);
    await escolha.setFiles("testes/fotos/1-boa.jpg");
    await botao(p, "Escolher outra…").waitFor();
    return p;
  },
  "Nova assinatura": async () => {
    const p = await naFerramenta(/Assinar/, "dia-a-dia/contrato.pdf");
    await botao(p, "Assinatura…").click();
    await p.getByRole("dialog").waitFor();
    return p;
  },
  "Nova assinatura, digitada": async () => {
    const p = await naFerramenta(/Assinar/, "dia-a-dia/contrato.pdf");
    await digitar(p);
    return p;
  },
  "Word em PDF, com um que não dá": async () => {
    const p = await comWords("pao-da-tia-neusa.docx", "antigo.doc", "com-senha.docx");
    await p.getByText("Para converter um arquivo .doc antigo, é preciso ter o Word neste computador.").waitFor();
    await p.getByText("Este arquivo do Word tem senha. Tire a senha no Word e tente de novo.").waitFor();
    return p;
  },
  "Word em PDF, pronto": async () => {
    const p = await comWords("relatorio.docx");
    await botao(p, "Converter em PDF").click();
    await p.getByText("3 páginas, em Documentos › Casa", { exact: true }).waitFor();
    // Nenhuma palavra a menos: só o que ele não desenha. As letras dependem do computador que roda o teste.
    const conferir = await p.getByRole("region", { name: "Vale conferir" }).getByRole("listitem").allInnerTexts();
    expect(conferir.map((c) => c.replace(/\s+/g, " ")).filter((c) => !/^As? letras? /.test(c))).toEqual(["A figura não apareceu p. 3", "O gráfico não apareceu p. 1", "O PDF pode sair um pouco diferente do que o Word mostra"]);
    return p;
  },
  "Consertar PDF, com uma página em branco": async () => {
    const p = await comEstragado("conteudo-estragado.pdf");
    await p.getByRole("heading", { name: "5 de 6 páginas foram recuperadas. A 4 ficou em branco." }).waitFor();
    return p;
  },
  "Consertar PDF, do que está em ordem": async () => {
    const p = await comEstragado("horta.pdf");
    await p.getByRole("heading", { name: "Este PDF está em ordem." }).waitFor();
    return p;
  },
  "Consertar PDF, sem nada que se salve": async () => {
    const p = await comEstragado("estragado.pdf");
    await p.getByText("Não deu para recuperar nenhuma página.").first().waitFor();
    return p;
  },
  "Comparar, com um lugar vazio": () => comparar("contrato"),
  "Comparar, com um escaneado": async () => {
    const p = await comparar("curto-antigo", "curto-escaneado");
    await p.getByText("O novo: as páginas são imagens").waitFor();
    return p;
  },
  "as mudanças": async () => {
    const p = await comparar("contrato", "clausula-nova");
    await botao(p, "Comparar").click();
    await p.getByRole("region", { name: "Mudanças" }).waitFor();
    await p.waitForTimeout(500);
    return p;
  },
  "Converter em PDF/A, com o que vale conferir de cada um": async () => {
    const p = await emPdfA("letra-do-japao.pdf", "som-video-e-anexos.pdf");
    await p.getByRole("heading", { name: "Conferidos: seguem o PDF/A-2b." }).waitFor();
    return p;
  },
  "Converter em PDF/A, do que já é": async () => {
    const p = await emPdfA("do-libreoffice-a2.pdf");
    await p.getByRole("heading", { name: "Este PDF já é PDF/A." }).waitFor();
    return p;
  },
  "Converter em PDF/A, do que não tem jeito": async () => {
    const p = await emPdfA("folha-enorme.pdf");
    await p.getByRole("heading", { name: "Não deu para converter em PDF/A" }).waitFor();
    return p;
  },
  "a espera": async () => {
    const p = await exemplo(false);
    await p.getByText(/Página 1 de/).waitFor();
    return p;
  },
  "o erro": async () => {
    const p = await exemplo(true);
    await botao(p, "Tentar de novo").waitFor();
    return p;
  },
};

it.concurrent.each(Object.entries(TELAS))("%s", { timeout: 60_000 }, async (_, abrir) => {
  const p = await abrir();
  const erros = await examinar(p);
  const caminho = await percorrer(p);
  expect(caminho.nomes.length).toBeGreaterThan(2);
  expect([...erros, ...caminho.erros, ...telas.erros]).toEqual([]);
  await p.context().close();
});

it("o exame acha o que procura", { timeout: 60_000 }, async () => {
  const p = await telas.abrir();
  const antes = await examinar(p);
  await p.evaluate(() => {
    const casa = document.createElement("div");
    casa.innerHTML = `
      <main style="position:fixed;inset:200px auto auto 300px;z-index:99;background:#fff">
        <button style="width:30px;height:30px"></button>
        <button aria-label="Página 3" style="width:60px;height:30px">p. 3</button>
        <button aria-label="Fechar" style="width:14px;height:14px;padding:0;border:0"></button>
        <button aria-label="Sem sinal" style="width:30px;height:30px;outline:none"></button>
        <button aria-label="Coberto" style="width:30px;height:30px">.</button>
        <span style="display:inline-block;position:relative;left:-38px;width:40px;height:40px;vertical-align:middle;background:#fff"></span>
      </main>`;
    document.querySelector("main")!.after(casa);
  });
  const novos = (await examinar(p)).filter((e) => !antes.includes(e));
  expect(antes).toEqual([]);
  expect(novos).toEqual([
    "2 lugares principais",
    expect.stringMatching(/^sem nome: <button/),
    'o nome não tem o escrito "p 3": button "Página 3"',
    expect.stringMatching(/^clique de menos de 24 px .*"Fechar"$/),
  ]);
  expect((await percorrer(p)).erros).toEqual(['o foco não se vê: "Sem sinal"', 'o foco foi para algo coberto ou fora da vista: "Coberto"']);
  await p.context().close();
});
