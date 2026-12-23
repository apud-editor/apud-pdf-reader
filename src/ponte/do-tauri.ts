import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import type { Ponte } from "./index.ts";

export const nomeDo = (caminho: string) => caminho.split(/[\\/]/).pop() ?? caminho;

export const ponteDoTauri: Ponte = {
  noPrograma: true,
  async escolherPdf() {
    const caminho = await open({ multiple: false, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    return typeof caminho === "string" ? { caminho, nome: nomeDo(caminho) } : null;
  },
  lerArquivo: (caminho) => invoke<ArrayBuffer>("ler_arquivo", { caminho }),
  mostrarNaPasta: (caminho) => revealItemInDir(caminho),
  abrirEndereco: (endereco) => openUrl(endereco),
};
