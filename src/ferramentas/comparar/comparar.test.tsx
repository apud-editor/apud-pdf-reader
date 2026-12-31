// Escolher o antigo e o novo, como a pessoa faz. Quem compara (src/comparar) e quem mostra (src/leitura/ao-lado) são de mentira.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { comparar, Resultado } from "../../comparar/index.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { abas, abrirPdf, ativarAba, esvaziarAbas, INICIO } from "../../moldura/abas.ts";
import { abrirArrastados } from "../../moldura/abrir.ts";
import { Voz } from "../../pecas/falar.tsx";
import { achar, clicar, desligado, mostrar, nomeDoFoco } from "../../pecas/para-testes.tsx";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, escolhido, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { moldeDeComparar, type Pecas } from "./comparar.tsx";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
const janela = vi.hoisted(() => ({ escolher: vi.fn<(tipo: string, varios: boolean) => Promise<{ caminho: string; nome: string }[]>>() }));
vi.mock("../../ponte/escolher.ts", async (original) => ({ ...(await original<object>()), escolherArquivos: janela.escolher }));

const escaneadas = vi.hoisted(() => ({ de: new Set<number>() }));
vi.mock("../molde/imagens.ts", () => ({
  acharImagens: async ({ paginas }: { paginas: number }) => (escaneadas.de.has(paginas) ? Array.from({ length: paginas }, (_, i) => i + 1) : []),
}));

const CASA = "C:\\Casa\\";
const RESULTADO: Resultado = { mudancas: [], conferir: [], fora: [], nadaEmComum: false, naoComparados: [], pares: [] };
let apoio: ApoioDeMentira;
let compara: ReturnType<typeof vi.fn<typeof comparar>>;
let mostra: ReturnType<typeof vi.fn<Pecas["mostrar"]>>;
let contador = 0;

beforeEach(() => {
  apoio = apoioDeMentira({ [`${CASA}Antes.pdf`]: "4", [`${CASA}Depois.pdf`]: "5", [`${CASA}Banco.pdf`]: "senha:abc:3" });
  compara = vi.fn<typeof comparar>(async () => RESULTADO);
  mostra = vi.fn<Pecas["mostrar"]>();
  janela.escolher.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (escaneadas.de.clear(), vi.unstubAllGlobals(), vi.restoreAllMocks(), esvaziarAbas()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const texto = () => document.querySelector("main")!.textContent!;
const lugar = (qual: 0 | 1) => document.querySelector<HTMLElement>(`[data-lugar="${qual}"]`)!.textContent!;
const botao = () => achar("button", "Comparar");

const leitor = { ler: vi.fn(), fechar: vi.fn(async () => {}) } as unknown as LeitorDePaginas;
async function entrar(arquivo?: string) {
  const molde = moldeDeComparar({ comparar: compara, motor: motorDeMentira, criarLeitor: async () => leitor, mostrar: mostra });
  const f = ferramenta({ ...FICHAS.comparar, id: `comparar-${++contador}` } as never, molde, apoio);
  mostrar(
    <>
      <f.Componente arquivo={arquivo} />
      <div id="voz">
        <Voz />
      </div>
    </>,
  );
  await espera();
}
async function escolher(botaoDele: string, ...nomes: string[]) {
  janela.escolher.mockResolvedValueOnce(nomes.map((n) => escolhido(CASA + n)));
  clicar(achar("button", botaoDele));
  await espera();
}
const osDois = async () => {
  await escolher("Escolher PDF… O antigo", "Antes.pdf");
  await escolher("Escolher PDF… O novo", "Depois.pdf");
};

it("do começo ao fim pelo teclado: cada PDF no seu lugar, o foco no que falta, e o que se achou aparece nos dois", async () => {
  await entrar();
  expect([...document.querySelectorAll("[data-lugar] h2")].map((h) => h.textContent)).toEqual(["O antigo", "O novo"]);
  expect([nomeDoFoco(), desligado(achar("button", "Trocar de lugar"))]).toEqual(["Escolher PDF… O antigo", true]);
  await escolher("Escolher PDF… O antigo", "Antes.pdf");
  // A janela do Windows aberta por um lugar deixa escolher um só.
  expect(janela.escolher).toHaveBeenLastCalledWith("pdf", false);
  expect([lugar(0), nomeDoFoco(), desligado(botao())]).toEqual([expect.stringContaining("4 páginas"), "Escolher PDF… O novo", true]);
  await escolher("Escolher PDF… O novo", "Depois.pdf");
  expect([lugar(1), nomeDoFoco(), desligado(botao())]).toEqual([expect.stringContaining("5 páginas"), "Comparar", false]);
  // Não faz arquivo: não se fala de nome nem de pasta.
  expect(texto()).not.toContain("Vai se chamar");
  clicar(botao());
  await espera();
  expect(compara).toHaveBeenCalledTimes(1);
  const { antigo, novo } = compara.mock.calls[0]![0];
  expect([antigo.pdf, novo.pdf].map((b) => new TextDecoder().decode(b))).toEqual(["4", "5"]);
  expect(mostra).toHaveBeenCalledTimes(1);
  expect(mostra.mock.calls[0]).toMatchObject([{ antigo: { nome: "Antes.pdf", total: 4 }, novo: { nome: "Depois.pdf", total: 5 } }, RESULTADO]);
  expect(apoio.salvador.arquivos.size).toBe(0);
  // De volta à ferramenta, as escolhas continuam lá.
  expect([lugar(0), lugar(1), desligado(botao())]).toEqual([expect.stringContaining("Antes"), expect.stringContaining("Depois"), false]);
});

it("o PDF aberto é o antigo; trocar de lugar o faz o novo, e o leitor de tela fica sabendo", async () => {
  await entrar(`${CASA}Depois.pdf`);
  expect([lugar(0), nomeDoFoco()]).toEqual([expect.stringContaining("Depois"), "Escolher PDF… O novo"]);
  await escolher("Escolher PDF… O novo", "Antes.pdf");
  clicar(achar("button", "Trocar de lugar"));
  expect([lugar(0), lugar(1)]).toEqual([expect.stringContaining("Antes"), expect.stringContaining("Depois")]);
  expect(document.querySelector("#voz")!.textContent).toContain("O antigo: Antes");
  clicar(botao());
  await espera();
  expect(mostra.mock.calls[0]![0]).toMatchObject({ antigo: { nome: "Antes.pdf" }, novo: { nome: "Depois.pdf" } });
});

it("o que se solta em cima de um lugar vai para ele; dois de uma vez ocupam os dois", async () => {
  await entrar();
  const alvo = (qual: 0 | 1 | null) => vi.stubGlobal("document", Object.assign(document, { elementFromPoint: () => (qual === null ? document.body : document.querySelector(`[data-lugar="${qual}"] p`)) }));
  alvo(1);
  act(() => abrirArrastados([escolhido(`${CASA}Depois.pdf`)], { x: 5, y: 5 }));
  await espera();
  expect([lugar(0), lugar(1)]).toEqual([expect.stringContaining("Arraste o PDF para cá"), expect.stringContaining("Depois")]);
  alvo(null);
  act(() => abrirArrastados([escolhido(`${CASA}Antes.pdf`)], { x: 5, y: 5 }));
  await espera();
  expect(lugar(0)).toContain("Antes");
  act(() => abrirArrastados([escolhido(`${CASA}Depois.pdf`), escolhido(`${CASA}Antes.pdf`)], { x: 5, y: 5 }));
  await espera();
  expect([lugar(0), lugar(1)]).toEqual([expect.stringContaining("Depois"), expect.stringContaining("Antes")]);
  Reflect.deleteProperty(document, "elementFromPoint");
});

it("o mesmo PDF nos dois lugares não se compara, ainda que o caminho venha escrito de outro jeito", async () => {
  await entrar(`${CASA}Antes.pdf`);
  apoio.disco.set("c:\\casa\\ANTES.pdf", "4");
  janela.escolher.mockResolvedValueOnce([escolhido("c:\\casa\\ANTES.pdf")]);
  clicar(achar("button", "Escolher PDF… O novo"));
  await espera();
  expect(texto()).toContain("É o mesmo PDF nos dois lugares.");
  expect(desligado(botao())).toBe(true);
});

it("a senha se escreve uma vez: serve para comparar e para abrir os dois", async () => {
  await entrar(`${CASA}Antes.pdf`);
  await escolher("Escolher PDF… O novo", "Banco.pdf");
  expect([lugar(1), desligado(botao())]).toEqual([expect.stringContaining("senha"), true]);
  const campo = document.querySelector<HTMLInputElement>("input[type=password]")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "abc");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => campo.form!.requestSubmit());
  await espera();
  expect(desligado(botao())).toBe(false);
  clicar(botao());
  await espera();
  expect(compara.mock.calls[0]![0].novo.senha).toBe("abc");
  expect(mostra.mock.calls[0]![0].novo).toMatchObject({ caminho: `${CASA}Banco.pdf`, senha: "abc" });
});

it("quem foi ler outro PDF durante a comparação não é tirado dele: o que se achou espera a volta", async () => {
  let solta!: (r: Resultado) => void;
  compara.mockImplementation(() => new Promise((r) => (solta = r)));
  await entrar();
  await osDois();
  clicar(botao());
  await espera();
  act(() => abrirPdf("C:\\Livro.pdf", "Livro.pdf"));
  solta(RESULTADO);
  await espera();
  expect(mostra).not.toHaveBeenCalled();
  expect(abas().ativa).not.toBe(INICIO);
  act(() => ativarAba(INICIO));
  await espera();
  expect(mostra).toHaveBeenCalledTimes(1);
});

it("cancelar para a comparação e volta às escolhas", async () => {
  let sinal!: AbortSignal;
  compara.mockImplementation(({ parar }) => ((sinal = parar!), new Promise((_, falha) => parar!.addEventListener("abort", () => falha(parar!.reason)))));
  await entrar();
  await osDois();
  clicar(botao());
  await espera();
  expect(texto()).toContain("Comparando os dois…");
  clicar(achar("button", "Cancelar"));
  await espera();
  expect([sinal.aborted, desligado(botao())]).toEqual([true, false]);
  expect(mostra).not.toHaveBeenCalled();
});

const comNome = (name: string) => Object.assign(new Error("x"), { name });
it.each([
  [comNome("PasswordException"), "Um dos dois tem senha."],
  [comNome("InvalidPDFException"), "Um dos dois está estragado."],
  [new Error("caiu"), "Os dois PDFs continuam como estavam."],
])("quando não dá certo (%s), a tela diz por quê", async (erro, frase) => {
  compara.mockRejectedValue(erro);
  await entrar();
  await osDois();
  clicar(botao());
  await espera();
  expect(document.querySelector("[role=alert]")!.textContent).toBe(`Não deu para comparar${frase}`);
  expect(mostra).not.toHaveBeenCalled();
});

it("um deles saiu da pasta enquanto a pessoa escolhia: a tela diz isso", async () => {
  await entrar();
  await osDois();
  apoio.disco.delete(`${CASA}Depois.pdf`);
  clicar(botao());
  await espera();
  expect(document.querySelector("[role=alert]")!.textContent).toContain("Um dos dois não está mais na pasta.");
  expect(compara).not.toHaveBeenCalled();
});

/** O `Foto.pdf`, de duas páginas, é uma imagem em cada uma; os outros têm texto, em espanhol. */
function comEscaneado() {
  apoio.disco.set(`${CASA}Foto.pdf`, "2");
  escaneadas.de.add(2);
  const { abrir } = motorDeMentira;
  vi.spyOn(apoio.motor, "abrir").mockImplementation(async (dados, senha) => {
    const pdf = await abrir(dados, senha);
    return pdf.paginas === 2 ? Object.assign(pdf, { texto: async () => [] }) : Object.assign(pdf, { informacoes: async () => ({ idioma: "es" }) });
  });
}

it("escaneado: oferece reconhecer antes, diz de qual dos dois é, e o idioma vem do que tem texto", async () => {
  comEscaneado();
  await entrar();
  await escolher("Escolher PDF… O antigo", "Antes.pdf");
  expect(texto()).not.toContain("Idioma do texto");
  await escolher("Escolher PDF… O novo", "Foto.pdf");
  await espera(60);
  expect(texto()).toContain("O novo: as páginas são imagens");
  expect(document.querySelector<HTMLSelectElement>("select")!.selectedOptions[0]!.textContent).toBe("Espanhol");
  clicar(botao());
  await espera();
  const { antigo, novo } = compara.mock.calls[0]![0];
  expect([typeof antigo.reconhecido, typeof novo.reconhecido]).toEqual(["function", "function"]);
});

it("o idioma de ler as imagens é o do texto que há, mesmo de quem aperta Comparar antes de a lista o saber", async () => {
  apoio.disco.set(`${CASA}Foto.pdf`, "2");
  escaneadas.de.add(2);
  const { abrir } = motorDeMentira;
  const nunca = new Promise<never>(() => {});
  let abertos = 0;
  vi.spyOn(apoio.motor, "abrir").mockImplementation(async (dados, senha) => {
    const pdf = await abrir(dados, senha);
    if (pdf.paginas === 2) return Object.assign(pdf, { texto: async () => [], informacoes: async () => ({ idioma: "en-US" }) });
    // O da lista só chega a dizer que tem texto: o idioma dele demora.
    const daLista = !abertos++;
    let pedidos = 0;
    return Object.assign(pdf, { informacoes: async () => ({ idioma: "en-US" }), texto: () => (daLista && pedidos++ ? nunca : Promise.resolve([{ texto: "el perro y los gatos del vecino con una pelota y su hermano se fueron al parque pero ya es muy tarde cuando", quadro: { x1: 0, y1: 0, x2: 500, y2: 10 }, fimDaLinha: true }] as never)) });
  });
  const lerPagina = vi.fn<(...a: unknown[]) => Promise<never>>(() => Promise.reject(new Error("não se leu")));
  Object.assign(leitor, { lerPagina, trabalhadores: 1 });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 10, height: 10, close() {} }));
  compara.mockImplementation(async ({ antigo }) => (await antigo.reconhecido!(1), RESULTADO));
  await entrar();
  await escolher("Escolher PDF… O antigo", "Foto.pdf");
  await escolher("Escolher PDF… O novo", "Antes.pdf");
  clicar(botao());
  await espera(80);
  expect(lerPagina).toHaveBeenCalledWith(expect.anything(), "spa", expect.anything());
});

it("escaneado: deixado de fora, nada se reconhece", async () => {
  comEscaneado();
  await entrar();
  await escolher("Escolher PDF… O antigo", "Foto.pdf");
  await escolher("Escolher PDF… O novo", "Antes.pdf");
  await espera(60);
  expect(texto()).toContain("O antigo: as páginas são imagens");
  clicar([...document.querySelectorAll<HTMLElement>("label, button")].find((x) => x.textContent === "Deixar de fora")!);
  await espera();
  clicar(botao());
  await espera();
  expect([compara.mock.calls[0]![0].antigo.reconhecido, compara.mock.calls[0]![0].novo.reconhecido]).toEqual([undefined, undefined]);
});

it("as páginas que se perderam num PDF remontado chegam à comparação: ela tem de dizer que ficaram fora", async () => {
  apoio.oficina = { ler: async () => ({ paginas: 6 }) as never, remontar: async () => ({ pdf: bytes("6"), perdidas: [2] }) };
  await entrar();
  await osDois();
  clicar(botao());
  await espera();
  expect(compara.mock.calls[0]![0].antigo.perdidas).toEqual([2]);
});
