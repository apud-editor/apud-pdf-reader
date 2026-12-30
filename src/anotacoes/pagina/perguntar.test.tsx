// FECHAR COM ALGO POR SALVAR, no programa inteiro: cada botão da pergunta, com um PDF e com vários, e o aviso depois de uma
// queda. O motor, a oficina e o disco são de mentira. A regra de quando se grava está em src/ponte/perguntar.test.ts.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { escolhas, mudarEscolhas } from "../../configuracoes/escolhas.ts";
import type { MotorDeTela, PdfAberto } from "../../contratos/pdf.ts";
import { abas, abrirPdf, esvaziarAbas, fecharAba } from "../../moldura/abas.ts";
import { achar, apertar, clicar, desligado, fazer, mostrar, nomeDoFoco } from "../../pecas/para-testes.tsx";
import { salvarCopia, type ParaCopiar } from "../../ponte/copia.ts";
import { ponte } from "../../ponte/index.ts";
import { lojaAberta, podeFecharAJanela } from "../../ponte/loja-no-pdf.ts";
import { ErroDaOficina, oficina, type Motivo } from "../../ponte/oficina.ts";
import { rascunhos } from "../../ponte/rascunho.ts";
import { grifo } from "./para-testes.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: motor }));
vi.mock("../../ponte/copia.ts", async (original) => ({ ...(await original<object>()), salvarCopia: vi.fn() }));
const copiar = vi.mocked(salvarCopia);

const pdfDeMentira = () =>
  ({
    paginas: 3, temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {}, texto: async () => [], sumario: async () => [], links: async () => [],
    bytes: async () => new Uint8Array([1, 2]), fechar: async () => {},
  }) as unknown as PdfAberto;

const assenta = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
let falha: Motivo | null;
let gravados: string[];
/** Um por teste: o disco de mentira lembra. */
let quantos = 0;
const caminho = (nome: string) => `C:\\${quantos}\\${nome}.pdf`;
const noArquivo = async (nome: string) => (await oficina.ler(caminho(nome), "")).anotacoes.map((a) => a.id);

async function abrir(...nomes: string[]) {
  if (!document.querySelector("[role=tab]")) mostrar(<App />);
  for (const nome of nomes) {
    act(() => abrirPdf(caminho(nome), `${nome}.pdf`));
    await assenta();
  }
}
const loja = (nome: string) => lojaAberta(caminho(nome))!;
const grifar = async (nome: string, id = `g-${nome}`) => {
  act(() => loja(nome).criar(grifo(id)));
  await assenta(0);
};
const janela = () => document.querySelector<HTMLElement>("[role=dialog][aria-modal]");
const dizeres = () => janela()?.textContent ?? "";
const abertos = () => abas().pdfs.map((p) => p.nome);
const naJanela = (nome: string) => [...janela()!.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === nome)!;
const caixas = () => [...janela()!.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
const fecharAtiva = async () => {
  act(() => fecharAba(abas().ativa));
  await assenta();
};
const responder = async (nome: string) => {
  clicar(naJanela(nome));
  await assenta();
};
/** O ✕ da janela do programa. Devolve se ela fecharia, quando se souber. */
const fecharOPrograma = async () => {
  const pode = { fechou: null as boolean | null };
  void podeFecharAJanela().then((sim) => (pode.fechou = sim));
  await assenta();
  return pode;
};

beforeEach(() => {
  quantos++;
  [falha, gravados] = [null, []];
  mudarEscolhas({ salvar: "perguntar" });
  esvaziarAbas();
  copiar.mockReset().mockResolvedValue({ caminho: "C:\\x\\cópia.pdf", nome: "cópia.pdf", ficaram: [] });
  motor.abrir.mockReset().mockImplementation(async () => pdfDeMentira());
  vi.spyOn(ponte, "lerArquivo").mockResolvedValue(new ArrayBuffer(4));
  const { gravar } = oficina;
  vi.spyOn(oficina, "gravar").mockImplementation(async (c, ...resto) => {
    if (falha) throw new ErroDaOficina(falha);
    gravados.push(/([^\\]+)\.pdf$/.exec(c)![1]!);
    return gravar(c, ...resto);
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  for (const nome of ["horta", "receita", "conta"]) lojaAberta(caminho(nome))?.largar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fechar a aba", () => {
  it("sem nada por salvar, fecha sem perguntar; também se o que se fez foi desfeito", async () => {
    await abrir("horta");
    await grifar("horta");
    act(() => loja("horta").desfazer());
    await fecharAtiva();
    expect([janela(), abertos(), gravados]).toEqual([null, [], []]);
  });

  it("pergunta com o nome do PDF; o foco começa em 'Salvar', e o Enter não perde nada", async () => {
    await abrir("horta");
    await grifar("horta");
    apertar("Ctrl+W");
    await assenta();
    expect(dizeres()).toBe("Salvar as alterações em “horta”?Não perguntar novamente e salvar sempreNão salvarSalvar uma cópia…Salvar");
    expect([nomeDoFoco(), caixas()[0]!.checked, abertos()]).toEqual(["Salvar", false, ["horta.pdf"]]);
    await responder("Salvar");
    expect([janela(), abertos(), await noArquivo("horta")]).toEqual([null, [], ["g-horta"]]);
    expect(escolhas.ler().salvar).toBe("perguntar");
  });

  it("'Não salvar' fecha, e o que se fez não volta", async () => {
    await abrir("horta");
    await grifar("horta");
    await fecharAtiva();
    await responder("Não salvar");
    expect([abertos(), gravados]).toEqual([[], []]);
    await abrir("horta");
    expect([loja("horta").lista(), loja("horta").recuperou()]).toEqual([[], false]);
  });

  it.each(["o ✕", "Esc"])("%s volta à leitura, sem mudar nada", async (como) => {
    await abrir("horta");
    await grifar("horta");
    await fecharAtiva();
    if (como === "Esc") apertar("Escape");
    else clicar(naJanela("Fechar"));
    await assenta();
    expect([janela(), abertos(), loja("horta").porSalvar(), gravados]).toEqual([null, ["horta.pdf"], true, []]);
    await fecharAtiva();
    expect(dizeres()).toContain("Salvar as alterações em “horta”?");
  });

  it("'Não perguntar novamente': apaga o 'Não salvar', e só vale quando a pessoa confirma com 'Salvar'", async () => {
    await abrir("horta");
    await grifar("horta");
    await fecharAtiva();
    clicar(caixas()[0]!);
    expect(desligado(naJanela("Não salvar"))).toBe(true);
    clicar(naJanela("Fechar"));
    await assenta();
    expect(escolhas.ler().salvar).toBe("perguntar");
    await fecharAtiva();
    expect(caixas()[0]!.checked).toBe(false);
    clicar(caixas()[0]!);
    await responder("Salvar");
    expect([escolhas.ler().salvar, abertos(), await noArquivo("horta")]).toEqual(["sempre", [], ["g-horta"]]);
  });

  it("'Salvar' que falha: a janela de hoje, com o motivo, e nada se perde", async () => {
    await abrir("horta");
    await grifar("horta");
    await fecharAtiva();
    falha = "trancado";
    await responder("Salvar");
    expect(dizeres()).toContain("Fechar “horta”?");
    expect(abertos()).toEqual(["horta.pdf"]);
    falha = null;
    await responder("Tentar de novo");
    expect([janela(), abertos(), await noArquivo("horta")]).toEqual([null, [], ["g-horta"]]);
  });

  it("o PDF que não aceita mudanças não oferece 'Salvar': vai direto à janela que diz por quê", async () => {
    const { ler } = oficina;
    vi.spyOn(oficina, "ler").mockImplementation(async (...x) => ({ ...(await ler(...x)), recusa: "protegido" }));
    await abrir("horta");
    await grifar("horta");
    expect(document.body.textContent).toContain("Salvar uma cópia…");
    await fecharAtiva();
    expect(dizeres()).toContain("Fechar “horta”?");
  });

  it("'Salvar uma cópia…': salva a cópia, fecha, e o original e o rascunho ficam como estavam", async () => {
    await abrir("horta");
    await grifar("horta");
    await fecharAtiva();
    await responder("Salvar uma cópia…");
    expect(dizeres()).toContain("Salvar uma cópia");
    await responder("Salvar cópia");
    const pedido = copiar.mock.lastCall![2] as ParaCopiar;
    expect(pedido.faltam).toMatchObject([{ fazer: "por", anotacao: { id: "g-horta" } }]);
    expect([janela(), abertos(), gravados, await rascunhos.achar(caminho("horta"), "")]).toEqual([null, [], [], null]);
    expect(document.body.textContent).toContain("cópia.pdf");
  });

  it("desistiu da cópia, ou ela foi sem as anotações: volta à leitura com tudo por salvar", async () => {
    await abrir("horta");
    await grifar("horta");
    await fecharAtiva();
    await responder("Salvar uma cópia…");
    apertar("Escape");
    await assenta();
    expect([janela(), abertos(), loja("horta").porSalvar()]).toEqual([null, ["horta.pdf"], true]);

    await fecharAtiva();
    await responder("Salvar uma cópia…");
    clicar(caixas()[0]!);
    await responder("Salvar cópia");
    expect([copiar.mock.calls.length, janela(), abertos(), loja("horta").porSalvar(), gravados]).toEqual([1, null, ["horta.pdf"], true, []]);
  });
});

describe("fechar o programa", () => {
  it("um PDF por salvar: a mesma pergunta, com a aba dele na frente; 'Salvar uma cópia…' também fecha", async () => {
    await abrir("horta", "receita");
    await grifar("horta");
    const um = await fecharOPrograma();
    expect([dizeres(), abas().pdfs.find((p) => p.id === abas().ativa)!.nome, um.fechou]).toEqual([expect.stringContaining("em “horta”?"), "horta.pdf", null]);
    clicar(naJanela("Fechar"));
    await assenta();
    expect([um.fechou, abertos()]).toEqual([false, ["horta.pdf", "receita.pdf"]]);

    const dois = await fecharOPrograma();
    await responder("Salvar uma cópia…");
    expect(dois.fechou).toBeNull();
    await responder("Salvar cópia");
    expect([dois.fechou, gravados, copiar.mock.calls.length]).toEqual([true, [], 1]);
  });

  it("vários: uma janela só, com o nome de cada um marcado; os desmarcados fecham sem salvar", async () => {
    await abrir("horta", "receita", "conta");
    for (const nome of ["horta", "receita", "conta"]) await grifar(nome);
    const pode = await fecharOPrograma();
    expect(dizeres()).toBe("Salvar as alterações em 3 PDFs?hortareceitacontaNão perguntar novamente e salvar sempreNão salvarSalvar");
    expect([caixas().map((c) => c.checked), nomeDoFoco()]).toEqual([[true, true, true, false], "Salvar"]);
    clicar(caixas()[1]!);
    await responder("Salvar");
    expect([pode.fechou, gravados.sort()]).toEqual([true, ["conta", "horta"]]);
    expect(await rascunhos.achar(caminho("receita"), "")).toBeNull();
  });

  it("vários: com tudo desmarcado, só 'Não salvar' vale; e 'salvar sempre' marca todos de volta", async () => {
    await abrir("horta", "receita");
    for (const nome of ["horta", "receita"]) await grifar(nome);
    const pode = await fecharOPrograma();
    caixas().slice(0, 2).forEach(clicar);
    expect(desligado(naJanela("Salvar"))).toBe(true);
    clicar(caixas()[2]!);
    expect([caixas().slice(0, 2).map((c) => [c.checked, c.disabled]), desligado(naJanela("Não salvar")), desligado(naJanela("Salvar"))]).toEqual([[[true, true], [true, true]], true, false]);
    clicar(caixas()[2]!);
    await responder("Não salvar");
    expect([pode.fechou, gravados]).toEqual([true, []]);
  });

  it("vários: o ✕ não fecha nada; o que falha ao salvar segura a janela, e os outros já estão salvos", async () => {
    await abrir("horta", "receita");
    for (const nome of ["horta", "receita"]) await grifar(nome);
    const um = await fecharOPrograma();
    apertar("Escape");
    await assenta();
    expect([um.fechou, gravados, loja("horta").porSalvar(), loja("receita").porSalvar()]).toEqual([false, [], true, true]);

    vi.mocked(oficina.gravar).mockImplementationOnce(async () => Promise.reject(new ErroDaOficina("trancado")));
    const dois = await fecharOPrograma();
    await responder("Salvar");
    expect([dois.fechou, gravados]).toEqual([false, ["receita"]]);
    // A regra de hoje, para o que falhou: fechar de novo sai assim mesmo.
    const tres = await fecharOPrograma();
    expect(tres.fechou).toBe(true);
  });
});

describe("salvar", () => {
  it("no 'Mais', o primeiro da lista: apagado sem nada por salvar; Ctrl+S salva, também com o foco num campo", async () => {
    await abrir("horta");
    clicar(achar("button", "Mais"));
    const primeiro = () => document.querySelector<HTMLElement>("[role=menuitem]")!;
    expect([primeiro().textContent, desligado(primeiro())]).toEqual(["SalvarCtrl+S", true]);
    await grifar("horta");
    expect(desligado(primeiro())).toBe(false);
    apertar("Escape");
    const campo = document.querySelector<HTMLInputElement>("input[aria-label^='Página, de']")!;
    fazer(() => campo.focus());
    expect(apertar("Ctrl+s").defaultPrevented).toBe(true);
    await assenta();
    expect([await noArquivo("horta"), loja("horta").estado()]).toEqual([["g-horta"], "gravado"]);
    apertar("Ctrl+s");
    await assenta();
    expect(gravados).toEqual(["horta"]);
  });

  it("o que o Ctrl+S não consegue gravar diz por quê, de novo, a cada vez", async () => {
    await abrir("horta");
    await grifar("horta");
    falha = "trancado";
    apertar("Ctrl+s");
    await assenta();
    const aviso = () => document.querySelector("[role=alert]")?.textContent ?? "";
    expect(aviso()).toContain("Outro programa está usando este PDF.");
    clicar(document.querySelector<HTMLElement>("[role=alert] button[aria-label=Fechar]")!);
    expect(aviso()).toBe("");
    apertar("Ctrl+s");
    await assenta();
    expect(aviso()).toContain("Outro programa está usando este PDF.");
  });
});

describe("depois de uma queda", () => {
  const VOLTOU = "Recuperei o que você não tinha salvado neste PDF";
  const naTela = () => document.querySelector("[data-aviso]")?.textContent ?? "";
  const guardarRascunho = (nome: string, paginas = 0) => rascunhos.guardar(caminho(nome), false, { agora: { marca: paginas ? "outra" : "0", paginas, mudancas: [{ fazer: "por", anotacao: grifo("perdida") }] } });

  it("as anotações voltam por salvar, com o aviso; 'Descartar' as tira, e o PDF fica como está", async () => {
    await guardarRascunho("horta");
    await abrir("horta");
    expect(naTela()).toContain(VOLTOU);
    expect([loja("horta").lista().map((a) => a.id), loja("horta").porSalvar(), gravados]).toEqual([["perdida"], true, []]);
    clicar(achar("button", "Descartar"));
    await assenta();
    expect([naTela(), loja("horta").lista(), await rascunhos.achar(caminho("horta"), "")]).toEqual(["", [], null]);
    await fecharAtiva();
    expect([janela(), abertos()]).toEqual([null, []]);
  });

  it("o aviso é do PDF que está na frente: some na outra aba e volta com ele, até a pessoa fechá-lo", async () => {
    await guardarRascunho("horta");
    await abrir("horta", "receita");
    expect(naTela()).not.toContain(VOLTOU);
    apertar("Ctrl+Shift+Tab");
    await assenta();
    expect(naTela()).toContain(VOLTOU);
    clicar(document.querySelector<HTMLElement>("[data-aviso] button[aria-label=Fechar]")!);
    apertar("Ctrl+Tab");
    apertar("Ctrl+Shift+Tab");
    await assenta();
    expect([naTela(), loja("horta").porSalvar()]).toEqual(["", true]);
  });

  it("o que não cabe na versão nova: nada se aplica, e a pessoa pode salvar numa cópia ou descartar", async () => {
    const { ler } = oficina;
    vi.spyOn(oficina, "ler").mockImplementation(async (...x) => ({ ...(await ler(...x)), paginas: 2 }));
    await guardarRascunho("horta", 3);
    await abrir("horta");
    expect([loja("horta").lista(), loja("horta").estado()]).toEqual([[], "gravado"]);
    expect(document.querySelector("[role=alert]")?.textContent).toContain("Salvar uma cópia…");
    // Desistiu da cópia: o aviso volta. Só o que foi para uma cópia, ou o que ela descarta, deixa de voltar.
    clicar(achar("button", "Salvar uma cópia…"));
    await assenta();
    apertar("Escape");
    await assenta();
    copiar.mockResolvedValueOnce({ caminho: "C:\\x\\cópia.pdf", nome: "cópia.pdf", ficaram: ["perdida"] });
    clicar(achar("button", "Salvar uma cópia…"));
    await assenta();
    await responder("Salvar cópia");
    expect((copiar.mock.lastCall![2] as ParaCopiar).faltam).toMatchObject([{ anotacao: { id: "perdida" } }]);
    expect(loja("horta").sobra()).not.toBeNull();
    clicar(document.querySelector<HTMLElement>("[role=alert] button[aria-label=Fechar]")!);
    clicar(achar("button", "Salvar uma cópia…"));
    await assenta();
    await responder("Salvar cópia");
    expect([loja("horta").sobra(), await rascunhos.achar(caminho("horta"), "")]).toEqual([null, null]);
  });
});
