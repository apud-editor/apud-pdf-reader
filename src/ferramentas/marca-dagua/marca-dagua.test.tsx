// Pôr a marca-d'água como a pessoa faz, com a oficina de mentira: o que se pede a ela, e o que a tela mostra e diz. O que entra
// no PDF se prova em src-tauri/caixas/oficina; as letras e as imagens de verdade, em marca-dagua.chrome.test.ts.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ErroDaPagina, type MotorDeTela } from "../../contratos/pdf.ts";
import { esvaziarAbas } from "../../moldura/abas.ts";
import { abrirArrastados } from "../../moldura/abrir.ts";
import { Avisos } from "../../pecas/Aviso.tsx";
import { achar, clicar, desligado, mostrar, procurar } from "../../pecas/para-testes.tsx";
import type { AvisoDaMontagem, Montagem } from "../../ponte/montar.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, escolhido, motorDeMentira, type ApoioDeMentira } from "../para-testes.ts";
import { naFolha } from "./conta.ts";
import type { Figura } from "./figura.ts";
import { marcaDagua } from "./marca-dagua.tsx";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
const janela = vi.hoisted(() => ({ escolher: vi.fn(), ler: vi.fn() }));
vi.mock("../../ponte/escolher.ts", async (original) => ({ ...(await original<object>()), escolherArquivos: janela.escolher, lerArquivoDoTipo: janela.ler }));
const oficina = vi.hoisted(() => ({ pedidos: [] as Montagem[], avisos: [] as AvisoDaMontagem[], erro: null as { caminho: string; erro: unknown } | null, abertas: 0 }));
vi.mock("../../ponte/montar.ts", async (original) => ({
  ...(await original<object>()),
  abrirMontador: () => {
    oficina.abertas++;
    return {
      montar: async (montagem: Montagem) => {
        if (montagem.fontes[0]!.caminho === oficina.erro?.caminho) throw oficina.erro.erro;
        oficina.pedidos.push(montagem);
        return { pdf: bytes(String(montagem.paginas.length)), avisos: oficina.avisos };
      },
      fechar: () => void oficina.abertas--,
    };
  },
}));
// O jsdom não desenha: um texto é uma figura de 40 pontos por letra, com 80 de altura.
vi.mock("./figura.ts", async (original) => ({
  ...(await original<object>()),
  abrirLetra: async () => {},
  escrever: (texto: string, cor: Figura["cor"]): Figura | null => (texto === "?" ? null : { cor, largura: 40 * texto.length, altura: 80, alfa: new Uint8Array(3200 * texto.length) }),
  abrirFigura: async (dados: ArrayBuffer): Promise<Figura | null> => {
    if (!dados.byteLength) throw new DOMException("não é imagem", "InvalidStateError");
    return dados.byteLength === 1 ? null : { cor: [0, 0, 0], largura: 2, altura: 1, alfa: new Uint8Array([255, 0]), cores: new Uint8Array(6) };
  },
  enderecoDe: ({ cor, largura, cores }: Figura) => `data:${cores ? "imagem" : cor},${largura}`,
}));

const [CONTRATO, RECIBO] = ["C:\\Casa\\Contrato.pdf", "C:\\Casa\\Recibo.pdf"];
let apoio: ApoioDeMentira;
beforeEach(() => {
  apoio = apoioDeMentira({ [CONTRATO]: "3", [RECIBO]: "1" });
  Object.assign(oficina, { pedidos: [], avisos: [], erro: null, abertas: 0 });
  janela.escolher.mockReset().mockResolvedValue([]);
  janela.ler.mockReset().mockResolvedValue(new ArrayBuffer(9));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => (vi.restoreAllMocks(), esvaziarAbas(), localStorage.clear()));

const espera = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const ate = (confere: () => void) => act(() => vi.waitFor(confere));
const texto = () => document.querySelector("main")!.textContent!;
const botao = (nome: string) => achar("button", nome) as HTMLButtonElement;
const opcao = (nome: string) => [...document.querySelectorAll<HTMLInputElement>("[type=radio]")].find((r) => r.closest("label")?.textContent === nome);
const escolher = (nome: string) => clicar(opcao(nome)!);
const escrever = (onde: HTMLInputElement, oque: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(onde, oque);
  onde.dispatchEvent(new Event("input", { bubbles: true }));
};
const campo = () => document.querySelector<HTMLInputElement>("input[maxlength]")!;
const marcas = () => [...document.querySelectorAll<HTMLImageElement>("[data-marca]")];
const IR = "Pôr marca-d'água";

async function entrar(motor: MotorDeTela = motorDeMentira) {
  const f = ferramenta(FICHAS["marca-dagua"], marcaDagua, { ...apoio, motor });
  mostrar(
    <>
      <f.Componente arquivo={CONTRATO} />
      <Avisos />
    </>,
  );
  await espera(40);
}
async function irEEsperar() {
  clicar(botao(IR));
  await ate(() => expect(procurar("button", "Mostrar na pasta") ?? procurar("button", "Abrir a pasta")).toBeTruthy());
  expect(oficina.abertas).toBe(0);
}
async function porOutro() {
  janela.escolher.mockResolvedValueOnce([escolhido(RECIBO)]);
  clicar(botao("Adicionar"));
  await espera(40);
}

it("começa com CÓPIA, atravessada, cinza e clara, já posta em todas as páginas", async () => {
  await entrar();
  expect(campo().value).toBe("CÓPIA");
  expect([...document.querySelectorAll<HTMLInputElement>("[type=radio]:checked")].map((r) => r.closest("label")!.textContent)).toEqual(["Texto", "Atravessada", "Clara", "Todas"]);
  expect(botao("Cinza").getAttribute("aria-pressed")).toBe("true");
  expect(marcas()).toHaveLength(3);
  // A prévia é a da conta: no meio da folha de 600 × 800, com a força que vai para o PDF.
  const { largura, altura, angulo } = naFolha({ largura: 600, altura: 800 }, 2.5, "atravessada", "texto");
  const { left, top, width, height, opacity, transform } = marcas()[0]!.style;
  expect([left, top, width, height].map(parseFloat)).toEqual([50 - largura / 12, 50 - altura / 16, largura / 6, altura / 8].map((n) => expect.closeTo(n, 3)));
  expect([opacity, transform]).toEqual(["0.2", `rotate(${-angulo.toFixed(6)}rad)`]);
  expect(texto()).toContain("Contrato (marca-d'água).pdf");
});

it("o que se escolhe aparece na hora e vai igual para o PDF; o original não muda", async () => {
  await entrar();
  act(() => escrever(campo(), "RASCUNHO"));
  await espera();
  clicar(botao("Vermelho"));
  ["Reta", "Forte"].forEach(escolher);
  expect(marcas().map((m) => [m.getAttribute("src"), m.style.opacity, m.style.transform])).toEqual(Array(3).fill(["data:200,30,30,320", "0.5", "rotate(0rad)"]));
  await irEEsperar();
  const [{ fontes, paginas, marca }] = oficina.pedidos as [Montagem];
  expect(fontes).toEqual([{ caminho: CONTRATO, senha: "", total: 3, anexos: true }]);
  expect(paginas.map((p) => [p.numero, p.giro])).toEqual([[1, 0], [2, 0], [3, 0]]);
  expect([marca!.forca, marca!.imagem.cor, marca!.imagem.largura, atob(marca!.imagem.alfa).length]).toEqual([0.5, [0xc8, 0x1e, 0x1e], 320, 25_600]);
  const { largura, altura } = naFolha({ largura: 600, altura: 800 }, 4, "reta", "texto");
  expect(marca!.lugares).toEqual([1, 2, 3].map((pagina) => ({ pagina, conta: [largura, 0, 0, altura, 300 - largura / 2, 400 - altura / 2].map((n) => expect.closeTo(n, 5)) })));
  expect([[...apoio.salvador.arquivos.keys()], apoio.disco.get(CONTRATO)]).toEqual([["Contrato (marca-d'água).pdf"], "3"]);
});

it("só em algumas páginas: a prévia mostra em quais, e as outras vão para o PDF sem ela", async () => {
  await entrar();
  escolher("Só algumas");
  await espera();
  expect([marcas().length, desligado(botao(IR))]).toEqual([0, true]);
  act(() => escrever(document.querySelector<HTMLInputElement>("input[placeholder]")!, "2-3"));
  await espera();
  expect(marcas()).toHaveLength(2);
  await irEEsperar();
  expect([oficina.pedidos[0]!.paginas.length, oficina.pedidos[0]!.marca!.lugares.map((l) => l.pagina)]).toEqual([3, [2, 3]]);
});

it("sem texto, só com espaços ou sem imagem não há o que pôr", async () => {
  await entrar();
  act(() => escrever(campo(), "  "));
  await espera();
  expect([marcas().length, desligado(botao(IR))]).toEqual([0, true]);
  escolher("Imagem");
  expect([desligado(botao(IR)), procurar("button", "Cinza")]).toEqual([true, undefined]);
  escolher("Texto");
  act(() => escrever(campo(), "?"));
  await espera();
  clicar(botao(IR));
  await ate(() => expect(texto()).toContain("Não dá para usar este texto como marca. Escreva outro."));
  expect(oficina.pedidos).toEqual([]);
});

it("uma imagem: escolhida na janela, com as cores dela; a que não abre diz o nome e o porquê", async () => {
  await entrar();
  escolher("Imagem");
  janela.ler.mockResolvedValueOnce(new ArrayBuffer(0));
  janela.escolher.mockResolvedValueOnce([escolhido("C:\\Fotos\\ruim.png")]);
  clicar(botao("Escolher imagem…"));
  await espera();
  expect(document.querySelector("[role=status]:not(:empty)")!.textContent).toBe("ruim.pngEstá estragada");
  expect(desligado(botao(IR))).toBe(true);
  janela.escolher.mockResolvedValueOnce([escolhido("C:\\Fotos\\logo.png")]);
  clicar(botao("Escolher outra…"));
  await espera();
  expect(marcas().map((m) => m.getAttribute("src"))).toEqual(Array(3).fill("data:imagem,2"));
  // Desistir na janela não tira a que já estava.
  clicar(botao("Escolher outra…"));
  await espera();
  expect(marcas()).toHaveLength(3);
  await irEEsperar();
  expect(atob(oficina.pedidos[0]!.marca!.imagem.cores!)).toHaveLength(6);
});

it("uma imagem solta na tela vira a marca; um PDF solto é mais um para receber a marca", async () => {
  await entrar();
  act(() => void abrirArrastados([escolhido("C:\\Fotos\\logo.jpg")]));
  await espera();
  expect(opcao("Imagem")!.checked).toBe(true);
  expect(marcas()[0]!.getAttribute("src")).toBe("data:imagem,2");
  act(() => void abrirArrastados([escolhido(RECIBO)]));
  await espera(40);
  expect([texto().includes("Recibo"), marcas().length]).toEqual([true, 2]);
});

it("vários PDFs: cada um ganha a sua cópia, e o aviso diz de qual é", async () => {
  await entrar();
  await porOutro();
  expect([texto().includes("2 PDFs"), opcao("Só algumas")]).toEqual([true, undefined]);
  oficina.avisos = [{ aviso: "sem-assinatura", fonte: 0 }];
  await irEEsperar();
  expect(oficina.pedidos.map((p) => [p.fontes[0]!.caminho, p.marca!.lugares.length])).toEqual([[CONTRATO, 3], [RECIBO, 1]]);
  expect(oficina.pedidos[0]!.marca!.imagem).toBe(oficina.pedidos[1]!.marca!.imagem);
  expect([...apoio.salvador.arquivos.keys()]).toEqual(["Contrato (marca-d'água).pdf", "Recibo (marca-d'água).pdf"]);
  expect(document.querySelector("[aria-label='Vale conferir']")!.textContent).toMatch(/Contrato.*Recibo/);
});

it("com vários, o erro diz por causa de qual, e nenhum fica pela metade", async () => {
  await entrar();
  await porOutro();
  oficina.erro = { caminho: RECIBO, erro: new ErroDaOficina("estragado") };
  clicar(botao(IR));
  await ate(() => expect(texto()).toContain("Foi por causa de Recibo."));
  expect([[...apoio.salvador.arquivos.keys()], oficina.abertas]).toEqual([[], 0]);
});

it("uma página estragada não impede as outras, e o PDF novo diz qual ficou em branco", async () => {
  const motor: MotorDeTela = {
    abrir: async (...args) => {
      const aberto = await motorDeMentira.abrir(...args);
      return { ...aberto, pagina: async (n: number) => (n === 2 ? Promise.reject(new ErroDaPagina(n)) : aberto.pagina(n)) };
    },
  };
  oficina.avisos = [{ aviso: "pagina-em-branco", fonte: 0, pagina: 2 }];
  await entrar(motor);
  await irEEsperar();
  expect(oficina.pedidos[0]!.marca!.lugares.map((l) => l.pagina)).toEqual([1, 3]);
  expect(document.querySelector("[aria-label='Vale conferir']")!.textContent).toContain("ficou em branco");
});
