// "Exportar…": o que sai, com as anotações do exemplo do contrato.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import exemplo from "../../../testes/contratos/anotacoes.json";
import { CORES, codigoDaParte, type Anotacao, type Grifo, type Nota } from "../../contratos/anotacoes.ts";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { abrirWord } from "../../conversor/para-testes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { copiarDaLeitura } from "../../nada-se-perde/copiar.ts";
import { Avisos, tirarAviso } from "../../pecas/Aviso.tsx";
import { achar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { ErroAoSalvar, salvador } from "../../ponte/salvar.ts";
import { desenharPedaco } from "../area/copiar-imagem.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";
import { filtroDe } from "../painel/filtro.ts";
import { Painel } from "../painel/Painel.tsx";
import { GRIFO, TRACO } from "./cores.ts";
import { limpar, paraExportar, type Item } from "./escolhidas.ts";
import { comoMarkdown } from "./markdown.ts";
import { exportarMarkdown, exportarPdf, exportarWord } from "./saidas.ts";
import { comoHtml, comoTexto } from "./texto.ts";
import { montarWord } from "./word.ts";

vi.mock("../../leitura/comandos.ts", () => ({ useVista: () => 1, comandosDe: () => ({ voltarAPagina: async () => {}, vista: () => ({ pagina: 1, lugar: { pagina: 1 } }) }) }));
vi.mock("../../nada-se-perde/copiar.ts", () => ({ copiarDaLeitura: vi.fn() }));
vi.mock("../area/copiar-imagem.ts", () => ({ desenharPedaco: vi.fn() }));
const copiar = vi.mocked(copiarDaLeitura);
const desenhar = vi.mocked(desenharPedaco);

/** O menor PNG que existe: um ponto. */
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

const pdf = () =>
  ({
    paginas: 6,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0, cortes: [0, 0, 600, 800] }),
    texto: async () => [],
    sumario: async () => [{ titulo: "Antes de plantar", lugar: { pagina: 2 }, filhos: [] }, { titulo: "O vaso", lugar: { pagina: 3 }, filhos: [] }],
    desenhar: async () => {},
  }) as unknown as PdfAberto;
const lendo = (anotacoes: Anotacao[] = exemplo as Anotacao[]): Leitura => ({ caminho: "C:\\Casa\\Horta em vasos.pdf", nome: "Horta em vasos.pdf", pdf: pdf(), anotacoes: new LojaNaMemoria(anotacoes), escaneado: false });

const atravessa = (parte: number, trecho: string): Grifo => ({
  tipo: "grifo", id: codigoDaParte("longo", parte), autor: "", criadaEm: "2026-12-23T18:00:00Z", mudadaEm: "2026-12-23T18:00:00Z", deFora: false,
  pagina: 3 + parte, cor: "rosa", quadros: [{ x1: 76, y1: 40, x2: 200, y2: 56 }], trecho, comentario: "Os dois pedaços.",
});

const assenta = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const avisoNaTela = () => document.querySelector("[role=status] span, [role=alert] span")?.textContent;
const textoDoWord = (bytes: Uint8Array) => {
  const partes = abrirWord(bytes);
  const xml = partes.get("word/document.xml")!.toString("utf8");
  return { partes, xml, linhas: xml.replace(/<w:br\/>/g, "\n").replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<[^>]*>/g, "").split("\n").filter(Boolean) };
};
const salvos = new Map<string, Uint8Array>();

beforeEach(() => {
  salvos.clear();
  // O de verdade de mentira pede um endereço blob:, que o jsdom não dá.
  vi.spyOn(salvador, "salvar").mockImplementation(async (pasta, arquivos) =>
    arquivos.map(({ nome, bytes }) => (salvos.set(nome, bytes as Uint8Array), { caminho: `${pasta}\\${nome}`, nome })),
  );
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  desenhar.mockReset().mockResolvedValue(new Blob([PNG], { type: "image/png" }));
  copiar.mockReset().mockResolvedValue({ caminho: "C:\\Casa\\c.pdf", nome: "c.pdf", ficaram: [] });
});
afterEach(() => {
  for (const id of ["copiado", "exportando"]) act(() => tirarAviso(id));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("Copiar tudo: o trecho, a página e o comentário, na ordem do painel", async () => {
  expect(comoTexto(await paraExportar(lendo()))).toBe(
    [
      "Levar este guia para a Ana.",
      "anote a que horas o sol entra e a que horas ele sai (p. 2)\nA varanda da cozinha pega sol das 7h às 11h.\nAna: A minha pega sol à tarde. Dá no mesmo?",
      "Escolha primeiro o lugar (p. 2)\nSó comentado:\nsem marca-texto.",
      "comprar terra (p. 2)",
      "Área marcada (p. 3)\nMostrar para a Ana.",
      "gire um pouco a cada semana (p. 6)",
    ].join("\n\n"),
  );
});

it("com formatação: a cor do grifo, o sublinhado, as linhas do comentário e nada que vire comando", async () => {
  const html = comoHtml(await paraExportar(lendo()));
  expect(html).toContain('<span style="background-color:#cfe8ca">anote a que horas o sol entra e a que horas ele sai</span> (p. 2)');
  expect(html).toContain("<u>gire um pouco a cada semana</u> (p. 6)");
  expect(html).toContain("Só comentado:<br>sem marca-texto.");
  const maldosa: Nota = { ...(exemplo[5] as Nota), texto: '<img src=x onerror="a()"> & cia' };
  expect(comoHtml(await paraExportar(lendo([maldosa])))).toBe('<p style="margin:12pt 0 0">&lt;img src=x onerror="a()"&gt; &amp; cia</p>');
});

it("só sai o que o filtro deixa aparecer", async () => {
  const leitura = lendo();
  filtroDe(leitura).mudar(() => "comentadas");
  expect((await paraExportar(leitura)).flatMap((p) => p.itens.map((i) => i.anotacao.id))).toEqual(["a1", "a2", "a4"]);
});

it("o trecho que atravessa páginas sai uma vez só, inteiro, na primeira", async () => {
  const leitura = lendo([atravessa(2, "e termina na outra"), atravessa(1, "começa numa página")]);
  const partes = await paraExportar(leitura);
  expect(partes.map((p) => [p.pagina, p.itens.length])).toEqual([[4, 1]]);
  expect(comoTexto(partes)).toBe("começa numa página e termina na outra (p. 4–5)\nOs dois pedaços.");
});

it("o Word: o nome no alto, um título de verdade por página, a cor do grifo, o comentário embaixo e a área como imagem", async () => {
  const a = exemplo[3] as Anotacao;
  const partes = await paraExportar(lendo([...(exemplo as Anotacao[]), atravessa(1, "começa numa página"), atravessa(2, "e termina na outra")]));
  const bytes = new Uint8Array(await montarWord({ titulo: "Horta em vasos", partes, imagens: new Map([[a.id, { dados: PNG, largura: 900, altura: 450 }]]) }));
  const { partes: dentro, xml, linhas } = textoDoWord(bytes);
  expect(linhas).toEqual([
    "Horta em vasos",
    "Sobre o PDF",
    "Levar este guia para a Ana.",
    "Antes de plantar\tp. 2",
    "anote a que horas o sol entra e a que horas ele sai",
    "A varanda da cozinha pega sol das 7h às 11h.",
    "Ana: A minha pega sol à tarde. Dá no mesmo?",
    "Escolha primeiro o lugar",
    "Só comentado:\nsem marca-texto.".split("\n")[0],
    "sem marca-texto.",
    "comprar terra",
    "O vaso\tp. 3",
    "Mostrar para a Ana.",
    "O vaso\tp. 4",
    "começa numa página e termina na outra",
    "Os dois pedaços.",
    "O vaso\tp. 6",
    "gire um pouco a cada semana",
  ]);
  expect(xml.match(/<w:pStyle w:val="Heading1"\/>/g)).toHaveLength(5);
  expect(xml).toContain('w:fill="cfe8ca"');
  expect(xml).toContain('<w:u w:val="single"/>');
  expect([...dentro.keys()].filter((n) => n.startsWith("word/media/"))).toHaveLength(1);
  // A figura mais larga que o texto encolhe até as margens, sem deformar: cabem 8872 vigésimos de ponto, 591,5 px.
  const [, cx, cy] = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(xml)!;
  expect(Number(cx) / 9525).toBeCloseTo(591.5, 0);
  expect(Number(cx) / Number(cy)).toBeCloseTo(2, 2);
});

it("as respostas vão embaixo do comentário, com o nome de quem escreveu, ao copiar e no Word", async () => {
  const [a, r] = [exemplo[0] as Grifo, exemplo[6] as Nota];
  const respostas = [r, { ...r, id: "outra", autor: "", criadaEm: "2026-12-30T10:00:00Z", texto: "<b>Nem</b> uma\nnem outra." }];
  const partes = await paraExportar(lendo([...respostas.reverse(), a]));
  expect(partes.flatMap((p) => p.itens)).toHaveLength(1);
  expect(comoTexto(partes)).toBe(`${a.trecho} (p. 2)\n${a.comentario}\nAna: ${r.texto}\nSem nome: <b>Nem</b> uma\nnem outra.`);
  expect(comoHtml(partes)).toContain(`<p style="margin:2pt 0 0 36pt"><b>Ana:</b> ${r.texto}</p><p style="margin:2pt 0 0 36pt"><b>Sem nome:</b> &lt;b&gt;Nem&lt;/b&gt; uma<br>nem outra.</p>`);
  const { xml } = textoDoWord(new Uint8Array(await montarWord({ titulo: "x", partes, imagens: new Map() })));
  const estilos = [...xml.matchAll(/<w:pStyle w:val="(\w+)"\/>/g)].map((m) => m[1]);
  expect(estilos).toEqual(["Title", "Heading1", "Trecho", "Comentario", "Resposta", "Resposta"]);
  expect(xml).toMatch(/<w:b\/>.*?Ana: /);

  // Quem não leva o comentário não leva as respostas.
  const leitura = lendo();
  filtroDe(leitura).mudar(() => "sublinhado");
  expect(comoTexto(await paraExportar(leitura))).toBe("gire um pouco a cada semana (p. 6)");
});

it("o Markdown: nas formas do Apud, com a página no fim do trecho e cada capítulo uma vez", async () => {
  const partes = await paraExportar(lendo([...(exemplo as Anotacao[]), atravessa(1, "começa numa página"), atravessa(2, "e termina na outra")]));
  expect(comoMarkdown("Horta em vasos", partes)).toBe(String.raw`# Horta em vasos

Levar este guia para a Ana.

## Antes de plantar

> anote a que horas o sol entra e a que horas ele sai (p. 2)

Comentário: A varanda da cozinha pega sol das 7h às 11h.\
**Ana:** A minha pega sol à tarde. Dá no mesmo?

> Escolha primeiro o lugar (p. 2)

Comentário: Só comentado:\
sem marca-texto.

comprar terra (p. 2)

## O vaso

Área marcada (p. 3)\
Mostrar para a Ana.

> começa numa página e termina na outra (p. 4–5)

Comentário: Os dois pedaços.

> gire um pouco a cada semana (p. 6)
`);
});

it("no Markdown, um grifo de texto desconhecido não vira citação, e a resposta sem comentário vai com o nome", () => {
  const com = (item: Partial<Item>) => comoMarkdown("x", [{ pagina: 2, capitulo: null, itens: [{ anotacao: { ...(exemplo[0] as Grifo), comentario: "" }, trecho: "", ate: 2, respostas: [], ...item }] }]);
  expect(com({})).toBe("# x\n\nTrecho da página (p. 2)\n");
  expect(com({ trecho: "a", respostas: [exemplo[6] as Nota] })).toBe("# x\n\n> a (p. 2)\n\nComentário: **Ana:** A minha pega sol à tarde. Dá no mesmo?\n");
  // Juntos no mesmo parágrafo, os dois "R$" abririam e fechariam uma fórmula.
  expect(com({ trecho: "a", anotacao: { ...(exemplo[0] as Grifo), comentario: "R$ 50" }, respostas: [{ ...(exemplo[6] as Nota), texto: "R$ 30" }] })).toContain("Comentário: R\\$ 50\\\n**Ana:** R\\$ 30\n");
});

it("no Markdown, nenhum sinal do texto vira comando, e o que não viraria fica sem barra", () => {
  const nota = (texto: string) => {
    const anotacao: Nota = { ...(exemplo[5] as Nota), texto };
    return comoMarkdown("x", [{ pagina: null, capitulo: null, itens: [{ anotacao, trecho: "", ate: null, respostas: [] }] }]).replace("# x\n\n", "").slice(0, -1);
  };
  const iguais = ["R$ 50", "nome_do_arquivo", "a < b && c > d", "[1]", "item #3", "C:\\Casa", "50% = metade", "~50 pessoas", "1.5", "-5 °C", "veja https://a.com/_x_?v=ab==#~:~:text=y"];
  for (const t of iguais) expect(nota(t)).toBe(t);
  const mudam = {
    "*a* `b` _c_": "\\*a\\* \\`b\\` \\_c\\_",
    "R$ 50 e R$ 30": "R\\$ 50 e R\\$ 30",
    "<b>x</b> &amp;": "\\<b>x\\</b> \\&amp;",
    "[a](b) [c]": "\\[a](b) \\[c]",
    "[ ] comprar": "\\[ ] comprar",
    "[[a]] ==b== %%c%% ~~d~~ #e": "\\[\\[a]] \\=\\=b\\=\\= \\%\\%c\\%\\% \\~\\~d\\~\\~ \\#e",
    "# a\n- b\n+ c\n1. d\n> e\n---": "\\# a\\\n\\- b\\\n\\+ c\\\n1\\. d\\\n\\> e\\\n\\---",
    "a\\\nb": "a\\\\\\\nb",
    "veja https://a.com\nb": "veja https://a.com  \nb",
    "[!note] a": "\\[!note] a",
    "a\\*": "a\\\\\\*",
    "um\r\n\r\n\u0000dois": "um\\\n\\\ndois",
    "Comentário: meu": "Comentário\\: meu",
  };
  for (const [t, saiu] of Object.entries(mudam)) expect(nota(t)).toBe(saiu);
});

it("o Markdown salva um arquivo de texto com o nome do PDF e leva só o que está aparecendo", async () => {
  vi.spyOn(salvador, "escolherNome").mockImplementation(async (pasta, nome) => ({ pasta, nome }));
  const leitura = lendo();
  filtroDe(leitura).mudar(() => "sublinhado");
  mostrar(<Avisos />);
  await act(() => exportarMarkdown(leitura));
  expect(avisoNaTela()).toBe("Salvo: Horta em vasos (anotações).md");
  expect(procurar("button", "Abrir")).toBeDefined();
  expect(new TextDecoder().decode(salvos.get("Horta em vasos (anotações).md"))).toBe("# Horta em vasos\n\n## O vaso\n\n> gire um pouco a cada semana (p. 6)\n");
  expect(desenhar).not.toHaveBeenCalled();
});

it("letras fora do comum chegam inteiras, e o que o Word não aceita sai", async () => {
  const texto = "Ação, ½ © “aspas” — Ελληνικά, русский, 中文, עברית, 🌱 <b>&";
  const nota: Nota = { ...(exemplo[5] as Nota), texto: `${texto}\u0000\u000b\ud800\uffff\r\nfim` };
  const { xml, linhas } = textoDoWord(new Uint8Array(await montarWord({ titulo: "x", partes: await paraExportar(lendo([nota])), imagens: new Map() })));
  expect(linhas.slice(-2).map((l) => l.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"))).toEqual([texto, "fim"]);
  expect(/[\u0000\u000b\uffff]/.test(xml)).toBe(false);
  expect(limpar("a\tb\nc")).toBe("a\tb\nc");
});

it("2.000 anotações: o Word sai com todas", { timeout: 60_000 }, async () => {
  const muitas = Array.from({ length: 2000 }, (_, i): Anotacao => ({ ...(exemplo[0] as Grifo), id: `g${i}`, pagina: (i % 500) + 1, comentario: `Comentário ${i}` }));
  const partes = await paraExportar({ pdf: { ...pdf(), paginas: 500 } as PdfAberto, anotacoes: new LojaNaMemoria(muitas) });
  const { linhas } = textoDoWord(new Uint8Array(await montarWord({ titulo: "x", partes, imagens: new Map() })));
  expect(linhas.filter((l) => l.startsWith("Comentário "))).toHaveLength(2000);
});

it("o Word vai com o nome do protótipo, e o aviso oferece abrir e mostrar na pasta", async () => {
  vi.spyOn(salvador, "escolherNome").mockImplementation(async (pasta, nome) => ({ pasta, nome }));
  mostrar(<Avisos />);
  await act(() => exportarWord(lendo()));
  expect(salvador.escolherNome).toHaveBeenCalledWith("C:\\Casa", "Horta em vasos (anotações).docx");
  expect(avisoNaTela()).toBe("Salvo: Horta em vasos (anotações).docx");
  expect(procurar("button", "Abrir")).toBeDefined();
  expect(procurar("button", "Mostrar na pasta")).toBeDefined();
  expect(textoDoWord(salvos.get("Horta em vasos (anotações).docx")!).linhas[0]).toBe("Horta em vasos");
});

it("uma área que não se desenha não fica calada", async () => {
  vi.spyOn(salvador, "escolherNome").mockImplementation(async (pasta) => ({ pasta, nome: "sem-figura.docx" }));
  desenhar.mockRejectedValue(new Error("a página não abriu"));
  mostrar(<Avisos />);
  await act(() => exportarWord(lendo()));
  expect(avisoNaTela()).toBe("Salvo: sem-figura.docx. Uma área ficou sem a imagem");
});

it("fechar a janela do nome não salva nada", async () => {
  vi.spyOn(salvador, "escolherNome").mockResolvedValue(null);
  mostrar(<Avisos />);
  await act(() => exportarWord(lendo()));
  await act(() => exportarPdf(lendo(), "todas"));
  expect(salvador.salvar).not.toHaveBeenCalled();
  expect(copiar).not.toHaveBeenCalled();
});

it("quando não dá para salvar, a pessoa fica sabendo e pode tentar de novo", async () => {
  vi.spyOn(salvador, "escolherNome").mockImplementation(async (pasta) => ({ pasta, nome: "preso.docx" }));
  const salvar = vi.mocked(salvador.salvar).mockRejectedValueOnce(new ErroAoSalvar("so-leitura", "preso.docx"));
  mostrar(<Avisos />);
  await act(() => exportarWord(lendo()));
  expect(avisoNaTela()).toBe("Esta pasta não deixa gravar. Escolha outra.");
  clicar(achar("button", "Tentar de novo"));
  await assenta(100);
  expect(salvar).toHaveBeenCalledTimes(2);
  expect(avisoNaTela()).toBe("Salvo: preso.docx");
});

it("o menu: não aparece sem anotações, diz quais vão e leva ao PDF só as escolhidas", async () => {
  vi.spyOn(salvador, "escolherNome").mockImplementation(async (pasta, nome) => ({ pasta, nome }));
  const vazia = lendo([]);
  const sem = mostrar(<Painel leitura={vazia} fechar={() => {}} />);
  expect(procurar("button", "Exportar…")).toBeUndefined();
  sem.mudar(null);
  const leitura = lendo();
  mostrar(
    <>
      <Painel leitura={leitura} fechar={() => {}} />
      <Avisos />
    </>,
  );
  await assenta();
  const linhas = () => [...document.querySelectorAll("[role=menuitem]")].map((x) => x.textContent);
  clicar(achar("button", "Exportar…"));
  expect(achar("menu", "Exportar: Todas")).toBeDefined();
  expect(linhas()).toEqual(["PDF com as anotações…", "Só as anotações, em Word…", "Só as anotações, em Markdown…", "Copiar tudo"]);
  clicar(achar("menuitem", "PDF com as anotações…"));
  await assenta();
  expect(salvador.escolherNome).toHaveBeenLastCalledWith("C:\\Casa", "Horta em vasos (com anotações).pdf");
  expect(copiar.mock.calls.at(-1)![1]).toMatchObject({ pasta: "C:\\Casa", anotacoes: "todas" });

  act(() => filtroDe(leitura).mudar(() => "comentadas"));
  clicar(achar("button", "Exportar…"));
  expect(achar("menu", "Exportar: Só as 3 que estão aparecendo")).toBeDefined();
  clicar(achar("menuitem", "PDF com as anotações…"));
  await assenta();
  expect(copiar.mock.calls.at(-1)![1]).toMatchObject({ anotacoes: ["a1", "a2", "a4"] });
});

it("Copiar tudo pelo menu: texto simples e com formatação, e o aviso", async () => {
  const escrito = vi.fn(async (_: unknown[]) => {});
  vi.stubGlobal("ClipboardItem", class {
    constructor(readonly tipos: Record<string, Promise<Blob>>) {}
  });
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { write: escrito } }));
  mostrar(
    <>
      <Painel leitura={lendo()} fechar={() => {}} />
      <Avisos />
    </>,
  );
  clicar(achar("button", "Exportar…"));
  clicar(achar("menuitem", "Copiar tudo"));
  await assenta();
  const { tipos } = escrito.mock.calls[0]![0][0] as { tipos: Record<string, Promise<Blob>> };
  expect(await (await tipos["text/plain"]!).text()).toContain("comprar terra (p. 2)");
  expect(await (await tipos["text/html"]!).text()).toContain("<u>gire um pouco a cada semana</u>");
  expect(avisoNaTela()).toBe("Anotações copiadas");
});

it("as cores que saem do programa são as do tema", () => {
  const tema = readFileSync(join(import.meta.dirname, "../../tema/tema.css"), "utf8");
  for (const cor of CORES) {
    expect(new RegExp(`--grifo-${cor}: #(\\w+);`).exec(tema)![1]).toBe(GRIFO[cor]);
    expect(new RegExp(`--traco-${cor}: #(\\w+);`).exec(tema)![1]).toBe(TRACO[cor]);
  }
});
