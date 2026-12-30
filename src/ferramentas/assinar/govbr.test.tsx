// "Pelo gov.br" como a pessoa faz, com um site e um programa de mentira. Como se reconhece o PDF nas pastas se prova em
// src-tauri/caixas/oficina/src/assinado.rs; aqui, o que a tela faz com ele.
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eParaMostrar } from "../../assinaturas/verificadas.ts";
import { mudarEscolhas } from "../../configuracoes/escolhas.ts";
import { abas, esvaziarAbas } from "../../moldura/abas.ts";
import { abrirArrastados, abrirDeFora } from "../../moldura/abrir.ts";
import { avisar, Avisos, tirarAviso } from "../../pecas/Aviso.tsx";
import { achar, apertar, clicar, mostrar, procurar } from "../../pecas/para-testes.tsx";
import type { EsperarAssinado, PdfAchado, Veredito } from "../../ponte/assinaturas.ts";
import { ponte, type ArquivoEscolhido } from "../../ponte/index.ts";
import { ErroAoSalvar } from "../../ponte/salvar.ts";
import { FICHAS } from "../fichas.ts";
import { ferramenta } from "../ferramenta.tsx";
import { apoioDeMentira, bytes, type ApoioDeMentira } from "../para-testes.ts";
import { assinar } from "./assinar.tsx";
import { trocar } from "./guardadas.ts";

vi.mock("../../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
/** A espera do programa: o que ela diz de cada caminho, e como avisar que um PDF chegou. */
const programa = vi.hoisted(() => ({
  esperas: [] as { caminho: string; parou: boolean; achar(achado: PdfAchado): void }[],
  vereditos: {} as Record<string, Veredito>,
  naoLe: null as Error | null,
  bytes: 1000,
  loja: undefined as unknown,
}));
vi.mock("../../ponte/assinaturas.ts", async (original) => ({
  ...(await original<object>()),
  esperarAssinado: (async (caminho, _senha, aoAchar) => {
    if (programa.naoLe) throw programa.naoLe;
    const esta = { caminho, parou: false, achar: aoAchar };
    programa.esperas.push(esta);
    return { conferir: async (outro) => programa.vereditos[outro] ?? "sem-assinatura", parar: () => void (esta.parou = true) };
  }) satisfies EsperarAssinado,
}));
vi.mock("../../ponte/informacoes.ts", () => ({ dadosDoArquivo: async () => ({ bytes: programa.bytes, criado: null, mudado: null }) }));
vi.mock("../../ponte/loja-no-pdf.ts", async (original) => ({ ...(await original<object>()), lojaAberta: () => programa.loja }));
vi.mock("../../ponte/montar.ts", async (original) => ({
  ...(await original<object>()),
  abrirMontador: () => ({ montar: async () => ({ pdf: bytes("4"), avisos: [] }), fechar: () => {} }),
}));

const CONTRATO = "C:\\Casa\\Contrato.pdf";
const BAIXADO: PdfAchado = { caminho: "C:\\Downloads\\Contrato_assinado.pdf", nome: "Contrato_assinado.pdf", juntoDoOriginal: false };
const OUTRO: ArquivoEscolhido = { caminho: "C:\\Outros\\Recibo.pdf", nome: "Recibo.pdf" };
const SITE = "https://assinador.iti.br";
/** Um byte de cada, para uma troca de letra aparecer. */
const ASSINADO = Uint8Array.from({ length: 256 }, (_, i) => i);

let apoio: ApoioDeMentira;
let sites: string[];
beforeEach(() => {
  apoio = apoioDeMentira({ [CONTRATO]: "3" });
  sites = [];
  Object.assign(programa, { esperas: [], vereditos: { [BAIXADO.caminho]: "e-ele" }, naoLe: null, bytes: 1000, loja: undefined });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(ponte, "abrirEndereco").mockImplementation(async (e) => void sites.push(e));
  vi.spyOn(ponte, "lerArquivo").mockImplementation(async () => ASSINADO.slice().buffer);
});
afterEach(() => {
  // Uma espera não acaba porque a tela saiu: o teste seguinte a encontraria.
  const cancelar = procurar("button", "Cancelar");
  if (cancelar) clicar(cancelar);
  vi.restoreAllMocks();
  esvaziarAbas();
  localStorage.clear();
  mudarEscolhas({ salvar: "perguntar" });
});

const respirar = (ms = 20) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const ate = (confere: () => void) => act(() => vi.waitFor(confere));
const texto = () => document.querySelector("main")!.textContent!;
const aviso = () => document.querySelector("[data-aviso]")?.textContent ?? "";
const janela = () => document.querySelector("[role=dialog]")?.textContent ?? "";
const botao = (nome: string) => achar("button", nome) as HTMLButtonElement;
const jeito = (nome: string) => [...document.querySelectorAll<HTMLInputElement>("[type=radio]")].find((r) => r.labels![0]!.textContent === nome)!;
const escolher = async (nome: string) => (clicar(jeito(nome)), await respirar());
const chegar = (achado = BAIXADO) => act(() => programa.esperas.at(-1)!.achar(achado));
const salvos = () => [...apoio.salvador.arquivos.keys()];
const salvo = async (nome: string) => new Uint8Array(await new Blob([apoio.salvador.arquivos.get(nome) as BlobPart]).arrayBuffer());

async function entrar(caminho = CONTRATO) {
  const f = ferramenta(FICHAS.assinar, assinar, apoio);
  const desenhar = (dentro: boolean) =>
    mostrar(
      <>
        {dentro && <f.Componente arquivo={caminho} />}
        <Avisos />
      </>,
    );
  desenhar(true);
  await respirar(40);
  await escolher("Pelo gov.br");
  return { sair: () => desenhar(false), voltar: () => desenhar(true) };
}
async function noSite(caminho = CONTRATO) {
  const tela = await entrar(caminho);
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(sites).toEqual([SITE]));
  return tela;
}

it("do começo ao fim: o PDF baixado é copiado byte por byte para junto do original, e abre na leitura", async () => {
  await entrar();
  expect(texto()).toContain("Você precisa de");
  expect(texto()).not.toContain("Vai se chamar");
  // Escolher e ler os passos não abre nada nem procura nada.
  expect([sites, programa.esperas]).toEqual([[], []]);
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(sites).toEqual([SITE]));
  expect(programa.esperas).toMatchObject([{ caminho: CONTRATO, parou: false }]);
  expect(texto()).toContain("Assine no navegador");
  expect(texto()).toContain("Contrato (assinado).pdf");
  expect(document.querySelector("[aria-current=step]")!.textContent).toContain("assine e baixe o PDF assinado");

  // Outra vez no site: a espera é a mesma.
  clicar(botao("Abrir o site de novo"));
  await respirar();
  expect([sites, programa.esperas.length]).toEqual([[SITE, SITE], 1]);

  chegar();
  expect(aviso()).toContain("Encontrei em Downloads: Contrato_assinado.pdf");
  await respirar();
  // Sem o clique, nada se copia nem se abre.
  expect([salvos(), apoio.abertosAqui]).toEqual([[], []]);
  clicar(botao("Abrir"));
  await ate(() => expect(apoio.abertosAqui).toEqual(["Contrato (assinado).pdf"]));
  expect(await salvo("Contrato (assinado).pdf")).toEqual(ASSINADO);
  expect(apoio.disco.get(CONTRATO)).toBe("3");
  expect([programa.esperas[0]!.parou, aviso()]).toEqual([true, ""]);
  // A leitura mostra as assinaturas deste, e só dele.
  expect(eParaMostrar("memoria:1#/Contrato (assinado).pdf")).toBe(true);
});

it("na própria pasta do original, não diz Downloads; o que já se chama (assinado) não ganha outro", async () => {
  const JA = "C:\\Casa\\Contrato (assinado).pdf";
  apoio = apoioDeMentira({ [JA]: "3" }, ["Contrato (assinado).pdf"]);
  await noSite(JA);
  chegar({ ...BAIXADO, juntoDoOriginal: true });
  expect(aviso()).toContain("Encontrei: Contrato_assinado.pdf");
  clicar(botao("Abrir"));
  await ate(() => expect(apoio.abertosAqui).toEqual(["Contrato (assinado) (2).pdf"]));
});

it("Cancelar para a espera: o que chega depois não se anuncia", async () => {
  await noSite();
  chegar();
  clicar(botao("Cancelar"));
  await ate(() => expect(programa.esperas[0]!.parou).toBe(true));
  expect(aviso()).toBe("");
  chegar();
  expect(aviso()).toBe("");
  expect(botao("Abrir o site do gov.br").disabled).toBe(false);
  expect(salvos()).toEqual([]);
});

it("dois downloads: vale o último. O que a pessoa fecha não volta; o que outro aviso cobriu, volta", async () => {
  await noSite();
  chegar();
  chegar({ ...BAIXADO, nome: "Contrato_assinado (1).pdf" });
  expect(aviso()).toContain("Contrato_assinado (1).pdf");
  act(() => void avisar({ id: "outro", texto: "Copiado" }));
  expect(aviso()).toBe("Copiado");
  act(() => tirarAviso("outro"));
  expect(aviso()).toContain("Contrato_assinado (1).pdf");
  clicar(botao("Não é este"));
  act(() => void avisar({ id: "outro", texto: "Copiado" }));
  act(() => tirarAviso("outro"));
  expect(aviso()).toBe("");
  expect(programa.esperas[0]!.parou).toBe(false);
});

it("o que a pessoa solta: o esperado entra; o sem assinatura e o diferente, ela fica sabendo", async () => {
  await noSite();
  const soltar = async (...arquivos: ArquivoEscolhido[]) => (act(() => abrirArrastados(arquivos)), await respirar());
  await soltar(OUTRO);
  expect(aviso()).toContain("Este PDF não está assinado. Escolha o que você baixou do site.");
  programa.vereditos[OUTRO.caminho] = "outro";
  await soltar(OUTRO);
  expect(aviso()).toContain("Este PDF está assinado, mas não é igual ao que você mandou. Confira se é o certo.");
  expect([salvos(), abas().pdfs]).toEqual([[], []]);
  clicar(botao("Usar este"));
  await ate(() => expect(apoio.abertosAqui).toEqual(["Contrato (assinado).pdf"]));
  expect(ponte.lerArquivo).toHaveBeenCalledWith(OUTRO.caminho);
});

it("Escolher PDF… serve igual", async () => {
  await noSite();
  vi.spyOn(ponte, "escolherPdf").mockResolvedValue(BAIXADO);
  clicar(botao("Escolher PDF…"));
  await ate(() => expect(salvos()).toEqual(["Contrato (assinado).pdf"]));
});

it("com dois cliques no Windows, o esperado entra e qualquer outro se abre como sempre", async () => {
  await noSite();
  act(() => abrirDeFora([OUTRO]));
  await ate(() => expect(abas().pdfs.map((p) => p.nome)).toEqual(["Recibo.pdf"]));
  expect(aviso()).toBe("");
  act(() => abrirDeFora([BAIXADO]));
  await ate(() => expect(salvos()).toEqual(["Contrato (assinado).pdf"]));
  expect(abas().pdfs).toHaveLength(1);
  // Acabou a espera: agora ele é um PDF como os outros.
  act(() => abrirDeFora([BAIXADO]));
  await ate(() => expect(abas().pdfs).toHaveLength(2));
});

it("sair da ferramenta não para a espera", async () => {
  const { sair, voltar } = await noSite();
  sair();
  await respirar();
  expect(programa.esperas[0]!.parou).toBe(false);
  chegar();
  voltar();
  await respirar();
  expect(texto()).toContain("Assine no navegador");
  sair();
  clicar(botao("Abrir"));
  await ate(() => expect(apoio.abertosAqui).toEqual(["Contrato (assinado).pdf"]));
});

it("não deu para guardar: diz por quê, e tentar de novo não manda a pessoa assinar outra vez", async () => {
  await noSite();
  const salvar = vi.spyOn(apoio.salvador, "salvar").mockRejectedValueOnce(new ErroAoSalvar("sem-espaco"));
  chegar();
  clicar(botao("Abrir"));
  await ate(() => expect(texto()).toContain("Não deu para salvar o PDF assinado"));
  expect([sites.length, apoio.abertosAqui]).toEqual([1, []]);
  clicar(botao("Tentar de novo"));
  await ate(() => expect(apoio.abertosAqui).toEqual(["Contrato (assinado).pdf"]));
  expect([salvar.mock.calls.length, sites.length, programa.esperas.length]).toEqual([2, 1, 1]);
  expect(await salvo("Contrato (assinado).pdf")).toEqual(ASSINADO);
});

it("o nome e a pasta se mudam durante a espera", async () => {
  await noSite();
  vi.spyOn(apoio.salvador, "escolherNome").mockResolvedValue({ pasta: "C:\\Aluguel", nome: "Locação.pdf" });
  clicar(botao("Mudar o nome ou a pasta…"));
  await ate(() => expect(texto()).toContain("Locação.pdf"));
  const salvar = vi.spyOn(apoio.salvador, "salvar");
  chegar();
  clicar(botao("Abrir"));
  await ate(() => expect(apoio.abertosAqui).toEqual(["Locação.pdf"]));
  expect(salvar.mock.calls[0]![0]).toBe("C:\\Aluguel");
});

it("se o PDF da pasta não se lê, o site nem se abre", async () => {
  await entrar();
  programa.naoLe = new Error("sumiu");
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(texto()).toContain("Não deu para assinar"));
  expect(sites).toEqual([]);
});

it("mais de 100 MB o site não aceita, e isso se diz antes de abri-lo", async () => {
  programa.bytes = 130_000_000;
  await entrar();
  expect(texto()).toContain("Este PDF tem 130 MB, e o site do gov.br aceita até 100 MB.");
  expect(texto()).not.toContain("Nas outras ferramentas");
  expect(botao("Abrir o site do gov.br").disabled).toBe(true);
  clicar(botao("Diminuir o tamanho…"));
  expect(abas().inicio).toMatchObject({ ferramenta: FICHAS.diminuir.id, arquivo: CONTRATO });
});

it("sem saber o tamanho, não se barra ninguém", async () => {
  programa.bytes = 0;
  await entrar();
  expect(botao("Abrir o site do gov.br").disabled).toBe(false);
});

// ─── o que ainda não foi salvo ────────────────────────────────────────────────────────────────────────────────────

/** Um PDF aberto na leitura, com uma anotação por salvar. */
function comAlgoPorSalvar(grava = true) {
  let falta: unknown[] = [1];
  const loja = {
    emOrdem: async () => {},
    falta: () => falta,
    gravarJa: vi.fn(async () => (grava && (falta = []), grava)),
    motivo: () => "sem-espaco",
    oQueFalta: () => ({ anotou: true, preencheu: false }),
  };
  programa.loja = loja;
  return loja;
}
async function mandar() {
  await entrar();
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(janela()).toContain("Salvar as alterações antes de assinar?"));
}

it("com algo por salvar, pergunta. Salvar grava e segue; o foco começa nele", async () => {
  const loja = comAlgoPorSalvar();
  await mandar();
  expect(janela()).toContain("O PDF que está na pasta ainda não tem o que você mudou.");
  expect([sites, loja.gravarJa.mock.calls.length, document.activeElement?.textContent]).toEqual([[], 0, "Salvar"]);
  clicar(botao("Salvar"));
  await ate(() => expect(sites).toEqual([SITE]));
  expect(loja.gravarJa).toHaveBeenCalledTimes(1);
  expect(janela()).toBe("");
});

it("Assinar sem elas segue sem gravar; Esc e ✕ não abrem o site", async () => {
  const loja = comAlgoPorSalvar();
  await mandar();
  apertar("Esc");
  await respirar();
  expect([janela(), sites, programa.esperas]).toEqual(["", [], []]);
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(janela()).not.toBe(""));
  clicar(botao("Fechar"));
  await respirar();
  expect([janela(), sites]).toEqual(["", []]);
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(janela()).not.toBe(""));
  clicar(botao("Assinar sem elas"));
  await ate(() => expect(sites).toEqual([SITE]));
  expect(loja.gravarJa).not.toHaveBeenCalled();
});

it("se Salvar falha, o site não se abre, e a janela diz por quê", async () => {
  comAlgoPorSalvar(false);
  await mandar();
  clicar(botao("Salvar"));
  await ate(() => expect(document.querySelector("[role=dialog] [role=alert]")?.textContent).toMatch(/disco está cheio/));
  expect(sites).toEqual([]);
});

it("quem escolheu salvar sempre não é perguntado", async () => {
  mudarEscolhas({ salvar: "sempre" });
  const loja = comAlgoPorSalvar();
  await entrar();
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(sites).toEqual([SITE]));
  expect([janela(), loja.gravarJa.mock.calls.length]).toEqual(["", 1]);
});

// ─── junto com "Na página" ────────────────────────────────────────────────────────────────────────────────────────

it("trocar o jeito não perde o que já foi posto; do pronto se segue para o gov.br com o PDF novo", async () => {
  trocar("assinatura", { cor: [0, 0, 0], largura: 300, altura: 100, alfa: new Uint8Array(30_000).fill(1) }, false);
  await entrar();
  await escolher("Na página");
  clicar(botao("Pôr a assinatura na página"));
  await respirar();
  await escolher("Pelo gov.br");
  expect(document.querySelectorAll("[data-posta]")).toHaveLength(0);
  await escolher("Na página");
  expect(document.querySelectorAll("[data-posta]")).toHaveLength(1);

  clicar(botao("Assinar o PDF"));
  await ate(() => expect(procurar("button", "Assinar pelo gov.br…")).toBeTruthy());
  const novo = "memoria:1#/Contrato (assinado).pdf";
  apoio.disco.set(novo, "4");
  clicar(botao("Assinar pelo gov.br…"));
  await ate(() => expect(procurar("button", "Abrir o site do gov.br")).toBeTruthy());
  await respirar(40);
  expect(jeito("Pelo gov.br").checked).toBe(true);
  clicar(botao("Abrir o site do gov.br"));
  await ate(() => expect(programa.esperas).toMatchObject([{ caminho: novo }]));
  expect(texto()).toContain("Contrato (assinado) (2).pdf");
});
