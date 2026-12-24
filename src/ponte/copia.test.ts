// De onde a cópia sai: do disco enquanto ele serve, da memória quando não.
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { grifo } from "../anotacoes/pagina/para-testes.ts";
import { abrirEnvelope, fecharEnvelope, pastaDaCopia, salvarCopia, type MeiosDaCopia, type ParaCopiar } from "./copia.ts";
import { ErroDaOficina, MOTIVOS, type Motivo, type Mudanca } from "./oficina.ts";
import { ErroAoSalvar } from "./salvar.ts";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/path", () => ({ documentDir: async () => "C:\\Documentos" }));
vi.mock("./index.ts", async (original) => {
  const { ponte } = await original<typeof import("./index.ts")>();
  return { ponte: { ...ponte, noPrograma: true } };
});

const [NO_DISCO, NA_MEMORIA] = [new Uint8Array([1]), new Uint8Array([2, 2])];
const falta: Mudanca[] = [{ fazer: "por", anotacao: grifo("nova") }];
const faltaTudo: Mudanca[] = [...falta, { fazer: "apagar", id: "velha" }];

function meios() {
  return {
    montar: vi.fn<MeiosDaCopia["montar"]>(async (_p, pdf) => ({ pdf: new Uint8Array(pdf ?? NO_DISCO), paginas: 6, ficaram: [] })),
    conferir: vi.fn<MeiosDaCopia["conferir"]>(async () => {}),
    salvar: vi.fn<MeiosDaCopia["salvar"]>(async (pasta, [a]) => [{ caminho: `${pasta}\\${a!.nome}`, nome: a!.nome }]),
  };
}
const para = (mais: Partial<ParaCopiar> = {}): ParaCopiar => ({
  pasta: "C:\\Casa",
  nome: "b.pdf",
  anotacoes: "todas",
  faltam: falta,
  marca: "1-a",
  daMemoria: async () => ({ pdf: NA_MEMORIA, faltam: faltaTudo }),
  ...mais,
});
const recusa = (motivo: Motivo) => Promise.reject(new ErroDaOficina(motivo));

it("sai do disco, com o que falta gravar, e se confere antes de se salvar", async () => {
  const m = meios();
  expect(await salvarCopia("C:\\a.pdf", "vaso", para(), m)).toEqual({ caminho: "C:\\Casa\\b.pdf", nome: "b.pdf", ficaram: [] });
  expect(m.montar.mock.calls).toEqual([[{ caminho: "C:\\a.pdf", senha: "vaso", marca: "1-a", levar: "todas", faltam: falta }, null, undefined]]);
  expect(m.conferir).toHaveBeenCalledWith(NO_DISCO, "vaso", 6);
  expect(m.salvar.mock.calls[0]![1]).toEqual([{ nome: "b.pdf", bytes: NO_DISCO }]);
});

it.each<Motivo>(["mudou-no-disco", "sumiu", "trancado", "so-leitura", "estragado", "outro"])("%s: sai da memória, com tudo o que a pessoa fez desde que abriu", async (motivo) => {
  const m = meios();
  m.montar.mockImplementationOnce(() => recusa(motivo));
  await salvarCopia("C:\\a.pdf", "", para({ anotacoes: ["nova"] }), m);
  // Sem a marca: a do disco não é a deste PDF.
  expect(m.montar.mock.calls[1]).toEqual([{ caminho: "C:\\a.pdf", senha: "", marca: undefined, levar: ["nova"], faltam: faltaTudo }, NA_MEMORIA, undefined]);
  expect(m.salvar.mock.calls[0]![1][0]!.bytes).toEqual(NA_MEMORIA);
});

it("o disco perdeu a página de uma anotação: sai da memória, onde ela existe", async () => {
  const m = meios();
  m.montar.mockResolvedValueOnce({ pdf: new Uint8Array(NO_DISCO), paginas: 2, ficaram: ["nova"] });
  expect((await salvarCopia("C:\\a.pdf", "", para(), m)).ficaram).toEqual([]);
  expect(m.montar).toHaveBeenCalledTimes(2);
});

it("o PDF estragado que se remontou nem passa pelo disco", async () => {
  const m = meios();
  await salvarCopia("C:\\a.pdf", "", para({ soDaMemoria: true }), m);
  expect(m.montar.mock.calls.map(([, pdf]) => pdf)).toEqual([NA_MEMORIA]);
});

it.each<Motivo>(MOTIVOS.filter((x) => ["sem-espaco", "caiu", "demorou", "estrutura", "grande-demais"].includes(x)))("%s: não salva nada, e diz", async (motivo) => {
  const m = meios();
  m.montar.mockImplementation(() => recusa(motivo));
  await expect(salvarCopia("C:\\a.pdf", "", para(), m)).rejects.toMatchObject({ motivo });
  expect([m.montar.mock.calls.length, m.salvar.mock.calls.length]).toEqual([1, 0]);
});

it("a cópia que o PDF.js não abre, ou abre com páginas a menos, não se salva", async () => {
  const m = meios();
  m.conferir.mockRejectedValue(new ErroDaOficina("estrutura"));
  await expect(salvarCopia("C:\\a.pdf", "", para(), m)).rejects.toMatchObject({ motivo: "estrutura" });
  expect(m.salvar).not.toHaveBeenCalled();
});

it("igual ao original, byte por byte: não há o que conferir", async () => {
  const m = meios();
  await salvarCopia("C:\\a.pdf", "", para({ faltam: [] }), m);
  expect([m.conferir.mock.calls.length, m.salvar.mock.calls.length]).toEqual([0, 1]);
});

it("a pasta que não deixa gravar é dita com o motivo dela", async () => {
  const m = meios();
  m.salvar.mockRejectedValue(new ErroAoSalvar("so-leitura", "b.pdf"));
  await expect(salvarCopia("C:\\a.pdf", "", para(), m)).rejects.toBeInstanceOf(ErroAoSalvar);
  // O disco do original não tem culpa: não se tenta outra vez pela memória.
  expect(m.montar).toHaveBeenCalledTimes(1);
});

it("a carta e o PDF vão juntos, e voltam iguais", () => {
  const pdf = new Uint8Array([37, 80, 68, 70, 0, 255]);
  const tudo = fecharEnvelope({ nome: "São João, 1.pdf", n: 2 }, pdf);
  expect([...tudo.slice(0, 4)]).toEqual([new TextEncoder().encode('{"nome":"São João, 1.pdf","n":2}').length, 0, 0, 0]);
  expect(abrirEnvelope(tudo.buffer)).toEqual({ carta: { nome: "São João, 1.pdf", n: 2 }, pdf });
  expect(abrirEnvelope(fecharEnvelope([], null).buffer).pdf).toHaveLength(0);
});

it("a cópia se oferece na pasta do PDF, mesmo que ele não esteja mais lá; em Documentos, só se a pasta também sumiu", async () => {
  const existe = vi.mocked(invoke);
  // O programa pode ainda não saber que o PDF sumiu: a resposta é a mesma.
  for (const sumiu of [true, false]) {
    existe.mockResolvedValueOnce(true);
    expect(await pastaDaCopia("C:\\Casa\\a.pdf", sumiu)).toBe("C:\\Casa");
    expect(existe).toHaveBeenLastCalledWith("pasta_existe", { pasta: "C:\\Casa" });
    existe.mockResolvedValueOnce(false);
    expect(await pastaDaCopia("C:\\Casa\\a.pdf", sumiu)).toBe("C:\\Documentos");
  }
  // Uma pasta de rede desligada: não se espera por ela. Se o PDF estava lá, ela pode ser só vagarosa.
  vi.useFakeTimers();
  for (const [sumiu, fica] of [[true, "C:\\Documentos"], [false, "Z:\\Rede"]] as const) {
    existe.mockReturnValueOnce(new Promise(() => {}));
    const onde = pastaDaCopia("Z:\\Rede\\a.pdf", sumiu);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await onde).toBe(fica);
  }
  vi.useRealTimers();
});
