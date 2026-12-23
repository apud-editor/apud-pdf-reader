/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { pastasDoPdfjs } from "./src/leitura/motor/pastas.ts";

const versao: string = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;

// A interface é uma página comum: o Tauri a põe numa janela de programa, e o mesmo código abre no navegador,
// com a ponte de mentira (src/ponte), para conferir as telas num Chrome de verdade.
export default defineConfig({
  plugins: [react(), pastasDoPdfjs()],
  define: { __VERSAO__: JSON.stringify(versao), __INSTALADOR__: JSON.stringify(process.env.LEITOR_INSTALADOR ?? "") },
  clearScreen: false,
  build: { chunkSizeWarningLimit: 2000, target: "es2022" },
  worker: { format: "es" },
  server: { port: 1430, strictPort: true },
  test: { testTimeout: 30_000, environment: "jsdom", include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"] },
});
