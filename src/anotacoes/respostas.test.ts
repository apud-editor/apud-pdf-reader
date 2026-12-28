// APAGAR E MUDAR o que tem resposta: cada gesto vai ao arquivo, o PDF fecha e abre de novo, e se confere o que ficou.
// Quem prova os bytes do PDF é a oficina (src-tauri/caixas/oficina/tests/anotacoes.rs), com as mesmas anotações.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mudarEscolhas } from "../configuracoes/escolhas.ts";
import conversas from "../../testes/contratos/respostas.json";
import { codigoDaParte, type Anotacao, type Grifo, type Nota } from "../contratos/anotacoes.ts";
import type { Leitura } from "../encaixes/index.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { abrirLoja, type LojaNoPdf } from "../ponte/loja-no-pdf.ts";
import { oficinaDeMentira } from "../ponte/oficina.ts";
import { conversasDe } from "./conversas.ts";
import { abrir as abrirCartao, apagar, desfazer, escrever, grifar, pintar, refazer } from "./pagina/gestos.ts";
import { grifo, leituraDeMentira } from "./pagina/para-testes.ts";
import { apagar as apagarNoPainel, comCor, mudar, pintar as pintarNoPainel } from "./painel/acoes.ts";

vi.mock("../pecas/Aviso.tsx", async (original) => ({ ...(await original<object>()), avisar: vi.fn() }));

const lidas = conversas as Anotacao[];
const cod = (n: number) => `0f3c2a10-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const [GRIFO, RUI, ANA, SO_RESPONDIDO] = [1, 2, 3, 4].map(cod) as [string, string, string, string];

let loja: LojaNoPdf;
let l: Leitura;
let oficina: ReturnType<typeof oficinaDeMentira>;
async function abrir() {
  loja = await abrirLoja("a.pdf", "", oficina);
  l = leituraDeMentira(loja as never);
}
async function comeca(lista: readonly Anotacao[] = lidas) {
  oficina = oficinaDeMentira({ "a.pdf": [...lista] });
  await abrir();
}
/** Grava, fecha e abre de novo: devolve o que está no arquivo. */
async function deVolta(): Promise<readonly Anotacao[]> {
  expect(await loja.fechar()).toBe(true);
  await abrir();
  return loja.lista();
}
const ids = (lista: readonly Anotacao[]) => lista.map((a) => a.id).sort();
const semEstas = (...saem: string[]) => ids(lidas).filter((id) => !saem.includes(id));
const ditas = (id: string) => conversasDe(loja.lista()).respostas(id).map((r) => `${r.autor}: ${r.texto}`);
const aviso = () => vi.mocked(avisar).mock.lastCall![0];
const porId = (lista: readonly Anotacao[]) => [...lista].sort((a, b) => (a.id < b.id ? -1 : 1));

// Quem salva sempre: o leitor grava sozinho. O que muda para quem escolheu "Perguntar" está em perguntar*.test.
beforeEach(() => mudarEscolhas({ salvar: "sempre" }));
beforeEach(() => vi.mocked(avisar).mockClear());
afterEach(() => loja.largar());

/** O mesmo trecho, mas anotado aqui: as respostas é que vieram de fora. */
const daqui = (mais: Partial<Grifo> = {}) => lidas.map((a) => (a.id === GRIFO ? ({ ...a, deFora: false, autor: "", ...mais } as Grifo) : a));
const RESPOSTAS = ["Ana Prado: A rúcula. A minha fica na janela da cozinha.", "Rui Torres: A alface também, se pegar o sol da manhã."];

for (const [onde, apaga] of [["na página", (id: string) => apagar(l, id)], ["no painel", (id: string) => apagarNoPainel(l, loja.lista().find((a) => a.id === id)!)]] as const) {
  it(`apagar o comentário ${onde} apaga as respostas, num passo só, e desfazer devolve tudo igual`, async () => {
    await comeca();
    apaga(GRIFO);
    expect(aviso()).toMatchObject({ texto: "Comentário e 2 respostas apagados", acoes: [{ nome: "Desfazer" }] });
    expect(ids(await deVolta())).toEqual(semEstas(GRIFO, RUI, ANA));

    await comeca();
    apaga(GRIFO);
    await loja.gravarJa();
    loja.desfazer();
    expect(loja.podeDesfazer()).toBe(false);
    // O autor, a data e a ligação que cada uma tinha.
    expect(porId(await deVolta())).toEqual(porId(lidas));
  });
}

it("o “Desfazer” do aviso devolve o comentário e as respostas mesmo depois de outra mudança", async () => {
  await comeca(daqui());
  apagar(l, GRIFO);
  loja.criar(grifo("outro", { pagina: 3 }));
  aviso().acoes![0]!.aoClicar();
  const lista = await deVolta();
  expect(porId(lista.filter((a) => a.id !== "outro"))).toEqual(porId(daqui()));
  expect(ditas(GRIFO)).toEqual(RESPOSTAS);
});

it("o aviso diz o que saiu", async () => {
  await comeca();
  const dito = (id: string) => (apagar(l, id), aviso().texto);
  expect([dito(ANA), dito(GRIFO), dito(SO_RESPONDIDO), dito(cod(6)), dito(cod(12))]).toEqual([
    "Resposta apagada",
    "Comentário e 1 resposta apagados",
    "Grifo e 1 resposta apagados",
    "Anotação e 3 respostas apagadas",
    "Anotação apagada",
  ]);
});

it("no trecho que atravessa páginas também: saem as duas partes e as respostas a qualquer uma", async () => {
  const base = lidas[0] as Grifo;
  const partes = [1, 2].map((n): Grifo => ({ ...base, id: codigoDaParte("t", n), pagina: n, deFora: false }));
  const respostas = [RUI, ANA].map((id, i): Nota => ({ ...(lidas.find((a) => a.id === id) as Nota), pagina: i + 1, respondeA: partes[i]!.id }));
  await comeca([...partes, ...respostas]);
  apagar(l, partes[1]!.id);
  expect(aviso().texto).toBe("Comentário e 2 respostas apagados");
  await loja.gravarJa();
  expect(loja.lista()).toEqual([]);
  loja.desfazer();
  expect(porId(await deVolta())).toEqual(porId([...partes, ...respostas]));
});

it("apagar só a resposta deixa o comentário e as outras, mesmo as que respondiam a ela", async () => {
  await comeca();
  // "Argila, que pesa menos.": a de Marta respondia a ela.
  apagar(l, cod(7));
  expect(ids(await deVolta())).toEqual(semEstas(cod(7)));
  expect(ditas(cod(6))).toEqual(["Marta Lemos: Então compro argila.", ": Caco de telha também serve."]);
});

it("mudar a cor, o comentário e o tipo mantém as respostas", async () => {
  await comeca(daqui({ cor: null }));
  const confere = async (como: Partial<Grifo> | { tipo: string }) => {
    expect((await deVolta()).find((a) => a.id === GRIFO)).toMatchObject(como);
    expect(ditas(GRIFO)).toEqual(RESPOSTAS);
    expect(loja.lista()).toHaveLength(lidas.length);
  };
  // De só comentado para grifo.
  pintar(l, GRIFO, "verde");
  await confere({ cor: "verde" });
  pintar(l, GRIFO, "sublinhado");
  await confere({ tipo: "sublinhado" });
  pintarNoPainel(l, GRIFO, (a) => comCor(a, "azul"));
  await confere({ tipo: "grifo", cor: "azul" });
  abrirCartao(l, GRIFO);
  escrever(l, GRIFO, "Outra pergunta");
  await confere({ comentario: "Outra pergunta" });
});

it("grifar por cima: as respostas ficam com o novo, e desfazer as devolve ao antigo", async () => {
  await comeca();
  const antigo = lidas[0] as Grifo;
  grifar(l, [{ pagina: 2, texto: antigo.trecho, quadros: antigo.quadros }], "azul");
  await loja.gravarJa();
  const novo = loja.lista().find((a) => a.tipo === "grifo" && a.cor === "azul")!;
  expect(ditas(novo.id)).toEqual(RESPOSTAS);
  // O que cada pessoa escreveu continua como estava: só mudou a quem responde.
  for (const id of [RUI, ANA]) expect(loja.lista().find((a) => a.id === id)).toEqual({ ...lidas.find((a) => a.id === id)!, respondeA: novo.id });
  loja.desfazer();
  expect(porId(await deVolta())).toEqual(porId(lidas));

  grifar(l, [{ pagina: 2, texto: antigo.trecho, quadros: antigo.quadros }], "rosa");
  const lista = await deVolta();
  expect(lista).toHaveLength(lidas.length);
  expect(ditas(lista.find((a) => a.tipo === "grifo" && a.cor === "rosa")!.id)).toEqual(RESPOSTAS);
});

it("grifar por cima de um trecho de duas páginas: cada resposta fica na parte da página dela, e nenhuma some", async () => {
  const base = lidas[0] as Grifo;
  const partes = [1, 2].map((n): Grifo => ({ ...base, id: codigoDaParte("t", n), pagina: n, deFora: false }));
  const respostas = [RUI, ANA].map((id, i): Nota => ({ ...(lidas.find((a) => a.id === id) as Nota), pagina: i + 1, respondeA: partes[i]!.id }));
  await comeca([...partes, ...respostas]);
  // Só a segunda parte se cobre, mas o trecho sai inteiro.
  grifar(l, [{ pagina: 2, texto: "x", quadros: base.quadros }], "verde");
  const lista = await deVolta();
  const novo = lista.find((a) => a.tipo === "grifo")!;
  expect(lista).toHaveLength(3);
  expect(ditas(novo.id)).toHaveLength(2);
});

it("tirar a cor e o comentário de um trecho com resposta não o apaga: ele continua, só comentado", async () => {
  await comeca(daqui());
  abrirCartao(l, GRIFO);
  escrever(l, GRIFO, "");
  pintar(l, GRIFO, "amarelo");
  expect((await deVolta()).find((a) => a.id === GRIFO)).toMatchObject({ cor: null, comentario: "" });
  expect(ditas(GRIFO)).toEqual(RESPOSTAS);

  // E pelo painel.
  await comeca(daqui({ comentario: "" }));
  pintarNoPainel(l, GRIFO, (a) => comCor(a, "amarelo", true));
  expect((await deVolta()).find((a) => a.id === GRIFO)).toMatchObject({ cor: null });
  await comeca(daqui({ cor: null }));
  mudar(l, GRIFO, (a) => ({ ...a, comentario: "" }) as Anotacao);
  expect((await deVolta()).find((a) => a.id === GRIFO)).toMatchObject({ comentario: "" });
  expect(ditas(GRIFO)).toEqual(RESPOSTAS);
});

it("apagada a última resposta de um trecho sem cor e sem comentário, ele também sai, e desfazer devolve os dois", async () => {
  await comeca(daqui({ cor: null, comentario: "" }));
  const era = loja.lista();
  apagar(l, RUI);
  expect(loja.lista().some((a) => a.id === GRIFO)).toBe(true);
  apagar(l, ANA);
  expect(ids(loja.lista())).toEqual(semEstas(GRIFO, RUI, ANA));
  desfazer(l);
  desfazer(l);
  expect(loja.lista()).toBe(era);
  refazer(l);
  expect(ids(await deVolta())).toEqual(semEstas(RUI));
});

it("outro programa responde ao comentário que se apagou aqui: a resposta nova fica, como nota solta", async () => {
  await comeca();
  apagar(l, GRIFO);
  const nova: Nota = { ...(lidas.find((a) => a.id === RUI) as Nota), id: "nova", texto: "E a couve?", respondeA: GRIFO };
  // O arquivo muda por fora antes de a nossa gravação chegar.
  const { marca } = await oficina.ler("a.pdf", "");
  await oficina.gravar("a.pdf", "", marca, [{ fazer: "por", anotacao: nova }]);
  await loja.gravarJa();
  if (loja.estado() !== "gravado") await loja.gravarNaVersaoNova();
  const lista = await deVolta();
  expect(lista.find((a) => a.id === "nova")).toMatchObject({ texto: "E a couve?" });
  expect(lista.find((a) => a.id === "nova")).not.toHaveProperty("respondeA");
  expect(lista.some((a) => a.id === GRIFO)).toBe(false);
});
