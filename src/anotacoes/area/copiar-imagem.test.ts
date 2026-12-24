import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Leitura } from "../../encaixes/index.ts";
import { avisar } from "../../pecas/Aviso.tsx";
import { leituraDeMentira } from "../pagina/para-testes.ts";
import { copiarComoImagem, escalaDaImagem } from "./copiar-imagem.ts";

vi.mock("../../pecas/Aviso.tsx", () => ({ avisar: vi.fn() }));

const PEDACO = { pagina: 1, quadro: { x1: 100, y1: 100, x2: 400, y2: 250 } };
const avisos = () => vi.mocked(avisar).mock.calls.map(([a]) => a.texto);
let escrita: (itens: { png: Promise<Blob> }[]) => Promise<void>;

beforeEach(() => {
  vi.mocked(avisar).mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("ClipboardItem", class { png: Promise<Blob>; constructor(d: Record<string, Promise<Blob>>) { this.png = d["image/png"]!; } });
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { write: (i: { png: Promise<Blob> }[]) => escrita(i) } }));
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((sim) => sim(new Blob(["x"], { type: "image/png" })));
  escrita = async ([um]) => void (await um!.png);
});
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

it("desenha só o pedaço, no dobro do tamanho no papel", async () => {
  const l = leituraDeMentira();
  const desenhar = vi.spyOn(l.pdf, "desenhar");
  expect(await copiarComoImagem(l, PEDACO)).toBe(true);
  expect(desenhar).toHaveBeenCalledExactlyOnceWith(1, expect.any(HTMLCanvasElement), expect.closeTo((96 / 72) * 2), undefined, PEDACO.quadro, []);
  expect(avisos()).toEqual(["Imagem copiada"]);
});

it("uma folha enorme não ocupa a memória toda", () => {
  const escala = escalaDaImagem(14400, 14400);
  expect((14400 * escala) ** 2).toBeCloseTo(24e6, -1);
});

it("só diz que copiou quando copiou", async () => {
  const falha = async (l: Leitura) => {
    vi.mocked(avisar).mockClear();
    expect(await copiarComoImagem(l, PEDACO)).toBe(false);
    expect(avisos()).toEqual(["Não deu para copiar a imagem"]);
  };
  const l = leituraDeMentira();
  escrita = async () => Promise.reject(new Error("outro programa segura a área de transferência"));
  await falha(l);
  escrita = async ([um]) => void (await um!.png);
  vi.spyOn(l.pdf, "desenhar").mockRejectedValue(new Error("a página não abriu"));
  await falha(l);
});
