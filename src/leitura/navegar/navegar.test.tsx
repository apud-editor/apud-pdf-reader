// Ir e voltar, com o programa inteiro na tela e um PDF de mentira de 9 páginas: a página na barra, o painel, os links,
// "Voltar para a p. N" e reabrir onde parou.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App.tsx";
import { ESCOLHAS_DE_SEMPRE, mudarEscolhas } from "../../configuracoes/escolhas.ts";
import type { ItemDoSumario, Link, MotorDeTela, PdfAberto, Trecho } from "../../contratos/pdf.ts";
import { abas, abrirPdf, esvaziarAbas, fecharAba, reabrirAba, trazerAbas, ativarAba } from "../../moldura/abas.ts";
import { achar, apertar, clicar, fazer, mostrar, nomeDoFoco, procurar } from "../../pecas/para-testes.tsx";
import { ponte } from "../../ponte/index.ts";
import { comandosDe } from "../comandos.ts";
import { guardarParada, paradaDe, paradas } from "../onde-parou.ts";
import { saltar } from "../saltar.ts";
import { mesaDoTexto } from "../so-texto/mesa-do-texto.ts";
import { aparencia, mudarAparencia, PADRAO } from "../../tema/tema.ts";

const motor = vi.hoisted(() => ({ abrir: vi.fn<MotorDeTela["abrir"]>() }));
vi.mock("../motor/index.ts", () => ({ motorDeTela: motor }));
vi.mock("./recorte.ts", () => ({ recorteDe: async () => ({ pagina: 3, quadro: { x1: 0, y1: 0, x2: 300, y2: 200 }, nome: "Figura 1" }) }));

const quadro = { x1: 100, y1: 700, x2: 200, y2: 712 };
const LINKS: Record<number, Link[]> = {
  1: [
    { tipo: "dentro", lugar: { pagina: 6, y: 500 }, quadro },
    { tipo: "fora", endereco: "https://conta:senha@example.com/horta?a=1", quadro: { ...quadro, y1: 600, y2: 612 } },
    { tipo: "fora", endereco: "javascript:app.alert(1)", quadro: { ...quadro, y1: 500, y2: 512 } },
  ],
};
const TEXTO: Trecho[] = [{ texto: "Figura 1", quadro, fimDaLinha: true }];
const SUMARIO: ItemDoSumario[] = [
  { titulo: "Um", lugar: { pagina: 1 }, filhos: [] },
  { titulo: "Dois", lugar: { pagina: 4 }, filhos: [{ titulo: "Dentro", lugar: { pagina: 5 }, filhos: [] }] },
];

let pdf: PdfAberto;
let paginas = 9;
let sumario = SUMARIO;
const pdfNovo = () =>
  (pdf = {
    paginas,
    temSenha: false,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    texto: async (n: number) => (n === 1 ? TEXTO : []),
    links: async (n: number) => LINKS[n] ?? [],
    sumario: async () => sumario,
    fechar: async () => {},
  } as unknown as PdfAberto);

const CAMINHO = "C:\\horta.pdf";
const assenta = (ms = 40) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const vista = () => comandosDe({ pdf }).vista();
const campo = () => document.querySelector<HTMLInputElement>("input[aria-label^='Página, de']")!;
async function abre() {
  act(() => abrirPdf(CAMINHO, "horta.pdf"));
  await assenta();
}
async function escreve(texto: string, tecla = "Enter") {
  act(() => campo().focus());
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo(), texto);
    campo().dispatchEvent(new Event("input", { bubbles: true }));
  });
  apertar(tecla);
  await assenta();
}
const voltar = () => [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Voltar para a p."));
const passaOMouse = (el: Element) => act(() => void el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })));

beforeEach(() => {
  esvaziarAbas();
  paradas.mudar(() => []);
  mudarEscolhas(ESCOLHAS_DE_SEMPRE);
  [paginas, sumario] = [9, SUMARIO];
  motor.abrir.mockReset();
  motor.abrir.mockImplementation(async () => pdfNovo());
  vi.spyOn(ponte, "lerArquivo").mockResolvedValue(new ArrayBuffer(1));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

describe("a página na barra", () => {
  it.each([["5", 5], ["0", 1], ["999", 9], [" 7 ", 7]])("escrever %s e Enter leva à página %i", async (texto, para) => {
    mostrar(<App />);
    await abre();
    await escreve("3");
    await escreve(texto);
    expect(vista().pagina).toBe(para);
    expect(campo().value).toBe(String(para));
    expect(nomeDoFoco()).toBe("Páginas de horta.pdf");
  });

  it.each(["abc", "", "-2", "3a", "2.5"])("escrever '%s' não leva a lugar nenhum, e o número volta", async (texto) => {
    mostrar(<App />);
    await abre();
    await escreve("4");
    await escreve(texto);
    expect(vista().pagina).toBe(4);
    expect(campo().value).toBe("4");
  });

  it("Esc desiste do que foi escrito", async () => {
    mostrar(<App />);
    await abre();
    await escreve("6", "Escape");
    expect([vista().pagina, campo().value]).toEqual([1, "1"]);
  });

  it("virar a página, pelos botões ou pelas setas, não deixa 'Voltar'", async () => {
    mostrar(<App />);
    await abre();
    clicar(achar("button", "Próxima página"));
    clicar(achar("button", "Próxima página"));
    act(() => achar("region", "Páginas de horta.pdf").focus());
    apertar("ArrowRight");
    expect(vista().pagina).toBe(4);
    apertar("ArrowLeft");
    await assenta();
    expect(vista().pagina).toBe(3);
    expect(voltar()).toBeUndefined();
  });

  it("no começo e no fim, o botão que não leva a nada fica desligado", async () => {
    mostrar(<App />);
    await abre();
    const [antes, depois] = [achar("button", "Página anterior"), achar("button", "Próxima página")] as HTMLButtonElement[];
    expect([antes!.disabled, depois!.disabled]).toEqual([true, false]);
    await escreve("9");
    expect([antes!.disabled, depois!.disabled]).toEqual([false, true]);
  });
});

describe("com os jeitos de ver", () => {
  afterEach(() => mudarAparencia({ juntas: PADRAO.juntas, letra: PADRAO.letra }));

  it("com duas páginas, vira de duas em duas, e a dupla do lado não deixa 'Voltar'", async () => {
    mudarAparencia({ juntas: 2 });
    mostrar(<App />);
    await abre();
    const paradas = [vista().pagina];
    const vira = (qual: string) => (clicar(achar("button", qual)), paradas.push(vista().pagina));
    for (let i = 0; i < 4; i++) vira("Próxima página");
    expect((achar("button", "Próxima página") as HTMLButtonElement).disabled).toBe(true);
    vira("Página anterior");
    expect(paradas).toEqual([1, 3, 5, 7, 9, 7]);
    await escreve("5");
    expect(voltar()).toBeUndefined();
    await escreve("1");
    expect(voltar()?.textContent).toBe("Voltar para a p. 5");
  });

  it("no 'Só o texto' a barra mostra a letra, e o tamanho guardado continua o da folha", async () => {
    mostrar(<App />);
    await abre();
    fazer(() => comandosDe({ pdf }).mudarZoom(1.5));
    await assenta();
    act(() => mesaDoTexto(pdf).aberto.mudar(() => true));
    const tamanho = achar("button", "Letra 22. Voltar à letra de sempre");
    expect(tamanho.textContent).toBe("Letra 22");
    clicar(achar("button", "Aumentar"));
    expect(aparencia().letra).toBe(24);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(paradaDe(CAMINHO)).toMatchObject({ zoom: 1.5, ajuste: "livre" });
    clicar(tamanho);
    expect(aparencia().letra).toBe(22);
  });
});

describe("voltar", () => {
  it("volta ao ponto exato, mesmo depois de mudar o zoom, e some", async () => {
    mostrar(<App />);
    await abre();
    const ponto = { pagina: 2, x: 300, y: 431 };
    fazer(() => comandosDe({ pdf }).irPara(ponto, { folga: 0 }));
    await assenta();
    fazer(() => saltar({ pdf }, { pagina: 7 }));
    await assenta();
    expect(voltar()?.textContent).toBe("Voltar para a p. 2");
    fazer(() => comandosDe({ pdf }).mudarZoom(1.75));
    await assenta();
    apertar("Alt+ArrowLeft");
    await assenta();
    expect(vista().pagina).toBe(2);
    expect(vista().lugar.y).toBeCloseTo(431, 0);
    expect(voltar()).toBeUndefined();
  });

  it("'Ficar aqui' fecha sem sair do lugar", async () => {
    mostrar(<App />);
    await abre();
    await escreve("8");
    clicar(achar("button", "Ficar aqui"));
    expect(voltar()).toBeUndefined();
    expect(vista().pagina).toBe(8);
    expect(nomeDoFoco()).toBe("Páginas de horta.pdf");
  });

  it("quem voltou sozinho não precisa mais do botão", async () => {
    mostrar(<App />);
    await abre();
    await escreve("3");
    expect(voltar()).toBeTruthy();
    clicar(achar("button", "Página anterior"));
    clicar(achar("button", "Página anterior"));
    await assenta();
    clicar(achar("button", "Próxima página"));
    await assenta();
    expect(voltar()).toBeUndefined();
  });
});

describe("o painel", () => {
  it("abre no sumário, com o capítulo atual, e o clique salta deixando a volta", async () => {
    mostrar(<App />);
    await abre();
    apertar("F4");
    await assenta();
    const atual = () => document.querySelector("[role=treeitem][aria-current]")?.getAttribute("aria-label");
    expect(atual()).toBe("Um, página 1");
    clicar(achar("treeitem", "Dentro, página 5"));
    await assenta();
    expect(vista().pagina).toBe(5);
    expect(atual()).toBe("Dentro, página 5");
    expect(voltar()?.textContent).toBe("Voltar para a p. 1");
  });

  it("no teclado: as setas andam, fecham e abrem os níveis, e o Enter vai", async () => {
    mostrar(<App />);
    await abre();
    apertar("F4");
    await assenta();
    act(() => achar("treeitem", "Um, página 1").focus());
    apertar("ArrowDown");
    apertar("ArrowLeft");
    expect(procurar("treeitem", "Dentro, página 5")).toBeUndefined();
    apertar("ArrowRight");
    apertar("ArrowRight");
    expect(nomeDoFoco()).toBe("Dentro, página 5");
    apertar("Enter");
    await assenta();
    expect(vista().pagina).toBe(5);
  });

  it("sem sumário, abre nas páginas, e a outra aba diz que não há", async () => {
    sumario = [];
    mostrar(<App />);
    await abre();
    apertar("F4");
    await assenta();
    const radio = (v: string) => document.querySelector<HTMLInputElement>(`input[type=radio][value=${v}]`)!;
    expect(radio("paginas").checked).toBe(true);
    clicar(radio("sumario"));
    expect(document.body.textContent).toContain("Este PDF não tem sumário");
  });

  it("volta na última aba usada", async () => {
    mostrar(<App />);
    await abre();
    apertar("F4");
    await assenta();
    clicar(document.querySelector<HTMLInputElement>("input[type=radio][value=paginas]")!);
    apertar("F4");
    apertar("F4");
    await assenta();
    expect(document.querySelector<HTMLInputElement>("input[type=radio][value=paginas]")!.checked).toBe(true);
  });
});

describe("os links", () => {
  it("clicar num de dentro salta, e a volta fica", async () => {
    mostrar(<App />);
    await abre();
    clicar(achar("link", "Figura 1, página 6"));
    await assenta();
    expect(vista().pagina).toBe(6);
    expect(voltar()?.textContent).toBe("Voltar para a p. 1");
  });

  it("parar o mouse mostra a figura, e 'Deixar ao lado' a prende sem sair do lugar", async () => {
    mostrar(<App />);
    await abre();
    passaOMouse(achar("link", "Figura 1, página 6"));
    await assenta(260);
    expect(procurar("button", "Ir até a p. 6")).toBeTruthy();
    clicar(achar("button", "Deixar ao lado"));
    await assenta();
    expect(procurar("complementary", "Ao lado: Figura 1")).toBeTruthy();
    expect(vista().pagina).toBe(1);
    expect(document.querySelector("[data-balao]")).toBeNull();
    expect(nomeDoFoco()).toBe("Páginas de horta.pdf");
  });

  it("arrastar por cima de um link, para selecionar, não vai a lugar nenhum", async () => {
    mostrar(<App />);
    await abre();
    vi.spyOn(window, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    clicar(achar("link", "Figura 1, página 6"));
    expect(vista().pagina).toBe(1);
  });

  it("um de fora mostra o endereço inteiro, com o site de verdade em destaque, e só abre quando a pessoa manda", async () => {
    const abriu = vi.spyOn(ponte, "abrirEndereco").mockResolvedValue();
    mostrar(<App />);
    await abre();
    const link = achar("link", "https://conta:senha@example.com/horta?a=1");
    clicar(link);
    const balao = document.querySelector("[data-balao]")!;
    expect(balao.textContent).toContain("https://conta:senha@example.com/horta?a=1");
    expect(balao.querySelector("strong")?.textContent).toBe("example.com");
    expect(abriu).not.toHaveBeenCalled();
    expect(nomeDoFoco()).toBe("Abrir no navegador");
    clicar(achar("button", "Abrir no navegador"));
    expect(abriu).toHaveBeenCalledExactlyOnceWith("https://conta:senha@example.com/horta?a=1");
  });

  it("um endereço que não é da internet nem de e-mail só se mostra: não há como abrir", async () => {
    mostrar(<App />);
    await abre();
    clicar(achar("link", "javascript:app.alert(1)"));
    const balao = document.querySelector("[data-balao]")!;
    expect(balao.textContent).toBe("javascript:app.alert(1)");
    expect(balao.querySelector("button")).toBeNull();
  });

  it("nenhum link do PDF vira um <a>, que o navegador abriria sozinho", async () => {
    mostrar(<App />);
    await abre();
    expect(document.querySelector("a")).toBeNull();
  });
});

describe("reabrir onde parou", () => {
  const parada = { caminho: CAMINHO, nome: "horta.pdf", paginas: 9, pagina: 4, lugar: { pagina: 4, x: 300, y: 431 }, zoom: 1.5, ajuste: "livre" as const, quando: "2026-01-01T00:00:00.000Z" };

  it("volta ao lugar e ao tamanho", async () => {
    guardarParada(parada);
    mostrar(<App />);
    await abre();
    expect(vista()).toMatchObject({ pagina: 4, zoom: 1.5, ajuste: "livre" });
    expect(vista().lugar.y).toBeCloseTo(431, 0);
    expect(voltar()).toBeUndefined();
  });

  it.each(["largura", "pagina"] as const)("o ajuste '%s' continua se ajustando", async (ajuste) => {
    guardarParada({ ...parada, ajuste });
    mostrar(<App />);
    await abre();
    expect(vista()).toMatchObject({ pagina: 4, ajuste });
  });

  it("fechar a aba e abrir de novo", async () => {
    mostrar(<App />);
    await abre();
    await escreve("6");
    fazer(() => comandosDe({ pdf }).mudarZoom(1.25));
    await assenta();
    const antes = vista();
    act(() => fecharAba(abas().ativa));
    await abre();
    expect(vista().pagina).toBe(6);
    expect(vista().zoom).toBe(antes.zoom);
    expect(vista().lugar.y).toBeCloseTo(antes.lugar.y!, 0);
  });

  it("o PDF que ficou menor abre na última página", async () => {
    guardarParada(parada);
    paginas = 2;
    mostrar(<App />);
    await abre();
    expect(vista().pagina).toBe(2);
  });

  it("fechar o programa guarda o lugar na hora", async () => {
    mostrar(<App />);
    await abre();
    await escreve("5");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(paradaDe(CAMINHO)).toMatchObject({ pagina: 5, paginas: 9, nome: "horta.pdf" });
  });

  it("o PDF que não abriu não apaga o lugar guardado", async () => {
    guardarParada(parada);
    motor.abrir.mockRejectedValue(new Error("nada"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    mostrar(<App />);
    await abre();
    act(() => fecharAba(abas().ativa));
    expect(paradaDe(CAMINHO)).toEqual(parada);
  });

  it("um lugar guardado pela metade não impede de abrir", async () => {
    guardarParada({ ...parada, zoom: null as never, lugar: { pagina: "x" as never } });
    mostrar(<App />);
    await abre();
    expect(vista()).toMatchObject({ pagina: 1, zoom: 1 });
  });
});

describe("começar na primeira página", () => {
  const parada = { caminho: CAMINHO, nome: "horta.pdf", paginas: 9, pagina: 4, lugar: { pagina: 4, x: 300, y: 431 }, zoom: 1.5, ajuste: "livre" as const, quando: "2026-01-01T00:00:00.000Z" };
  const guardado = () => paradaDe(CAMINHO)!;
  beforeEach(() => {
    mudarEscolhas({ comecar: "primeira" });
    guardarParada(parada);
  });
  const continuar = async () => {
    act(() => abrirPdf(CAMINHO, "horta.pdf", true));
    await assenta();
  };

  it("começa na página 1, no tamanho de antes, e abrir só para olhar não perde o lugar", async () => {
    mostrar(<App />);
    await abre();
    expect(vista()).toMatchObject({ pagina: 1, zoom: 1.5, ajuste: "livre" });
    act(() => fecharAba(abas().ativa));
    expect(guardado()).toMatchObject({ pagina: 4, lugar: parada.lugar, zoom: 1.5 });
    expect(guardado().quando > parada.quando).toBe(true);
  });

  it("'Continuar a ler' vai aonde parou, com o PDF fechado ou já aberto na página 1", async () => {
    mostrar(<App />);
    await continuar();
    expect(vista().pagina).toBe(4);
    act(() => fecharAba(abas().ativa));
    await abre();
    expect(vista().pagina).toBe(1);
    await continuar();
    expect(vista().pagina).toBe(4);
    expect(vista().lugar.y).toBeCloseTo(431, 0);
  });

  it("quem andou tem o lugar novo guardado, e a aba fechada por engano volta a ele", async () => {
    mostrar(<App />);
    await abre();
    await escreve("7");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(guardado().pagina).toBe(7);
    act(() => fecharAba(abas().ativa));
    act(() => reabrirAba());
    await assenta();
    expect(vista().pagina).toBe(7);
  });

  it("aumentar a página não é andar", async () => {
    mostrar(<App />);
    await abre();
    fazer(() => comandosDe({ pdf }).mudarZoom(2));
    await assenta();
    act(() => fecharAba(abas().ativa));
    expect(guardado()).toMatchObject({ pagina: 4, zoom: 2 });
  });

  it("as abas da última vez voltam aonde a pessoa parou", async () => {
    mostrar(<App />);
    act(() => ativarAba(trazerAbas([{ caminho: CAMINHO, nome: "horta.pdf" }])[0]!));
    await assenta();
    expect(vista().pagina).toBe(4);
  });

  it("o PDF que nunca se leu começa e se guarda como sempre", async () => {
    paradas.mudar(() => []);
    mostrar(<App />);
    await abre();
    await escreve("3");
    act(() => fecharAba(abas().ativa));
    expect(guardado().pagina).toBe(3);
  });
});
