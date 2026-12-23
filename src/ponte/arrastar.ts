// ARRASTAR PARA A JANELA: os arquivos que a pessoa solta em cima do programa.
// No programa, quem avisa é o Tauri, que dá o caminho de cada arquivo. No navegador (`npm run dev`) não há caminho:
// o arquivo vira um endereço `blob:`, que a ponte de mentira também sabe ler.
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { nomeDo } from "./do-tauri.ts";
import { ponte, type ArquivoEscolhido } from "./index.ts";

type Ouvinte = (arquivos: ArquivoEscolhido[]) => void;

function doPrograma(ouvinte: Ouvinte): () => void {
  let ouvindo = true;
  const parar = getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (ouvindo && payload.type === "drop" && payload.paths.length) ouvinte(payload.paths.map((caminho) => ({ caminho, nome: nomeDo(caminho) })));
  });
  parar.catch((erro) => console.error("arrastar:", erro));
  return () => {
    ouvindo = false;
    void parar.then((para) => para());
  };
}

function doNavegador(ouvinte: Ouvinte): () => void {
  const parar = new AbortController();
  const { signal } = parar;
  const temArquivo = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
  // Sem isto o navegador abre o arquivo no lugar do programa.
  window.addEventListener("dragover", (e) => temArquivo(e) && e.preventDefault(), { signal });
  window.addEventListener(
    "drop",
    (e) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      const arquivos = [...e.dataTransfer!.files].map((f) => ({ caminho: URL.createObjectURL(f), nome: f.name }));
      if (arquivos.length) ouvinte(arquivos);
    },
    { signal },
  );
  return () => parar.abort();
}

/** Devolve como parar de ouvir. */
export const aoArrastarArquivos = (ouvinte: Ouvinte): (() => void) => (ponte.noPrograma ? doPrograma : doNavegador)(ouvinte);
