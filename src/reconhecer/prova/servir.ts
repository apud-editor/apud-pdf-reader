// Monta a página de prova como o programa é montado e a serve neste computador, com a mesma regra de segurança
// (csp) do tauri.conf.json. Usado pelo teste e pela medida de tempo.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { build } from "vite";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
};

export const regraDeSeguranca = (): string => JSON.parse(readFileSync(join(RAIZ, "src-tauri/tauri.conf.json"), "utf8")).app.security.csp;

export interface Servidor {
  endereco: string;
  fechar(): Promise<void>;
}

/** `dados` são arquivos a mais, servidos em /dados/<nome>. */
export async function servirProva(dados: Record<string, Buffer>): Promise<Servidor> {
  const saida = mkdtempSync(join(tmpdir(), "prova-reconhecer-"));
  await build({
    configFile: false,
    logLevel: "error",
    root: join(RAIZ, "src/reconhecer/prova"),
    publicDir: join(RAIZ, "public"),
    build: { outDir: saida, emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
    worker: { format: "es" },
  });
  const csp = regraDeSeguranca();
  const servidor = createServer((pedido, resposta) => {
    const caminho = new URL(pedido.url ?? "/", "http://x").pathname;
    const arquivo = join(saida, normalize(caminho === "/" ? "index.html" : caminho));
    const corpo = dados[caminho.replace(/^\/dados\//, "")] ?? (existsSync(arquivo) ? readFileSync(arquivo) : null);
    if (!corpo) return resposta.writeHead(404).end();
    const comRegra = !(pedido.headers.cookie ?? "").includes("sem-regra");
    resposta.writeHead(200, {
      "content-type": TIPOS[extname(caminho === "/" ? "index.html" : caminho)] ?? "application/octet-stream",
      ...(comRegra ? { "content-security-policy": csp } : {}),
    });
    resposta.end(corpo);
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  const { port } = servidor.address() as { port: number };
  return {
    endereco: `http://127.0.0.1:${port}`,
    async fechar() {
      servidor.closeAllConnections();
      await new Promise((r) => servidor.close(r));
      rmSync(saida, { recursive: true, force: true });
    },
  };
}

/** O Chrome que houver: o indicado em CHROME, o desta nuvem ou o instalado no sistema. */
export function abrirChrome(jeito: LaunchOptions = {}): Promise<Browser> {
  const caminho = [process.env.CHROME, "/opt/pw-browsers/chromium"].find((c) => c && existsSync(c));
  return chromium.launch({ ...jeito, ...(caminho ? { executablePath: caminho } : { channel: "chrome" }) });
}
