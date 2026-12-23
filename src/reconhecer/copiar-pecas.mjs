// Põe em public/reconhecer as peças do reconhecimento de texto, tiradas das bibliotecas instaladas: o trabalhador,
// o núcleo em WebAssembly e os idiomas. Assim elas vão dentro do programa e nada é buscado na internet.
// Roda sozinho depois de todo `npm install` / `npm ci`. As cópias não entram no git (public/reconhecer/.gitignore).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const destino = join(raiz, "public", "reconhecer");
const require = createRequire(import.meta.url);
const pacote = (nome) => dirname(require.resolve(`${nome}/package.json`));

const nucleo = pacote("tesseract.js-core");
const pecas = [
  [join(pacote("tesseract.js"), "dist", "worker.min.js"), "worker.min.js"],
  [join(pacote("tesseract.js"), "LICENSE.md"), "LICENCA-tesseract.js.txt"],
  [join(nucleo, "LICENSE"), "LICENCA-tesseract.js-core.txt"],
  // O tesseract.js escolhe um dos três pelo que o processador do computador sabe fazer.
  ...["relaxedsimd-lstm", "simd-lstm", "lstm"].map((v) => [join(nucleo, `tesseract-core-${v}.wasm.js`), `tesseract-core-${v}.wasm.js`]),
  ...["por", "spa", "eng", "fra"].map((l) => [join(pacote(`@tesseract.js-data/${l}`), "4.0.0_best_int", `${l}.traineddata.gz`), `${l}.traineddata.gz`]),
];

mkdirSync(destino, { recursive: true });
for (const [de, para] of pecas) copyFileSync(de, join(destino, para));
