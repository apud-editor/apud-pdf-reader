// Gancho (hook) do Claude Code: roda ANTES de uma chamada à ferramenta de terminal
// (Bash ou PowerShell) e barra a abertura de um PR (`gh pr create` ou `gh api …/pulls`) se os testes não passaram no commit atual.
// Configurado em .claude/settings.json. Não roda teste nenhum: só lê a marca que o
// `npm run conferir-tudo` grava (scripts/conferir-tudo.mjs).
//
// Protocolo (documentação oficial dos ganchos): o Claude Code manda um JSON pela entrada padrão
// (tool_name, tool_input.command, cwd). Saída 0 = nada a opor; saída 2 = bloqueia, e o que
// estiver na saída de erro (stderr) volta para o Claude como o motivo.
//
// Este arquivo é independente de propósito (não importa nada do projeto): se um import
// quebrasse, o gancho falharia justamente no dia em que ele precisa funcionar.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Igual a NOME_DA_MARCA de scripts/conferir-tudo.mjs; o teste confere que os dois combinam.
const NOME_DA_MARCA = ".conferir-tudo-ok";
const PEDIDO = "rode npm run conferir-tudo antes de abrir o PR";

// Os dois jeitos de abrir um PR com o gh:
//  1. `gh pr create` (vale no Claude Code do computador);
//  2. `gh api repos/<dono>/<repo>/pulls` com POST (o que o Claude usa nas sessões na nuvem, onde o
//     `gh pr create` é recusado pelo GitHub GraphQL: o próprio erro manda usar este).
// Só conta quando o `gh` está no começo de um comando: depois de ;, &&, ||, |, quebra de linha, ( ,
// `$(`, crase, ou dentro de `bash -c "..."`. Aceita variáveis na frente (FOO=1 gh ...) e opções globais
// do gh antes do "pr" ou do "api" (gh --repo a/b pr create). Falar disso numa mensagem de commit ou num
// echo não conta: ali o gh não está no começo de um comando.
const COMECO = String.raw`(?:^|[;&|\n(\x60]|\$\(|\b(?:bash|sh|zsh)\s+-c\s+["'])\s*`;
const VARIAVEIS = String.raw`(?:[A-Za-z_]\w*=\S*\s+)*`;
const OPCOES_DO_GH = String.raw`(?:-{1,2}[\w-]+(?:=\S+)?\s+(?:[^-\s]\S*\s+)?)*`;
const ABRE_PR = new RegExp(`${COMECO}${VARIAVEIS}gh(?:\\.exe)?\\s+${OPCOES_DO_GH}pr\\s+create\\b`);
const GH_API = new RegExp(`${COMECO}${VARIAVEIS}gh(?:\\.exe)?\\s+${OPCOES_DO_GH}api\\s+`, "g");
// O endereço da lista de PRs (e só ele): repos/dono/repo/pulls, sem /12 nem /12/comments depois.
const ENDERECO_DOS_PRS = /(?:^|[\s"'=])\/?repos\/[^/\s"']+\/[^/\s"']+\/pulls(?=$|[\s"'])/;

// Corta o comando no primeiro ; & | ou quebra de linha que não esteja dentro de aspas.
function ateOFimDoComando(texto) {
  let aspas = "";
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === aspas) aspas = "";
    } else if (c === '"' || c === "'") {
      aspas = c;
    } else if (c === ";" || c === "&" || c === "|" || c === "\n") {
      return texto.slice(0, i);
    }
  }
  return texto;
}

// `gh api` cria PR quando o endereço é o da lista de PRs e o método é POST: dito com -X/--method,
// ou, sem isso, o gh usa POST quando há campos (-f, -F, --field, --raw-field, --input).
function criaPRPelaApi(comando) {
  for (const m of comando.matchAll(GH_API)) {
    const resto = ateOFimDoComando(comando.slice(m.index + m[0].length));
    if (!ENDERECO_DOS_PRS.test(resto)) continue;
    const metodo = resto.match(/(?:^|\s)(?:-X|--method)(?:\s+|=)["']?([A-Za-z]+)/);
    if (metodo) {
      if (metodo[1].toUpperCase() === "POST") return true;
    } else if (/(?:^|\s)(?:-f|-F|--field|--raw-field|--input)(?:\s|=|\S)/.test(resto)) {
      return true;
    }
  }
  return false;
}

export const abreOPR = (comando) => ABRE_PR.test(comando) || criaPRPelaApi(comando);

const curto = (commit) => String(commit).slice(0, 7);

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// Devolve a lista de problemas (vazia = pode abrir o PR).
export function problemasAntesDoPR(cwd) {
  const raiz = git(cwd, "rev-parse", "--show-toplevel");
  const head = git(raiz, "rev-parse", "HEAD");
  const sujos = git(raiz, "status", "--porcelain").split("\n").filter(Boolean);
  const problemas = [];

  const caminho = join(raiz, NOME_DA_MARCA);
  if (!existsSync(caminho)) {
    problemas.push("Os testes ainda não rodaram aqui: a marca de que passaram não existe.");
  } else {
    let marca;
    try {
      marca = JSON.parse(readFileSync(caminho, "utf8"));
    } catch {
      marca = null;
    }
    if (!marca || typeof marca.commit !== "string") {
      problemas.push("A marca dos testes está ilegível.");
    } else if (marca.commit !== head) {
      problemas.push(`Os testes passaram em outro commit (${curto(marca.commit)}); o commit atual é ${curto(head)}.`);
    }
  }
  if (sujos.length) {
    const exemplos = sujos.slice(0, 3).map((l) => l.trim()).join(", ");
    problemas.push(`Há ${sujos.length} arquivo(s) com mudanças sem commit (${exemplos}${sujos.length > 3 ? ", …" : ""}).`);
  }
  return problemas;
}

function principal() {
  let entrada;
  try {
    entrada = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return 0; // Sem entrada legível não há comando para julgar.
  }
  const comando = entrada?.tool_input?.command;
  if (typeof comando !== "string" || !abreOPR(comando)) return 0;

  // A partir daqui é um PR de verdade: qualquer falha do gancho BLOQUEIA (nunca deixa passar sem conferir).
  let problemas;
  try {
    problemas = problemasAntesDoPR(entrada.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  } catch (erro) {
    problemas = [`Não consegui conferir o git (${String(erro?.message ?? erro).split("\n")[0]}).`];
  }
  if (problemas.length === 0) return 0;

  console.error(
    `PR bloqueado: ${PEDIDO}.\n` +
      problemas.map((p) => `- ${p}`).join("\n") +
      "\nDepois de commitar tudo e rodar o npm run conferir-tudo até o fim (ele grava a marca), abra o PR de novo.",
  );
  return 2;
}

process.exitCode = principal();
