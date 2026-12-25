import { readFileSync } from "node:fs";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { paradas } from "../leitura/onde-parou.ts";
import { FICHAS } from "../ferramentas/fichas.ts";
import { abas, abrirPdf, ativarAba, esvaziarAbas, INICIO, irPara } from "../moldura/abas.ts";
import { abrirArrastados } from "../moldura/abrir.ts";
import { Moldura } from "../moldura/Moldura.tsx";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../pecas/para-testes.tsx";
import { aoArrastarArquivos } from "../ponte/arrastar.ts";
import { ponte as ponteDoPrograma } from "../ponte/index.ts";
import type { FichaDoPdf, PonteDasPastas } from "../ponte/pastas.ts";
import type { EncaixeDe } from "../encaixes/index.ts";
import { escolherSeis } from "./AlgumasFerramentas.tsx";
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
const parar = (caminho: string, pagina = 2, paginas = 6) =>
  fazer(() =>
    paradas.mudar((l) => [
      { caminho, nome: caminho.split("\\").at(-1)!, pagina, paginas, lugar: { pagina }, zoom: 1, ajuste: "livre", quando: new Date(Date.now() - 1000).toISOString() },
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

it("o “saiu do Início” fica enquanto a pessoa está no Início, e some quando ela volta a ler", async () => {
  await abrirInicio({ "C:\\Casa": [ficha(CONTRATO)] });
  await quando(() => expect(naTela()).toContain("48 páginas"));
  const tirar = () => {
    fazer(() => void achar("button", "Contrato de aluguel. 48 páginas").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })));
    clicar(achar("menuitem", "Tirar do Início"));
  };
  fazer(() => abrirPdf(CONTRATO, "Contrato de aluguel.pdf"));
  fazer(() => ativarAba(INICIO));
  tirar();
  await instante();
  expect(procurar("button", "Desfazer")).toBeDefined();
  // Aberto de novo (dois cliques no Explorador), com a aba dele já ali.
  fazer(() => abrirPdf(CONTRATO, "Contrato de aluguel.pdf"));
  expect(procurar("button", "Desfazer")).toBeUndefined();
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

const varios = (quantos: number) => Array.from({ length: quantos }, (_, i) => parar(`C:\\Solto\\Papel ${i + 1}.pdf`));
const faixa = () => document.querySelector<HTMLElement>("section:has(> [aria-label='Escolher um PDF…'])");
const temFerramentas = () => !!procurar("button", "Ver todas");

it.each([
  [1, true],
  [2, true],
  [5, true],
  [6, false],
])("com %i PDFs e nenhuma pasta, a faixa e as ferramentas: %s", async (quantos, aparecem) => {
  varios(quantos);
  await abrirInicio({});
  expect(!!faixa()).toBe(aparecem);
  expect(temFerramentas()).toBe(aparecem);
  expect(naTela()!.includes("Recentes")).toBe(quantos > 1);
  if (aparecem && quantos > 1) expect(naTela()!.indexOf("Recentes")).toBeLessThan(naTela()!.indexOf("Arraste um PDF"));
  escrever("papel");
  await instante();
  expect(faixa()).toBeNull();
  expect(temFerramentas()).toBe(false);
});

it("com uma pasta escolhida, ainda que vazia, a faixa não aparece", async () => {
  parar(CONTRATO);
  await abrirInicio({ "C:\\Casa": [] });
  expect(naTela()).toContain("Continuar a ler");
  expect(faixa()).toBeNull();
  expect(temFerramentas()).toBe(false);
});

it("quem parou na página 1 ainda não começou: sem a capa e sem o fio, com o número de páginas", async () => {
  parar(CONTRATO, 1, 26);
  await abrirInicio({});
  achar("button", "Começar a ler Contrato de aluguel. 26 páginas");
  expect(naTela()).toContain("26 páginasComeçar a ler");
  expect(naTela()).not.toContain("Parou na");
  // Só a página ao lado; a estrela, que ficava na capa, continua lá.
  await quando(() => expect(document.querySelectorAll("main img")).toHaveLength(1));
  clicar(achar("button", "Favoritar: Contrato de aluguel"));
  expect(favoritos.ler()).toHaveLength(1);
  paradas.mudar(() => []);
  parar(CONTRATO, 1, 1);
  achar("button", "Começar a ler Contrato de aluguel. 1 página");
});

it("da página 2 em diante, a capa e a página ao lado", async () => {
  parar(CONTRATO, 2, 26);
  await abrirInicio({});
  achar("button", "Continuar a ler Contrato de aluguel. Parou na página 2 de 26");
  await quando(() => expect(document.querySelectorAll("main img")).toHaveLength(2));
});

it("tirar do Início o único PDF volta para a primeira vez, mesmo que ele seja favorito", async () => {
  parar(CONTRATO);
  favoritos.mudar(() => [{ caminho: CONTRATO, nome: "Contrato de aluguel.pdf" }]);
  await abrirInicio({});
  const destaque = achar("button", "Continuar a ler Contrato de aluguel. Parou na página 2 de 6");
  fazer(() => void destaque.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })));
  clicar(achar("menuitem", "Tirar do Início"));
  expect(procurar("button", "Escolher pasta…")).toBeDefined();
  expect(faixa()).toBeNull();
});

it("a faixa abre a escolha de arquivo, e o link só a de pasta", async () => {
  parar(CONTRATO);
  const ponte = await abrirInicio({});
  const escolherPdf = vi.spyOn(ponteDoPrograma, "escolherPdf").mockResolvedValue({ caminho: MANUAL, nome: "Manual da máquina.pdf" });
  clicar(achar("button", "escolha uma pasta…"));
  await quando(() => expect(abas().inicio).toEqual({ tela: INICIO, parametro: "C:\\Nova" }));
  expect(ponte.escolher).toHaveBeenCalledTimes(1);
  expect(escolherPdf).not.toHaveBeenCalled();
  ponte.tirar("C:\\Nova");
  await abrirInicio({});
  fazer(() => irPara(INICIO));
  clicar(achar("button", "Escolher um PDF…"));
  await quando(() => expect(abas().pdfs.map((p) => p.caminho)).toEqual([MANUAL]));
  expect(ponte.escolher).toHaveBeenCalledTimes(1);
  escolherPdf.mockRestore();
});

it("com um PDF por cima da janela, a faixa muda; soltos, todos abrem, e o que não é PDF fica de fora", async () => {
  parar(CONTRATO);
  await abrirInicio({});
  URL.createObjectURL = ((f: File) => `blob:${f.name}`) as typeof URL.createObjectURL;
  onTestFinished(aoArrastarArquivos(abrirArrastados));
  onTestFinished(() => void (URL.createObjectURL = () => "blob:capa"));
  const arrastar = (tipo: string, ...nomes: string[]) =>
    fazer(() => {
      const e = Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { dataTransfer: { types: ["Files"], files: nomes.map((n) => new File(["%PDF"], n)) } });
      window.dispatchEvent(e);
    });
  const jardim = () => document.querySelector("svg[data-aceso]");
  arrastar("dragenter");
  expect(naTela()).toContain("Pode soltar");
  expect(jardim()).not.toBeNull();
  arrastar("dragleave");
  expect(naTela()).toContain("Arraste um PDF para cá");
  expect(jardim()).toBeNull();
  arrastar("dragenter");
  arrastar("drop", "Um.pdf", "foto.png", "Dois.pdf");
  expect(abas().pdfs.map((p) => p.nome)).toEqual(["Um.pdf", "Dois.pdf"]);
  fazer(() => irPara(INICIO));
  expect(naTela()).toContain("Arraste um PDF para cá");
  arrastar("drop", "Três.pdf");
  expect(abas().pdfs.at(-1)!.nome).toBe("Três.pdf");
  // Sozinho, o que não é PDF abre a aba que diz isso, como no resto do programa.
  arrastar("drop", "planilha.xlsx");
  expect(abas().pdfs.at(-1)!.nome).toBe("planilha.xlsx");
});

it("na faixa, o Tab para no arquivo e na pasta; os desenhos são enfeite", async () => {
  parar(CONTRATO);
  await abrirInicio({});
  const paradas = [...faixa()!.querySelectorAll<HTMLElement>("button, a, [tabindex]")];
  expect(paradas.map((p) => p.getAttribute("aria-label") ?? p.textContent)).toEqual(["Escolher um PDF…", "escolha uma pasta…"]);
  expect([...faixa()!.querySelectorAll("svg")].every((d) => d.closest("[aria-hidden='true']"))).toBe(true);
});

it("as seis ferramentas, na ordem do Início; no lugar da que não existe entra a próxima", async () => {
  const todas = Object.values(FICHAS).sort((a, b) => a.ordem - b.ordem) as unknown as EncaixeDe<"ferramenta">[];
  const ids = (l: readonly EncaixeDe<"ferramenta">[]) => escolherSeis(l).map((f) => f.id);
  expect(ids(todas)).toEqual(["pdf-em-word", "juntar", "dividir", "organizar", "diminuir", "pdf-em-imagens"]);
  expect(ids(todas.filter((f) => f.id !== "dividir"))).toEqual(["pdf-em-word", "juntar", "organizar", "diminuir", "pdf-em-imagens", "numerar"]);
  expect(ids(todas.slice(0, 2))).toEqual(["juntar", "dividir"]);
  parar(CONTRATO);
  await abrirInicio({});
  clicar(achar("button", "Juntar PDFs"));
  expect(abas().inicio).toEqual({ ferramenta: "juntar", arquivo: undefined });
  fazer(() => irPara(INICIO));
  clicar(achar("button", "Ver todas"));
  expect(abas().inicio).toEqual({ tela: "ferramentas", parametro: undefined });
});

it("o texto da faixa se lê nos dois temas", () => {
  const tema = readFileSync("src/tema/tema.css", "utf8");
  const luz = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const qual of ["claro", "escuro"]) {
    const bloco = tema.slice(tema.indexOf(`[data-tema="${qual}"] {`)).split("\n}")[0]!;
    const [fundo, letra] = ["cena", "texto"].map((n) => luz(new RegExp(`--${n}: (#[0-9a-f]{6});`).exec(bloco)![1]!));
    expect((Math.max(fundo!, letra!) + 0.05) / (Math.min(fundo!, letra!) + 0.05), qual).toBeGreaterThan(4.5);
  }
});
