// A PONTE entre a interface e o programa (Rust). A interface nunca chama o Tauri direto: chama a ponte.
// Fora do programa (no Chrome, com `npm run dev`), entra a ponte de mentira, que lê os PDFs de testes/pdfs.
//
// Um assunto novo ganha um arquivo novo aqui (`src/ponte/imprimir.ts`) e outro em `src-tauri/src/`, em vez de crescer este.
import { ponteDeMentira } from "./de-mentira.ts";
import { ponteDoTauri } from "./do-tauri.ts";

export interface ArquivoEscolhido {
  caminho: string;
  nome: string;
}

export interface Ponte {
  readonly noPrograma: boolean;
  escolherPdf(): Promise<ArquivoEscolhido | null>;
  lerArquivo(caminho: string): Promise<ArrayBuffer>;
  mostrarNaPasta(caminho: string): Promise<void>;
  abrirEndereco(endereco: string): Promise<void>;
}

export const ponte: Ponte = "__TAURI_INTERNALS__" in globalThis ? ponteDoTauri : ponteDeMentira;
