import type { Ponte } from "./index.ts";

/** Só para o navegador. `?pdf=senha.pdf` no endereço escolhe outro PDF de prova. */
export const ponteDeMentira: Ponte = {
  noPrograma: false,
  async escolherPdf() {
    const nome = new URLSearchParams(location.search).get("pdf") ?? "horta.pdf";
    return { caminho: `/testes/pdfs/${nome}`, nome };
  },
  async lerArquivo(caminho) {
    const r = await fetch(caminho);
    if (!r.ok) throw new Error(`Não achei ${caminho}`);
    return r.arrayBuffer();
  },
  async mostrarNaPasta(caminho) {
    console.info("mostrar na pasta:", caminho);
  },
  async abrirEndereco(endereco) {
    console.info("abrir:", endereco);
  },
};
