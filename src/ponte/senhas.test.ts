import { beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  Channel: class {
    onmessage?: (x: number) => void;
  },
}));
vi.stubGlobal("__TAURI_INTERNALS__", {});
const { senhas } = await import("./senhas.ts");
const { abrirDiminuido, abrirDiminuidor } = await import("./diminuir.ts");

beforeEach(() => void invoke.mockReset());

it("cancelar no meio avisa o programa, com o mesmo número; depois de pronto, não", async () => {
  const parar = new AbortController();
  let responder!: (x: ArrayBuffer) => void;
  invoke.mockImplementation((comando) => (comando === "colocar_senha" ? new Promise((r) => (responder = r)) : Promise.resolve()));
  const pedido = senhas.colocar("a.pdf", "", "nova", parar.signal);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  parar.abort();
  expect(invoke.mock.calls.map(([c]) => c)).toEqual(["colocar_senha", "cancelar_senha"]);
  expect(invoke.mock.calls[1]![1].id).toBe(invoke.mock.calls[0]![1].id);
  responder(new ArrayBuffer(4));
  expect((await pedido).pdf).toHaveLength(4);

  invoke.mockReset().mockResolvedValue(new ArrayBuffer(2));
  const outro = new AbortController();
  await senhas.tirar("a.pdf", "x", outro.signal);
  outro.abort();
  expect(invoke).toHaveBeenCalledOnce();
});

it("o PDF diminuído vem com o resumo na frente", async () => {
  const resumo = { antes: 9, depois: 4, cabe: true, fotos: 1, porPolegada: 150, onde: [2, { x1: 0, y1: 0, x2: 1, y2: 1 }] };
  const json = new TextEncoder().encode(JSON.stringify(resumo));
  const tudo = new Uint8Array(4 + json.length + 4);
  new DataView(tudo.buffer).setUint32(0, json.length, true);
  tudo.set(json, 4);
  tudo.set([37, 80, 68, 70], 4 + json.length);
  expect(abrirDiminuido(tudo.buffer)).toEqual({ resumo, pdf: new Uint8Array([37, 80, 68, 70]) });
});

it("diminuir: o andamento chega, e os três pedidos falam do mesmo trabalho", async () => {
  invoke.mockImplementation(async (comando, dados) => {
    if (comando === "medir_fotos") dados.aoAndar.onmessage(0.5);
  });
  const d = abrirDiminuidor("a.pdf", "");
  const foi: number[] = [];
  await d.medir((x) => void foi.push(x));
  d.largar();
  expect(foi).toEqual([0.5]);
  expect(new Set(invoke.mock.calls.map(([, dados]) => dados.id)).size).toBe(1);
});
