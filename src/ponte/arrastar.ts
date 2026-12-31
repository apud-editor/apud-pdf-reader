// ARRASTAR PARA A JANELA: os arquivos que a pessoa solta em cima do programa.
// No programa, quem avisa é o Tauri, que dá o caminho de cada arquivo. No navegador (`npm run dev`) não há caminho:
// o arquivo vira um endereço `blob:`, que a ponte de mentira também sabe ler.
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { nomeDo } from "./do-tauri.ts";
import { ponte, type ArquivoEscolhido } from "./index.ts";

/** Em que ponto da janela, em pixels da tela do programa. */
export interface Ponto {
  x: number;
  y: number;
}
type Ouvinte = (arquivos: ArquivoEscolhido[], onde: Ponto) => void;

function doPrograma(ouvinte: Ouvinte): () => void {
  let ouvindo = true;
  const parar = getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (!ouvindo || payload.type !== "drop" || !payload.paths.length) return;
    // O Windows conta em pontos da tela dele: com tudo a 150%, há um e meio em cada pixel daqui.
    const { x, y } = payload.position.toLogical(devicePixelRatio);
    ouvinte(payload.paths.map((caminho) => ({ caminho, nome: nomeDo(caminho) })), { x, y });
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
      if (arquivos.length) ouvinte(arquivos, { x: e.clientX, y: e.clientY });
    },
    { signal },
  );
  return () => parar.abort();
}

/** Devolve como parar de ouvir. */
export const aoArrastarArquivos = (ouvinte: Ouvinte): (() => void) => (ponte.noPrograma ? doPrograma : doNavegador)(ouvinte);

/** Avisa quando arquivos entram na janela, ainda na mão da pessoa, e quando saem ou são soltos. Devolve como parar. */
export function aoPassarArquivos(aviso: (porCima: boolean) => void): () => void {
  if (ponte.noPrograma) {
    let ouvindo = true;
    const parar = getCurrentWebview().onDragDropEvent(({ payload }) => {
      // Depois de entrar vêm muitos "over", iguais.
      if (ouvindo && payload.type !== "over") aviso(payload.type === "enter");
    });
    parar.catch((erro) => console.error("arrastar:", erro));
    return () => {
      ouvindo = false;
      void parar.then((para) => para());
    };
  }
  const parar = new AbortController();
  const { signal } = parar;
  window.addEventListener("dragenter", (e) => e.dataTransfer?.types.includes("Files") && aviso(true), { signal });
  // Sem `relatedTarget`, saiu da janela, e não só de uma peça para outra.
  window.addEventListener("dragleave", (e) => !e.relatedTarget && aviso(false), { signal });
  window.addEventListener("drop", () => aviso(false), { signal });
  return () => parar.abort();
}
