// @vitest-environment node
// A conta das folhas e o que a ferramenta pede ao programa. O PDF em si é testado na oficina (Rust).
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { motorDosTestes } from "../../leitura/motor/para-testes.ts";
import { pdfDeFolhas } from "../../ponte/imagens-em-pdf-de-mentira.ts";
import type { FolhaDeImagem, Montador } from "../../ponte/imagens-em-pdf.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import type { ArquivoDaLista, Trabalho } from "../molde/tipos.ts";
import { A4, folhaDaFoto, MARGENS, tamanhoDaFoto } from "./conta.ts";
import { molde, type Opcoes } from "./molde.tsx";

const PADRAO: Opcoes = { folha: "a4", posicao: "pe", margem: "pequena", juntar: true };
const foto = (largura: number, altura: number, dpi: number | null = null) => ({ largura, altura, dpi });

describe("a conta das folhas", () => {
  it("A4 em pé: a foto cabe dentro da margem, inteira e no meio", () => {
    const f = folhaDaFoto(foto(3000, 4000), PADRAO);
    expect([f.largura, f.altura]).toEqual([A4.largura, A4.altura]);
    expect(f.imagem.largura).toBeCloseTo(A4.largura - 2 * MARGENS.pequena, 2);
    expect(f.imagem.altura / f.imagem.largura).toBeCloseTo(4 / 3, 4);
    expect(f.imagem.x).toBeCloseTo(MARGENS.pequena, 2);
    expect(f.imagem.y * 2 + f.imagem.altura).toBeCloseTo(A4.altura, 2);
  });

  it("deitada e sem margem, a foto deitada enche o que der", () => {
    const f = folhaDaFoto(foto(4000, 2000), { ...PADRAO, posicao: "deitada", margem: "sem" });
    expect([f.largura, f.altura]).toEqual([A4.altura, A4.largura]);
    expect([f.imagem.x, f.imagem.largura]).toEqual([0, A4.altura]);
  });

  it("do tamanho da foto: pelos pontos por polegada dela, quando fazem sentido", () => {
    // Uma folha A4 digitalizada a 300.
    expect(tamanhoDaFoto(foto(2480, 3508, 300))).toEqual({ largura: 595.2, altura: 841.92 });
    // 72 é o que a câmera escreve sem saber: a foto do celular fica do comprimento de uma A4.
    expect(tamanhoDaFoto(foto(4032, 3024, 72))).toEqual({ largura: 841.89, altura: 631.418 });
    // Sem resolução, uma captura de tela fica como na tela (96 pontos por polegada).
    expect(tamanhoDaFoto(foto(800, 600))).toEqual({ largura: 600, altura: 450 });
    // Uma resolução que daria uma folha maior que a A0, ou menor que um dedo, está errada.
    expect(tamanhoDaFoto(foto(20_000, 100, 100)).largura).toBeCloseTo(841.89, 2);
    expect(tamanhoDaFoto(foto(100, 100, 2400))).toEqual({ largura: 75, altura: 75 });
    const f = folhaDaFoto(foto(800, 600), { ...PADRAO, folha: "foto" });
    expect(f.imagem).toEqual({ x: 0, y: 0, largura: 600, altura: 450 });
  });
});

let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));

/** Um montador que faz um PDF vazio de verdade, para o motor conferir. */
const deMentira = (pedidos: (readonly FolhaDeImagem[])[] = []): Montador => ({
  async montar(folhas, aoAndar) {
    pedidos.push(folhas);
    folhas.forEach((_, i) => aoAndar(i + 1));
    return pdfDeFolhas(folhas.map((f) => ({ ...f, jpg: { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), largura: 1, altura: 1 } })));
  },
});

const arquivos = ["Foto 1.jpg", "Foto 2.png", "Foto 3.jpg"].map((nome, i) => ({ id: `${i}`, caminho: `C:\\Fotos\\${nome}`, nome, estado: "pronto", paginas: 1, escaneado: false, foto: foto(300, 400) }) satisfies ArquivoDaLista);

function trabalhar(opcoes: Partial<Opcoes>, montador: Montador) {
  const m = molde(motor, montador);
  const o = { ...PADRAO, ...opcoes };
  const entregues: Uint8Array[] = [];
  const andou: number[] = [];
  const preparo = { arquivos, opcoes: o, paginas: null };
  const trabalho: Trabalho<Opcoes> = {
    arquivos: arquivos.map((a) => ({ nome: a.nome, caminho: a.caminho, total: 1, paginas: [1], perdidas: [], medidas: vi.fn(), foto: a.foto, ler: async () => new ArrayBuffer(0) })),
    opcoes: o,
    andar: (n) => andou.push(n),
    parar: new AbortController().signal,
    entregar: async (b) => void entregues.push(b as Uint8Array),
  };
  return { m, preparo, entregues, andou, feito: m.trabalho(trabalho) };
}

describe("o que a ferramenta faz", () => {
  it("juntas: um PDF, Fotos.pdf, com uma folha por foto, na ordem da tela", async () => {
    const pedidos: (readonly FolhaDeImagem[])[] = [];
    const { m, preparo, andou, feito } = trabalhar({}, deMentira(pedidos));
    const pronto = await feito;
    expect(m.saida(preparo).nomes).toEqual(["Fotos.pdf"]);
    expect(pronto.arquivos).toHaveLength(1);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]!.map((f) => f.caminho)).toEqual(arquivos.map((a) => a.caminho));
    // A mesma conta da prévia.
    expect(pedidos[0]![0]).toEqual({ caminho: arquivos[0]!.caminho, ...folhaDaFoto(foto(300, 400), PADRAO) });
    expect(andou.at(-1)).toBe(3);
    expect(pronto.legenda!("Imagens › Recibos")).toBe("3 páginas, em Imagens › Recibos");
  });

  it("separadas: um PDF por foto, entregue um de cada vez, com o nome dela", async () => {
    const { m, preparo, entregues, feito } = trabalhar({ juntar: false }, deMentira());
    const pronto = await feito;
    expect(m.saida(preparo)).toEqual({ nomes: ["Foto 1.pdf", "Foto 2.pdf", "Foto 3.pdf"], resumo: "3 PDFs" });
    expect(entregues).toHaveLength(3);
    expect(pronto.legenda!("Imagens")).toBe("Um por foto, em Imagens");
  });

  it("a frase diz qual imagem não serviu: a seguinte à última que entrou", async () => {
    const montar = vi.fn<Montador["montar"]>(async (_f, aoAndar) => {
      aoAndar(1);
      throw new ErroDaOficina("estragado");
    });
    await expect(trabalhar({}, { montar }).feito).rejects.toMatchObject({ frase: "A imagem “Foto 2” está estragada." });
  });

  it("um PDF com páginas a menos não sai", async () => {
    const montador: Montador = { montar: async (folhas) => pdfDeFolhas(folhas.slice(1).map((f) => ({ ...f, jpg: { bytes: new Uint8Array([0xff]), largura: 1, altura: 1 } }))) };
    await expect(trabalhar({}, montador).feito).rejects.toThrow("O PDF novo saiu com defeito");
  });
});
