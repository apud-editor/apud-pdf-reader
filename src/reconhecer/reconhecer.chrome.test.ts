// @vitest-environment node
// O reconhecimento inteiro num Chrome de verdade, montado como no programa e com a regra de segurança dele.
import { readFileSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirChrome, servirProva, type Servidor } from "./prova/servir.ts";
import type { LinhaLida } from "../contratos/reconhecer.ts";
import type { Estrago, Lido, Prova } from "./prova/prova.ts";

declare const window: { prova: Prova };

const ler = (caminho: string) => readFileSync(new URL(`../../${caminho}`, import.meta.url));

/** As imagens de dentro de escaneado.pdf, byte por byte. */
function jpegs(pdf: Buffer): Buffer[] {
  const achadas: Buffer[] = [];
  for (let i = pdf.indexOf("DCTDecode"); i >= 0; i = pdf.indexOf("DCTDecode", i + 1)) {
    const comeco = pdf.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i);
    achadas.push(pdf.subarray(comeco, pdf.indexOf(Buffer.from([0xff, 0xd9]), comeco) + 2));
  }
  return achadas;
}

/** O texto certo das páginas que viraram imagem, tirado de onde elas são feitas. */
function textoCerto(secao: number): string[] {
  const script = ler("scripts/pdfs-de-prova.py").toString();
  const horta = script.slice(script.indexOf('HORTA = f"""'), script.indexOf("COLUNAS = "));
  const miolo = horta.split("<section")[secao + 1]!.split("</section>")[0]!;
  return `<section${miolo}`
    .replace(/<\/(h1|h2|p|li)>/g, " ")
    .replace(/<[^>]*>/g, "")
    .trim()
    .split(/\s+/);
}

const palavrasDe = (p: Lido) => p.blocos.flatMap((b) => b.linhas.flatMap((l) => l.palavras));

/** A parte das palavras certas que saiu, na ordem certa (a maior sequência em comum). */
function acerto(certo: string[], lido: string[]): number {
  let antes = new Array<number>(lido.length + 1).fill(0);
  for (const palavra of certo) {
    const agora = [0];
    for (let j = 1; j <= lido.length; j++) {
      agora[j] = palavra === lido[j - 1] ? antes[j - 1]! + 1 : Math.max(antes[j]!, agora[j - 1]!);
    }
    antes = agora;
  }
  return antes[lido.length]! / certo.length;
}

/**
 * As palavras certas que não têm nada no lugar delas no que saiu: letra por letra, mais da metade ficou sem par. A palavra
 * lida com letras erradas, ou grudada na vizinha, não sumiu.
 */
function sumidas(certo: string[], lido: string[]): string[] {
  const [a, b] = [certo.join(""), lido.join("")];
  const conta = Array.from({ length: a.length + 1 }, (_, i) => new Uint16Array(b.length + 1).fill(i));
  for (let j = 0; j <= b.length; j++) conta[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) conta[i]![j] = Math.min(conta[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), conta[i - 1]![j]! + 1, conta[i]![j - 1]! + 1);
  }
  const semPar = new Set<number>();
  for (let i = a.length, j = b.length; i > 0; ) {
    if (j > 0 && conta[i]![j] === conta[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)) (i--, j--);
    else if (conta[i]![j] === conta[i - 1]![j]! + 1) semPar.add(--i);
    else j--;
  }
  let comeco = 0;
  return certo.filter((palavra) => {
    const letras = Array.from(palavra, (_, k) => comeco + k);
    comeco += palavra.length;
    return letras.filter((k) => semPar.has(k)).length > palavra.length / 2;
  });
}

// Onde a palavra "tomate" está na página 2 de horta.pdf, em pontos (medido com o PDFium).
const TOMATE = { x1: 268.16, y1: 602.55, x2: 304.24, y2: 610.38 };
const ALTURA_DA_FOLHA = 841.92;

/**
 * Onde "tomate" tem de cair na imagem, em pontos da imagem (300 pontos por polegada: 72/300). A página foi
 * desenhada a 200, torta 0,7° para a esquerda (scripts/pdfs-de-prova.py), ampliada aqui para 300 e então girada.
 */
function ondeEstaTomate(folha: { largura: number; altura: number }, graus: number, original = { largura: 2480, altura: 3509 }) {
  const girarEm = (x: number, y: number, g: number) => {
    const r = (g * Math.PI) / 180;
    return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)] as const;
  };
  const cx = (((TOMATE.x1 + TOMATE.x2) / 2) * 300) / 72 - original.largura / 2;
  const cy = ((ALTURA_DA_FOLHA - (TOMATE.y1 + TOMATE.y2) / 2) * 300) / 72 - original.altura / 2;
  const [x, y] = girarEm(cx, cy, graus - 0.7);
  return { x: x + folha.largura / 2, y: y + folha.altura / 2 };
}

/** A distância, em pontos do PDF, entre o meio da palavra lida e o meio certo. */
function distancia(pagina: Lido, graus: number): number {
  const p = palavrasDe(pagina).find((q) => q.texto.startsWith("tomate"))!;
  const certo = ondeEstaTomate(pagina, graus);
  return (Math.hypot((p.x1 + p.x2) / 2 - certo.x, (p.y1 + p.y2) / 2 - certo.y) * 72) / 300;
}

let servidor: Servidor;
let chrome: Browser;
let contexto: BrowserContext;
let pagina: Page;
const pedidos: string[] = [];
const erros: string[] = [];

async function abrir(semRegra = false) {
  contexto = await chrome.newContext();
  // Vale para a página e para os trabalhadores dela: anota tudo o que é pedido e não deixa nada sair.
  contexto.on("request", (r) => pedidos.push(r.url()));
  await contexto.route(
    (url) => url.hostname !== "127.0.0.1",
    (rota) => rota.abort(),
  );
  if (semRegra) await contexto.addCookies([{ name: "sem-regra", value: "1", url: servidor.endereco }]);
  pagina = await contexto.newPage();
  pagina.on("pageerror", (e) => erros.push(e.message));
  pagina.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  await pagina.goto(servidor.endereco);
  await pagina.waitForFunction(() => "prova" in window);
}

const lerPaginas = (estragos: Estrago[]) => pagina.evaluate((e) => window.prova.ler(e), estragos);

interface EventoDoRastro {
  name: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  tdur?: number;
}

/**
 * Grava o rastro do Chrome enquanto `agir` roda, e diz quanto processador gastou a tarefa mais pesada da linha da
 * tela entre as marcas "leitura-comeca" e "leitura-acaba". É o tempo em que a tela não responde por causa do
 * programa. Conta o processador gasto, e não o relógio: numa máquina ocupada com outros testes o relógio anda sem
 * que nada esteja travando a tela.
 */
async function medindoATela<T>(agir: () => Promise<T>): Promise<{ resultado: T; tarefaMaisPesada: number }> {
  await chrome.startTracing(pagina, { categories: ["toplevel", "blink.user_timing", "__metadata"] });
  const resultado = await agir();
  const eventos: EventoDoRastro[] = JSON.parse(String(await chrome.stopTracing())).traceEvents;
  const comeco = eventos.find((e) => e.name === "leitura-comeca")!;
  const fim = eventos.find((e) => e.name === "leitura-acaba")!;
  const durante = eventos.filter(
    (e) => e.pid === comeco.pid && e.tid === comeco.tid && e.name.endsWith("RunTask") && e.ts + e.dur! >= comeco.ts && e.ts <= fim.ts,
  );
  expect(durante.length).toBeGreaterThan(0);
  // As tarefas de poucos milionésimos vêm sem a conta do processador: vale o relógio, que ali é o mesmo.
  return { resultado, tarefaMaisPesada: Math.max(...durante.map((e) => e.tdur ?? e.dur!)) / 1000 };
}

const deFora = () => pedidos.filter((u) => /^(https?|wss?):/.test(u) && !u.startsWith(servidor.endereco));

const escaneada = (n: 1 | 2, mais: Partial<Estrago> = {}): Estrago => ({ de: `/dados/escaneado-${n}.jpg`, escala: 1.5, ...mais });

beforeAll(async () => {
  const [um, dois] = jpegs(ler("testes/pdfs/escaneado.pdf"));
  servidor = await servirProva({ "escaneado-1.jpg": um!, "escaneado-2.jpg": dois!, "colunas.pdf": ler("testes/pdfs/colunas.pdf"), "escaneado.pdf": ler("testes/pdfs/escaneado.pdf"), "livro-antigo.pdf": ler("testes/pdfs/livro-antigo.pdf") });
  chrome = await abrirChrome();
}, 120_000);

afterAll(async () => {
  await chrome?.close();
  await servidor?.fechar();
});

describe("reconhecer o texto, com a regra de segurança do programa", () => {
  beforeAll(() => abrir(), 60_000);
  afterAll(() => contexto.close());

  it("do PDF escaneado às linhas da página sai o que a oficina espera (testes/contratos/texto-reconhecido.json)", async () => {
    const combinado = JSON.parse(ler("testes/contratos/texto-reconhecido.json").toString()) as { pagina: number; linhas: LinhaLida[] }[];
    const lido = await pagina.evaluate(() => window.prova.linhasDoPdf("/dados/escaneado.pdf"));
    /** Onde começa cada palavra, na página. */
    const palavras = (paginas: typeof combinado) =>
      paginas.flatMap(({ pagina, linhas }) =>
        linhas.flatMap((l) => l.palavras.map(([texto, de]) => ({ texto, pagina, x: l.x + de * Math.cos((l.angulo * Math.PI) / 180), y: l.y + de * Math.sin((l.angulo * Math.PI) / 180) }))),
      );
    const [certas, vieram] = [palavras(combinado), palavras(lido)];
    // Outra versão do Chrome desenha a imagem com um fio de diferença.
    const iguais = certas.filter((c) => vieram.some((v) => v.pagina === c.pagina && v.texto === c.texto && Math.hypot(v.x - c.x, v.y - c.y) < 1.5));
    expect(iguais.length / certas.length).toBeGreaterThan(0.97);
    expect(Math.abs(vieram.length - certas.length)).toBeLessThan(5);
  });

  it("de um livro velho e gasto não some palavra nenhuma; da carta à mão, só sai o que se leu com certeza", async () => {
    const certo = JSON.parse(ler("testes/pdfs/livro-antigo.json").toString()) as { livro: [string, string][] };
    const palavras = certo.livro.flatMap(([, texto]) => texto.split(" ")).filter((p) => /[\p{L}\p{N}]/u.test(p));
    const [livro, carta] = await pagina.evaluate(() => window.prova.linhasDoPdf("/dados/livro-antigo.pdf"));
    const sairam = (p: typeof livro) => p!.linhas.flatMap((l) => l.palavras.map(([texto]) => texto));
    const lidas = (p: typeof livro) => p!.lidas.flatMap((b) => b.linhas.flatMap((l) => l.palavras));
    // Outra versão do Chrome desenha a página com um fio de diferença, e uma palavra pode não se ler. Mas nenhuma se joga fora.
    const naoLidas = sumidas(palavras, lidas(livro).map((p) => p.texto));
    expect(naoLidas.length).toBeLessThan(3);
    expect(sumidas(palavras, sairam(livro))).toEqual(naoLidas);
    // A página é mesmo gasta: com só o que se leu com certeza, faltariam muitas.
    expect(sumidas(palavras, lidas(livro).filter((p) => p.certeza >= 65).map((p) => p.texto)).length).toBeGreaterThan(20);

    const duvidosas = lidas(carta).filter((p) => p.certeza < 30 && p.texto.length > 2).map((p) => p.texto);
    expect(duvidosas.length).toBeGreaterThan(5);
    expect(sairam(carta).filter((texto) => duvidosas.includes(texto))).toEqual([]);
  }, 120_000);

  it("lê pelo menos 97% das palavras das páginas escaneadas, cada uma no seu lugar", async () => {
    const { resultado, tarefaMaisPesada } = await medindoATela(() => lerPaginas([escaneada(1), escaneada(2)]));
    const { paginas } = resultado;
    expect(acerto(textoCerto(1), palavrasDe(paginas[0]!).map((p) => p.texto))).toBeGreaterThanOrEqual(0.97);
    expect(acerto(textoCerto(4), palavrasDe(paginas[1]!).map((p) => p.texto))).toBeGreaterThanOrEqual(0.97);
    expect(paginas[0]!.giro).toBe(0);
    expect(distancia(paginas[0]!, 0)).toBeLessThanOrEqual(3);
    // A tela não travou enquanto lia: arrumar uma página na linha dela, por exemplo, passaria muito disto.
    expect(tarefaMaisPesada).toBeLessThan(250);
  }, 120_000);

  it("entregar muitas páginas de uma vez não segura a tela", async () => {
    const { tarefaMaisPesada } = await medindoATela(() => pagina.evaluate((e) => window.prova.muitasDeUmaVez(e, 8), escaneada(1)));
    // Cada página vai numa tarefa só dela; todas na mesma passariam do dobro disto.
    expect(tarefaMaisPesada).toBeLessThan(100);
  }, 120_000);

  it("endireita a página torta e suja: pelo menos 95%, e a palavra no lugar dela", async () => {
    const { paginas } = await lerPaginas([escaneada(1, { torcer: 4, sujar: true }), escaneada(2, { torcer: -6, sujar: true })]);
    expect(acerto(textoCerto(1), palavrasDe(paginas[0]!).map((p) => p.texto))).toBeGreaterThanOrEqual(0.95);
    expect(acerto(textoCerto(4), palavrasDe(paginas[1]!).map((p) => p.texto))).toBeGreaterThanOrEqual(0.95);
    expect(paginas[0]!.inclinacao).toBeCloseTo(3.3, 0);
    expect(distancia(paginas[0]!, 4)).toBeLessThanOrEqual(3);
  }, 120_000);

  it("percebe a página de lado e de cabeça para baixo, e devolve as palavras na imagem como veio", async () => {
    const { paginas } = await lerPaginas([escaneada(1, { girar: 90 }), escaneada(1, { girar: 180 }), escaneada(1, { girar: 270 })]);
    // `giro` é o que falta girar para ficar em pé.
    expect(paginas.map((p) => p.giro)).toEqual([270, 180, 90]);
    for (const [i, lida] of paginas.entries()) {
      expect(acerto(textoCerto(1), palavrasDe(lida).map((p) => p.texto))).toBeGreaterThanOrEqual(0.95);
      expect(distancia(lida, (i + 1) * 90)).toBeLessThanOrEqual(3);
    }
  }, 120_000);

  it("em duas colunas, lê uma coluna inteira antes da outra, e a tabela sai com a certeza baixa", async () => {
    const { paginas } = await lerPaginas([{ de: "/dados/colunas.pdf", pagina: 1 }]);
    const palavras = palavrasDe(paginas[0]!);
    const numeros = palavras.map((p) => p.texto).filter((t) => /^\d{1,2}\.$/.test(t));
    expect(numeros).toEqual(Array.from({ length: 14 }, (_, i) => `${i + 1}.`));
    for (const celula of ["Jardim", "Novembro", "798,10"]) {
      expect(palavras.find((p) => p.texto === celula)?.certeza).toBeLessThanOrEqual(50);
    }
  }, 120_000);

  it("numa folha de tabela riscada, os riscos não a fazem parecer de lado", async () => {
    const { paginas } = await lerPaginas([{ de: "tabela" }, { de: "tabela", girar: 90 }, { de: "tabela", torcer: 3 }]);
    expect(paginas.map((p) => p.giro)).toEqual([0, 270, 0]);
    expect(paginas[2]!.inclinacao).toBeCloseTo(3, 0);
    for (const lida of paginas) expect(palavrasDe(lida).filter((p) => p.texto === "Alface").length).toBeGreaterThan(30);
  }, 120_000);

  it("o mesmo trabalhador troca de idioma e volta", async () => {
    const palavras = await pagina.evaluate((e) => window.prova.trocarIdioma(e, ["por", "fra", "por"]), escaneada(1));
    for (const n of palavras) expect(n).toBeGreaterThan(100);
  }, 120_000);

  it("`parar` interrompe no meio, e o leitor continua servindo", async () => {
    const r = await pagina.evaluate((e) => window.prova.parar(e), escaneada(1));
    expect(r.nome).toBe("AbortError");
    expect(r.ms).toBeLessThan(100);
    expect(r.depois).toBeGreaterThan(0);
  }, 120_000);

  it("fechar derruba todos os trabalhadores", async () => {
    expect(pagina.workers().length).toBeGreaterThan(0);
    await pagina.evaluate(() => window.prova.fechar());
    await expect.poll(() => pagina.workers().length).toBe(0);
  });

  it("não deu erro no console nem pediu nada fora do programa", () => {
    expect(erros).toEqual([]);
    expect(deFora()).toEqual([]);
  });
});

describe("sem a regra de segurança, que esconderia um pedido ao barrá-lo", () => {
  beforeAll(async () => {
    pedidos.length = 0;
    await abrir(true);
  }, 60_000);
  afterAll(() => contexto.close());

  it("ler não pede nada fora do programa, em nenhum dos quatro idiomas", async () => {
    for (const idioma of ["por", "spa", "eng", "fra"] as const) {
      await pagina.evaluate(([e, i]) => window.prova.ler([e], i, 1), [escaneada(1), idioma] as const);
    }
    expect(pedidos.some((u) => u.endsWith("/reconhecer/fra.traineddata.gz"))).toBe(true);
    expect(deFora()).toEqual([]);
  }, 180_000);

  it("e o teste veria o pedido se um caminho faltasse", async () => {
    await pagina.evaluate(() => window.prova.semCaminhos());
    expect(deFora().join()).toContain("cdn.jsdelivr.net");
  }, 60_000);
});
