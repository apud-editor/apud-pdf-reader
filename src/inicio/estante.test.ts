import { expect, it, vi } from "vitest";
import type { Parada } from "../leitura/onde-parou.ts";
import type { FichaDoPdf, Listagem, PonteDasPastas } from "../ponte/pastas.ts";
import { criarEstante, criarMontagem, nomesDasPastas, oQueFica, peloNome, type PastaNoInicio } from "./estante.ts";

const ficha = (caminho: string, mudou = 1, tamanho = 10): FichaDoPdf => ({ caminho, nome: caminho.split("\\").at(-1)!, tamanho, mudou, naNuvem: false });
const parada = (caminho: string, quando: string, pagina = 2): Parada => ({
  caminho,
  nome: caminho.split("\\").at(-1)!,
  pagina,
  paginas: 6,
  lugar: { pagina },
  zoom: 1,
  ajuste: "livre",
  quando,
});
const pasta = (caminho: string, pdfs: FichaDoPdf[], estado: PastaNoInicio["estado"] = "pronta"): PastaNoInicio => ({ caminho, nome: caminho, estado, pdfs });

/** Um disco de mentira que se pode mexer no meio do teste. */
function disco(pastas: Record<string, FichaDoPdf[] | string>) {
  const ponte = {
    escolhidas: async () => Object.keys(pastas),
    listar: vi.fn(async (c: string): Promise<Listagem> => {
      const p = pastas[c]!;
      if (typeof p === "string") throw p;
      return { pdfs: p, cortada: false };
    }),
    escolher: async () => null,
    tirar: async (c: string) => void delete pastas[c],
  } as unknown as PonteDasPastas;
  return { pastas, ponte, estante: criarEstante(ponte) };
}

it("mostra o que mudou lá fora, e só troca a pasta que mudou", async () => {
  const { pastas, estante } = disco({ "C:\\Casa": [ficha("C:\\Casa\\a.pdf")], "C:\\Livros": [ficha("C:\\Livros\\x.pdf")] });
  await estante.atualizar();
  const antes = estante.pastas.ler()!;
  expect(antes.map((p) => [p.nome, p.estado, p.pdfs.length])).toEqual([
    ["Casa", "pronta", 1],
    ["Livros", "pronta", 1],
  ]);
  // Olhar de novo sem nada ter mudado não troca nada: a tela nem se redesenha.
  await estante.atualizar();
  expect(estante.pastas.ler()).toBe(antes);
  // Um PDF chegou, e o outro foi gravado de novo.
  pastas["C:\\Casa"] = [ficha("C:\\Casa\\a.pdf", 2), ficha("C:\\Casa\\b.pdf")];
  await estante.atualizar();
  const depois = estante.pastas.ler()!;
  expect(depois[0]!.pdfs.map((p) => [p.nome, p.mudou])).toEqual([
    ["a.pdf", 2],
    ["b.pdf", 1],
  ]);
  expect(depois[1]).toBe(antes[1]);
});

it("a pasta que sumiu continua na lista e diz isso; quando volta, os PDFs voltam", async () => {
  const { pastas, estante } = disco({ "E:\\Fotos": [ficha("E:\\Fotos\\a.pdf")] });
  await estante.atualizar();
  pastas["E:\\Fotos"] = "sumiu";
  await estante.atualizar();
  expect(estante.pastas.ler()).toMatchObject([{ estado: "sumiu", pdfs: [] }]);
  pastas["E:\\Fotos"] = [ficha("E:\\Fotos\\a.pdf")];
  await estante.atualizar();
  expect(estante.pastas.ler()).toMatchObject([{ estado: "pronta", pdfs: [{ nome: "a.pdf" }] }]);
});

it("um tropeço do disco não apaga o que se via", async () => {
  const { pastas, estante } = disco({ "C:\\Casa": [ficha("C:\\Casa\\a.pdf")] });
  await estante.atualizar();
  pastas["C:\\Casa"] = "qualquer coisa";
  await estante.atualizar();
  expect(estante.pastas.ler()![0]).toMatchObject({ estado: "outro", pdfs: [{ nome: "a.pdf" }] });
});

it("não lista a mesma pasta duas vezes ao mesmo tempo, mas olha de novo no fim", async () => {
  const { ponte, estante } = disco({ "C:\\Casa": [] });
  await Promise.all([estante.atualizar(), estante.atualizar(), estante.atualizar()]);
  expect(ponte.listar).toHaveBeenCalledTimes(2);
});

it("se o programa não sabe quais são as pastas, a pessoa fica sabendo", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { ponte } = disco({});
  ponte.escolhidas = async () => Promise.reject("outro");
  const avisa = vi.fn();
  const estante = criarEstante(ponte, avisa);
  expect(await estante.atualizar()).toBe(false);
  expect(avisa).toHaveBeenCalledOnce();
});

it("pastas de mesmo nome levam o da pasta de cima", () => {
  expect(nomesDasPastas(["C:\\Casa\\PDFs", "C:\\Trabalho\\PDFs", "D:\\"])).toEqual(["PDFs (Casa)", "PDFs (Trabalho)", "D:"]);
});

it("o último aberto em destaque, os outros nos recentes, e cada pasta por nome", () => {
  const montar = criarMontagem();
  const casa = pasta("C:\\Casa", [ficha("C:\\Casa\\Conta 10.pdf", Date.parse("2026-12-20")), ficha("C:\\Casa\\Conta 9.pdf", 5), ficha("C:\\Casa\\Água.pdf", 6)]);
  const paradas = [parada("C:\\Solto.pdf", "2026-12-24T10:00:00Z"), parada("c:\\casa\\conta 9.PDF", "2026-12-23T10:00:00Z", 4)];
  const tudo = montar([casa], paradas, [{ caminho: "C:\\Solto.pdf", nome: "Solto.pdf" }], {});
  expect(tudo.ultimo).toMatchObject({ nome: "Solto", parada: { pagina: 2 } });
  expect(tudo.recentes.map((p) => p.nome)).toEqual(["Conta 9", "Conta 10", "Água"]);
  // O mesmo arquivo na pasta e nas paradas é um só, com a marca da pasta e a página da parada.
  expect(tudo.recentes[0]).toMatchObject({ pasta: "Casa", marca: "10-5", parada: { pagina: 4 } });
  expect(tudo.daPasta.get("C:\\Casa")!.map((p) => p.nome)).toEqual(["Água", "Conta 9", "Conta 10"]);
  expect(tudo.favoritos.map((p) => p.nome)).toEqual(["Solto"]);
  expect(tudo.todos).toHaveLength(4);
  // Sem mudança, os mesmos objetos.
  expect(montar([casa], paradas, [], {}).recentes[0]).toBe(tudo.recentes[0]);
});

it("tirado do Início, some dos recentes e continua na pasta; aberto de novo, volta", () => {
  const montar = criarMontagem();
  const casa = pasta("C:\\Casa", [ficha("C:\\Casa\\a.pdf")]);
  const tirados = { "c:\\casa\\a.pdf": "2026-12-24T10:00:00Z" };
  const antes = montar([casa], [parada("C:\\Casa\\a.pdf", "2026-12-24T09:00:00Z")], [], tirados);
  expect(antes.ultimo).toBeNull();
  expect(antes.recentes).toEqual([]);
  expect(antes.daPasta.get("C:\\Casa")).toHaveLength(1);
  expect(montar([casa], [parada("C:\\Casa\\a.pdf", "2026-12-24T11:00:00Z")], [], tirados).ultimo?.nome).toBe("a");
});

it("a busca pelo nome pede todas as palavras, em qualquer ordem", () => {
  const montar = criarMontagem();
  const { todos } = montar([pasta("C:\\Casa", [ficha("C:\\Casa\\Horta em vasos.pdf"), ficha("C:\\Casa\\Manual da máquina.pdf")])], [], [], {});
  expect(peloNome(todos, "VASO horta").map((p) => p.nome)).toEqual(["Horta em vasos"]);
  expect(peloNome(todos, "maquina").map((p) => p.nome)).toEqual(["Manual da máquina"]);
  expect(peloNome(todos, "horta maquina")).toEqual([]);
  // O ".pdf" não é nome: senão "pdf" acharia tudo.
  expect(peloNome(todos, "pdf")).toEqual([]);
});

it("o guardado de uma pasta que não se deixou ler não é jogado fora", () => {
  const fica = oQueFica([pasta("E:\\Fotos", [], "sumiu"), pasta("C:\\Casa", [])], [{ chave: "c:\\casa\\a.pdf" }], [parada("D:\\Solto.pdf", "2026-12-24T09:00:00Z")]);
  expect(fica("e:\\fotos\\2025\\x.pdf")).toBe(true);
  expect(fica("e:\\fotos antigas\\x.pdf")).toBe(false);
  expect(fica("c:\\casa\\a.pdf")).toBe(true);
  expect(fica("c:\\casa\\apagado.pdf")).toBe(false);
  expect(fica("d:\\solto.pdf")).toBe(true);
});
