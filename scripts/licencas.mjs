// Monta a lista das licenças que Configurações › Sobre mostra (src/configuracoes/licencas.json), a partir do que vai
// dentro do programa: o que o build da interface junta, as caixas do Rust para Windows, o PDFium, o Tesseract com os
// idiomas, as letras e os ícones. Uso: npm run licencas (precisa de `npm install`, do cargo e de `node scripts/pdfium.mjs`).
//
// QUANDO RODAR: sempre que entra, sai ou muda de versão uma peça. O teste scripts/licencas.test.ts acusa quem esqueceu.
// Peça com licença fora de LIVRES (regra 5 do CLAUDE.md) para tudo, a não ser que esteja em PEDEM_ATENCAO, com o motivo.
// O que não vem de um pacote (os ícones, o que há dentro do Tesseract) está em AVULSAS, com o texto em scripts/licencas/.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const SAIDA = join(RAIZ, "src/configuracoes/licencas.json");
const ALVO = "x86_64-pc-windows-msvc";

export const LIVRES = new Set([
  "0BSD",
  "AGG-2.3",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC0-1.0",
  "FTL",
  "IJG",
  "ISC",
  "libpng-2.0",
  "libtiff",
  "MIT",
  "MIT-0",
  "OFL-1.1",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);

/** As que estão no programa e não cabem na regra 5. O Francisco sabe de cada uma: documentos/estado/5a.md. */
export const PEDEM_ATENCAO = {
  "option-ext": "MPL-2.0. Vem com o Tauri; pede que se diga onde está o código dela.",
};

/** Peças que não vêm de um pacote com nome e versão. `texto`: um arquivo daqui, a partir da raiz. */
const DAQUI = (nome) => `scripts/licencas/${nome}.txt`;
const NO_PDFJS = (nome) => `node_modules/pdfjs-dist/${nome}`;
const AVULSAS = [
  { nome: "Iconoir", licenca: "MIT", texto: DAQUI("iconoir") },
  { nome: "Archivo", licenca: "OFL-1.1", texto: "src-tauri/caixas/oficina/letra/OFL.txt" },
  // Os nomes dos sinais, em src-tauri/caixas/oficina/src/cobrir/nomes-dos-sinais.txt.
  { nome: "Adobe Glyph List", versao: "2.0", licenca: "Apache-2.0", texto: DAQUI("lista-da-adobe") },
  { nome: "Rust, a biblioteca padrão", licenca: "MIT OR Apache-2.0", texto: DAQUI("rust") },
  { nome: "Microsoft Edge WebView2 Loader", licenca: "BSD-3-Clause", texto: DAQUI("webview2") },
  // Dentro do docx, que já vem pronto.
  { nome: "stream-browserify", licenca: "MIT", texto: DAQUI("stream-browserify") },
  // Dentro do trabalhador do tesseract.js, que já vem pronto.
  { nome: "buffer", licenca: "MIT", texto: DAQUI("buffer") },
  { nome: "ieee754", licenca: "BSD-3-Clause", texto: DAQUI("ieee754") },
  // Dentro do núcleo do tesseract.js.
  { nome: "Tesseract", licenca: "Apache-2.0", texto: "node_modules/tesseract.js-core/LICENSE" },
  { nome: "Leptonica", licenca: "BSD-2-Clause", texto: DAQUI("leptonica") },
  { nome: "libjpeg", licenca: "IJG", texto: DAQUI("libjpeg") },
  { nome: "libtiff", licenca: "libtiff", texto: DAQUI("libtiff") },
  { nome: "libwebp", licenca: "BSD-3-Clause", texto: DAQUI("libwebp") },
  { nome: "giflib", licenca: "MIT", texto: DAQUI("giflib") },
  // As pastas do PDF.js (src/leitura/motor/pastas.ts). O QuickJS não vai no programa.
  { nome: "Mapas de letras da Adobe (CMap)", licenca: "BSD-3-Clause", texto: NO_PDFJS("cmaps/LICENSE") },
  { nome: "Perfil de cor CGATS001", licenca: "CC0-1.0", texto: NO_PDFJS("iccs/LICENSE") },
  { nome: "Letras da Foxit", licenca: "BSD-3-Clause", texto: NO_PDFJS("standard_fonts/LICENSE_FOXIT") },
  { nome: "Liberation Sans", versao: "2.1.5", licenca: "OFL-1.1", texto: "src/leitura/motor/letras/LICENSE_LIBERATION" },
  { nome: "JBIG2, do PDFium", licenca: "BSD-3-Clause", texto: NO_PDFJS("wasm/LICENSE_JBIG2") },
  { nome: "JBIG2, a ligação com o PDF.js", licenca: "Apache-2.0", texto: NO_PDFJS("wasm/LICENSE_PDFJS_JBIG2") },
  { nome: "OpenJPEG, no PDF.js", licenca: "BSD-2-Clause", texto: NO_PDFJS("wasm/LICENSE_OPENJPEG") },
  { nome: "OpenJPEG, a ligação com o PDF.js", licenca: "BSD-2-Clause", texto: NO_PDFJS("wasm/LICENSE_PDFJS_OPENJPEG") },
  { nome: "qcms", licenca: "MIT", texto: NO_PDFJS("wasm/LICENSE_QCMS") },
  { nome: "qcms, a ligação com o PDF.js", licenca: "MIT", texto: NO_PDFJS("wasm/LICENSE_PDFJS_QCMS") },
];
const AS_DO_PDFJS = ["cmaps", "iccs", "standard_fonts", "wasm"];
/** Vem no PDF.js e não vai no programa: no lugar vai a nossa (src/leitura/motor/pastas.ts). */
const TROCADA = NO_PDFJS("standard_fonts/LICENSE_LIBERATION");

/** O que vem dentro do PDFium: o arquivo da licença, na pasta que scripts/pdfium.mjs baixa. */
const NO_PDFIUM = {
  LICENSE: ["pdfium-binaries", "MIT"],
  "abseil.txt": ["Abseil", "Apache-2.0"],
  "agg23.txt": ["Anti-Grain Geometry", "AGG-2.3"],
  "dragonbox-Apache2-LLVM.txt": ["Dragonbox", "Apache-2.0 WITH LLVM-exception"],
  // É a outra escolha da Dragonbox.
  "dragonbox-Boost.txt": null,
  "fast_float.txt": ["fast_float", "MIT"],
  "freetype.txt": ["FreeType", "FTL"],
  "harfbuzz.txt": ["HarfBuzz", "MIT"],
  "highway.txt": ["Highway", "Apache-2.0"],
  "icu.txt": ["ICU", "Unicode-3.0"],
  "lcms.txt": ["Little CMS", "MIT"],
  "libjpeg_turbo.ijg": ["libjpeg-turbo", "IJG AND BSD-3-Clause AND Zlib", "libjpeg_turbo.md"],
  "libjpeg_turbo.md": null,
  "libopenjpeg.txt": ["OpenJPEG", "BSD-2-Clause"],
  "libpng.txt": ["libpng", "libpng-2.0"],
  "llvm-libc.txt": ["LLVM libc", "Apache-2.0 WITH LLVM-exception"],
  "pdfium.txt": ["PDFium", "BSD-3-Clause AND Apache-2.0"],
  "simdutf.txt": ["simdutf", "MIT"],
  "zlib.txt": ["zlib", "Zlib"],
};

/** O que src/reconhecer/copiar-pecas.mjs põe no programa sem passar pelo build. */
const DO_TESSERACT = [
  ...["tesseract.js", "tesseract.js-core", "bmp-js", "idb-keyval", "is-url", "regenerator-runtime", "wasm-feature-detect", "zlibjs"],
  ...["eng", "fra", "por", "spa"].map((l) => `@tesseract.js-data/${l}`),
];
/** O que já vem dentro do docx: o build só vê o docx. */
const DO_DOCX = ["fflate", "nanoid"];

/** Pacotes que vêm sem o texto da licença: o de um irmão, do mesmo dono, ou um daqui. */
const TEXTO_DE = {
  "@tauri-apps/plugin-dialog": "node_modules/@tauri-apps/api/LICENSE-MIT",
  "@tauri-apps/plugin-opener": "node_modules/@tauri-apps/api/LICENSE-MIT",
  "@tesseract.js-data/eng": "node_modules/tesseract.js-core/LICENSE",
  "@tesseract.js-data/fra": "node_modules/tesseract.js-core/LICENSE",
  "@tesseract.js-data/por": "node_modules/tesseract.js-core/LICENSE",
  "@tesseract.js-data/spa": "node_modules/tesseract.js-core/LICENSE",
  "alloc-stdlib": "alloc-no-stdlib",
  "webview2-com": DAQUI("webview2-com"),
  "webview2-com-sys": DAQUI("webview2-com"),
};
/** O pacote diz MIT, mas os idiomas são os do projeto Tesseract, em Apache-2.0. */
const LICENCA_DE = Object.fromEntries(["eng", "fra", "por", "spa"].map((l) => [`@tesseract.js-data/${l}`, "Apache-2.0"]));

const ler = (caminho) => readFileSync(join(RAIZ, caminho), "utf8");
/** Do mesmo jeito em qualquer sistema: o Windows guarda o fim da linha de outra forma. */
const limpo = (texto) => texto.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/^\n+|\n+$/g, "");

// ─── que peças há, sem montar nada: é o que o teste compara ──────────────────────────────────────────────────────

const pacotesNpm = () =>
  Object.entries(JSON.parse(ler("package-lock.json")).packages)
    .filter(([onde, p]) => onde && ((!p.dev && !p.devOptional) || onde.includes("@tesseract.js-data/")))
    .map(([onde, p]) => `${onde.split("node_modules/").pop()} ${p.version}`)
    .sort();

const caixasDoRust = () =>
  [...limpo(ler("src-tauri/Cargo.lock")).matchAll(/^\[\[package\]\]\nname = "(.+)"\nversion = "(.+)"\nsource = /gm)].map((m) => `${m[1]} ${m[2]}`).sort();

/** Muda quando entra, sai ou muda de versão qualquer peça. */
export function impressaoDasPecas() {
  const resumo = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 16);
  return {
    npm: resumo(pacotesNpm()),
    rust: resumo(caixasDoRust()),
    outras: resumo([
      /const VERSAO = "(\d+)"/.exec(ler("scripts/pdfium.mjs"))[1],
      readdirSync(join(RAIZ, "src-tauri/caixas/oficina/letra")).filter((n) => /\.(ttf|otf|woff2?)$/.test(n)).sort(),
      AVULSAS,
      readdirSync(join(RAIZ, "scripts/licencas")).sort().map((n) => limpo(ler(DAQUI(n.replace(/\.txt$/, ""))))),
    ]),
  };
}

// ─── as licenças ─────────────────────────────────────────────────────────────────────────────────────────────────

/** "MIT/Apache-2.0" é o jeito antigo de escrever "MIT OR Apache-2.0". */
export const emOrdem = (licenca) => licenca.replace(/\s*\/\s*/g, " OR ");

/** As licenças que entram na conta: num "OR" basta uma livre; num "AND", todas. */
export function eLivre(licenca) {
  const semParenteses = licenca.trim().replace(/^\(([^()]*)\)$/, "$1");
  const partir = (palavra) => {
    const partes = [];
    let [fundo, de] = [0, 0];
    for (let i = 0; i < semParenteses.length; i++) {
      if (semParenteses[i] === "(") fundo++;
      else if (semParenteses[i] === ")") fundo--;
      else if (!fundo && semParenteses.startsWith(` ${palavra} `, i)) {
        partes.push(semParenteses.slice(de, i));
        de = i + palavra.length + 2;
      }
    }
    return [...partes, semParenteses.slice(de)];
  };
  const alternativas = partir("OR");
  if (alternativas.length > 1) return alternativas.some(eLivre);
  const juntas = partir("AND");
  return juntas.length > 1 ? juntas.every(eLivre) : LIVRES.has(semParenteses);
}

const E_LICENCA = /^(licen[cs]e|copying|unlicense|copyright|notice|ofl)/i;

/** Os textos que valem: quando se pode escolher e o MIT está entre eles, basta o do MIT. */
function textosDaPasta(pasta, licenca) {
  const todos = readdirSync(pasta, { withFileTypes: true })
    .filter((f) => f.isFile() && E_LICENCA.test(f.name) && !/\.(spdx|html|rs|js)$/i.test(f.name))
    .map((f) => f.name)
    .sort();
  const doMit = / OR /.test(licenca) && !/ AND /.test(licenca) ? todos.filter((n) => /mit/i.test(n) && !/mit-0/i.test(n)) : [];
  return [...(doMit.length ? [doMit[0], ...todos.filter((n) => /^(notice|copyright)/i.test(n))] : todos)].map((n) => limpo(readFileSync(join(pasta, n), "utf8")));
}

/** As peças que o build da interface de fato junta, com a pasta de cada uma. */
async function doBuild() {
  const { build } = await import("vite");
  const pastas = new Set();
  const olhar = () => ({
    name: "que-pecas-entram",
    generateBundle(_opcoes, arquivos) {
      for (const a of Object.values(arquivos)) {
        const modulos = a.type === "chunk" ? Object.entries(a.modules).filter(([, m]) => m.renderedLength > 0).map(([id]) => id) : (a.originalFileNames ?? []);
        for (const id of modulos) {
          const m = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id.replaceAll("\\", "/").replace(/^\0/, ""));
          if (m) pastas.add(relative(RAIZ, m[0].startsWith("node_modules") ? join(RAIZ, m[0]) : m[0]).replaceAll("\\", "/"));
        }
      }
    },
  });
  await build({ root: RAIZ, configFile: join(RAIZ, "vite.config.ts"), logLevel: "error", build: { write: false }, plugins: [olhar()], worker: { plugins: () => [olhar()] } });
  return [...pastas];
}

function doNpm(pasta) {
  const { name, version, license } = JSON.parse(ler(`${pasta}/package.json`));
  const licenca = LICENCA_DE[name] ?? emOrdem(license);
  return { nome: name, versao: version, licenca, textos: TEXTO_DE[name] ? [limpo(ler(TEXTO_DE[name]))] : textosDaPasta(join(RAIZ, pasta), licenca) };
}

function doRust() {
  const cargo = (...args) => execFileSync("cargo", args, { cwd: join(RAIZ, "src-tauri"), encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] });
  // Só o que fica no programa do Windows: nem o que ajuda a montá-lo, nem as peças de outros sistemas.
  const arvore = cargo("tree", "--locked", "--target", ALVO, "-e", "normal,no-proc-macro", "--prefix", "none", "-f", "{p}");
  const vao = new Set(arvore.split("\n").map((l) => /^(\S+) v(\S+)/.exec(l)).filter(Boolean).map((m) => `${m[1]} ${m[2]}`));
  const { packages } = JSON.parse(cargo("metadata", "--locked", "--format-version", "1", "--filter-platform", ALVO));
  const pastaDe = (p) => join(p.manifest_path, "..");
  return packages
    .filter((p) => p.source && vao.has(`${p.name} ${p.version}`))
    .map((p) => {
      const licenca = emOrdem(p.license ?? "");
      const de = TEXTO_DE[p.name];
      const textos = de?.includes("/") ? [limpo(ler(de))] : textosDaPasta(pastaDe(de ? packages.find((x) => x.name === de) : p), licenca);
      // A MPL pede que se diga onde está o código da peça.
      if (/MPL/.test(licenca)) textos.unshift(`Source code: https://crates.io/crates/${p.name}/${p.version}`);
      return { nome: p.name, versao: p.version, licenca, textos };
    });
}

function doPdfium() {
  const pasta = ["windows", "linux"].map((s) => join(RAIZ, "src-tauri/caixas/oficina/pdfium", s, "licencas")).find(existsSync);
  if (!pasta) throw new Error("falta o PDFium: rode antes node scripts/pdfium.mjs");
  const versao = /const VERSAO = "(\d+)"/.exec(ler("scripts/pdfium.mjs"))[1];
  return readdirSync(pasta).sort().flatMap((arquivo) => {
    if (NO_PDFIUM[arquivo] === undefined) throw new Error(`o PDFium trouxe uma peça nova: ${arquivo}. Ponha-a em NO_PDFIUM.`);
    if (!NO_PDFIUM[arquivo]) return [];
    const [nome, licenca, ...outros] = NO_PDFIUM[arquivo];
    return { nome, versao: nome === "PDFium" ? versao : "", licenca, textos: [arquivo, ...outros].map((a) => limpo(readFileSync(join(pasta, a), "utf8"))) };
  });
}

function avulsas() {
  const usadas = new Set(AVULSAS.map((a) => a.texto));
  for (const pasta of AS_DO_PDFJS) {
    for (const n of readdirSync(join(RAIZ, NO_PDFJS(pasta))).filter((x) => /^LICENSE/.test(x) && !/quickjs/i.test(x))) {
      if (!usadas.has(NO_PDFJS(`${pasta}/${n}`)) && NO_PDFJS(`${pasta}/${n}`) !== TROCADA) throw new Error(`o PDF.js trouxe uma peça nova: ${pasta}/${n}. Ponha-a em AVULSAS.`);
    }
  }
  return AVULSAS.map(({ nome, versao = "", licenca, texto }) => ({ nome, versao, licenca, textos: [limpo(ler(texto))] }));
}

async function principal() {
  const npm = [...new Set([...(await doBuild()), ...[...DO_TESSERACT, ...DO_DOCX].map((n) => `node_modules/${n}`)])].map(doNpm);
  const achadas = [...npm, ...doRust(), ...doPdfium(), ...avulsas()];
  const problemas = [];
  for (const p of achadas) {
    if (!p.textos.join("").trim()) problemas.push(`${p.nome} ${p.versao} (${p.licenca}): sem o texto da licença. Diga em TEXTO_DE de onde ele vem.`);
    if (!eLivre(p.licenca) && !PEDEM_ATENCAO[p.nome]) problemas.push(`${p.nome} ${p.versao}: a licença ${p.licenca || "(nenhuma)"} não está entre as da regra 5 do CLAUDE.md.`);
  }
  if (problemas.length) {
    console.error(`✗ A lista não foi refeita:\n${problemas.map((x) => `  - ${x}`).join("\n")}`);
    return 1;
  }
  const textos = [];
  const numeros = new Map();
  const numero = (texto) => {
    if (!numeros.has(texto)) numeros.set(texto, textos.push(texto) - 1);
    return numeros.get(texto);
  };
  const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt", { sensitivity: "base" }) || a.versao.localeCompare(b.versao, "pt", { numeric: true });
  const pecas = achadas.sort(porNome).map(({ nome, versao, licenca, textos: t }) => ({ nome, versao, licenca, textos: [...new Set(t.filter(Boolean))].map(numero) }));
  const linhas = (lista) => lista.map((x) => `    ${JSON.stringify(x)}`).join(",\n");
  writeFileSync(SAIDA, `{\n  "impressao": ${JSON.stringify(impressaoDasPecas())},\n  "pecas": [\n${linhas(pecas)}\n  ],\n  "textos": [\n${linhas(textos)}\n  ]\n}\n`);
  console.log(`✓ ${pecas.length} peças em ${relative(RAIZ, SAIDA)}. Pedem atenção: ${pecas.filter((p) => !eLivre(p.licenca)).map((p) => `${p.nome} (${p.licenca})`).join(", ") || "nenhuma"}.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await principal();
