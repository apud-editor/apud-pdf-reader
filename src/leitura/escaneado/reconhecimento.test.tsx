import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LojaNaMemoria } from "../../anotacoes/loja-na-memoria.ts";
import type { MotorDeTela, PdfAberto, Trecho } from "../../contratos/pdf.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { abrirLeitura } from "../abrir.ts";
import { usarTemTexto } from "./usar.ts";
import { Busca } from "../procurar/busca.ts";
import { selecaoDe } from "../texto/selecao.ts";
import recado from "./escaneado.recado.ts";
import { caixaNaMemoria, TextosGuardados } from "./guardado.ts";
import { maisPerto, reconhecimentoDe, type Meios, type Reconhecimento } from "./reconhecimento.ts";
import { aoAcharImagens, textoLidoDe } from "./texto-lido.ts";

const FOLHA = { x1: 0, y1: 0, x2: 600, y2: 800 };
const NOME = "carta.pdf";

/** O que está escrito em cada página que tem texto. */
let escrito: string;
/** Cada letra do conteúdo é uma página: "t" tem texto, "c" é imagem com um carimbo, "i" é imagem, "b" está em branco. */
const motor: MotorDeTela & { abertos: number } = {
  abertos: 0,
  async abrir(dados) {
    const bytes = new Uint8Array(dados.slice(0));
    const paginas = new TextDecoder().decode(bytes);
    motor.abertos++;
    const texto = async (n: number): Promise<Trecho[]> =>
      paginas[n - 1] === "t" ? [{ texto: escrito, quadro: FOLHA, fimDaLinha: true }] : paginas[n - 1] === "c" ? [{ texto: "nº 7", quadro: { x1: 500, y1: 0, x2: 600, y2: 20 }, fimDaLinha: true }] : [];
    return {
      paginas: paginas.length,
      temSenha: false,
      pagina: async (numero: number) => ({ numero, largura: 600, altura: 800, giro: 0 }),
      desenhar: async (n: number, tela: HTMLCanvasElement) => void ((tela.width = n), (tela.height = 100)),
      fotos: (n: number) => (paginas[n - 1] === "t" ? [] : [FOLHA]),
      texto,
      informacoes: async () => ({ idioma: null }),
      bytes: async () => bytes.slice(),
      fechar: async () => void motor.abertos--,
    } as unknown as PdfAberto;
  },
};

let ordem: number[];
let idiomas: string[];
let conteudo: string;
let guardados: TextosGuardados;
let fechados: number;
let quebrado: boolean;
/** Segura cada página até o teste soltar. */
let segurar: ((numero: number) => Promise<void>) | null;

const meios = (): Meios => ({
  motor,
  guardados,
  dito: 50,
  criarLeitor: async (): Promise<LeitorDePaginas> => ({
    trabalhadores: 1,
    lerPagina: async (imagem, idioma, parar) => {
      idiomas.push(idioma);
      if (quebrado) throw new Error("faltou a peça");
      // A largura da imagem de mentira é o número da página.
      const numero = (imagem as ImageBitmap).width;
      ordem.push(numero);
      await segurar?.(numero);
      parar?.throwIfAborted();
      const palavras = ["tomate", String(numero)].map((texto, i) => ({ texto, x1: 0.1 + i * 0.5, x2: 0.4 + i * 0.5, y1: 10, y2: 20, certeza: 95 }));
      return { giro: 0, inclinacao: 0, blocos: conteudo[numero - 1] === "b" ? [] : [{ linhas: [{ palavras }] }] };
    },
    ler: async () => [],
    fechar: async () => void fechados++,
  }),
});

async function abre(paginas: string): Promise<{ leitura: Leitura; r: Reconhecimento }> {
  conteudo = paginas;
  const leitura = await abrirLeitura(motor, { caminho: NOME, nome: NOME, dados: new TextEncoder().encode(paginas).buffer, anotacoes: new LojaNaMemoria() });
  const r = reconhecimentoDe(leitura, meios())!;
  return { leitura, r };
}
const diz = (leitura: Leitura) => recado.de(leitura)?.texto ?? null;

beforeEach(() => {
  [escrito, idiomas] = ["O que já estava escrito nesta página", []];
  [ordem, fechados, quebrado, segurar, motor.abertos] = [[], 0, false, null, 0];
  guardados = new TextosGuardados(caixaNaMemoria());
  vi.stubGlobal("createImageBitmap", async (tela: HTMLCanvasElement) => ({ width: tela.width, height: tela.height, close: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

it("oferece, lê, diz que acabou e se cala; o texto das páginas passa a existir", async () => {
  const { leitura, r } = await abre("iib");
  await r.conhecido;
  expect(diz(leitura)).toBe("As páginas são imagens");
  expect(recado.de(leitura)!.acao!.nome).toBe("Reconhecer o texto");
  const lendo = r.comecar();
  expect(recado.de(leitura)).toMatchObject({ texto: "Reconhecendo o texto…", andando: true });
  await lendo;
  expect(diz(leitura)).toBe("Agora dá para selecionar e procurar");
  expect((await leitura.pdf.texto(2)).map((t) => t.texto)).toEqual(["tomate ", "2"]);
  expect(await leitura.pdf.texto(3)).toEqual([]);
  await vi.waitFor(() => expect(diz(leitura)).toBeNull());
  // Só o PDF da pessoa continua aberto.
  expect([motor.abertos, fechados]).toEqual([1, 1]);
});

it("num PDF misturado, lê as imagens no idioma das páginas que têm texto", async () => {
  escrito = "The council informs residents that the work on Mill Street will begin on Monday and last for three weeks. During this time it will not be possible to park in front of the shops, and the bus will stop at the market square.";
  const { r } = await abre("ti");
  await r.comecar();
  expect(idiomas).toEqual(["eng"]);
});

it("aberto de novo, o texto já está lá, sem perguntar nem ler", async () => {
  const um = await abre("ii");
  await um.r.comecar();
  await um.leitura.pdf.fechar();
  ordem = [];
  const { leitura, r } = await abre("ii");
  await r.conhecido;
  expect(diz(leitura)).toBeNull();
  expect((await leitura.pdf.texto(1))[0]!.texto).toBe("tomate ");
  expect(ordem).toEqual([]);
});

it("fechar no meio para tudo; ao abrir de novo, vale o que já se tinha lido, e só se lê o que falta", async () => {
  const { leitura, r } = await abre("iii");
  let soltar!: () => void;
  segurar = (n) => (n === 2 ? new Promise((s) => (soltar = s)) : Promise.resolve());
  const lendo = r.comecar();
  await vi.waitFor(() => expect(ordem).toEqual([1, 2]));
  await leitura.pdf.fechar();
  soltar();
  await lendo;
  expect([motor.abertos, fechados]).toEqual([0, 1]);

  segurar = null;
  ordem = [];
  const outra = await abre("iii");
  await outra.r.conhecido;
  expect(diz(outra.leitura)).toBe("As páginas são imagens");
  expect(await outra.leitura.pdf.texto(1)).toHaveLength(2);
  await outra.r.comecar();
  expect(ordem).toEqual([2, 3]);
});

it("as páginas perto da vista vêm primeiro, e a seguinte antes da anterior", () => {
  const faltam = new Set([1, 2, 3, 4, 5, 6, 7]);
  const ordem = [];
  while (faltam.size) {
    const n = maisPerto(faltam, 4);
    faltam.delete(n);
    ordem.push(n);
  }
  expect(ordem).toEqual([4, 5, 3, 6, 7, 2, 1]);
});

it("o PDF misturado: quase todo imagem, oferece; com uma só, a ferramenta serve, mas a leitura não oferece. As páginas com texto ficam como estão", async () => {
  vi.useFakeTimers();
  const quase = await abre("tici");
  const livro = await abre("ittt");
  const comum = await abre("ttt");
  const seRefaz = vi.fn();
  const parar = aoAcharImagens(seRefaz);
  await vi.advanceTimersByTimeAsync(5000);
  vi.useRealTimers();
  await Promise.all([quase, livro, comum].map((a) => a.r.conhecido));
  expect(diz(livro.leitura)).toBeNull();
  expect([livro, comum].map((a) => textoLidoDe(a.leitura.pdf)!.temImagens)).toEqual([true, false]);
  // O menu "Mais", já montado, passa a mostrar a ferramenta.
  expect(seRefaz).toHaveBeenCalledTimes(2);
  parar();
  expect(diz(quase.leitura)).toBe("Muitas páginas são imagens");
  expect(textoLidoDe(quase.leitura.pdf)!.temImagens).toBe(true);
  conteudo = "tici";
  await quase.r.comecar();
  expect(ordem).toEqual([2, 3, 4]);
  // O carimbo continua, com o que se leu.
  expect((await quase.leitura.pdf.texto(3)).map((t) => t.texto)).toEqual(["nº 7", "tomate ", "3"]);
});

it("nenhuma palavra: diz, e não inventa. O leitor que não abre: diz, e dá para tentar de novo", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const vazio = await abre("bb");
  await vazio.r.comecar();
  expect(diz(vazio.leitura)).toBe("Nenhuma palavra foi encontrada nas páginas");

  quebrado = true;
  const { leitura, r } = await abre("ii");
  await r.comecar();
  expect(recado.de(leitura)).toMatchObject({ texto: "Não deu para reconhecer o texto", acao: { nome: "Tentar de novo" } });
  quebrado = false;
  await r.comecar();
  expect(diz(leitura)).toBe("Agora dá para selecionar e procurar");
});

it("a busca que não achou nada acha assim que a página é lida, sem tirar a pessoa do lugar", async () => {
  const { leitura, r } = await abre("ii");
  const busca = new Busca(leitura.pdf);
  const idas: number[] = [];
  busca.aoEscolher = (a) => idas.push(a.pagina);
  await busca.procurar("tomate", 1);
  expect(busca.estado()).toMatchObject({ total: 0, semTexto: true });
  await r.comecar();
  await vi.waitFor(() => expect(busca.estado()).toMatchObject({ total: 2, atual: 1, semTexto: false }));
  expect(idas).toEqual([]);
  // O primeiro Enter vai até o primeiro.
  busca.andar(1);
  expect(idas).toEqual([1]);
  // E a busca seguinte já conta com o que se leu.
  await busca.procurar("2", 1);
  await busca.procurar("tomate 2", 1);
  expect(busca.estado().total).toBe(1);
});

it("quem já tinha pedido o texto da página recebe o novo", async () => {
  const { leitura, r } = await abre("i");
  const selecao = selecaoDe(leitura.pdf);
  expect((await selecao.texto(1)).tamanho).toBe(0);
  expect(selecao.versao(1)).toBe(0);
  await r.comecar();
  expect(selecao.versao(1)).toBe(1);
  expect((await selecao.texto(1)).linhas.map((l) => l.texto.trim())).toEqual(["tomate 1"]);
});

it("'Só o texto' passa a valer com a primeira página lida", async () => {
  const { leitura, r } = await abre("i");
  const Mostra = () => (usarTemTexto(leitura) ? "sim" : "não");
  const div = document.createElement("div");
  let raiz!: Root;
  act(() => (raiz = createRoot(div)).render(<Mostra />));
  expect(div.textContent).toBe("não");
  await act(() => r.comecar());
  expect(div.textContent).toBe("sim");
  act(() => raiz.unmount());
});
