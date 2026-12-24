// A página de prova, que o teste abre num Chrome de verdade: não entra no programa.
import * as pdfjs from "pdfjs-dist";
import doPdfjs from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { criarLeitor } from "../index.ts";
import { lerImagens, linhasDaPagina } from "../ler-imagens.ts";
import type { Bloco, Idioma, LeitorDePaginas, LinhaLida, PaginaLida } from "../../contratos/reconhecer.ts";
import { motorDeTela } from "../../leitura/motor/index.ts";

pdfjs.GlobalWorkerOptions.workerSrc = doPdfjs;

export interface Estrago {
  /** Endereço da imagem, ou do PDF com `pagina`, ou "tabela". */
  de: string;
  pagina?: number;
  escala?: number;
  /** Graus a mais de torção, no sentido do relógio. */
  torcer?: number;
  /** Meias voltas e quartos de volta. */
  girar?: 0 | 90 | 180 | 270;
  sujar?: boolean;
}

/** Uma folha quase só de tabela riscada, que é o que mais engana a procura do lado de cima. */
function tabelaRiscada(): OffscreenCanvas {
  const tela = new OffscreenCanvas(2480, 3508);
  const ctx = tela.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.fillStyle = "#111";
  ctx.font = "44px serif";
  for (let c = 0; c <= 8; c++) ctx.fillRect(160 + c * 270, 200, 6, 3000);
  for (let l = 0; l <= 30; l += 30) ctx.fillRect(160, 200 + l * 100, 2166, 6);
  const nomes = ["Alface", "Rúcula", "Hortelã", "Pimenta", "Salsa", "Couve"];
  for (let l = 0; l < 30; l++) for (let c = 0; c < 8; c++) ctx.fillText(nomes[(l + c) % nomes.length]!, 190 + c * 270, 265 + l * 100);
  return tela;
}

async function origem({ de, pagina }: Estrago): Promise<CanvasImageSource & { width: number; height: number }> {
  if (de === "tabela") return tabelaRiscada();
  const dados = await (await fetch(de)).arrayBuffer();
  if (!pagina) return createImageBitmap(new Blob([dados]));
  const pdf = await pdfjs.getDocument({ data: dados }).promise;
  const p = await pdf.getPage(pagina);
  const viewport = p.getViewport({ scale: 300 / 72 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await p.render({ canvas, viewport }).promise;
  await pdf.loadingTask.destroy();
  return canvas;
}

/** Sombra, amarelado, manchas e pontinhos, sempre os mesmos. */
function sujarTela(ctx: OffscreenCanvasRenderingContext2D, largura: number, altura: number) {
  let semente = 7;
  const acaso = () => (semente = (semente * 48271) % 2147483647) / 2147483647;
  ctx.globalCompositeOperation = "multiply";
  const sombra = ctx.createLinearGradient(0, 0, largura, altura);
  sombra.addColorStop(0, "rgb(235,228,205)");
  sombra.addColorStop(0.5, "rgb(200,196,185)");
  sombra.addColorStop(1, "rgb(140,136,128)");
  ctx.fillStyle = sombra;
  ctx.fillRect(0, 0, largura, altura);
  for (let i = 0; i < 25; i++) {
    const x = acaso() * largura;
    const y = acaso() * altura;
    const r = 30 + acaso() * 200;
    const mancha = ctx.createRadialGradient(x, y, 0, x, y, r);
    mancha.addColorStop(0, "rgb(190,170,130)");
    mancha.addColorStop(1, "rgb(255,255,255)");
    ctx.fillStyle = mancha;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  ctx.globalCompositeOperation = "source-over";
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = `rgba(40,35,30,${0.3 + acaso() * 0.6})`;
    const t = 1 + Math.floor(acaso() * 3);
    ctx.fillRect(acaso() * largura, acaso() * altura, t, t);
  }
}

async function preparar(e: Estrago): Promise<ImageBitmap> {
  const img = await origem(e);
  const escala = e.escala ?? 1;
  const w = Math.round(img.width * escala);
  const h = Math.round(img.height * escala);
  const deLado = e.girar === 90 || e.girar === 270;
  const tela = new OffscreenCanvas(deLado ? h : w, deLado ? w : h);
  const ctx = tela.getContext("2d")!;
  ctx.fillStyle = "#eee";
  ctx.fillRect(0, 0, tela.width, tela.height);
  ctx.translate(tela.width / 2, tela.height / 2);
  ctx.rotate((((e.girar ?? 0) + (e.torcer ?? 0)) * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (e.sujar) sujarTela(ctx, tela.width, tela.height);
  return tela.transferToImageBitmap();
}

let leitor: LeitorDePaginas | null = null;

export interface Lido extends PaginaLida {
  largura: number;
  altura: number;
  ms: number;
}

const prova = {
  async ler(estragos: Estrago[], idioma: Idioma = "por", maximo?: number): Promise<{ paginas: Lido[]; ms: number; trabalhadores: number }> {
    const imagens = await Promise.all(estragos.map(preparar));
    await leitor?.fechar();
    // Desenhar as imagens da prova pesa na tela. Só depois de ela sossegar começa o trecho que o teste mede.
    await new Promise((r) => setTimeout(r, 200));
    performance.mark("leitura-comeca");
    leitor = criarLeitor(maximo ? { maximo } : {});
    const comeco = performance.now();
    const paginas = await Promise.all(
      imagens.map(async (imagem) => {
        const inicio = performance.now();
        const lida = await leitor!.lerPagina(imagem, idioma);
        return { ...lida, largura: imagem.width, altura: imagem.height, ms: performance.now() - inicio };
      }),
    );
    const ms = performance.now() - comeco;
    performance.mark("leitura-acaba");
    return { paginas, ms, trabalhadores: leitor.trabalhadores };
  },
  /** O caminho inteiro, do PDF escaneado às linhas no lugar delas na página: o que a ferramenta e a leitura usam. */
  async linhasDoPdf(de: string, maximo?: number): Promise<{ pagina: number; linhas: LinhaLida[]; lidas: Bloco[] }[]> {
    await leitor?.fechar();
    const l = (leitor = criarLeitor(maximo ? { maximo } : {}));
    const pdf = await motorDeTela.abrir(await (await fetch(de)).arrayBuffer());
    const paginas = Array.from({ length: pdf.paginas }, (_, i) => i + 1);
    const imagens = lerImagens({ abrir: async () => pdf, leitor: async () => l, idioma: "por", imagens: () => paginas, parar: new AbortController().signal });
    const saida = [];
    for (const pagina of paginas) {
      const lida = (await imagens.ler(pagina))!;
      saida.push({ pagina, linhas: linhasDaPagina(lida), lidas: lida.blocos });
    }
    await imagens.fechar();
    return saida;
  },
  /** Pede a mesma página muitas vezes de uma vez e larga logo: só interessa o que a entrega pesa na tela. */
  async muitasDeUmaVez(estrago: Estrago, quantas: number): Promise<void> {
    await leitor?.fechar();
    const imagem = await preparar(estrago);
    await new Promise((r) => setTimeout(r, 200));
    performance.mark("leitura-comeca");
    leitor = criarLeitor({ maximo: quantas });
    const controle = new AbortController();
    const pedidos = Array.from({ length: quantas }, () => leitor!.ler(imagem, "por", controle.signal).catch(() => {}));
    await new Promise((r) => setTimeout(r, 1500));
    performance.mark("leitura-acaba");
    controle.abort();
    await Promise.all(pedidos);
  },
  /** O mesmo trabalhador trocando de idioma e voltando. */
  async trocarIdioma(estrago: Estrago, idiomas: Idioma[]): Promise<number[]> {
    await leitor?.fechar();
    leitor = criarLeitor({ maximo: 1 });
    const imagem = await preparar(estrago);
    const palavras: number[] = [];
    for (const idioma of idiomas) {
      const blocos = await leitor.ler(imagem, idioma);
      palavras.push(blocos.flatMap((b) => b.linhas.flatMap((l) => l.palavras)).length);
    }
    return palavras;
  },
  /** Manda parar no meio e conta quanto demorou para largar. Depois lê de novo, para ver que o leitor continua bom. */
  async parar(estrago: Estrago): Promise<{ nome: string; ms: number; depois: number }> {
    await leitor?.fechar();
    leitor = criarLeitor({ maximo: 1 });
    const imagem = await preparar(estrago);
    await leitor.ler(imagem, "por");
    const controle = new AbortController();
    const pedido = leitor.ler(imagem, "por", controle.signal);
    await new Promise((r) => setTimeout(r, 500));
    const comeco = performance.now();
    controle.abort();
    const nome = await pedido.then(
      () => "terminou",
      (erro: Error) => erro.name,
    );
    const ms = performance.now() - comeco;
    const depois = await leitor.ler(imagem, "eng");
    return { nome, ms, depois: depois.length };
  },
  /** O tesseract.js sem os caminhos: o que ele faria se esquecêssemos de dá-los. */
  async semCaminhos(): Promise<void> {
    const { createWorker } = await import("tesseract.js");
    await Promise.race([createWorker("por").catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  },
  async fechar() {
    await leitor?.fechar();
  },
};

export type Prova = typeof prova;
Object.assign(window, { prova });
