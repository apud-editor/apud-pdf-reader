// O que as provas no Windows do GitHub têm em comum: falar com o Windows e com o programa instalado, e anotar o que falhou.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";

/** Por onde a prova entra no programa aberto. */
export const PORTA = 9333;
export const NOME = "Apud PDF Reader";
export const EXE = "apud-pdf-reader.exe";
export const instalado = () => join(process.env.LOCALAPPDATA!, NOME, EXE);

/** No PowerShell que vem com o Windows, o do computador das pessoas. O GitHub usa outro, e o caminho dos módulos dele não serve aqui. */
export const powershell = (linhas: string) =>
  execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"; ${linhas}`], { encoding: "utf8", env: { ...process.env, PSModulePath: undefined } }).trim();
export const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function ate<T>(oQue: string, f: () => T | Promise<T>, prazo = 60_000): Promise<NonNullable<T>> {
  const fim = Date.now() + prazo;
  let ultimo: unknown;
  for (;;) {
    try {
      const v = await f();
      if (v) return v;
    } catch (e) {
      ultimo = e;
    }
    if (Date.now() > fim) throw new Error(`não aconteceu a tempo: ${oQue}${ultimo instanceof Error ? ` (${ultimo.message})` : ""}`);
    await espera(100);
  }
}

export async function entrar(): Promise<Page> {
  const navegador = await ate("a janela do programa responder", () => chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`));
  const pagina = await ate("a página do programa", () => navegador.contexts().flatMap((c) => c.pages())[0]);
  pagina.setDefaultTimeout(30_000);
  await pagina.waitForSelector("[role=tab]");
  return pagina;
}
/** Derruba o programa, como numa queda. Se não há nenhum aberto, o PowerShell diria que falhou: daí o "exit 0". */
export async function derrubar(): Promise<void> {
  const nome = EXE.replace(".exe", "");
  powershell(`Get-Process ${nome} -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; exit 0`);
  await ate("o programa sair", () => powershell(`@(Get-Process ${nome} -ErrorAction SilentlyContinue).Count; exit 0`) === "0", 15_000);
}
export const botao = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();

let falhas = 0;
export function conferir(oQue: string, certo: boolean, porque = "") {
  console.log(`  ${certo ? "ok     " : "FALHOU "} ${oQue}${certo || !porque ? "" : `\n          ${porque}`}`);
  if (!certo) falhas++;
}
export function semFalhas(): void {
  if (falhas) throw new Error(`${falhas} conferência(s) falharam`);
}
