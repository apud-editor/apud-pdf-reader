// O molde como a pessoa o usa, com a ferramenta de exemplo e o programa de mentira.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EncaixeDe } from "../../encaixes/index.ts";
import { abrirArrastados } from "../../moldura/abrir.ts";
import { abas, abrirFerramenta, abrirPdf, esvaziarAbas, INICIO } from "../../moldura/abas.ts";
import { Avisos } from "../../pecas/Aviso.tsx";
import { Voz } from "../../pecas/falar.tsx";
import { achar, apertar, clicar, desligado, fazer, mostrar, nomeDoFoco, procurar } from "../../pecas/para-testes.tsx";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { exemplo, FICHA_DO_EXEMPLO } from "../exemplo/exemplo.tsx";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, escolhido, type ApoioDeMentira } from "../para-testes.ts";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
const janela = vi.hoisted(() => ({ escolher: vi.fn<() => Promise<{ caminho: string; nome: string }[]>>() }));
vi.mock("../../ponte/escolher.ts", async (original) => ({ ...(await original<object>()), escolherArquivos: janela.escolher }));

const CASA = "C:\\Casa\\";
let apoio: ApoioDeMentira;
let contador = 0;

beforeEach(() => {
  apoio = apoioDeMentira({ [`${CASA}Horta.pdf`]: "6", [`${CASA}Contrato.pdf`]: "2", [`${CASA}Banco.pdf`]: "senha:abc:3" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const ate = (confere: () => void) => act(() => vi.waitFor(confere));
const texto = () => document.querySelector("main")!.textContent!;

/** Cada teste tem a sua ferramenta: as que ficam trabalhando não passam de um para o outro. */
function criar(demora = 0) {
  const ficha = { ...FICHA_DO_EXEMPLO, id: `exemplo-${++contador}` };
  return ferramenta(ficha, exemplo(demora), apoio);
}
async function entrar(arquivo?: string, f: EncaixeDe<"ferramenta"> = criar()) {
  const tela = mostrar(
    <>
      <f.Componente arquivo={arquivo} />
      <Avisos />
      <div id="voz">
        <Voz />
      </div>
    </>,
  );
  await espera();
  return { ...tela, f };
}
const escreverEm = (campo: HTMLInputElement, oque: string) =>
  fazer(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, oque);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
const vaoSerEscolhidos = (...nomes: string[]) => janela.escolher.mockResolvedValueOnce(nomes.map((n) => escolhido(CASA + n)));

it("do começo ao fim pelo teclado: o foco está sempre no botão da vez", async () => {
  await entrar();
  expect(texto()).toContain("Arraste os PDFs para cá");
  expect(nomeDoFoco()).toBe("Escolher PDFs…");
  vaoSerEscolhidos("Horta.pdf");
  clicar(document.activeElement as HTMLElement);
  await espera();
  expect(texto()).toContain("6 páginas");
  expect(texto()).toContain("Horta.pdf" + "C: › Casa");
  expect(nomeDoFoco()).toBe("Fazer o exemplo");
  clicar(document.activeElement as HTMLElement);
  expect(nomeDoFoco()).toBe("Cancelar");
  await ate(() => expect(procurar("button", "Abrir")).toBeTruthy());
  expect(nomeDoFoco()).toBe("Abrir");
  expect(texto()).toContain("Salvo em C: › Casa");
  expect(document.querySelector("[aria-label='Vale conferir']")!.textContent).toContain("p. 3");
  clicar(document.activeElement as HTMLElement);
  expect(apoio.abertosAqui).toEqual(["Horta.pdf"]);
  clicar(achar("button", "Mostrar na pasta"));
  expect(apoio.naPasta).toHaveLength(1);
});

it("vindo do menu Mais, já começa com o PDF", async () => {
  await entrar(`${CASA}Contrato.pdf`);
  expect(texto()).toContain("2 páginas");
  expect(desligado(achar("button", "Fazer o exemplo"))).toBe(false);
});

it("a espera diz a página e a barra; cancelar volta para as escolhas", async () => {
  // O trabalho para na terceira página até ser cancelado: contando tempo, numa máquina lenta ele acabava antes do exame.
  const parado = ferramenta(
    { ...FICHA_DO_EXEMPLO, id: `exemplo-${++contador}` },
    {
      ...exemplo(0),
      trabalho: ({ andar, parar }) => (andar(2), new Promise<never>((_, falha) => parar.addEventListener("abort", () => falha(parar.reason)))),
    },
    apoio,
  );
  await entrar(`${CASA}Horta.pdf`, parado);
  clicar(achar("button", "Fazer o exemplo"));
  await ate(() => expect(texto()).toContain("Página 3 de 6"));
  const barra = document.querySelector("[role=progressbar]")!;
  expect(barra.getAttribute("aria-valuenow")).toBe("2");
  expect(document.querySelector<HTMLInputElement>("input[value=imagens]")!.disabled).toBe(true);
  clicar(achar("button", "Cancelar"));
  await espera(80);
  expect(procurar("button", "Fazer o exemplo")).toBeTruthy();
  expect(nomeDoFoco()).toBe("Fazer o exemplo");
  expect(apoio.salvador.arquivos.size).toBe(0);
});

it("só algumas páginas: o clique escreve no campo, e o campo marca as páginas", async () => {
  await entrar(`${CASA}Horta.pdf`);
  clicar(document.querySelector<HTMLElement>("input[value=algumas]")!);
  expect(desligado(achar("button", "Fazer o exemplo"))).toBe(true);
  for (const n of [1, 2, 3, 5]) clicar(achar("button", `Página ${n}`));
  const campo = document.querySelector<HTMLInputElement>("input[type=text]")!;
  expect(campo.value).toBe("1-3, 5");
  expect(achar("button", "Página 5").getAttribute("aria-pressed")).toBe("true");
  expect(achar("button", "Página 4").getAttribute("aria-pressed")).toBe("false");
  const escrever = (oque: string) => escreverEm(campo, oque);
  escrever("4-9");
  expect(document.querySelector("[role=alert]")?.textContent ?? "").toBe("");
  fazer(() => (campo.focus(), campo.blur()));
  expect(document.querySelector("form [role=alert], main [role=alert]")!.textContent).toBe("Este PDF vai até a página 6.");
  expect(desligado(achar("button", "Fazer o exemplo"))).toBe(true);
  escrever("4-6");
  expect(achar("button", "Página 6").getAttribute("aria-pressed")).toBe("true");
});

it("muda de lugar e tira pelo teclado, dizendo o que fez, e o foco vai junto", async () => {
  await entrar(`${CASA}Horta.pdf`);
  vaoSerEscolhidos("Contrato.pdf", "Banco.pdf");
  clicar(achar("button", "Adicionar"));
  await espera();
  expect(document.querySelector("[aria-label='Senha de Banco']")).toBeTruthy();
  achar("button", "Horta, 1 de 3").focus();
  fazer(() => void apertar("Ctrl+ArrowRight"));
  expect(nomeDoFoco()).toBe("Horta, 2 de 3");
  expect(document.getElementById("voz")!.textContent).toBe("Horta: 2 de 3");
  fazer(() => void apertar("ArrowRight"));
  expect(nomeDoFoco()).toBe("Banco, 3 de 3");
  fazer(() => void apertar("Delete"));
  expect(nomeDoFoco()).toBe("Horta, 2 de 2");
  clicar(achar("button", "Tirar Contrato da lista"));
  expect(procurar("button", "Horta, 1 de 1")).toBeTruthy();
});

it("um arquivo com senha: a errada diz que está errada, sem perder o foco nem o que se escreveu, e a certa abre", async () => {
  await entrar(`${CASA}Banco.pdf`);
  const campo = document.querySelector<HTMLInputElement>("[aria-label='Senha de Banco']")!;
  expect(document.activeElement).toBe(campo);
  expect(campo.type).toBe("password");
  expect(desligado(achar("button", "Abrir"))).toBe(true);
  expect(desligado(achar("button", "Fazer o exemplo"))).toBe(true);

  escreverEm(campo, "ABC");
  clicar(achar("button", "Abrir"));
  await espera();
  expect(document.querySelector("main [role=alert]")!.textContent).toBe("Senha errada. Confira as maiúsculas.");
  expect([document.activeElement, campo.value]).toEqual([campo, "ABC"]);
  // Ao corrigir, o aviso sai.
  escreverEm(campo, "abc");
  expect(document.querySelector("main [role=alert]")).toBeNull();
  clicar([...document.querySelectorAll("label")].find((l) => l.textContent === "Mostrar a senha")!);
  expect(campo.type).toBe("text");

  clicar(achar("button", "Abrir"));
  await espera();
  expect(texto()).toContain("3 páginas");
  expect(campo.isConnected).toBe(false);
  expect(nomeDoFoco()).toBe("Fazer o exemplo");
});

it("não deu certo: diz por quê, e tentar de novo mantém o que estava escolhido", async () => {
  await entrar(`${CASA}Horta.pdf`);
  const falhar = [...document.querySelectorAll("label")].find((l) => l.textContent === "Dar errado na página 2")!;
  clicar(falhar);
  clicar(achar("button", "Fazer o exemplo"));
  await ate(() => expect(document.querySelector("main [role=alert]")?.textContent).toContain("A página 2 pediu para dar errado."));
  expect(nomeDoFoco()).toBe("Tentar de novo");
  expect(desligado(achar("button", "Mudar o nome ou a pasta…"))).toBe(true);
  janela.escolher.mockResolvedValueOnce([]);
  clicar(achar("button", "Escolher PDFs…"));
  await espera();
  // Desistiu de escolher outro: volta para as escolhas, com o PDF e as opções no lugar.
  expect(texto()).toContain("6 páginas");
  expect(falhar.isConnected ? falhar.querySelector("input")!.checked : document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[1]!.checked).toBe(true);
});

it("a pasta não deixa gravar: dá para mudar dali mesmo", async () => {
  await entrar(`${CASA}Horta.pdf`);
  const { salvar } = apoio.salvador;
  apoio.salvador.salvar = async () => Promise.reject(new ErroAoSalvar("so-leitura", "Horta.pdf"));
  clicar(achar("button", "Fazer o exemplo"));
  await ate(() => expect(texto()).toContain("A pasta C: › Casa não deixa gravar."));
  apoio.salvador.salvar = salvar;
  clicar(achar("button", "Mudar o nome ou a pasta…"));
  await espera();
  clicar(achar("button", "Tentar de novo"));
  await ate(() => expect(texto()).toContain("Outro nome.pdf"));
});

it("o arquivo novo sumiu depois de pronto: avisa em vez de não fazer nada", async () => {
  await entrar(`${CASA}Horta.pdf`);
  clicar(achar("button", "Fazer o exemplo"));
  await ate(() => expect(procurar("button", "Mostrar na pasta")).toBeTruthy());
  apoio.mostrarNaPasta = async () => Promise.reject("sumiu");
  clicar(achar("button", "Mostrar na pasta"));
  await espera();
  expect(document.body.textContent).toContain("Não encontrei Horta.pdf");
});

it("sair da ferramenta não para o trabalho: ao voltar, está lá", async () => {
  const f = criar(30);
  const { mudar } = await entrar(`${CASA}Contrato.pdf`, f);
  clicar(achar("button", "Fazer o exemplo"));
  mudar(<main />);
  await ate(() => expect(apoio.salvador.arquivos.has("Contrato.pdf")).toBe(true));
  mudar(<f.Componente />);
  expect(texto()).toContain("Salvo em C: › Casa");
  // Depois de vista, ela não fica guardada para sempre.
  mudar(<main />);
  await espera();
  mudar(<f.Componente />);
  expect(texto()).toContain("Arraste os PDFs para cá");
});

it("pedir de novo pelo menu Mais, com o mesmo PDF, começa outra vez", async () => {
  const f = criar();
  act(() => abrirFerramenta(f.id, `${CASA}Horta.pdf`));
  await entrar(`${CASA}Horta.pdf`, f);
  clicar(achar("button", "Fazer o exemplo"));
  await ate(() => expect(texto()).toContain("Salvo em"));
  act(() => abrirFerramenta(f.id, `${CASA}Horta.pdf`));
  await espera();
  expect(texto()).toContain("6 páginas");
  expect(desligado(achar("button", "Fazer o exemplo"))).toBe(false);
});

it("o que se solta na janela vai para a ferramenta só quando ela está na frente e o arquivo serve", async () => {
  await entrar();
  act(() => abrirArrastados([escolhido(`${CASA}Horta.pdf`), escolhido(`${CASA}foto.png`)]));
  await espera();
  expect(texto()).toContain("6 páginas");
  expect(abas().pdfs).toEqual([]);
  act(() => abrirPdf(`${CASA}Horta.pdf`, "Horta.pdf"));
  act(() => abrirArrastados([escolhido(`${CASA}Contrato.pdf`)]));
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["Horta.pdf", "Contrato.pdf"]);
  expect(abas().ativa).not.toBe(INICIO);
});

it("com o botão principal ainda desligado, quem segura o foco é a tela, com o nome da ferramenta", async () => {
  await entrar(`${CASA}Sumiu.pdf`);
  expect(desligado(achar("button", "Fazer o exemplo"))).toBe(true);
  expect([document.activeElement!.tagName, nomeDoFoco()]).toEqual(["MAIN", FICHA_DO_EXEMPLO.nome]);
});
