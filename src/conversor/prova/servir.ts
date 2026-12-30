// Monta a página de prova como o programa é montado e a serve neste computador, com a regra de segurança (csp) dele.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { pastasDoPdfjs } from "../../leitura/motor/pastas.ts";
import { regraDeSeguranca } from "../../reconhecer/prova/servir.ts";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const TIPOS: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };

/** Serve a página (a do PDF em Word, ou a de outra pasta), e os arquivos de prova em /pdfs/<nome> e /words/<nome>. */
export async function servirProva(pasta = "src/conversor/prova"): Promise<{ endereco: string; fechar: () => Promise<void> }> {
  const saida = mkdtempSync(join(tmpdir(), "prova-conversor-"));
  await build({
    configFile: false,
    logLevel: "error",
    root: join(RAIZ, pasta),
    plugins: [pastasDoPdfjs()],
    publicDir: join(RAIZ, "public"),
    build: { outDir: saida, emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
    worker: { format: "es" },
  });
  const csp = regraDeSeguranca();
  const servidor = createServer((pedido, resposta) => {
    const caminho = normalize(decodeURIComponent(new URL(pedido.url ?? "/", "http://x").pathname));
    const arquivo = /^\/(pdfs|words)\//.test(caminho) ? join(RAIZ, "testes", caminho) : join(saida, caminho === "/" ? "index.html" : caminho);
    if (!existsSync(arquivo)) return resposta.writeHead(404).end();
    resposta.writeHead(200, { "content-type": TIPOS[extname(arquivo)] ?? "application/octet-stream", "content-security-policy": csp });
    resposta.end(readFileSync(arquivo));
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
