// Compila e roda os testes de um arquivo Rust sozinho, sem o resto do programa: só serve para os que usam apenas a
// biblioteca do próprio Rust. O binário de teste do programa inteiro não abre no Windows, e no Linux pediria o WebKit.
// Uso: node scripts/testar-rust.mjs src-tauri/src/pastas/disco.rs

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pasta = mkdtempSync(join(tmpdir(), "testar-rust-"));
const programa = join(pasta, "teste.exe");
const roda = (comando, argumentos) => spawnSync(comando, argumentos, { stdio: "inherit" }).status ?? 1;

const falhou = roda("rustc", ["--edition", "2021", "--test", process.argv[2], "-o", programa]) || roda(programa, []);
rmSync(pasta, { recursive: true, force: true });
process.exit(falhou);
