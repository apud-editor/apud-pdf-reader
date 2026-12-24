// @vitest-environment node
// PDF em imagens com o motor de verdade: as medidas, as cores, os nomes, os grifos, os campos e a página enorme.
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { pdfGrande } from "../../leitura/pdf-grande.ts";
import { motorDosTestes, pdfDeProva } from "../../leitura/motor/para-testes.ts";
import { lerCabecalho } from "../molde/foto.ts";
import type { ArquivoDaLista, Trabalho } from "../molde/tipos.ts";
import { dpiDaPagina, MAIOR_AREA, nomeDaImagem } from "./conta.ts";
import { molde, type Codificar, type Opcoes } from "./molde.tsx";
import { comResolucao, crc32 } from "./resolucao.ts";

const codificar: Codificar = async (tela, formato, qualidade) => {
  const t = tela as unknown as Canvas;
  return new Blob([new Uint8Array(formato === "jpg" ? t.toBuffer("image/jpeg", Math.round(qualidade * 100)) : t.toBuffer("image/png"))]);
};

let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));

interface Arquivo {
  nome: string;
  dados: ArrayBuffer;
  paginas: number;
  escolhidas?: number[];
}

async function converter(arquivos: Arquivo[], opcoes: Partial<Opcoes> = {}, telas: unknown[] = []) {
  const m = molde(motor, codificar, () => {
    const tela = createCanvas(1, 1) as unknown as HTMLCanvasElement;
    telas.push(tela);
    return tela;
  });
  const saiu: Blob[] = [];
  const andou: number[] = [];
  const trabalho: Trabalho<Opcoes> = {
    arquivos: arquivos.map((a) => ({ nome: a.nome, caminho: a.nome, total: a.paginas, paginas: a.escolhidas ?? Array.from({ length: a.paginas }, (_, i) => i + 1), perdidas: [], medidas: vi.fn(), ler: async () => a.dados })),
    opcoes: { formato: "jpg", qualidade: "boa", ...opcoes },
    andar: (n) => andou.push(n),
    parar: new AbortController().signal,
    entregar: async (b) => void saiu.push(b as Blob),
  };
  const feito = await m.trabalho(trabalho);
  const lista = arquivos.map((a, i) => ({ id: `${i}`, caminho: a.nome, nome: a.nome, estado: "pronto", paginas: a.paginas, escaneado: false }) satisfies ArquivoDaLista);
  const nomes = m.saida({ arquivos: lista, opcoes: trabalho.opcoes, paginas: arquivos[0]!.escolhidas ?? null }).nomes;
  return { saiu, andou, nomes, conferir: feito.conferir ?? [] };
}

async function abrir(imagem: Blob) {
  const bytes = Buffer.from(await imagem.arrayBuffer());
  const foto = await loadImage(bytes);
  const tela = createCanvas(foto.width, foto.height);
  const pincel = tela.getContext("2d");
  pincel.drawImage(foto, 0, 0);
  const pontos = pincel.getImageData(0, 0, foto.width, foto.height).data;
  return { ...lerCabecalho(new Uint8Array(bytes)), largura: foto.width, altura: foto.height, pontos, ponto: (x: number, y: number) => [...pontos.subarray((y * foto.width + x) * 4, (y * foto.width + x) * 4 + 3)] };
}

const horta = () => ({ nome: "Horta em vasos.pdf", dados: pdfDeProva("horta.pdf"), paginas: 6 });

describe("PDF em imagens", () => {
  it("Boa: 150 pontos por polegada, escritos na imagem, sobre branco, com nomes em ordem", async () => {
    const { saiu, nomes, andou } = await converter([horta()]);
    expect(nomes).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Horta em vasos 0${n}.jpg`));
    expect(saiu).toHaveLength(6);
    expect(andou).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // A folha tem 594,96 × 841,92 pontos: um fio menos que uma A4 redonda.
    const segunda = await abrir(saiu[1]!);
    expect([segunda.tipo, segunda.dpi, segunda.largura, segunda.altura]).toEqual(["jpg", 150, 1239, 1754]);
    expect(segunda.ponto(3, 3)).toEqual([255, 255, 255]);
    // A capa é verde-clara.
    const [r, g, b] = (await abrir(saiu[0]!)).ponto(20, 20);
    expect(g! > r! && g! > b!).toBe(true);
  });

  it("Alta e PNG: 300 pontos por polegada, e só as páginas escolhidas", async () => {
    const { saiu, nomes } = await converter([{ ...horta(), escolhidas: [2, 5] }], { formato: "png", qualidade: "alta" });
    expect(nomes).toEqual(["Horta em vasos 02.png", "Horta em vasos 05.png"]);
    const uma = await abrir(saiu[0]!);
    expect([uma.tipo, uma.largura, uma.altura]).toEqual(["png", 2479, 3508]);
    expect(uma.dpi).toBeCloseTo(300, 0);
  });

  it("os grifos saem na imagem", async () => {
    const amarelos = async (nome: string) => {
      const { saiu } = await converter([{ nome, dados: pdfDeProva(nome), paginas: 6, escolhidas: [2] }], { formato: "png" });
      const { pontos } = await abrir(saiu[0]!);
      let quantos = 0;
      for (let i = 0; i < pontos.length; i += 4) if (pontos[i]! > 230 && pontos[i + 1]! > 190 && pontos[i + 2]! < 140) quantos++;
      return quantos;
    };
    expect(await amarelos("horta.pdf")).toBeLessThan(200);
    expect(await amarelos("anotado-em-outro.pdf")).toBeGreaterThan(2000);
  });

  it("o campo preenchido sai preenchido, também o que veio sem o desenho", async () => {
    const { readFileSync } = await import("node:fs");
    const dados = new Uint8Array(readFileSync(new URL("../../../src-tauri/caixas/oficina/tests/pdfs/ficha-preenchida.pdf", import.meta.url))).buffer;
    const { saiu } = await converter([{ nome: "ficha.pdf", dados, paginas: 1 }], { formato: "png" });
    const imagem = await abrir(saiu[0]!);
    // Os dois campos de texto, a 150 pontos por polegada: há letra escura dentro de cada um.
    const temLetra = (x1: number, y1: number, x2: number, y2: number) => {
      for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) if (imagem.ponto(x, y).every((c) => c < 100)) return true;
      return false;
    };
    expect(temLetra(86, 165, 250, 205)).toBe(true);
    expect(temLetra(86, 270, 250, 310)).toBe(true);
  });

  it("um PDF de uma página não leva número; vários PDFs, cada um com os seus", () => {
    expect(nomeDaImagem("Recibo", 1, 1, "jpg")).toBe("Recibo.jpg");
    expect(nomeDaImagem("Livro", 7, 700, "png")).toBe("Livro 007.png");
  });

  it("a página enorme sai menor, não estoura, e isso é dito", async () => {
    // 100 × 100 polegadas: a 150 pontos por polegada seriam 225 milhões de pontos.
    const enorme = new TextDecoder("latin1").decode(pdfGrande({ paginas: 1 })).replace(/MediaBox *\[[^\]]*\]/g, "MediaBox[0 0 7200 7200]");
    const dados = Uint8Array.from(enorme, (c) => c.charCodeAt(0)).buffer;
    const { saiu, conferir } = await converter([{ nome: "planta.pdf", dados, paginas: 1 }]);
    const imagem = await abrir(saiu[0]!);
    expect(imagem.largura * imagem.altura).toBeLessThanOrEqual(MAIOR_AREA * 1.001);
    expect(imagem.largura).toBeGreaterThan(6000);
    expect(imagem.dpi).toBeCloseTo(imagem.largura / 100, 0);
    expect(conferir).toEqual([{ texto: "Página enorme: a imagem saiu menor", pagina: 1 }]);
    expect(dpiDaPagina({ largura: 1191, altura: 1684 }, 300)).toBe(300); // uma A2 cabe
  });

  it("a página que não abre sai em branco, e as outras saem", async () => {
    const { saiu, conferir } = await converter([{ nome: "ruim.pdf", dados: pdfDeProva("conteudo-estragado.pdf"), paginas: 6 }]);
    expect(saiu).toHaveLength(6);
    expect(conferir).toEqual([{ texto: "A página não abre: saiu em branco", pagina: 4 }]);
    const quarta = await abrir(saiu[3]!);
    expect(quarta.pontos.every((c) => c === 255)).toBe(true);
  });

  it("a página que a oficina não salvou, no PDF remontado, também é dita", async () => {
    const m = molde(motor, codificar, () => createCanvas(1, 1) as unknown as HTMLCanvasElement);
    expect(m.inteiro).toBe(true);
    const { conferir } = await m.trabalho({ arquivos: [{ nome: "h.pdf", caminho: "h", total: 6, paginas: [1, 2], perdidas: [2, 5], medidas: vi.fn(), ler: async () => pdfDeProva("horta.pdf") }], opcoes: { formato: "jpg", qualidade: "boa" }, andar: () => {}, parar: new AbortController().signal, entregar: async () => {} });
    expect(conferir).toEqual([{ texto: "A página não abre: saiu em branco", pagina: 2 }]);
  });

  it("solta o desenho de cada página antes de fazer o seguinte", async () => {
    const telas: { width: number }[] = [];
    await converter([horta()], {}, telas);
    expect(telas.map((t) => t.width)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("cancelar no meio para antes da página seguinte", async () => {
    const parar = new AbortController();
    const entregar = vi.fn(async () => parar.abort());
    const m = molde(motor, codificar, () => createCanvas(1, 1) as unknown as HTMLCanvasElement);
    const trabalho = m.trabalho({ arquivos: [{ nome: "h.pdf", caminho: "h", total: 6, paginas: [1, 2, 3], perdidas: [], medidas: vi.fn(), ler: async () => pdfDeProva("horta.pdf") }], opcoes: { formato: "jpg", qualidade: "boa" }, andar: () => {}, parar: parar.signal, entregar });
    await expect(trabalho).rejects.toMatchObject({ name: "AbortError" });
    expect(entregar).toHaveBeenCalledOnce();
  });
});

describe("a resolução escrita na imagem", () => {
  it("entra num JPG sem o bloco JFIF e num PNG, com a soma certa, sem mudar os pontos", async () => {
    const tela = createCanvas(4, 4);
    for (const [tipo, formato] of [["image/jpeg", "jpg"], ["image/png", "png"]] as const) {
      const original = new Blob([new Uint8Array(tela.toBuffer(tipo as "image/png"))]);
      const semJfif = formato === "jpg" ? new Blob([new Uint8Array([0xff, 0xd8]), original.slice(20)]) : original;
      const com = await comResolucao(semJfif, 150);
      const saiu = await abrir(com);
      expect([saiu.tipo, Math.round(saiu.dpi!), saiu.largura]).toEqual([formato, 150, 4]);
    }
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});
