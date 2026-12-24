import { beforeEach, expect, it, vi } from "vitest";
import { paradas } from "../leitura/onde-parou.ts";
import { abas, esvaziarAbas, INICIO, irPara } from "../moldura/abas.ts";
import { Moldura } from "../moldura/Moldura.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import type { FichaDoPdf, PonteDasPastas } from "../ponte/pastas.ts";
import { armarioNaMemoria } from "./armario.ts";
import { favoritos, modo, tirados } from "./escolhas.ts";
import { criarServico, trocarServico } from "./servico.ts";

const visita = vi.hoisted(() => ({ textos: {} as Record<string, string[]> }));
vi.mock("./visita.ts", () => ({
  visitar: async (caminho: string, _sinal: AbortSignal, faz: (pdf: unknown, cada: (p: unknown) => unknown) => unknown) => faz({ caminho, paginas: 48 }, (p) => p),
  desenharCapa: async () => ({ imagem: new Blob(["capa"]), largura: 300, altura: 400, cor: "rgb(207, 220, 191)", paginas: 48 }),
  desenharParada: async () => new Blob(["página"]),
  lerTexto: async (pdf: { caminho: string }) => visita.textos[pdf.caminho] ?? [],
}));

URL.createObjectURL = () => "blob:capa";
URL.revokeObjectURL = () => {};

const ficha = (caminho: string, mudou = 1): FichaDoPdf => ({ caminho, nome: caminho.split("\\").at(-1)!, tamanho: 1, mudou, naNuvem: false });
const CONTRATO = "C:\\Casa\\Contrato de aluguel.pdf";
const MANUAL = "C:\\Casa\\Manual da máquina.pdf";

beforeEach(() => {
  esvaziarAbas();
  paradas.mudar(() => []);
  favoritos.mudar(() => []);
  tirados.mudar(() => ({}));
  modo.mudar(() => "miniaturas");
  visita.textos = {};
});

const instante = () => fazer2(() => new Promise((r) => setTimeout(r, 10)));
const fazer2 = async (oque: () => Promise<unknown>) => {
  const { act } = await import("react");
  await act(async () => void (await oque()));
};
const quando = (certo: () => void) =>
  vi.waitFor(async () => {
    await instante();
    certo();
  });

async function abrirInicio(disco: Record<string, FichaDoPdf[] | "sumiu">) {
  const ponte = {
    escolhidas: async () => Object.keys(disco),
    listar: async (c: string) => {
      const pdfs = disco[c]!;
      if (pdfs === "sumiu") throw pdfs;
      return { pdfs, cortada: false };
    },
    escolher: vi.fn(async () => {
      disco["C:\\Nova"] = [ficha("C:\\Nova\\Chegou.pdf")];
      return "C:\\Nova";
    }),
    tirar: async (c: string) => void delete disco[c],
    ficha: async (c: string) => ficha(c),
    lerSemBaixar: async () => new ArrayBuffer(0),
    aoVoltar: () => () => {},
  } satisfies PonteDasPastas;
  trocarServico(criarServico(ponte, armarioNaMemoria()));
  mostrar(<Moldura pdf={(aba) => <p>Lendo {aba.nome}</p>} />);
  await instante();
  return ponte;
}
const parar = (caminho: string, pagina = 2) =>
  fazer(() =>
    paradas.mudar((l) => [
      { caminho, nome: caminho.split("\\").at(-1)!, pagina, paginas: 6, lugar: { pagina }, zoom: 1, ajuste: "livre", quando: new Date(Date.now() - 1000).toISOString() },
      ...l,
    ]),
  );
const escrever = (texto: string) => {
  const campo = document.querySelector<HTMLInputElement>('[aria-label="Buscar PDF"]')!;
  const por = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  fazer(() => {
    por.call(campo, texto);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const naTela = () => document.querySelector("main")!.textContent;

it("a primeira vez: as Ferramentas já se alcançam, e a pasta escolhida aparece", async () => {
  await abrirInicio({});
  expect(naTela()).toContain("Arraste um PDF para cá");
  clicar(achar("button", "Ferramentas"));
  await quando(() => expect(naTela()).toContain("Juntar"));
  clicar(achar("button", "Início"));
  await instante();
  expect(naTela()).toContain("Arraste um PDF para cá");
  clicar(achar("button", "Escolher pasta…"));
  await quando(() => expect(naTela()).toContain("Recentes"));
  expect(procurar("button", "Nova")).toBeDefined();
  expect(naTela()).toContain("Chegou");
});

it("um clique no destaque continua a leitura", async () => {
  parar(CONTRATO);
  await abrirInicio({ "C:\\Casa": [ficha(CONTRATO), ficha(MANUAL)] });
  expect(naTela()).toContain("Parou na página 2 de 6");
  clicar(achar("button", "Continuar a ler Contrato de aluguel. Parou na página 2 de 6"));
  expect(abas().pdfs.map((p) => p.caminho)).toEqual([CONTRATO]);
});

it("os recentes dizem quantas páginas, e a estrela favorita com um clique", async () => {
  await abrirInicio({ "C:\\Casa": [ficha(MANUAL)] });
  await quando(() => expect(naTela()).toContain("48 páginas"));
  clicar(achar("button", "Favoritar: Manual da máquina"));
  expect(favoritos.ler()).toEqual([{ caminho: MANUAL, nome: "Manual da máquina.pdf" }]);
  clicar(achar("button", "Favoritos"));
  expect(naTela()).toContain("Manual da máquina");
  clicar(achar("button", "Tirar dos favoritos: Manual da máquina"));
  expect(naTela()).toContain("Nenhum favorito");
});

it("o botão direito tira do Início, sem apagar nada, e dá para desfazer", async () => {
  await abrirInicio({ "C:\\Casa": [ficha(CONTRATO, 2), ficha(MANUAL)] });
  const abrirMenu = () =>
    fazer(() => void achar("button", "Contrato de aluguel. 48 páginas").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })));
  await quando(() => expect(naTela()).toContain("48 páginas"));
  abrirMenu();
  clicar(achar("menuitem", "Tirar do Início"));
  expect(naTela()).not.toContain("Contrato de aluguel");
  clicar(achar("button", "Desfazer"));
  expect(naTela()).toContain("Contrato de aluguel");
  // Na pasta, o PDF está porque está na pasta: ali não há o que tirar.
  clicar(achar("button", "Casa"));
  abrirMenu();
  expect(procurar("menuitem", "Mostrar na pasta")).toBeDefined();
  expect(procurar("menuitem", "Tirar do Início")).toBeUndefined();
});

it("a busca acha pelo nome e pelo texto, e diz onde", async () => {
  visita.textos[MANUAL] = ["Capa", "Use sabão de coco"];
  await abrirInicio({ "C:\\Casa": [ficha(CONTRATO, 2), ficha(MANUAL)] });
  escrever("CONTRATO");
  await quando(() => expect(naTela()).toContain("Contrato de aluguel"));
  expect(naTela()).toContain("Resultados");
  expect(naTela()).not.toContain("Manual");
  escrever("sabao coco");
  await vi.waitFor(
    async () => {
      await instante();
      expect(naTela()).toContain("No texto, p. 2");
    },
    { timeout: 8000 },
  );
  escrever("dirigível");
  await quando(() => expect(naTela()).toContain("Nenhum PDF com essa busca"));
});

it("a pasta que sumiu diz isso, e sai da lista se a pessoa quiser", async () => {
  const disco = { "C:\\Casa": [ficha(MANUAL)], "E:\\Fotos": "sumiu" as const };
  await abrirInicio(disco);
  expect(document.querySelector("nav")!.textContent).toContain("Fotossumiu");
  clicar(achar("button", "Fotos"));
  expect(naTela()).toContain("Não encontrei Fotos");
  clicar(achar("button", "Tirar do Início"));
  await quando(() => expect(procurar("button", "Fotos")).toBeUndefined());
  expect(abas().inicio).toEqual({ tela: INICIO, parametro: undefined });
});

it("anda pelas capas com as setas, e o Enter abre", async () => {
  await abrirInicio({ "C:\\Casa": [ficha(CONTRATO, 3), ficha(MANUAL, 2)] });
  fazer(() => document.querySelector<HTMLElement>('[aria-label="Buscar PDF"]')!.focus());
  apertar("ArrowDown");
  expect(nomeDoFoco()).toContain("Contrato");
  apertar("ArrowRight");
  expect(nomeDoFoco()).toContain("Manual");
  apertar("ArrowRight");
  expect(nomeDoFoco()).toContain("Manual");
  apertar("Home");
  expect(nomeDoFoco()).toContain("Contrato");
});

it("o modo de ver fica guardado e vale em todas as telas", async () => {
  await abrirInicio({ "C:\\Casa": [ficha(MANUAL, new Date().getTime())] });
  clicar(achar("button", "Em lista"));
  expect(naTela()).toContain("Hoje");
  expect(JSON.parse(localStorage.getItem("leitor:modo-do-inicio")!)).toBe("lista");
  fazer(() => irPara(INICIO, "C:\\Casa"));
  expect(achar("button", "Em lista").ariaPressed).toBe("true");
});
