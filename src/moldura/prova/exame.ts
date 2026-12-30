// O EXAME DAS TELAS num Chrome de verdade: quem comanda por voz, pelo teclado ou com o leitor de tela consegue usar cada
// coisa que se vê? `servirTelas` serve também a qualquer teste que precise do programa inteiro num Chrome.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { build } from "vite";
import type { Escolhas } from "../../configuracoes/escolhas.ts";
import { PASTA_DOS_ASSINADOS } from "../../ponte/de-mentira.ts";
import { abrirChrome } from "../../reconhecer/prova/servir.ts";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm" };

interface Jeito {
  largura?: number;
  altura?: number;
  altoContraste?: "claro" | "escuro";
  /** O tamanho em que o Windows mostra tudo: 1.5 é 150%. Aí um traço de um ponto não é inteiro, e as barras de rolagem aparecem. */
  ampliado?: number;
  /** O que a pessoa já escolheu em Configurações. */
  escolhas?: Partial<Escolhas>;
}
export interface Telas {
  /** Uma janela nova do programa, com os PDFs de mentira. `pedido` é o que vai no endereço: "estante=cheia". */
  abrir(pedido?: string, jeito?: Jeito): Promise<Page>;
  /** Os erros soltos do programa, em qualquer das janelas. */
  readonly erros: readonly string[];
  fechar(): Promise<void>;
}

/** O programa montado uma vez, com as peças de mentira. Servido solto, cada janela pediria centenas de arquivos. */
export async function servirTelas(): Promise<Telas> {
  const saida = mkdtempSync(join(tmpdir(), "prova-telas-"));
  await build({ root: RAIZ, configFile: join(RAIZ, "vite.config.ts"), logLevel: "error", build: { outDir: saida, emptyOutDir: true, minify: false, chunkSizeWarningLimit: 9000 } });
  const servidor = createServer((pedido, resposta) => {
    const caminho = normalize(decodeURIComponent(new URL(pedido.url ?? "/", "http://x").pathname));
    const arquivo = join(caminho.startsWith("/testes/pdfs/") || caminho.startsWith(PASTA_DOS_ASSINADOS) ? RAIZ : saida, caminho === "/" ? "index.html" : caminho);
    if (!existsSync(arquivo)) return resposta.writeHead(404).end();
    resposta.writeHead(200, { "content-type": TIPOS[extname(arquivo)] ?? "application/octet-stream" });
    resposta.end(readFileSync(arquivo));
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  const chrome = await abrirChrome();
  const outros: Browser[] = [];
  const erros: string[] = [];
  return {
    erros,
    async abrir(pedido = "", { largura = 1280, altura = 800, altoContraste, ampliado, escolhas } = {}) {
      // Só o Chrome inteiro se amplia como no Windows: o `deviceScaleFactor` não arredonda os traços.
      const este = ampliado ? await abrirChrome({ ignoreDefaultArgs: ["--hide-scrollbars"], args: [`--force-device-scale-factor=${ampliado}`, `--window-size=${largura},${altura}`] }) : chrome;
      if (este !== chrome) outros.push(este);
      const contexto = await este.newContext({ viewport: ampliado ? null : { width: largura, height: altura }, reducedMotion: "reduce", forcedColors: altoContraste ? "active" : "none", colorScheme: altoContraste === "escuro" ? "dark" : "light" });
      if (escolhas) await contexto.addInitScript((e) => localStorage.getItem("leitor:configuracoes") ?? localStorage.setItem("leitor:configuracoes", e), JSON.stringify(escolhas));
      const p = await contexto.newPage();
      p.setDefaultTimeout(20_000);
      p.on("pageerror", (e) => erros.push(`${pedido}: ${e}`));
      await p.goto(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}/?${pedido}`);
      await p.waitForSelector("[role=tab]");
      await p.evaluate(() => document.fonts.ready);
      return p;
    },
    async fechar() {
      await Promise.all([chrome, ...outros].map((c) => c.close()));
      servidor.closeAllConnections();
      await new Promise((r) => servidor.close(r));
      rmSync(saida, { recursive: true, force: true });
    },
  };
}

const CLICAVEL = "button, a[href], input, select, textarea, [role=link], [role=treeitem], [role=separator][tabindex]";
/** O tamanho destes é o do texto do PDF: crescer cobriria a palavra ou a linha vizinha. */
const DO_TEXTO_DO_PDF = "[role=link], [data-i]";

/** O que há de errado no que se vê agora: sem nome, com um nome que não tem o que está escrito, ou pequeno demais. */
export async function examinar(p: Page): Promise<string[]> {
  await p.evaluate((q) => {
    document.querySelectorAll("[data-exame]").forEach((e) => e.removeAttribute("data-exame"));
    document.querySelectorAll(q).forEach((e, i) => e.setAttribute("data-exame", String(i)));
  }, CLICAVEL);
  const { nomes, lugares } = await comoSeOuve(p);
  const erros = await p.evaluate(
    ([nomes, doTexto]) => {
      const seVe = (e: Element) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.clipPath === "none";
      };
      const palavras = (t: string) => t.toLocaleLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " ").trim();
      const escritos = (e: Element) => {
        const achados: string[] = [];
        const anda = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        while (anda.nextNode()) {
          const pai = anda.currentNode.parentElement!;
          if (!pai.closest("[aria-hidden=true], option") && seVe(pai)) achados.push(palavras(anda.currentNode.textContent!));
        }
        return achados.filter(Boolean);
      };
      const erros: string[] = [];
      for (const e of document.querySelectorAll<HTMLElement>("[data-exame]")) {
        // O balão de um comentário é só do mouse: quem chega à anotação de outro jeito tem a peça dela.
        if (e.closest("[inert]") || !seVe(e) || (e.tabIndex < 0 && e.closest("[aria-hidden=true]"))) continue;
        const nome = nomes[e.dataset.exame!] ?? "";
        const quem = `${e.getAttribute("role") ?? e.tagName.toLowerCase()} "${nome.slice(0, 60)}"`;
        if (!nome.trim()) erros.push(`sem nome: ${e.outerHTML.slice(0, 120)}`);
        // Na mesma ordem: quem comanda por voz diz o que lê.
        let resto = ` ${palavras(nome)} `;
        for (const t of e.matches("input, select, textarea") ? [] : escritos(e)) {
          const onde = resto.indexOf(t);
          if (onde < 0) {
            erros.push(`o nome não tem o escrito "${t}": ${quem}`);
            break;
          }
          resto = resto.slice(onde + t.length);
        }

        if (e.matches(doTexto)) continue;
        // Onde o clique pega de verdade, e não o tamanho do desenho.
        const rotulos = [...((e as HTMLInputElement).labels ?? [])];
        const r = [e, ...rotulos].map((x) => x.getBoundingClientRect()).reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        const pega = (px: number, py: number) => {
          const em = document.elementFromPoint(px, py);
          return !!em && (e.contains(em) || rotulos.some((l) => l.contains(em)));
        };
        if (!pega(x, y)) continue;
        /** Do meio até onde ainda pega; a beirada da janela não conta contra. */
        const vai = (dx: number, dy: number) => {
          for (let n = 1; n <= 24; n++) {
            const [px, py] = [x + dx * n, y + dy * n];
            if (px <= 0 || py <= 0 || px >= innerWidth || py >= innerHeight) return 24;
            if (!pega(px, py)) return n - 0.5;
          }
          return 24;
        };
        const [largo, alto] = [vai(-1, 0) + vai(1, 0), vai(0, -1) + vai(0, 1)];
        // Meio ponto a menos: o Chrome arredonda a beirada.
        if (Math.min(largo, alto) < 23) erros.push(`clique de menos de 24 px (${largo} × ${alto}): ${quem}`);
      }
      return [...new Set(erros)];
    },
    [nomes, DO_TEXTO_DO_PDF] as const,
  );
  return [...lugares, ...erros];
}

/**
 * O que o Chrome entrega ao leitor de tela: o nome de cada coisa, pelo número de `data-exame`, e o que há de errado nos
 * lugares da página, por onde ele salta de um lado a outro.
 */
async function comoSeOuve(p: Page): Promise<{ nomes: Record<string, string>; lugares: string[] }> {
  interface No {
    backendNodeId: number;
    attributes?: string[];
    children?: No[];
  }
  const cdp = await p.context().newCDPSession(p);
  const [{ root }, { nodes }] = await Promise.all([cdp.send("DOM.getDocument", { depth: -1 }), cdp.send("Accessibility.getFullAXTree")]);
  await cdp.detach();
  const nome = new Map(nodes.map((n) => [n.backendDOMNodeId, String(n.name?.value ?? "")]));
  const saida: Record<string, string> = {};
  const ditos = nodes.filter((n) => !n.ignored).map((n) => ({ papel: String(n.role?.value), nivel: n.properties?.find((x) => x.name === "level")?.value.value, nome: String(n.name?.value ?? ""), filhos: n.childIds ?? [] }));
  const quantos = (papel: string, nivel?: number) => ditos.filter((n) => n.papel === papel && (nivel === undefined || n.nivel === nivel)).length;
  const lugares: string[] = [];
  // Uma janela que pergunta algo cala o que está atrás dela.
  const naJanela = nodes.some((n) => !n.ignored && n.role?.value === "dialog" && n.properties?.some((x) => x.name === "modal" && x.value.value));
  if (!naJanela && quantos("main") !== 1) lugares.push(`${quantos("main")} lugares principais`);
  if (quantos("banner") > 1) lugares.push(`${quantos("banner")} cabeçalhos`);
  if (!naJanela && quantos("heading", 1) !== 1) lugares.push(`${quantos("heading", 1)} títulos de nível 1`);
  const marcos = ditos.filter((n) => ["complementary", "navigation", "region", "form", "search"].includes(n.papel)).map((n) => `${n.papel} "${n.nome}"`);
  for (const m of new Set(marcos)) if (marcos.indexOf(m) !== marcos.lastIndexOf(m)) lugares.push(`dois lugares com o mesmo nome: ${m}`);
  // Dentro da lista das abas, só abas.
  const porId = new Map(nodes.map((n) => [n.nodeId, n]));
  const donos = (id: string): string[] => {
    const n = porId.get(id);
    if (!n) return [];
    return n.ignored || ["generic", "none"].includes(String(n.role?.value)) ? (n.childIds ?? []).flatMap(donos) : [String(n.role?.value)];
  };
  for (const { papel, filhos } of ditos) if (papel === "tablist" && filhos.flatMap(donos).some((x) => x !== "tab")) lugares.push(`na lista das abas há ${filhos.flatMap(donos).join(", ")}`);
  const anda = (n: No) => {
    const i = n.attributes?.indexOf("data-exame") ?? -1;
    if (i >= 0) saida[n.attributes![i + 1]!] = nome.get(n.backendNodeId) ?? "";
    n.children?.forEach(anda);
  };
  anda(root as No);
  return { nomes: saida, lugares };
}

/** O nome de quem tem o foco, como o leitor de tela o diria. */
export const foco = (p: Page) =>
  p.evaluate(() => {
    const e = document.activeElement as (HTMLElement & { labels?: NodeListOf<HTMLElement> }) | null;
    if (!e || e === document.body) return "";
    return (e.getAttribute("aria-label") ?? (e.labels?.[0]?.textContent || e.textContent) ?? "").replace(/\s+/g, " ").trim();
  });

/** Anda com o Tab até dar a volta: por onde passou, e o que há de errado no caminho. */
export async function percorrer(p: Page, maximo = 90): Promise<{ nomes: string[]; erros: string[] }> {
  const [nomes, erros] = [[] as string[], [] as string[]];
  await p.evaluate(() => {
    /** Tudo o que pode mudar quando o foco chega: nele, em quem o desenha por fora e no vizinho (a bolinha e a caixa). */
    const sinal = (e: Element) =>
      [e, e.parentElement, e.parentElement?.parentElement, e.nextElementSibling, e.firstElementChild]
        .map((x) => {
          if (!x) return "";
          const [s, antes] = [getComputedStyle(x), getComputedStyle(x, "::before")];
          return [s.outlineStyle !== "none" && s.outlineWidth + s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, antes.borderColor].join();
        })
        .join("|");
    const w = window as unknown as { exame: { sinais: WeakMap<Element, string>; vistos: Set<Element>; antes(): void; agora(): unknown; seVe(): boolean } };
    w.exame = {
      sinais: new WeakMap(),
      vistos: new Set(),
      antes() {
        for (const e of document.querySelectorAll("button, a[href], input, select, textarea, [tabindex]")) if (e !== document.activeElement) this.sinais.set(e, sinal(e));
      },
      agora() {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        const repetido = this.vistos.has(e);
        this.vistos.add(e);
        const antes = this.sinais.get(e);
        // No campo de procurar, quem diz o foco é só o cursor de escrita, como no protótipo.
        const temSinal = antes === undefined || antes !== sinal(e) || e.matches("[role=dialog] input[type=text]");
        return { repetido, seVe: this.seVe(), temSinal };
      },
      seVe() {
        const e = document.activeElement as HTMLElement;
        const r = e.getBoundingClientRect();
        const rotulos = [...((e as HTMLInputElement).labels ?? [])];
        // A peça que o mouse atravessa (a de uma anotação, em cima do texto) só se acha assim.
        const doMouse = e.style.pointerEvents;
        if (getComputedStyle(e).pointerEvents === "none") e.style.pointerEvents = "auto";
        const seVe = [0.5, 0.1, 0.9].flatMap((a) => [0.5, 0.1, 0.9].map((b) => [r.left + r.width * a, r.top + r.height * b] as const)).some(([x, y]) => {
          const em = document.elementFromPoint(x, y);
          return !!em && (e.contains(em) || rotulos.some((l) => l.contains(em)));
        });
        e.style.pointerEvents = doMouse;
        return seVe;
      },
    };
  });
  let saiu = 0;
  for (let i = 0; i < maximo; i++) {
    await p.evaluate(() => (window as unknown as { exame: { antes(): void } }).exame.antes());
    await p.keyboard.press("Tab");
    // Um campo do formulário só vem para a vista no quadro seguinte ao do foco (`mostrar`, em src/formulario/ir.ts).
    await p.evaluate(() => new Promise((pronto) => requestAnimationFrame(() => requestAnimationFrame(pronto))));
    const agora = (await p.evaluate(() => (window as unknown as { exame: { agora(): unknown } }).exame.agora())) as { repetido: boolean; seVe: boolean; temSinal: boolean } | null;
    // Depois do último, o foco passa pela moldura do Chrome.
    if (!agora) {
      if (++saiu > 1) break;
      continue;
    }
    if (agora.repetido) break;
    const nome = await foco(p);
    nomes.push(nome);
    // Num computador ocupado, a página ainda pode estar se assentando: só conta o que continua escondido.
    for (let vez = 0; vez < 10 && !agora.seVe; vez++) {
      await p.waitForTimeout(50);
      agora.seVe = await p.evaluate(() => (window as unknown as { exame: { seVe(): boolean } }).exame.seVe());
    }
    if (!agora.seVe) erros.push(`o foco foi para algo coberto ou fora da vista: "${nome.slice(0, 60)}"`);
    else if (!agora.temSinal) erros.push(`o foco não se vê: "${nome.slice(0, 60)}"`);
  }
  return { nomes, erros };
}
