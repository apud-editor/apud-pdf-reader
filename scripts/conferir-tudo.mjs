// Roda, na ordem, os passos que o Claude precisa ver passar antes de abrir um PR,
// e para no primeiro que falhar. Uso: npm run conferir-tudo
//
// Quando todos passam, grava um arquivo de marca (.conferir-tudo-ok, fora do git)
// com a identificação do commit testado. O gancho de .claude/hooks/antes-do-pr.mjs
// lê essa marca e só deixa abrir o PR se ela for do commit atual.
//
// Está em Node puro (sem bash) para funcionar igual no Windows, no Mac e no Linux.
// A lista dos passos mora SÓ aqui: o CLAUDE.md manda rodar este script, e o teste
// scripts/conferir-tudo.test.ts confere que ela cobre tudo o que o check "Testes" do GitHub roda.

import { execFileSync, spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const NOME_DA_MARCA = ".conferir-tudo-ok";

export const PASSOS = [
  { nome: "Montar a interface (build)", comando: "npm run build" },
  { nome: "Testes da interface", comando: "npm test" },
  { nome: "Buscar o PDFium", comando: "node scripts/pdfium.mjs" },
  { nome: "A janela na tela (Rust)", comando: "node scripts/testar-rust.mjs src-tauri/src/janela/caber.rs" },
  { nome: "O leitor padrão (Rust)", comando: "node scripts/testar-rust.mjs src-tauri/src/leitor_padrao/endereco.rs" },
  { nome: "As pastas do Início (Rust)", comando: "node scripts/testar-rust.mjs src-tauri/src/pastas/disco.rs" },
  { nome: "A atualização (Rust)", comando: "cargo test --manifest-path src-tauri/caixas/atualizacao/Cargo.toml" },
  { nome: "Gravação segura (Rust)", comando: "cargo test --manifest-path src-tauri/caixas/guarda/Cargo.toml" },
  { nome: "Oficina do PDF (Rust)", comando: "cargo test --manifest-path src-tauri/caixas/oficina/Cargo.toml" },
];

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");

const git = (...args) => execFileSync("git", args, { cwd: RAIZ, encoding: "utf8" }).trimEnd();
const mudancasSemCommit = () => git("status", "--porcelain");

const curto = (commit) => commit.slice(0, 7);

const minutos = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

function principal() {
  if (process.argv.includes("--listar")) {
    // Usado pelo teste, para comparar a lista com o check do GitHub.
    console.log(JSON.stringify({ marca: NOME_DA_MARCA, passos: PASSOS }));
    return 0;
  }

  // Uma marca antiga nunca pode sobreviver a uma nova rodada.
  rmSync(join(RAIZ, NOME_DA_MARCA), { force: true });

  let commit;
  let sujo;
  try {
    commit = git("rev-parse", "HEAD");
    sujo = mudancasSemCommit();
  } catch {
    console.error("✗ Não consegui ler o git deste repositório. Rode este comando dentro da pasta do leitor.");
    return 1;
  }
  if (sujo) {
    const arquivos = sujo.split("\n").length;
    console.error(
      `✗ Há ${arquivos} arquivo(s) com mudanças sem commit. A marca diz "estes testes passaram neste commit", ` +
        "e isso só é verdade com tudo salvo num commit.\n" +
        "  Faça o commit e rode npm run conferir-tudo de novo.",
    );
    return 1;
  }

  console.log(`Conferindo o commit ${curto(commit)}: ${PASSOS.length} passos, na ordem; paro no primeiro que falhar.\n`);
  const inicio = Date.now();
  for (const [i, passo] of PASSOS.entries()) {
    console.log(`\n━━ Passo ${i + 1} de ${PASSOS.length}: ${passo.nome}  (${passo.comando})\n`);
    const t = Date.now();
    // shell: true faz o "npm" e o "cargo" funcionarem também no Windows.
    const r = spawnSync(passo.comando, { cwd: RAIZ, shell: true, stdio: "inherit" });
    if (r.status !== 0) {
      console.error(
        `\n✗ O passo ${i + 1} falhou (${passo.nome}${r.status === null ? "" : `, código ${r.status}`}). ` +
          `Parei aqui: ${PASSOS.length - i - 1} passo(s) não rodaram e a marca não foi gravada.\n` +
          "  Corrija, faça commit e rode npm run conferir-tudo de novo.",
      );
      return 1;
    }
    console.log(`\n✓ Passo ${i + 1} passou (${minutos(Date.now() - t)}).`);
  }

  // Os testes não podem ter mexido no commit nem deixado arquivos soltos: senão a marca mentiria.
  let depois;
  try {
    depois = { commit: git("rev-parse", "HEAD"), sujo: mudancasSemCommit() };
  } catch {
    depois = { commit: "", sujo: "?" };
  }
  if (depois.commit !== commit || depois.sujo) {
    console.error(
      "\n✗ Todos os passos passaram, mas o commit mudou ou os testes mexeram em arquivos do repositório:\n" +
        `${depois.sujo || "(o commit mudou)"}\n` +
        "  Não gravei a marca.\n" +
        "  Esses arquivos devem entrar no commit ou no .gitignore.",
    );
    return 1;
  }

  writeFileSync(join(RAIZ, NOME_DA_MARCA), JSON.stringify({ commit, conferidoEm: new Date().toISOString(), passos: PASSOS.length }, null, 2) + "\n");
  console.log(`\n✓ Tudo passou em ${minutos(Date.now() - inicio)}. Marca gravada para o commit ${curto(commit)}: já pode abrir o PR.`);
  return 0;
}

// Só roda quando chamado como comando; quem importa este arquivo só pega a lista.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = principal();
}
