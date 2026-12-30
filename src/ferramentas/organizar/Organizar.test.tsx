// Organizar páginas como a pessoa usa: pelo mouse, pelo teclado, e na hora de sair.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LojaNaMemoria } from "../../anotacoes/loja-na-memoria.ts";
import type { PdfAberto } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { lembrarSenha } from "../../leitura/senhas.ts";
import { abas, abrirPdf, ativarAba, esvaziarAbas, fecharAba, INICIO } from "../../moldura/abas.ts";
import { Avisos } from "../../pecas/Aviso.tsx";
import { Camada } from "../../pecas/Camada.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../../pecas/para-testes.tsx";
import { podeFecharAJanela } from "../../ponte/loja-no-pdf.ts";
import type { Montagem } from "../../ponte/montar.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { bytes } from "../para-testes.ts";
import { abrirEOrganizar, organizar } from "./abertas.ts";
import { TelaDeOrganizar } from "./Organizar.tsx";

const mentira = vi.hoisted(() => ({
  disco: {} as Record<string, string>,
  escolher: vi.fn<() => Promise<{ caminho: string; nome: string }[]>>(),
  montar: vi.fn(),
  salvador: null as unknown,
}));
vi.mock("../../leitura/motor/index.ts", async () => ({ motorDeTela: (await import("../para-testes.ts")).motorDeMentira }));
vi.mock("../../ponte/escolher.ts", async (original) => ({ ...(await original<object>()), escolherArquivos: mentira.escolher }));
vi.mock("../../ponte/montar.ts", async (original) => ({ ...(await original<object>()), abrirMontador: (parar: AbortSignal) => ({ montar: (m: unknown) => mentira.montar(m, parar), fechar() {} }) }));
vi.mock("../../ponte/salvar.ts", async (original) => {
  const de = await original<typeof import("../../ponte/salvar.ts")>();
  let n = 0;
  return { ...de, salvador: (mentira.salvador = de.salvadorDeMentira([], () => `memoria:${++n}`)) };
});
vi.mock("../../ponte/index.ts", async (original) => {
  const de = await original<typeof import("../../ponte/index.ts")>();
  return { ...de, ponte: { ...de.ponte, lerArquivo: async (c: string) => (await import("../para-testes.ts")).bytes(mentira.disco[c]!).buffer } };
});

const HORTA = { caminho: "C:\\Casa\\Horta.pdf", nome: "Horta.pdf" };
let leitura: Leitura;

beforeEach(() => {
  mentira.disco = { [HORTA.caminho]: "6", "C:\\Contrato.pdf": "2", "C:\\Banco.pdf": "senha:abc:1", "C:\\Ruim.pdf": "x" };
  mentira.montar.mockReset().mockImplementation(async (m: Montagem) => ({ pdf: bytes(String(m.paginas.length)), avisos: [] }));
  leitura = { ...HORTA, pdf: { paginas: 6 } as PdfAberto, anotacoes: new LojaNaMemoria(), escaneado: false };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => (vi.restoreAllMocks(), act(() => esvaziarAbas())));

const espera = (ms = 10) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const folhas = () => [...document.querySelectorAll<HTMLElement>("[data-folha]")];
const ordem = () => folhas().map((f) => f.dataset.folha!.split("-")[1]).join("");
const escolhidas = () => folhas().filter((f) => f.getAttribute("aria-pressed") === "true").map((f) => f.dataset.folha!.split("-")[1]).join("");
const pagina = (n: number) => folhas()[n - 1]!;
const botao = (nome: string) => achar("button", nome) as HTMLButtonElement;
const texto = () => document.body.textContent!;

async function abrir() {
  act(() => void abrirPdf(HORTA.caminho, HORTA.nome));
  const [aba] = abas().pdfs;
  mostrar(
    <>
      <Camada>
        <button type="button">Embaixo</button>
        <TelaDeOrganizar aba={aba!} leitura={leitura} />
      </Camada>
      <Avisos />
    </>,
  );
  achar("button", "Embaixo").focus();
  act(() => organizar(leitura.caminho));
  await espera();
  return aba!;
}

it("abre por cima da leitura, que não recebe mais nada, e devolve o foco ao voltar", async () => {
  await abrir();
  expect(nomeDoFoco()).toBe("Página 1, Horta");
  expect(procurar("button", "Embaixo")).toBeUndefined();
  expect(botao("Girar").disabled).toBe(true);
  expect(folhas().filter((f) => f.tabIndex === 0)).toHaveLength(1);
  // Sem mudança, não pergunta nada.
  apertar("Escape");
  expect(folhas()).toHaveLength(0);
  expect(nomeDoFoco()).toBe("Embaixo");
});

it("tudo pelo teclado: escolher, andar, girar, apagar e desfazer", async () => {
  await abrir();
  apertar("ArrowRight");
  expect(nomeDoFoco()).toBe("Página 2, Horta");
  apertar("Shift+ArrowRight");
  expect(escolhidas()).toBe("23");
  apertar("Ctrl+ArrowRight");
  expect(ordem()).toBe("142356");
  expect(escolhidas()).toBe("23");
  apertar("Delete");
  expect(ordem()).toBe("1456");
  expect(document.activeElement).toBe(pagina(3));
  apertar("Ctrl+z");
  apertar("Ctrl+z");
  expect(ordem()).toBe("123456");
  expect(botao("Desfazer").disabled).toBe(true);
  // Sem nada escolhido, vale a página do foco.
  apertar("Escape");
  expect(escolhidas()).toBe("");
  apertar("Home");
  apertar("Delete");
  expect(ordem()).toBe("23456");
  apertar("Ctrl+a");
  expect(escolhidas()).toBe("23456");
  // Fora das páginas, apagar vale para as escolhidas.
  botao("Girar").focus();
  apertar("Delete");
  expect(folhas()).toHaveLength(0);
  expect(botao("Salvar uma cópia…").disabled).toBe(true);
  expect(nomeDoFoco()).toBe("Girar");
});

it("o clique põe e tira; com Shift, escolhe até ali", async () => {
  await abrir();
  clicar(pagina(2));
  fazer(() => void pagina(5).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
  clicar(pagina(3));
  expect(escolhidas()).toBe("245");
  clicar(botao("Girar"));
  expect(pagina(2).querySelector<HTMLElement>("[data-papel]")!.style.transform).toContain("rotate(90deg)");
  expect(pagina(3).querySelector<HTMLElement>("[data-papel]")!.style.transform).toContain("rotate(0deg)");
});

/** O jsdom não sabe onde as peças estão: cada página tem 100 de largura, lado a lado. */
function arrastar(de: number, passos: number[], fim: "solta" | "esc" = "solta") {
  for (const [i, f] of folhas().entries()) f.getBoundingClientRect = () => new DOMRect(i * 100, 0, 100, 200);
  document.elementFromPoint = (x) => pagina(Math.floor(x / 100) + 1);
  Element.prototype.setPointerCapture = () => {};
  const alvo = pagina(de);
  const mouse = (tipo: string, x: number) => fazer(() => void alvo.dispatchEvent(new PointerEvent(tipo, { bubbles: true, clientX: x, clientY: 100, button: 0, pointerType: "mouse" })));
  mouse("pointerdown", (de - 1) * 100 + 50);
  for (const x of passos) mouse("pointermove", x);
  if (fim === "esc") return apertar("Escape");
  mouse("pointerup", passos.at(-1)!);
  clicar(alvo);
}

it("arrastar leva as escolhidas para o lado em que se soltou, e o clique do soltar não conta", async () => {
  await abrir();
  clicar(pagina(2));
  clicar(pagina(4));
  arrastar(4, [345, 260, 580]);
  await espera();
  expect(ordem()).toBe("135624");
  expect(escolhidas()).toBe("24");
  // Uma página que não está escolhida vai sozinha.
  arrastar(1, [60, 230]);
  await espera();
  expect(ordem()).toBe("315624");
  // Um tremor não é arrastar: é um clique.
  arrastar(1, [52]);
  expect(ordem()).toBe("315624");
  expect(escolhidas()).toBe("324");
});

it("Esc no meio do arrastar devolve as páginas, e não sai da tela", async () => {
  await abrir();
  arrastar(1, [60, 430], "esc");
  await espera();
  expect(ordem()).toBe("123456");
  expect(botao("Desfazer").disabled).toBe(true);
});

it("o PDF que já está aberto em outra aba, com a senha, entra sem ela ser pedida de novo", async () => {
  const esquecer = lembrarSenha("C:\\Banco.pdf", "abc");
  await abrir();
  mentira.escolher.mockResolvedValueOnce([{ caminho: "C:\\Banco.pdf", nome: "Banco.pdf" }]);
  clicar(botao("Juntar outro PDF…"));
  await espera();
  esquecer();
  expect(folhas()).toHaveLength(7);
  expect(document.querySelector("input[type=password]")).toBeNull();
});

it("junta outro PDF no fim; com senha, pede a senha", async () => {
  await abrir();
  mentira.escolher.mockResolvedValueOnce([{ caminho: "C:\\Contrato.pdf", nome: "Contrato.pdf" }]);
  clicar(botao("Juntar outro PDF…"));
  await espera();
  expect(folhas().map((f) => f.getAttribute("aria-label")).slice(-2)).toEqual(["Página 7, Contrato", "Página 8, Contrato"]);

  mentira.escolher.mockResolvedValueOnce([{ caminho: "C:\\Banco.pdf", nome: "Banco.pdf" }]);
  clicar(botao("Juntar outro PDF…"));
  await espera();
  const campo = document.querySelector<HTMLInputElement>("input[type=password]")!;
  const escrever = (oque: string) =>
    fazer(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, oque);
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
  escrever("ABC");
  clicar(botao("Juntar"));
  await espera();
  expect(texto()).toContain("Senha errada. Confira as maiúsculas.");
  escrever("abc");
  clicar(botao("Juntar"));
  await espera();
  expect(folhas()).toHaveLength(9);
  expect(document.querySelector("input[type=password]")).toBeNull();

  mentira.escolher.mockResolvedValueOnce([{ caminho: "C:\\Ruim.pdf", nome: "Ruim.pdf" }]);
  clicar(botao("Juntar outro PDF…"));
  await espera();
  expect(folhas()).toHaveLength(9);
  expect(texto()).toContain("Não deu para juntar Ruim: ");
});

it("salva uma cópia com a ordem e o giro da mesa, e aí pode sair sem pergunta", async () => {
  await abrir();
  clicar(pagina(6));
  clicar(botao("Girar"));
  apertar("Ctrl+ArrowLeft");
  mentira.montar.mockResolvedValueOnce({ pdf: bytes("6"), avisos: [{ aviso: "sem-senha", fonte: 0 }, { aviso: "pagina-em-branco", fonte: 0, pagina: 3 }] });
  clicar(botao("Salvar uma cópia…"));
  await espera();
  const [montagem] = mentira.montar.mock.calls[0] as [Montagem];
  expect(montagem.fontes).toEqual([{ caminho: HORTA.caminho, senha: "", total: 6, anexos: true }]);
  expect(montagem.paginas.map((p) => [p.numero, p.giro]).slice(-3)).toHaveLength(3);
  expect(montagem.paginas.find((p) => p.numero === 6)!.giro).toBe(90);
  expect(texto()).toContain("está pronto. O PDF novo abre sem senha. A página já estava estragada e ficou em branco: p. 3.");
  apertar("Escape");
  apertar("Escape");
  expect(folhas()).toHaveLength(0);
});

it("o aviso de que está pronto fica na tela de organizar: quem volta à leitura não o leva", async () => {
  await abrir();
  clicar(pagina(6));
  clicar(botao("Girar"));
  clicar(botao("Salvar uma cópia…"));
  await espera();
  expect(texto()).toContain("está pronto");
  clicar(botao("Voltar à leitura"));
  expect(folhas()).toHaveLength(0);
  expect(texto()).not.toContain("está pronto");
});

it("separar leva só as escolhidas, e a mesa continua como estava", async () => {
  await abrir();
  clicar(pagina(2));
  clicar(pagina(5));
  clicar(botao("Separar em outro PDF…"));
  await espera();
  const [montagem] = mentira.montar.mock.calls[0] as [Montagem];
  expect(montagem.paginas.map((p) => p.numero)).toEqual([2, 5]);
  expect(montagem.fontes[0]!.anexos).toBe(false);
  expect(ordem()).toBe("123456");
});

it("não deu para salvar: diz por quê, sem falar de um botão que não existe aqui, e nada se perde", async () => {
  await abrir();
  clicar(pagina(1));
  apertar("Delete");
  mentira.montar.mockRejectedValueOnce(new ErroDaOficina("protegido"));
  clicar(botao("Salvar uma cópia…"));
  await espera();
  expect(document.querySelector("[role=alert]")!.textContent).toContain("Não deu para salvar.");
  expect(document.querySelector("[role=alert]")!.textContent).not.toContain("Mudar…");
  expect(ordem()).toBe("23456");
});

it("saindo com mudanças, pergunta, e o botão seguro está na vez", async () => {
  await abrir();
  apertar("Delete");
  clicar(botao("Voltar à leitura"));
  expect(texto()).toContain("Sair sem salvar?");
  expect(nomeDoFoco()).toBe("Salvar uma cópia…");
  apertar("Escape");
  expect(ordem()).toBe("23456");
  clicar(botao("Voltar à leitura"));
  clicar(botao("Sair sem salvar"));
  expect(folhas()).toHaveLength(0);
  // Abrindo de novo, começa do original.
  act(() => organizar(leitura.caminho));
  expect(ordem()).toBe("123456");
});

it("salvar na pergunta salva e sai; se a pessoa desiste da janela de salvar, fica", async () => {
  await abrir();
  apertar("Delete");
  const escolherNome = vi.spyOn(mentira.salvador as { escolherNome: () => Promise<null> }, "escolherNome").mockResolvedValueOnce(null);
  apertar("Escape");
  clicar([...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "Salvar uma cópia…")!);
  await espera();
  expect(escolherNome).toHaveBeenCalled();
  expect(ordem()).toBe("23456");
  apertar("Escape");
  clicar([...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "Salvar uma cópia…")!);
  await espera();
  expect(folhas()).toHaveLength(0);
  // Salvou e saiu no mesmo gesto: o aviso, com o "Abrir", aparece onde ela chegou.
  expect(texto()).toContain("está pronto");
});

it("salvar ao fechar a aba: ela fecha, e o aviso fica", async () => {
  const aba = await abrir();
  apertar("Delete");
  act(() => fecharAba(aba.id));
  clicar([...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "Salvar uma cópia…")!);
  await espera();
  expect(abas().pdfs).toHaveLength(0);
  expect(texto()).toContain("está pronto");
});

it("fechar a aba ou a janela com mudanças também avisa", async () => {
  const aba = await abrir();
  expect(await podeFecharAJanela()).toBe(true);
  apertar("Delete");
  act(() => fecharAba(aba.id));
  expect(abas().pdfs).toHaveLength(1);
  expect(texto()).toContain("Sair sem salvar?");
  clicar(botao("Sair sem salvar"));
  expect(abas().pdfs).toHaveLength(0);
});

it("fechada sem estar na frente, a aba com mudanças vem para a frente com a pergunta", async () => {
  const aba = await abrir();
  apertar("Delete");
  act(() => ativarAba(INICIO));
  act(() => fecharAba(aba.id));
  expect(abas()).toMatchObject({ ativa: aba.id, pdfs: [{ id: aba.id }] });
  expect(texto()).toContain("Sair sem salvar?");
});

it("a janela não fecha na primeira vez, e diz o que falta", async () => {
  await abrir();
  apertar("Delete");
  let pode: boolean | undefined;
  await act(async () => void (pode = await podeFecharAJanela()));
  expect(pode).toBe(false);
  expect(document.querySelector("[role=alert]")!.textContent).toContain("Falta salvar as páginas que você organizou em “Horta”.");
});

it("da página Ferramentas, o PDF abre na aba dele já com a tela", () => {
  act(() => abrirEOrganizar(HORTA.caminho, HORTA.nome));
  const [aba] = abas().pdfs;
  expect(abas().ativa).toBe(aba!.id);
  mostrar(
    <Camada>
      <TelaDeOrganizar aba={aba!} leitura={leitura} />
    </Camada>,
  );
  expect(document.querySelector("h1")!.textContent).toBe("Organizar páginas");
});
