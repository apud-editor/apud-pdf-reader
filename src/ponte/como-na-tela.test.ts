// QUEM TRABALHA COM O PDF PARTE DO QUE ESTÁ NA TELA, e o original não muda: cada ferramenta e a impressão, com um programa
// de mentira que anota cada comando que recebe. Do lado de dentro, quem garante é src-tauri/caixas/oficina.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import type { Nota } from "../contratos/anotacoes.ts";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke, Channel: class {} }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }) }));
vi.mock("../leitura/motor/index.ts", () => ({ motorDeTela: {} }));
vi.mock("../ferramentas/molde/conferir.ts", () => ({ conferirPdf: async () => {} }));
vi.stubGlobal("__TAURI_INTERNALS__", {});
const { abrirLoja } = await import("./loja-no-pdf.ts");
const { abrirEnvelope, fecharEnvelope } = await import("./copia.ts");
const { lerComoNaTela, marcaDaCopia, marcaDeAgora, noDiscoComoNaTela, temTudo } = await import("./como-na-tela.ts");
const { abrirMontador } = await import("./montar.ts");
const { senhas } = await import("./senhas.ts");
const { abrirDiminuidor } = await import("./diminuir.ts");

const ORIGINAL = "C:\\Casa\\horta.pdf";
const bytes = (texto: string) => new TextEncoder().encode(texto).slice().buffer as ArrayBuffer;
const texto = (b: ArrayBuffer | Uint8Array) => new TextDecoder().decode(b);
const nota = (id: string): Nota => ({ tipo: "nota", id, autor: "", criadaEm: "2026-12-28T10:00:00Z", mudadaEm: "2026-12-28T10:00:00Z", deFora: false, pagina: 1, texto: id });

/** Os comandos, na ordem, e o caminho de que cada um fala. */
let pedidos: [comando: string, caminho?: string][];
/** As cópias de passagem que existem agora. */
let passagem: Set<string>;
let recusa: string | null;
/** Um comando que falha, e por quê. */
let falha: Record<string, string>;
let montada: () => Promise<void>;
let vez: number;
type Carta = { caminho?: string; marca?: string; faltam?: unknown[]; montagem?: { fontes: { caminho: string }[] } };

beforeEach(async () => {
  [pedidos, passagem, recusa, falha, vez, montada] = [[], new Set(), null, {}, 0, async () => {}];
  mudarEscolhas({ salvar: "perguntar" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  invoke.mockReset().mockImplementation(async (comando: string, dados: Carta | Uint8Array<ArrayBuffer>) => {
    const carta = dados instanceof Uint8Array ? abrirEnvelope<Carta>(dados.buffer).carta : (dados ?? {});
    const caminho = carta.caminho ?? carta.montagem?.fontes.map((f) => f.caminho).join();
    pedidos.push([comando, caminho]);
    if (falha[comando]) throw { motivo: falha[comando] };
    const quantas = carta.faltam?.length;
    switch (comando) {
      case "ler_anotacoes":
        return { marca: "9-aa", paginas: 3, anotacoes: [], recusa, noPdfJs: {} };
      case "achar_rascunho":
        return new ArrayBuffer(0);
      case "gravar_anotacoes":
        return "10-bb";
      case "ler_arquivo":
        return bytes("original");
      case "montar_copia":
        return fecharEnvelope({ paginas: 3, ficaram: [] }, new Uint8Array(bytes(`com ${quantas}`))).buffer;
      case "copia_de_passagem": {
        await montada();
        const nova = `D:\\dados\\passagem\\${++vez}.pdf`;
        passagem.add(nova);
        return { caminho: nova, paginas: 3, ficaram: [] };
      }
      case "largar_passagem":
        return void passagem.delete(caminho!);
      case "montar_pdf":
        return fecharEnvelope([], new Uint8Array(bytes("montado"))).buffer;
      case "colocar_senha":
      case "tirar_senha":
        return bytes("outra senha");
    }
  });
});
let fechar: (() => void)[] = [];
afterEach(() => {
  // A prova de todos: nada gravou no PDF, e nenhuma cópia ficou para trás.
  if (podeGravar) podeGravar = false;
  else expect(pedidos.map(([c]) => c)).not.toContain("gravar_anotacoes");
  expect([...passagem]).toEqual([]);
  for (const f of fechar) f();
  fechar = [];
  vi.restoreAllMocks();
});
let podeGravar = false;

async function anotado(quantas = 2, caminho = ORIGINAL, senha = "") {
  const loja = await abrirLoja(caminho, senha);
  fechar.push(() => loja.largar());
  for (let i = 0; i < quantas; i++) loja.criar(nota(`n${i}`));
  await vi.waitFor(() => expect(pedidos.some(([c]) => c === "aceita_mudancas") || !quantas || !!recusa).toBe(true));
  pedidos.length = 0;
  return loja;
}
const dosComandos = (...quais: string[]) => pedidos.filter(([c]) => quais.includes(c));
const nunca = new AbortController().signal;

describe("os bytes, para o Word, as imagens, cobrir, reconhecer e as figuras das páginas", () => {
  it("vêm da memória, com o que falta, e nenhum arquivo se cria", async () => {
    await anotado();
    const pdf = await lerComoNaTela(ORIGINAL);
    expect([texto(pdf), temTudo(ORIGINAL, pdf)]).toEqual(["com 2", true]);
    expect(pedidos).toEqual([["montar_copia", ORIGINAL]]);
  });

  it("duas cópias do mesmo têm a mesma marca, e a que tem outra coisa por cima tem outra", async () => {
    const loja = await anotado();
    const [a, b, agora] = [await lerComoNaTela(ORIGINAL), await lerComoNaTela(ORIGINAL), marcaDeAgora(ORIGINAL)];
    expect(marcaDaCopia(a)).toBeTruthy();
    expect([marcaDaCopia(b), agora]).toEqual([marcaDaCopia(a), marcaDaCopia(a)]);
    loja.criar(nota("mais"));
    expect(marcaDaCopia(await lerComoNaTela(ORIGINAL))).not.toBe(marcaDaCopia(a));
  });

  it("o PDF que não está aberto, ou em que nada falta, é o do disco", async () => {
    expect(texto(await lerComoNaTela("C:\\outro.pdf"))).toBe("original");
    await anotado(0);
    const pdf = await lerComoNaTela(ORIGINAL);
    expect([texto(pdf), temTudo(ORIGINAL, pdf)]).toEqual(["original", true]);
  });

  it("o PDF que recusa o que se fez, ou que mudou no disco: vale o do disco, e se sabe que faltou", async () => {
    recusa = "assinado";
    const loja = await anotado();
    const pdf = await lerComoNaTela(ORIGINAL);
    expect([texto(pdf), temTudo(ORIGINAL, pdf), marcaDaCopia(pdf), marcaDeAgora(ORIGINAL)]).toEqual(["original", false, undefined, undefined]);
    loja.largar();
    recusa = null;
    await anotado();
    falha.montar_copia = "mudou-no-disco";
    const outro = await lerComoNaTela(ORIGINAL);
    expect([texto(outro), temTudo(ORIGINAL, outro)]).toEqual(["original", false]);
  });

  it("em 'Sempre', grava antes o que falta e lê o original", async () => {
    podeGravar = true;
    const loja = await anotado(0);
    mudarEscolhas({ salvar: "sempre" });
    loja.criar(nota("a"));
    const pdf = await lerComoNaTela(ORIGINAL);
    expect([texto(pdf), temTudo(ORIGINAL, pdf)]).toEqual(["original", true]);
    expect(dosComandos("gravar_anotacoes", "ler_arquivo", "montar_copia").map(([c]) => c)).toEqual(["gravar_anotacoes", "ler_arquivo"]);
  });
});

describe("num arquivo de passagem", () => {
  it("juntar, dividir, organizar, numerar e assinar: uma cópia por PDF, a mesma para o trabalho inteiro, e some no fim", async () => {
    await anotado();
    const montador = abrirMontador();
    const fonte = (caminho: string) => ({ caminho, senha: "", total: 3, anexos: false });
    const montagem = { fontes: [fonte(ORIGINAL), fonte("C:\\outro.pdf"), fonte(ORIGINAL)], paginas: [{ fonte: 0, numero: 1, giro: 0 as const }] };
    expect((await montador.montar(montagem)).avisos).toEqual([]);
    await montador.montar(montagem);
    const daPassagem = "D:\\dados\\passagem\\1.pdf";
    expect(dosComandos("montar_pdf").map(([, c]) => c)).toEqual(Array(2).fill([daPassagem, "C:\\outro.pdf", daPassagem].join()));
    expect(dosComandos("copia_de_passagem")).toHaveLength(1);
    montador.fechar();
    await vi.waitFor(() => expect(passagem.size).toBe(0));
    // Só depois de o processo que a lia parar.
    expect(pedidos.slice(-2).map(([c]) => c)).toEqual(["largar_montagem", "largar_passagem"]);
  });

  it("montar que falha ou se cancela não deixa a cópia para trás; e a que não pôde ir se diz", async () => {
    await anotado();
    const montagem = { fontes: [{ caminho: ORIGINAL, senha: "", total: 3, anexos: false }], paginas: [] };
    falha.montar_pdf = "caiu";
    const um = abrirMontador();
    await expect(um.montar(montagem)).rejects.toMatchObject({ motivo: "caiu" });
    um.fechar();
    await vi.waitFor(() => expect(passagem.size).toBe(0));

    // Cancelou enquanto a cópia se fazia.
    falha = {};
    let pronta!: () => void;
    montada = () => new Promise((r) => (pronta = r));
    const parar = new AbortController();
    const outro = abrirMontador(parar.signal);
    const montando = outro.montar(montagem).catch((e: unknown) => e);
    await vi.waitFor(() => expect(pronta).toBeDefined());
    parar.abort();
    pronta();
    await montando;
    outro.fechar();
    await vi.waitFor(() => expect(passagem.size).toBe(0));
    expect(dosComandos("cancelar_copia")).toHaveLength(1);

    falha.copia_de_passagem = "disco-cheio";
    montada = async () => {};
    const semLugar = abrirMontador();
    expect((await semLugar.montar(montagem)).avisos).toEqual([{ aviso: "sem-anotacoes", fonte: 0 }]);
    semLugar.fechar();
  });

  it.each(["colocar_senha", "tirar_senha"] as const)("%s", async (comando) => {
    await anotado(2, ORIGINAL, "velha");
    const pedir = () => (comando === "colocar_senha" ? senhas.colocar(ORIGINAL, "velha", "nova", nunca) : senhas.tirar(ORIGINAL, "velha", nunca));
    expect(await pedir()).toMatchObject({ comAnotacoes: true });
    expect(dosComandos(comando, "copia_de_passagem")).toEqual([["copia_de_passagem", ORIGINAL], [comando, "D:\\dados\\passagem\\1.pdf"]]);
    falha[comando] = "caiu";
    await expect(pedir()).rejects.toMatchObject({ motivo: "caiu" });
  });

  it("diminuir: a cópia vive enquanto se mede, e some ao largar, também se a pessoa sai antes de ela ficar pronta", async () => {
    await anotado();
    const d = abrirDiminuidor(ORIGINAL, "");
    await d.medir(() => {});
    expect(dosComandos("medir_fotos")).toEqual([["medir_fotos", "D:\\dados\\passagem\\1.pdf"]]);
    expect(passagem.size).toBe(1);
    d.largar();
    await vi.waitFor(() => expect(passagem.size).toBe(0));

    let pronta!: () => void;
    montada = () => new Promise((r) => (pronta = r));
    const outro = abrirDiminuidor(ORIGINAL, "");
    const medindo = outro.medir(() => {}).catch((e: unknown) => e);
    await vi.waitFor(() => expect(pronta).toBeDefined());
    outro.largar();
    pronta();
    await medindo;
    expect(dosComandos("medir_fotos")).toHaveLength(1);
  });

  it("largar nunca rejeita: o que não sai agora sai quando o programa fechar", async () => {
    await anotado();
    const naTela = await noDiscoComoNaTela(ORIGINAL);
    falha.largar_passagem = "trancado";
    await naTela.largar();
    passagem.clear();
  });
});
