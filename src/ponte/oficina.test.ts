import { beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.stubGlobal("__TAURI_INTERNALS__", {});
const { abrirRemontado, ErroDaOficina, oficina } = await import("./oficina.ts");

beforeEach(() => void invoke.mockReset());

it("o erro do programa chega com o motivo", async () => {
  invoke.mockRejectedValueOnce({ motivo: "trancado", detalhe: "Trancado" });
  const erro = await oficina.ler("C:\\a.pdf", "").catch((e) => e);
  expect(erro).toBeInstanceOf(ErroDaOficina);
  expect(erro.motivo).toBe("trancado");
  // O que não é da oficina (o Tauri recusou o pedido, por exemplo) também tem motivo.
  invoke.mockRejectedValueOnce("invalid args `mudancas`");
  expect((await oficina.gravar("a.pdf", "", "", []).catch((e) => e)).motivo).toBe("outro");
});

it("separa o PDF remontado das páginas que se perderam", async () => {
  const bytes = new Uint8Array([2, 0, 0, 0, 4, 0, 0, 0, 0, 1, 0, 0, 37, 80, 68, 70]);
  expect(abrirRemontado(bytes.buffer)).toEqual({ pdf: new Uint8Array([37, 80, 68, 70]), perdidas: [4, 256] });
  invoke.mockResolvedValueOnce(bytes.buffer);
  expect((await oficina.remontar("a.pdf", "")).perdidas).toEqual([4, 256]);
});
