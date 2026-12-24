// O que passa para o lugar novo quando o PDF muda de pasta.
import { beforeEach, expect, it, vi } from "vitest";
import { favoritos, tirados } from "../inicio/escolhas.ts";
import { chaveDoCaminho, copiarParada, guardarParada, identificar, paradaDe, paradas, type Parada } from "../leitura/onde-parou.ts";
import { ponte } from "../ponte/index.ts";
import { acharDeNovo, eOMesmo, mudarDeLugar } from "./mudou-de-pasta.ts";
import { mudado } from "./mudado.ts";

const [VELHO, NOVO] = ["C:\\Casa\\Horta.pdf", "D:\\Plantas\\Horta.pdf"];
const parada = (mais: Partial<Parada> = {}): Parada => ({ caminho: VELHO, nome: "Horta.pdf", paginas: 6, pagina: 4, lugar: { pagina: 4, y: 300 }, zoom: 1.2, ajuste: "livre", quando: "2026-12-20T10:00:00Z", ...mais });
const novo = { caminho: NOVO, nome: "Horta.pdf" };

beforeEach(() => {
  paradas.mudar(() => []);
  favoritos.mudar(() => []);
  tirados.mudar(() => ({}));
});

it("a parada guarda o que identifica o arquivo, e quem só guarda o lugar não o apaga", () => {
  guardarParada(parada({ marca: "5-abc" }));
  guardarParada(parada({ pagina: 5 }));
  expect(paradaDe(VELHO)).toMatchObject({ pagina: 5, tamanho: 5, marca: "5-abc" });
  identificar(VELHO.toUpperCase(), "7-def");
  expect(paradaDe(VELHO)).toMatchObject({ pagina: 5, tamanho: 7, marca: "7-def" });
  expect(JSON.parse(localStorage.getItem("leitor:onde-parou")!)[0].marca).toBe("7-def");
});

it("a marca que chega antes da parada não se perde, e a de mentira não entra", () => {
  identificar("C:\\outro.pdf", "9-aa");
  guardarParada(parada({ caminho: "C:\\outro.pdf" }));
  expect(paradaDe("C:\\outro.pdf")).toMatchObject({ tamanho: 9, marca: "9-aa" });
  identificar("C:\\mentira.pdf", "0");
  guardarParada(parada({ caminho: "C:\\mentira.pdf" }));
  expect(paradaDe("C:\\mentira.pdf")).not.toHaveProperty("marca");
});

it("a parada, o favorito e o lugar no Início passam para o arquivo novo", () => {
  guardarParada(parada({ marca: "5-abc" }));
  favoritos.mudar(() => [{ caminho: "C:\\a.pdf", nome: "a.pdf" }, { caminho: VELHO.toLowerCase(), nome: "Horta.pdf" }]);
  tirados.mudar(() => ({ [chaveDoCaminho(VELHO)]: "2026-12-01", outro: "x" }));
  mudarDeLugar(VELHO, novo);
  expect(paradas.ler()).toEqual([{ ...parada(), ...novo, tamanho: 5, marca: "5-abc" }]);
  expect(favoritos.ler().map((f) => f.caminho)).toEqual(["C:\\a.pdf", NOVO]);
  expect(tirados.ler()).toEqual({ outro: "x", [chaveDoCaminho(NOVO)]: "2026-12-01" });
});

it("se ele já tinha sido aberto no lugar novo, vale a parada mais recente, e o favorito não se repete", () => {
  guardarParada(parada());
  guardarParada(parada({ ...novo, pagina: 2, quando: "2026-12-23T10:00:00Z" }));
  favoritos.mudar(() => [{ caminho: VELHO, nome: "Horta.pdf" }, novo]);
  mudarDeLugar(VELHO, novo);
  expect(paradas.ler().map((p) => [p.caminho, p.pagina])).toEqual([[NOVO, 2]]);
  expect(favoritos.ler()).toEqual([novo]);
});

it("sem favorito nem parada, nada aparece do nada; o mesmo lugar não muda nada", () => {
  mudarDeLugar(VELHO, novo);
  expect([paradas.ler(), favoritos.ler(), tirados.ler()]).toEqual([[], [], {}]);
  guardarParada(parada());
  mudarDeLugar(VELHO, { caminho: VELHO.toLowerCase(), nome: "horta.pdf" });
  expect(paradas.ler()[0]!.caminho).toBe(VELHO);
});

it("a cópia começa no mesmo lugar, sem a marca do original, que continua com a parada dele", () => {
  guardarParada(parada({ marca: "5-abc" }));
  copiarParada(VELHO, { caminho: "C:\\Casa\\Horta (cópia).pdf", nome: "Horta (cópia).pdf" });
  expect(paradaDe("C:\\Casa\\Horta (cópia).pdf")).toMatchObject({ pagina: 4, zoom: 1.2, lugar: { pagina: 4, y: 300 } });
  expect(paradaDe("C:\\Casa\\Horta (cópia).pdf")).not.toHaveProperty("marca");
  expect(paradaDe(VELHO)?.marca).toBe("5-abc");
});

it("o que a pessoa aponta é o mesmo pelo nome ou, com outro nome, só pelo conteúdo", async () => {
  const ler = vi.spyOn(ponte, "lerArquivo").mockResolvedValue(new TextEncoder().encode("horta").buffer as ArrayBuffer);
  expect(await eOMesmo({ caminho: VELHO, nome: "Horta.pdf" }, { caminho: NOVO, nome: "horta.PDF" })).toBe(true);
  expect(ler).not.toHaveBeenCalled();
  const outro = { caminho: "D:\\x.pdf", nome: "x.pdf" };
  expect(await eOMesmo({ caminho: VELHO, nome: "Horta.pdf" }, outro)).toBe(false);
  // O SHA-256 de "horta".
  const marca = `5-${[...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("horta")))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  guardarParada(parada({ marca }));
  expect(await eOMesmo({ caminho: VELHO, nome: "Horta.pdf" }, outro)).toBe(true);
  ler.mockResolvedValue(new TextEncoder().encode("trigo").buffer as ArrayBuffer);
  expect(await eOMesmo({ caminho: VELHO, nome: "Horta.pdf" }, outro)).toBe(false);
  ler.mockRejectedValue("sumiu");
  expect(await eOMesmo({ caminho: VELHO, nome: "Horta.pdf" }, outro)).toBe(false);
});

it("a procura que não acaba, ou que falha, não prende a pessoa", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const nunca = acharDeNovo(VELHO, () => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await nunca).toEqual({ certeza: false, pdfs: [] });
  expect(await acharDeNovo(VELHO, () => Promise.reject(new Error("x")))).toEqual({ certeza: false, pdfs: [] });
  vi.useRealTimers();
});

it("quando mudou, como se fala", () => {
  const agora = new Date(2026, 11, 24, 9);
  expect(mudado(new Date(2026, 11, 24, 1), agora)).toBe("mudado hoje");
  expect(mudado(new Date(2026, 11, 23, 23), agora)).toBe("mudado ontem");
  expect(mudado(new Date(2026, 2, 12), agora)).toBe("mudado em 12 de março");
  expect(mudado(new Date(2025, 2, 12), agora)).toBe("mudado em 12 de março de 2025");
});
