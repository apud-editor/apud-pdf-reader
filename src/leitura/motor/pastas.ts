// As pastas do PDF.js que vão junto com o programa: sem elas, imagem JPEG 2000 sai em branco, letra que não veio no
// PDF sai errada e as cores de gráfica mudam. Isto é uma peça do Vite: serve as pastas no `npm run dev` e as copia
// para o `dist` no build. Nada é baixado da internet.
import { createReadStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { ENDERECO_DAS_PASTAS } from "./enderecos.ts";

const PASTAS = ["wasm", "cmaps", "standard_fonts", "iccs"];

/** O quickjs é o que roda o JavaScript de dentro do PDF. Ele não entra no programa. */
export const vaiJunto = (nome: string) => !/quickjs/i.test(nome);

/**
 * A Liberation Sans que vem no PDF.js é a 1, com licença GPL. No lugar dela vai a 2.1.5, com licença OFL, com os mesmos
 * nomes: a reserva da Helvetica e da Arial num computador que não tem a Arial. Os arquivos são os do Ubuntu
 * (fonts-liberation 1:2.1.5-3), sem mudar nada.
 */
const eDaLiberation = (nome: string) => /liberation/i.test(nome);
const LETRAS = join(dirname(fileURLToPath(import.meta.url)), "letras");

export function pastasDoPdfjs(): Plugin {
  const raiz = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const onde = (pasta: string, nome: string) => (eDaLiberation(nome) ? join(LETRAS, nome) : join(raiz, pasta, nome));
  return {
    name: "pastas-do-pdfjs",
    configureServer(servidor) {
      servidor.middlewares.use(`/${ENDERECO_DAS_PASTAS}`, (pedido, resposta, proximo) => {
        const [, pasta = "", nome = ""] = /^\/(\w+)\/([\w.-]+)$/.exec((pedido.url ?? "").split("?")[0]!) ?? [];
        const arquivo = onde(pasta, nome);
        if (!PASTAS.includes(pasta) || !vaiJunto(nome) || !existsSync(arquivo)) return proximo();
        resposta.setHeader("Content-Type", nome.endsWith(".wasm") ? "application/wasm" : nome.endsWith(".js") ? "text/javascript" : "application/octet-stream");
        createReadStream(arquivo).pipe(resposta);
      });
    },
    generateBundle() {
      for (const pasta of PASTAS) {
        for (const nome of readdirSync(join(raiz, pasta)).filter(vaiJunto)) {
          this.emitFile({ type: "asset", fileName: `${ENDERECO_DAS_PASTAS}${pasta}/${nome}`, source: readFileSync(onde(pasta, nome)) });
        }
      }
    },
  };
}
