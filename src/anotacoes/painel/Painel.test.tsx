// O painel como a pessoa usa: clicar, escrever, filtrar, apagar e desfazer, com as anotações do exemplo do contrato.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import exemplo from "../../../testes/contratos/anotacoes.json";
import conversas from "../../../testes/contratos/respostas.json";
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { PdfAberto } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { Avisos, mudouDeLugar } from "../../pecas/Aviso.tsx";
import { criarLoja, usarLoja } from "../../pecas/loja.ts";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../../pecas/para-testes.tsx";
import { focoDe } from "../foco.ts";
import { LojaNaMemoria } from "../loja-na-memoria.ts";
import { filtroDe } from "./filtro.ts";
import { Painel } from "./Painel.tsx";
import { rascunhoDe } from "./rascunho.ts";

const pagina = vi.hoisted(() => ({ loja: null as unknown as ReturnType<typeof criarLoja<number>> }));
vi.mock("../../leitura/comandos.ts", () => ({
  useVista: () => usarLoja(pagina.loja),
  comandosDe: () => ({ voltarAPagina: async () => {}, vista: () => ({ pagina: pagina.loja.ler(), lugar: { pagina: pagina.loja.ler() } }), irPara: (l: { pagina: number }) => pagina.loja.mudar(() => l.pagina) }),
}));

let leitura: Leitura;
const fechou = vi.fn();
const colado = vi.fn(async (_: string) => {});
const A1 = "Grifo verde: anote a que horas o sol entra e a que horas ele sai";
const A2 = "Trecho comentado: Escolha primeiro o lugar";
const A3 = "Sublinhado: gire um pouco a cada semana";
const A7 = "Resposta de Ana: A minha pega sol à tarde. Dá no mesmo?";
const loja = () => leitura.anotacoes;
const a = (id: string) => loja().lista().find((x) => x.id === id) as (Anotacao & { comentario: string; texto: string; cor: string }) | undefined;
const nota = (id: string) => document.querySelector<HTMLElement>(`[data-nota="${id}"]`)!;
const cod = (n: number) => `0f3c2a10-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const nomes = () => [...document.querySelectorAll<HTMLElement>("[data-nota]")].map((x) => x.dataset.nota);
const assenta = (ms = 0) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const caixa = () => document.activeElement as HTMLTextAreaElement;
const escrever = (texto: string) =>
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(caixa(), texto);
    caixa().dispatchEvent(new Event("input", { bubbles: true }));
  });
const menuDe = (id: string) => clicar(nota(id).querySelector<HTMLElement>("[aria-haspopup=menu]")!);
const linhasDoMenu = () => [...document.querySelectorAll("[role=menuitem], [role=menuitemradio]")].map((x) => x.getAttribute("aria-label") ?? x.textContent);
const tela = () => (
  <>
    <Painel leitura={leitura} fechar={fechou} />
    <Avisos />
  </>
);

beforeEach(async () => {
  pagina.loja = criarLoja(1);
  const pdf = {
    paginas: 6,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0, cortes: [0, 0, 600, 800] }),
    texto: async () => [],
    sumario: async () => [{ titulo: "Antes de plantar", lugar: { pagina: 2 }, filhos: [] }, { titulo: "O vaso", lugar: { pagina: 3 }, filhos: [] }],
    desenhar: async () => {},
  } as unknown as PdfAberto;
  leitura = { caminho: "C:\\horta.pdf", nome: "horta.pdf", pdf, anotacoes: new LojaNaMemoria(exemplo as Anotacao[]), escaneado: false };
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: colado } }));
  colado.mockClear();
  fechou.mockClear();
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("uma parte por página, com o capítulo, 'Sobre o PDF' primeiro e a marca na página aberta", async () => {
  mostrar(tela());
  await assenta();
  expect([...document.querySelectorAll("section")].map((s) => s.getAttribute("aria-label"))).toEqual(["Sobre o PDF", "Antes de plantar, página 2", "O vaso, página 3", "O vaso, página 6"]);
  fazer(() => pagina.loja.mudar(() => 3));
  expect(document.querySelector("h3[aria-current]")?.textContent).toBe("O vasop. 3");
});

it("clicar no trecho vai à página e o acende; sem comentário, oferece Comentar", async () => {
  loja().mudar({ ...a("a1")!, comentario: "" } as Anotacao);
  mostrar(tela());
  expect(procurar("button", "Comentar")).toBeUndefined();
  clicar(achar("button", A1));
  await assenta();
  expect(pagina.loja.ler()).toBe(2);
  expect(focoDe(leitura).ler().escolhida).toBe("a1");
  clicar(achar("button", "Comentar"));
  expect(nomeDoFoco()).toBe("Comentário");
});

it("no comentário, Enter confirma e Shift+Enter não", async () => {
  mostrar(tela());
  clicar(achar("button", "Comentário: A varanda da cozinha pega sol das 7h às 11h."));
  escrever("De manhã");
  expect(apertar("Shift+Enter").defaultPrevented).toBe(false);
  expect(a("a1")!.comentario).toBe("A varanda da cozinha pega sol das 7h às 11h.");
  escrever("De manhã\nsó");
  apertar("Enter");
  expect(a("a1")!.comentario).toBe("De manhã\nsó");
  expect(nomeDoFoco()).toBe("Comentário: De manhã\nsó");
});

it("Esc no comentário guarda o que se escreveu, e fechar o painel no meio também", () => {
  const { mudar } = mostrar(tela());
  clicar(achar("button", "Comentário: Mostrar para a Ana."));
  escrever("Um");
  apertar("Escape");
  expect(a("a4")!.comentario).toBe("Um");
  clicar(achar("button", "Comentário: Um"));
  escrever("Dois");
  mudar(null);
  expect(a("a4")!.comentario).toBe("Dois");
});

it("a nota se edita ali mesmo; apagar o texto todo e confirmar a apaga", () => {
  mostrar(tela());
  clicar(achar("button", "Anotação: Levar este guia para a Ana."));
  expect(caixa().value).toBe("Levar este guia para a Ana.");
  escrever("");
  expect(a("a6")).toBeTruthy();
  apertar("Enter");
  expect(a("a6")).toBeUndefined();
});

it("em + Anotar, Enter pula linha e Ctrl+Enter salva, na página ou no PDF todo", async () => {
  fazer(() => pagina.loja.mudar(() => 3));
  mostrar(tela());
  clicar(achar("button", "Anotar"));
  escrever("Uma");
  expect(apertar("Enter").defaultPrevented).toBe(false);
  expect(loja().lista()).toHaveLength(exemplo.length);
  escrever("Uma\nduas ");
  apertar("Ctrl+Enter");
  await assenta();
  expect(loja().lista().at(-1)).toMatchObject({ tipo: "nota", pagina: 3, texto: "Uma\nduas", deFora: false });
  expect(nomeDoFoco()).toBe("Anotar");
  clicar(achar("button", "Anotar"));
  escrever("Do PDF");
  clicar(achar("button", "PDF todo"));
  clicar(achar("button", "Salvar"));
  expect(loja().lista().at(-1)).toMatchObject({ pagina: null, texto: "Do PDF" });
});

it("o que estava escrito em + Anotar espera o painel voltar; Cancelar joga fora", () => {
  const { mudar } = mostrar(tela());
  clicar(achar("button", "Anotar"));
  escrever("Pela metade");
  mudar(null);
  mudar(tela());
  expect(nomeDoFoco()).toBe("Nova anotação");
  expect(caixa().value).toBe("Pela metade");
  apertar("Escape");
  clicar(achar("button", "Anotar"));
  expect(caixa().value).toBe("Pela metade");
  clicar(achar("button", "Cancelar"));
  clicar(achar("button", "Anotar"));
  expect(caixa().value).toBe("");
});

it("apagar passa o foco à vizinha e oferece Desfazer, que põe a mesma de volta", () => {
  mostrar(tela());
  const antes = loja().lista();
  menuDe("a2");
  clicar(achar("menuitem", "Apagar"));
  expect(a("a2")).toBeUndefined();
  expect(document.activeElement?.closest<HTMLElement>("[data-nota]")?.dataset.nota).toBeTruthy();
  clicar(achar("button", "Desfazer"));
  expect(loja().lista()).toBe(antes);
});

it("o “Anotação apagada” não vai junto para outro PDF", () => {
  mostrar(tela());
  menuDe("a2");
  clicar(achar("menuitem", "Apagar"));
  fazer(() => void mudouDeLugar());
  expect(procurar("button", "Desfazer")).toBeUndefined();
});

it("Desfazer devolve a apagada mesmo quando a pessoa já fez outra coisa depois", () => {
  mostrar(tela());
  const apagada = a("a2");
  menuDe("a2");
  clicar(achar("menuitem", "Apagar"));
  fazer(() => loja().mudar({ ...a("a1")!, comentario: "Outra coisa" } as Anotacao));
  clicar(achar("button", "Desfazer"));
  expect(a("a2")).toEqual(apagada);
  expect(a("a1")!.comentario).toBe("Outra coisa");
});

it("os três pontos trocam a cor, sublinham, mudam o comentário e copiam", async () => {
  mostrar(tela());
  menuDe("a1");
  expect(linhasDoMenu()).toEqual(["Amarelo", "Laranja", "Rosa", "Lilás", "Azul", "Verde", "Sublinhar", "Mudar o comentário", "Copiar", "Apagar"]);
  clicar(achar("menuitemradio", "Azul"));
  expect(a("a1")!.cor).toBe("azul");
  menuDe("a1");
  clicar(achar("menuitemradio", "Sublinhar"));
  expect(a("a1")).toMatchObject({ tipo: "sublinhado" });
  expect(a("a1")).not.toHaveProperty("cor");
  menuDe("a1");
  clicar(achar("menuitem", "Copiar"));
  await assenta();
  expect(colado).toHaveBeenCalledWith("anote a que horas o sol entra e a que horas ele sai\nA varanda da cozinha pega sol das 7h às 11h.\nAna: A minha pega sol à tarde. Dá no mesmo?");
  menuDe("a1");
  clicar(achar("menuitem", "Mudar o comentário"));
  expect(nomeDoFoco()).toBe("Comentário");
});

it("o texto escrito na página se muda nela: o menu leva até lá e abre a caixa", async () => {
  mostrar(tela());
  menuDe("a5");
  clicar(achar("menuitem", "Mudar o texto"));
  await assenta();
  expect(pagina.loja.ler()).toBe(2);
  expect(focoDe(leitura).ler()).toMatchObject({ escolhida: "a5", escrevendo: { id: "a5", onde: "pagina" } });
  expect(nota("a5").querySelector("textarea")).toBeNull();
});

it("a de outro programa só se copia e se apaga", () => {
  mostrar(tela());
  clicar(achar("button", A3));
  expect(procurar("button", "Comentar")).toBeUndefined();
  menuDe("a3");
  expect(linhasDoMenu()).toEqual(["Copiar", "Apagar"]);
  clicar(achar("menuitem", "Apagar"));
  expect(a("a3")).toBeUndefined();
});

it("o filtro esconde o resto, e volta a todas quando trocar a cor faria a anotação sumir", () => {
  mostrar(tela());
  clicar(achar("button", "Mostrar: Todas"));
  expect(linhasDoMenu()).toEqual(["Todas6", "Lilás1", "Verde1", "Sublinhado1", "Com comentário3", "Só o que escrevi2"]);
  clicar([...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")].find((x) => x.textContent === "Verde1")!);
  expect(nomes()).toEqual(["a1", "a7"]);
  menuDe("a1");
  clicar(achar("menuitemradio", "Rosa"));
  expect(filtroDe(leitura).ler()).toBe("todas");
  expect(nomes()).toHaveLength(exemplo.length);
});

it("as setas andam de uma anotação para a outra, e Esc apaga a escolha", () => {
  mostrar(tela());
  clicar(achar("button", A1));
  achar("button", A1).focus();
  apertar("ArrowDown");
  expect(nomeDoFoco()).toBe(A7);
  apertar("ArrowDown");
  expect(nomeDoFoco()).toBe(A2);
  apertar("ArrowUp");
  apertar("ArrowUp");
  expect(nomeDoFoco()).toBe(A1);
  apertar("Escape");
  expect(focoDe(leitura).ler().escolhida).toBeNull();
});

it("sem anotações, só a flor e o convite", () => {
  leitura = { ...leitura, anotacoes: new LojaNaMemoria() };
  mostrar(tela());
  expect(document.body.textContent).toContain("Grife um trecho da página ou clique em Anotar");
  expect(procurar("button", "Mostrar: Todas")).toBeUndefined();
  expect(achar("button", "Anotar")).toBeTruthy();
});

it("a lista acompanha a leitura, menos com a pessoa escrevendo ou com o mouse nela", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return 100 * Number(this.dataset.paginaDaLista ?? 0);
  });
  mostrar(tela());
  const lista = document.querySelector<HTMLElement>("section")!.parentElement!;
  const vira = async (n: number) => {
    fazer(() => pagina.loja.mudar(() => n));
    await assenta(320);
    return lista.scrollTop;
  };
  expect(await vira(3)).toBe(300);
  expect(await vira(4)).toBe(600);

  fazer(() => rascunhoDe(leitura).mudar((r) => ({ ...r, aberto: true })));
  expect(await vira(2)).toBe(600);
  clicar(achar("button", "Cancelar"));

  fazer(() => focoDe(leitura).mudar((f) => ({ ...f, escrevendo: { id: "a1", onde: "pagina" } })));
  expect(await vira(3)).toBe(600);
  fazer(() => focoDe(leitura).mudar((f) => ({ ...f, escrevendo: null })));

  const emCima = vi.spyOn(lista, "matches").mockReturnValue(true);
  expect(await vira(2)).toBe(600);
  emCima.mockRestore();
  expect(await vira(3)).toBe(300);
});

it("o trecho que atravessa páginas: a cor, o comentário e o apagar valem para as duas partes, num passo só", async () => {
  const base = exemplo[0] as Anotacao;
  leitura.anotacoes = new LojaNaMemoria([{ ...base, id: "x~1", pagina: 2 }, { ...base, id: "x~2", pagina: 3 }] as Anotacao[]);
  mostrar(tela());
  await assenta();
  menuDe("x~2");
  clicar(achar("menuitemradio", "Azul"));
  expect([a("x~1")!.cor, a("x~2")!.cor]).toEqual(["azul", "azul"]);
  menuDe("x~1");
  clicar(achar("menuitem", "Apagar"));
  expect(nomes()).toEqual([]);
  clicar(achar("button", "Desfazer"));
  expect([nomes(), a("x~2")!.cor]).toEqual([["x~1", "x~2"], "azul"]);
  fazer(() => loja().desfazer());
  expect([a("x~1")!.cor, a("x~2")!.cor]).toEqual([(base as { cor?: string }).cor, (base as { cor?: string }).cor]);
});

it("as respostas vêm embaixo do comentário, da mais antiga para a mais nova, com o nome, e não contam", async () => {
  leitura.anotacoes = new LojaNaMemoria(conversas as Anotacao[]);
  mostrar(tela());
  await assenta();
  expect(document.querySelector("h2")?.parentElement?.textContent).toContain("8");
  const primeira = nota(cod(1));
  expect([...primeira.querySelectorAll("[data-nota] [data-nota] > [data-principal]")].map((b) => [b.getAttribute("aria-label"), ...[...b.children].map((x) => x.textContent)])).toEqual([
    ["Resposta de Ana Prado: A rúcula. A minha fica na janela da cozinha.", "Ana Prado", "A rúcula. A minha fica na janela da cozinha."],
    ["Resposta de Rui Torres: A alface também, se pegar o sol da manhã.", "Rui Torres", "A alface também, se pegar o sol da manhã."],
  ]);
  expect(nota(cod(9)).textContent).toBe("Sem nomeCaco de telha também serve.");
  // Nenhuma aparece também como nota solta.
  expect(nomes()).toHaveLength(conversas.length);
});

it("clicar na resposta leva ao trecho e o acende; os três pontos dela copiam e apagam só ela", async () => {
  mostrar(tela());
  clicar(achar("button", A7));
  await assenta();
  expect([pagina.loja.ler(), focoDe(leitura).ler().escolhida]).toEqual([2, "a1"]);
  menuDe("a7");
  expect(linhasDoMenu()).toEqual(["Copiar", "Apagar"]);
  clicar(achar("menuitem", "Copiar"));
  await assenta();
  expect(colado).toHaveBeenLastCalledWith("Ana: A minha pega sol à tarde. Dá no mesmo?");
  menuDe("a7");
  clicar(achar("menuitem", "Apagar"));
  expect(nomes()).toEqual(["a6", "a1", "a2", "a5", "a4", "a3"]);
  expect(document.body.textContent).toContain("Resposta apagada");
  // O foco não se perde.
  expect(document.activeElement?.closest("[data-nota]")).toBeTruthy();
  clicar(achar("button", "Desfazer"));
  expect([a("a7"), focoDe(leitura).ler().escolhida]).toEqual([exemplo[6], "a1"]);
});

it("apagar o comentário apaga as respostas, e o aviso conta quantas", () => {
  leitura.anotacoes = new LojaNaMemoria(conversas as Anotacao[]);
  mostrar(tela());
  const antes = loja().lista();
  menuDe(cod(1));
  clicar(achar("menuitem", "Apagar"));
  expect(document.body.textContent).toContain("Comentário e 2 respostas apagados");
  expect(loja().lista()).toHaveLength(antes.length - 3);
  clicar(achar("button", "Desfazer"));
  expect(loja().lista()).toBe(antes);
});

it("o trecho que só tem resposta pode perder a cor, e continua no painel", () => {
  leitura.anotacoes = new LojaNaMemoria([{ ...exemplo[0], comentario: "" }, exemplo[6]] as Anotacao[]);
  mostrar(tela());
  menuDe("a1");
  clicar(achar("menuitemradio", "Verde"));
  expect(a("a1")!.cor).toBeNull();
  expect(nomes()).toEqual(["a1", "a7"]);
});
