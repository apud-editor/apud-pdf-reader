// Baixa o PDFium pronto, sempre a mesma versão, e confere o código (SHA-256) antes de usar. Uso: node scripts/pdfium.mjs
//
// O PDFium é a peça que mexe nos PDFs (documentos/consulta/motor.md). Não fica no repositório por ser grande (8 MB).
// Quem o monta é o projeto https://github.com/bblanchon/pdfium-binaries; é a montagem sem JavaScript (sem V8).
//
// PARA TROCAR DE VERSÃO: mude VERSAO e os dois códigos aqui, e a versão da `pdfium-render` em
// src-tauri/caixas/oficina/Cargo.toml, que tem de conhecer essa versão (os `pdfium_NNNN` dela). Rode os testes da oficina.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const VERSAO = "8179";
const PECAS = {
  win32: {
    pasta: "windows",
    pacote: "pdfium-win-x64.tgz",
    sha256: "836a77c9053f624839c66010cddea7b675628a36b8831d2330178bb169d241b6",
    peca: "bin/pdfium.dll",
  },
  linux: {
    pasta: "linux",
    pacote: "pdfium-linux-x64.tgz",
    sha256: "b4766a6bf2856efbcc6c3cc7d6ae9022bdc6bb36ddc1acdd92d1f1873f773f4b",
    peca: "lib/libpdfium.so",
  },
};

/** Os arquivos de dentro de um .tar: nome e conteúdo. */
function* arquivosDoTar(tar) {
  for (let i = 0; i + 512 <= tar.length && tar[i] !== 0; ) {
    const texto = (de, ate) => tar.toString("latin1", i + de, i + ate).split("\0")[0];
    const tamanho = parseInt(texto(124, 136), 8);
    if (texto(156, 157) === "0" || texto(156, 157) === "") yield { nome: texto(0, 100).replace(/^\.\//, ""), conteudo: tar.subarray(i + 512, i + 512 + tamanho) };
    i += 512 + Math.ceil(tamanho / 512) * 512;
  }
}

const daqui = PECAS[process.platform];
if (!daqui || process.arch !== "x64") {
  console.error(`✗ Não há PDFium combinado para ${process.platform} ${process.arch}. O leitor é montado no Windows e testado no Linux.`);
  process.exit(1);
}

const pastas = join(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "caixas", "oficina", "pdfium");
const destino = join(pastas, daqui.pasta);
const etiqueta = `${VERSAO} ${daqui.sha256}\n`;
const recibo = join(destino, "VERSAO");

if (existsSync(recibo) && readFileSync(recibo, "utf8") === etiqueta) {
  console.log(`✓ O PDFium ${VERSAO} já está aqui.`);
  process.exit(0);
}

mkdirSync(pastas, { recursive: true });
const obra = mkdtempSync(join(pastas, "baixando-"));
try {
  const pacote = join(obra, daqui.pacote);
  const endereco = `https://github.com/bblanchon/pdfium-binaries/releases/download/chromium%2F${VERSAO}/${daqui.pacote}`;
  // O curl já vem no Windows e no Linux, e respeita o proxy de quem tem um.
  execFileSync("curl", ["-fsSL", "--retry", "3", "-o", pacote, endereco], { stdio: "inherit" });
  const bytes = readFileSync(pacote);
  const achado = createHash("sha256").update(bytes).digest("hex");
  if (achado !== daqui.sha256) throw new Error(`o código não confere.\n  Esperado: ${daqui.sha256}\n  Baixado:  ${achado}`);

  const pronto = join(obra, "pronto");
  mkdirSync(join(pronto, "licencas"), { recursive: true });
  for (const { nome, conteudo } of arquivosDoTar(gunzipSync(bytes))) {
    if (nome === daqui.peca) writeFileSync(join(pronto, basename(nome)), conteudo);
    // As licenças vão junto com o programa: é o que elas pedem.
    if (nome === "LICENSE" || nome.startsWith("licenses/")) writeFileSync(join(pronto, "licencas", basename(nome)), conteudo);
  }
  if (!existsSync(join(pronto, basename(daqui.peca)))) throw new Error(`não achei ${daqui.peca} dentro do pacote.`);
  writeFileSync(join(pronto, "VERSAO"), etiqueta);
  rmSync(destino, { recursive: true, force: true });
  renameSync(pronto, destino);
  console.log(`✓ PDFium ${VERSAO} pronto em ${destino}`);
} catch (e) {
  console.error(`✗ O PDFium não foi instalado: ${e.message}`);
  process.exitCode = 1;
} finally {
  rmSync(obra, { recursive: true, force: true });
}
