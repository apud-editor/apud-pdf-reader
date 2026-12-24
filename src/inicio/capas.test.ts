import { expect, it, vi } from "vitest";
import { ErroAoAbrir } from "../contratos/pdf.ts";
import { armarioNaMemoria } from "./armario.ts";
import { Capas, type ComCapa } from "./capas.ts";
import { Registro } from "./registro.ts";
import type { CapaPronta } from "./visita.ts";

const pronta = (cor = "azul"): CapaPronta => ({ imagem: new Blob([cor]), largura: 300, altura: 400, cor, paginas: 6 });
const pdf = (chave: string, mais: Partial<ComCapa> = {}): ComCapa => ({ chave, caminho: chave, marca: "1-1", ...mais });
const instante = () => new Promise((r) => setTimeout(r, 5));

function montar(armario = armarioNaMemoria()) {
  const esperando = new Map<string, { certo: (c: CapaPronta) => void; errado: (e: unknown) => void }>();
  const fazer = vi.fn((caminho: string) => new Promise<CapaPronta>((certo, errado) => esperando.set(caminho, { certo, errado })));
  const ficha = vi.fn(async (caminho: string) => ({ caminho, nome: caminho, tamanho: 1, mudou: 1, naNuvem: false }));
  const soltas: string[] = [];
  let n = 0;
  const registro = new Registro(armario);
  const capas = new Capas({
    registro,
    ficha,
    fazer,
    parada: async () => new Blob(["página"]),
    endereco: { criar: () => `blob:${++n}`, soltar: (e) => void soltas.push(e) },
  });
  return { capas, fazer, ficha, esperando, registro, soltas };
}

it("faz poucas de cada vez, e larga a que saiu da tela antes da vez dela", async () => {
  const { capas, fazer, esperando } = montar();
  const sair = ["a", "b", "c", "d"].map((c) => capas.pedir(pdf(c)));
  await instante();
  expect(fazer.mock.calls.map((c) => c[0])).toEqual(["a", "b"]);
  expect(capas.ocupadas).toBe(true);
  sair[2]!();
  esperando.get("a")!.certo(pronta());
  await instante();
  expect(fazer.mock.calls.map((c) => c[0])).toEqual(["a", "b", "d"]);
  expect(capas.ver("a")).toMatchObject({ imagem: "blob:1", cor: "azul", paginas: 6, proporcao: 0.75 });
});

it("na próxima vez, vem do guardado, sem abrir o PDF", async () => {
  const armario = armarioNaMemoria();
  const uma = montar(armario);
  uma.capas.pedir(pdf("a"));
  await instante();
  uma.esperando.get("a")!.certo(pronta());
  await instante();
  const outra = montar(armario);
  outra.capas.pedir(pdf("a"));
  await instante();
  expect(outra.capas.ver("a").imagem).toBeDefined();
  expect(outra.fazer).not.toHaveBeenCalled();
});

it("se o PDF mudou, a capa velha fica na tela até a nova chegar", async () => {
  const { capas, esperando } = montar();
  const sair = capas.pedir(pdf("a"));
  await instante();
  esperando.get("a")!.certo(pronta("azul"));
  await instante();
  sair();
  capas.pedir(pdf("a", { marca: "2-2" }));
  await instante();
  expect(capas.ver("a").cor).toBe("azul");
  esperando.get("a")!.certo(pronta("verde"));
  await instante();
  expect(capas.ver("a").cor).toBe("verde");
});

it("o que está só na nuvem não se abre, e ganha a capa neutra", async () => {
  const { capas, fazer, ficha } = montar();
  capas.pedir(pdf("a", { naNuvem: true }));
  // Fora das pastas, quem diz é a ficha do arquivo.
  ficha.mockResolvedValueOnce({ caminho: "b", nome: "b", tamanho: 1, mudou: 1, naNuvem: true });
  capas.pedir(pdf("b", { marca: undefined }));
  await instante();
  expect(fazer).not.toHaveBeenCalled();
  expect(capas.ver("a").neutra).toBe(true);
  expect(capas.ver("b").neutra).toBe(true);
});

it("com senha, a capa é neutra, e não se tenta outra vez", async () => {
  const { capas, fazer, esperando, registro } = montar();
  const sair = capas.pedir(pdf("a"));
  await instante();
  esperando.get("a")!.errado(new ErroAoAbrir("pede-senha"));
  await instante();
  expect(capas.ver("a")).toEqual({ neutra: true });
  expect(registro.ler("a")?.semCapa).toBe(true);
  sair();
  capas.pedir(pdf("a"));
  await instante();
  expect(fazer).toHaveBeenCalledTimes(1);
});

it("um erro que pode ser do programa não condena o PDF na primeira vez", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { capas, esperando, registro } = montar();
  capas.pedir(pdf("a"));
  await instante();
  esperando.get("a")!.errado(new ErroAoAbrir("outro"));
  await instante();
  expect(registro.ler("a")?.semCapa).toBeUndefined();
  expect(registro.daParaAbrir("a", "1-1")).toBe(true);
});

it("devolve a memória das capas que ficaram longe", async () => {
  const { capas, fazer, soltas } = montar();
  fazer.mockImplementation(async () => pronta());
  for (let i = 0; i < 230; i++) {
    const sair = capas.pedir(pdf(`${i}`));
    await vi.waitFor(() => expect(capas.ver(`${i}`).imagem).toBeDefined(), { interval: 1 });
    sair();
  }
  expect(soltas.length).toBeGreaterThanOrEqual(29);
  expect(capas.ver("0").imagem).toBeUndefined();
  expect(capas.ver("229").imagem).toBeDefined();
});
