// "Ouvir esta página", com uma voz de mentira no lugar da do computador.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LojaNaMemoria } from "../../anotacoes/loja-na-memoria.ts";
import type { PdfAberto, Trecho } from "../../contratos/pdf.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { abas, abrirPdf, esvaziarAbas, fecharAba } from "../../moldura/abas.ts";
import { itensDoMais, QuadroDaLeitura } from "../../moldura/QuadroDaLeitura.tsx";
import * as aviso from "../../pecas/Aviso.tsx";
import { achar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import { comandosDe } from "../comandos.ts";
import { lendo, ouvirDaqui, pararDeOuvir } from "./ouvindo.ts";
import { emPedacos, leitorDePaginas, MAIOR_PEDACO } from "./texto-para-ler.ts";
import { escolherVoz, ESPERA_DAS_VOZES } from "./vozes.ts";

const voz = (name: string, lang: string, localService: boolean, padrao = false) => ({ name, lang, localService, default: padrao, voiceURI: name }) as SpeechSynthesisVoice;
const DO_COMPUTADOR = voz("Microsoft Maria", "pt-BR", true);
const DA_INTERNET = voz("Microsoft Francisca Online (Natural)", "pt-BR", false, true);

interface Fala {
  text: string;
  lang: string;
  voice: SpeechSynthesisVoice | null;
  onend: () => void;
}
let faladas: Fala[];
let vozes: SpeechSynthesisVoice[];
let cancelou: number;

/** Uma página de 600 por 800: o cabeçalho no alto, o corpo no meio e o número embaixo. */
function pdf(corpos: string[][], extras: { idioma?: string; cabecalho?: string } = {}): PdfAberto {
  const linha = (texto: string, y: number): Trecho => ({ texto, quadro: { x1: 50, y1: y, x2: 400, y2: y + 12 }, fimDaLinha: true });
  return {
    paginas: corpos.length,
    pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
    desenhar: async () => {},
    informacoes: async () => ({ titulo: null, autor: null, criado: null, mudado: null, idioma: extras.idioma ?? null }),
    texto: async (n: number) =>
      corpos[n - 1]!.length
        ? [linha(extras.cabecalho ?? `Boletim do prédio — ${n}`, 770), ...corpos[n - 1]!.map((t, i) => linha(t, 600 - 20 * i)), linha(String(n), 30)]
        : [],
  } as unknown as PdfAberto;
}
const leituraDe = (p: PdfAberto, caminho = "C:\\um.pdf"): Leitura => ({ caminho, nome: "um.pdf", pdf: p, anotacoes: new LojaNaMemoria(), escaneado: false });

const assenta = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));
/** A voz de mentira acaba o que está dizendo. */
async function acaba() {
  act(() => faladas.at(-1)!.onend());
  await assenta();
}
const ditas = () => faladas.map((f) => f.text);

beforeEach(() => {
  faladas = [];
  vozes = [DA_INTERNET, DO_COMPUTADOR];
  cancelou = 0;
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => vozes,
    speak: (f: Fala) => faladas.push(f),
    cancel: () => cancelou++,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      voice = null;
      lang = "";
      constructor(readonly text: string) {}
    },
  );
  vi.spyOn(aviso, "avisar");
  esvaziarAbas();
});
afterEach(() => {
  act(() => pararDeOuvir());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("nada sai do computador", () => {
  it("só escolhe voz instalada, mesmo que a da internet seja a padrão", () => {
    expect(escolherVoz([DA_INTERNET, DO_COMPUTADOR], "pt-BR")).toBe(DO_COMPUTADOR);
    expect(escolherVoz([DA_INTERNET], "pt-BR")).toBeNull();
    // Um navegador que não diz se a voz é local não ganha o benefício da dúvida.
    expect(escolherVoz([{ name: "?", lang: "pt-BR" } as SpeechSynthesisVoice], "pt-BR")).toBeNull();
  });

  it("o idioma vem do PDF", () => {
    const [ingles, portugal] = [voz("David", "en-US", true), voz("Hélia", "pt_PT", true)];
    const todas = [ingles, portugal, DO_COMPUTADOR];
    expect(escolherVoz(todas, "en")).toBe(ingles);
    expect(escolherVoz(todas, "pt-PT")).toBe(portugal);
    expect(escolherVoz(todas, "pt")).toBe(DO_COMPUTADOR);
    expect(escolherVoz(todas, "fr-FR")).toBeNull();
  });

  it("um PDF em português que se diz em inglês é lido com a voz em português; com pouco texto, vale o que ele diz", async () => {
    const ingles = voz("David", "en-US", true);
    vozes = [ingles, DO_COMPUTADOR];
    const frase = "A reunião do prédio não foi adiada, e os moradores da torre já sabem que a água vai faltar na segunda.";
    void ouvirDaqui(leituraDe(pdf([[frase, frase, frase]], { idioma: "en-US" })));
    await assenta();
    expect(faladas[0]!.voice).toBe(DO_COMPUTADOR);

    faladas = [];
    void ouvirDaqui(leituraDe(pdf([["Page one."]], { idioma: "en-US", cabecalho: "News" })));
    await assenta();
    expect(faladas[0]!.voice).toBe(ingles);
  });

  it("sem voz no computador, avisa e não lê", async () => {
    vi.useFakeTimers();
    vozes = [DA_INTERNET];
    const l = leituraDe(pdf([["Olá."]]));
    const ouvindo = ouvirDaqui(l);
    await vi.advanceTimersByTimeAsync(ESPERA_DAS_VOZES + 10);
    await ouvindo;
    expect(faladas).toEqual([]);
    expect(aviso.avisar).toHaveBeenCalledWith(expect.objectContaining({ texto: "Não há voz instalada neste computador para ler este PDF" }));
    expect(lendo.ler()).toBeNull();
  });

  it("com as duas, toda fala leva a voz do computador", async () => {
    void ouvirDaqui(leituraDe(pdf([["Uma frase."]])));
    await assenta();
    expect(faladas.length).toBeGreaterThan(0);
    for (const f of faladas) expect(f.voice).toBe(DO_COMPUTADOR);
  });
});

describe("o que se lê", () => {
  const trechos = [["A primeira página fala da terra."], ["A segunda, da água, que so-"], ["me antes do meio-dia."]];

  it("lê da página atual até o fim, sem o cabeçalho repetido nem o número", async () => {
    const l = leituraDe(pdf(trechos));
    vi.spyOn(comandosDe(l), "vista").mockReturnValue({ pagina: 2 } as never);
    void ouvirDaqui(l);
    await assenta();
    // A palavra cortada de uma página para a outra é dita inteira.
    expect(ditas()).toEqual(["A segunda, da água, que some antes do meio-dia."]);
    await acaba();
    expect(lendo.ler()).toBeNull();
  });

  it("um título sozinho no alto de uma página não é cabeçalho", async () => {
    const um = pdf([["Corpo."]], { cabecalho: "Antes de plantar" });
    expect(await leitorDePaginas(um)(1)).toContain("Antes de plantar");
  });

  it("parte o parágrafo comprido em pedaços, sem perder letra", () => {
    const comprido = `${"Uma frase curta. ".repeat(30)}${"palavra ".repeat(60)}`;
    const pedacos = emPedacos(comprido);
    expect(Math.max(...pedacos.map((p) => p.length))).toBeLessThanOrEqual(MAIOR_PEDACO);
    expect(pedacos.join(" ").replace(/\s+/g, " ")).toBe(comprido.trim().replace(/\s+/g, " "));
  });
});

describe("parar", () => {
  it("parar cala a voz e não passa adiante", async () => {
    void ouvirDaqui(leituraDe(pdf([["Uma."], ["Duas."]])));
    await assenta();
    act(() => pararDeOuvir());
    await assenta();
    expect(cancelou).toBe(1);
    expect(faladas).toHaveLength(1);
    expect(lendo.ler()).toBeNull();
  });

  it("fechar a aba para a leitura", async () => {
    act(() => abrirPdf("C:\\um.pdf", "um.pdf"));
    void ouvirDaqui(leituraDe(pdf([["Uma."], ["Duas."]])));
    await assenta();
    act(() => fecharAba(abas().pdfs[0]!.id));
    await assenta();
    expect(cancelou).toBe(1);
    expect(lendo.ler()).toBeNull();
    expect(faladas).toHaveLength(1);
  });

  it("o item do Mais vira 'Parar de ouvir', e volta quando a leitura acaba", async () => {
    const l = leituraDe(pdf([["Só esta."]], { cabecalho: "Só o título" }));
    const rotulos = () => itensDoMais(l).flatMap((i) => (i === "fio" ? [] : [i.rotulo]));
    mostrar(<QuadroDaLeitura leitura={l} />);
    const abre = () => clicar(achar("button", "Mais"));
    abre();
    clicar(achar("menuitem", "Ouvir esta página"));
    await assenta();
    abre();
    expect(procurar("menuitem", "Parar de ouvir")).toBeTruthy();
    expect(procurar("menuitem", "Ouvir esta página")).toBeUndefined();
    // Com o menu aberto, a leitura acaba: ele se refaz sozinho.
    while (lendo.ler()) await acaba();
    expect(procurar("menuitem", "Ouvir esta página")).toBeTruthy();
    expect(rotulos()).toContain("Ouvir esta página");
  });
});
