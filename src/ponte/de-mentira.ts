import type { Ponte } from "./index.ts";

/** Os PDFs de prova assinados moram junto do que os verifica. */
export const PASTA_DOS_ASSINADOS = "/src-tauri/caixas/oficina/src/verificar/prova/";
/** O nome de um deles, ou o do que a pessoa "assinou no site": a cópia, que fica só na memória. Nulo para qualquer outro PDF. */
export function assinadoDeProva(caminho: string): string | null {
  if (caminho.startsWith("blob:")) return /\(assinado\)[^/]*$/.test(caminho) ? "govbr" : null;
  return caminho.startsWith(PASTA_DOS_ASSINADOS) ? caminho.slice(PASTA_DOS_ASSINADOS.length).replace(/\.pdf$/, "") : null;
}

/** Só para o navegador. `?pdf=senha.pdf` no endereço escolhe outro PDF de prova, e `?pdf=assinados/duas.pdf`, um assinado. */
export const ponteDeMentira: Ponte = {
  noPrograma: false,
  async escolherPdf() {
    const nome = new URLSearchParams(location.search).get("pdf") ?? "horta.pdf";
    const assinado = nome.match(/^assinados\/(.*)/)?.[1];
    return assinado ? { caminho: PASTA_DOS_ASSINADOS + assinado, nome: assinado } : { caminho: `/testes/pdfs/${nome}`, nome };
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
