// O cabeçalho das imagens: o que ela é pelo conteúdo, e a resolução que ela diz.
import { expect, it, vi } from "vitest";
import { apoioDeMentira, escolhido } from "../para-testes.ts";
import { lerCabecalho } from "./foto.ts";
import { noCartao } from "./motivos.ts";
import { Sessao } from "./sessao.ts";

const letras = (t: string) => [...new TextEncoder().encode(t)];
const u16 = (n: number) => [n >> 8, n & 255];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
const jfif = (unidade: number, x: number, y = x) => [0xff, 0xe0, 0, 16, ...letras("JFIF\0"), 1, 1, unidade, ...u16(x), ...u16(y), 0, 0];
/** Um EXIF com XResolution, YResolution e a unidade, com os bytes na ordem "grande primeiro". */
function exif(x: number, unidade: number) {
  const fim = 8 + 2 + 3 * 12 + 4;
  const tiff = [...letras("MM"), 0, 42, ...u32(8), 0, 3];
  const campo = (nome: number, tipo: number, valor: number[]) => [...u16(nome), ...u16(tipo), ...u32(1), ...valor];
  tiff.push(...campo(0x11a, 5, u32(fim)), ...campo(0x11b, 5, u32(fim)), ...campo(0x128, 3, [...u16(unidade), 0, 0]), ...u32(0), ...u32(x), ...u32(1));
  return [0xff, 0xe1, ...u16(tiff.length + 8), ...letras("Exif\0\0"), ...tiff];
}
const jpg = (...blocos: number[][]) => new Uint8Array([0xff, 0xd8, ...blocos.flat(), 0xff, 0xda, 0, 2]);

it("o JPG: a resolução do JFIF, em polegadas ou centímetros, e a do EXIF na frente dela", () => {
  expect(lerCabecalho(jpg(jfif(1, 300)))).toEqual({ tipo: "jpg", dpi: 300 });
  expect(lerCabecalho(jpg(jfif(2, 100))).dpi).toBeCloseTo(254);
  expect(lerCabecalho(jpg(jfif(1, 72), exif(200, 2))).dpi).toBe(200);
  // Sem unidade, ou diferente nos dois sentidos, não vale.
  expect(lerCabecalho(jpg(jfif(0, 1))).dpi).toBeNull();
  expect(lerCabecalho(jpg(jfif(1, 204, 98))).dpi).toBeNull();
});

it("PNG, BMP, WEBP e HEIC, pelo começo do conteúdo", () => {
  const png = new Uint8Array([0x89, ...letras("PNG\r\n\x1a\n"), ...u32(13), ...letras("IHDR"), ...u32(1), ...u32(1), 8, 2, 0, 0, 0, ...u32(0), ...u32(9), ...letras("pHYs"), ...u32(11811), ...u32(11811), 1, ...u32(0)]);
  expect(lerCabecalho(png)).toEqual({ tipo: "png", dpi: expect.closeTo(300, 1) });
  const bmp = new Uint8Array(54);
  bmp.set(letras("BM"));
  new DataView(bmp.buffer).setInt32(38, 3780, true);
  new DataView(bmp.buffer).setInt32(42, 3780, true);
  expect(lerCabecalho(bmp)).toEqual({ tipo: "bmp", dpi: expect.closeTo(96, 1) });
  expect(lerCabecalho(new Uint8Array([...letras("RIFF"), 0, 0, 0, 0, ...letras("WEBP")]))).toEqual({ tipo: "webp", dpi: null });
  expect(lerCabecalho(new Uint8Array([...u32(24), ...letras("ftypheic"), ...u32(0), ...letras("mif1heic")])).tipo).toBe("heic");
  expect(lerCabecalho(new Uint8Array([...u32(24), ...letras("ftypisom"), ...u32(0), ...letras("isomavc1")])).tipo).toBeNull();
});

it("o que está cortado ou é outra coisa não quebra nada", () => {
  for (const ruim of [[], [0xff, 0xd8, 0xff], [0xff, 0xd8, 0xff, 0xe1, 0xff], letras("BM"), letras("%PDF-1.7")]) expect(lerCabecalho(new Uint8Array(ruim)).dpi).toBeNull();
});

it("o HEIC não entra, e o cartão diz: pelo nome, e pelo conteúdo quando o nome mente", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const apoio = apoioDeMentira({});
  const lidos: string[] = [];
  const heic = new Uint8Array([...u32(24), ...letras("ftypheic"), ...u32(0), ...letras("mif1heic")]);
  apoio.ler = async (_tipo, caminho) => (lidos.push(caminho), heic.buffer);
  const molde = { aceita: { tipo: "imagem" as const, varios: true }, opcoes: {}, frases: { botao: "", espera: "", falha: "", abrir: "" }, selo: "certo" as const, saida: () => ({ nomes: ["x.pdf"] }), trabalho: async () => ({ arquivos: [] }) };
  const s = new Sessao(molde, apoio);
  s.receber([escolhido("C:\\Fotos\\IMG_1.HEIC"), escolhido("C:\\Fotos\\mentirosa.jpg")]);
  await vi.waitFor(() => expect(s.estado.arquivos.map((a) => a.estado)).toEqual(["heic", "heic"]));
  expect(lidos).toEqual(["C:\\Fotos\\mentirosa.jpg"]);
  expect(noCartao("heic", "imagem")).toBe("HEIC, do iPhone: não entra");
  expect(s.podeIr()).toBe(false);
});
