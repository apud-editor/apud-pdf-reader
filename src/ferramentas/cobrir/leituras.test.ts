// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import type { Cobridor, Letras, Trecho } from "../../ponte/cobrir.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { Leituras } from "./leituras.ts";
import { letrasDe } from "./para-testes.ts";

const HORTA = { caminho: "C:\\Casa\\Horta.pdf", senha: undefined };
const RESUMO = { imagens: [], continuam: [], ficou: { comentarios: 0, anexos: 0, campos: 0, assinatura: false } };
/** Um PDF de mentira: cada página é o texto dela. */
let disco: string[];
let abertos: { paginas: string[]; senha: string; largou: boolean }[];
let pedidos: (readonly Trecho[])[];
let cobrindo: () => Promise<void>;
let lendo: () => Promise<void>;
let leituras: Leituras;

const bytes = (paginas: string[]) => new TextEncoder().encode(JSON.stringify(paginas)).buffer as ArrayBuffer;
const abrir = (pdf: ArrayBuffer, senha: string): Cobridor => {
  const este = { paginas: JSON.parse(new TextDecoder().decode(pdf)) as string[], senha, largou: false };
  abertos.push(este);
  const vivo = () => {
    if (este.largou) throw new ErroDaOficina("cancelou");
  };
  return {
    async ler(aoLer) {
      for (const p of este.paginas) {
        await lendo();
        vivo();
        aoLer([letrasDe(p) as Letras]);
      }
    },
    async cobrir(trechos) {
      pedidos.push(trechos);
      await cobrindo();
      vivo();
      return { resumo: RESUMO, pdf: new Uint8Array([1]) };
    },
    largar: () => void (este.largou = true),
  };
};
const ler = async () => bytes(disco);
const nada = new AbortController().signal;
const quieto = () => new Promise((r) => setTimeout(r, 5));
const umaArea = [{ pagina: 0, onde: { area: { x1: 0, y1: 0, x2: 1, y2: 1 } } }];

beforeEach(() => {
  [disco, abertos, pedidos] = [["Joana Prates mora aqui.", "Telefone (41) 90000-1234."], [], []];
  cobrindo = lendo = async () => {};
  leituras = new Leituras(abrir, { temTudo: () => true, marcaDaCopia: () => undefined });
});

it("lê uma vez só, e diz os achados quando acaba", async () => {
  const largar = [leituras.querer(HORTA, ler), leituras.querer(HORTA, ler)];
  const { folhas, achados } = await leituras.esperar(nada);
  expect(folhas).toHaveLength(2);
  expect([achados!.nome, achados!.telefone].map((a) => a.map((s) => s.pagina))).toEqual([[0], [1]]);
  expect(abertos).toHaveLength(1);
  const { comAnotacoes } = await leituras.cobrir(() => umaArea, nada, () => {});
  expect([comAnotacoes, abertos.length, pedidos]).toEqual([true, 1, [umaArea]]);
  largar[0]!();
  await quieto();
  expect(abertos[0]!.largou).toBe(false);
  largar[1]!();
  await quieto();
  expect([abertos[0]!.largou, leituras.loja.ler()]).toEqual([true, null]);
});

it("outro arquivo, ou outra senha, fecha o de antes", async () => {
  leituras.querer(HORTA, ler);
  await leituras.esperar(nada);
  leituras.querer({ ...HORTA, senha: "vaso" }, ler);
  await leituras.esperar(nada);
  expect(abertos.map((a) => [a.senha, a.largou])).toEqual([["", true], ["vaso", false]]);
});

it("o arquivo que mudou no disco se lê de novo antes de cobrir", async () => {
  leituras.querer(HORTA, ler);
  await leituras.esperar(nada);
  disco = ["Outro texto.", "Outra página."];
  const vistas: number[] = [];
  await leituras.cobrir((folhas) => (vistas.push(folhas[0]!.palavras.length), umaArea), nada, () => {});
  expect([vistas, abertos.length, abertos[0]!.largou, abertos[1]!.largou]).toEqual([[2], 2, true, false]);
});

it("cancelar para a oficina, guarda o que se leu, e dá para cobrir outra vez", async () => {
  leituras.querer(HORTA, ler);
  await leituras.esperar(nada);
  const parar = new AbortController();
  cobrindo = async () => {
    parar.abort();
    await quieto();
  };
  await expect(leituras.cobrir(() => umaArea, parar.signal, () => {})).rejects.toBeTruthy();
  expect(abertos[0]!.largou).toBe(true);
  expect(leituras.loja.ler()!.folhas).toHaveLength(2);
  cobrindo = async () => {};
  await leituras.cobrir(() => umaArea, nada, () => {});
  expect(abertos.map((a) => a.largou)).toEqual([true, false]);
});

it("a oficina que caiu no meio não atrapalha a tentativa seguinte", async () => {
  leituras.querer(HORTA, ler);
  await leituras.esperar(nada);
  cobrindo = () => Promise.reject(new ErroDaOficina("caiu"));
  await expect(leituras.cobrir(() => umaArea, nada, () => {})).rejects.toMatchObject({ motivo: "caiu" });
  cobrindo = async () => {};
  await leituras.cobrir(() => umaArea, nada, () => {});
  expect(abertos.map((a) => a.largou)).toEqual([true, false]);
});

it("cancelar enquanto ainda lê não perde a leitura; quem espera desiste", async () => {
  let soltar!: () => void;
  lendo = () => new Promise((r) => (soltar = r));
  leituras.querer(HORTA, ler);
  const parar = new AbortController();
  const cobrir = leituras.cobrir(() => umaArea, parar.signal, () => {});
  // Num computador ocupado, a leitura demora mais que um instante para começar.
  await vi.waitFor(() => expect(soltar).toBeDefined());
  parar.abort();
  await expect(cobrir).rejects.toBeTruthy();
  lendo = async () => {};
  soltar();
  expect((await leituras.esperar(nada)).folhas).toHaveLength(2);
  expect(pedidos).toEqual([]);
});

it("não deu para ler: a loja diz por quê, e quem volta tenta outra vez", async () => {
  lendo = () => Promise.reject(new ErroDaOficina("caiu"));
  leituras.querer(HORTA, ler);
  await expect(leituras.esperar(nada)).rejects.toMatchObject({ motivo: "caiu" });
  expect(leituras.loja.ler()!.erro).toBeInstanceOf(ErroDaOficina);
  lendo = async () => {};
  leituras.querer(HORTA, ler);
  expect((await leituras.esperar(nada)).erro).toBeNull();
});

it("com algo por salvar num PDF com senha, os bytes mudam a cada vez: só se lê de novo se a pessoa mudou algo", async () => {
  let marca = "um grifo";
  leituras = new Leituras(abrir, { temTudo: () => true, marcaDaCopia: () => marca });
  leituras.querer(HORTA, ler);
  await leituras.esperar(nada);
  disco = [...disco, "outra cifra"];
  await leituras.cobrir(() => umaArea, nada, () => {});
  expect(abertos).toHaveLength(1);
  marca = "dois grifos";
  await leituras.cobrir(() => umaArea, nada, () => {});
  expect(abertos).toHaveLength(2);
});

it("a anotação que não pôde vir é dita", async () => {
  leituras = new Leituras(abrir, { temTudo: () => false, marcaDaCopia: () => undefined });
  leituras.querer(HORTA, ler);
  expect((await leituras.cobrir(() => umaArea, nada, () => {})).comAnotacoes).toBe(false);
});
