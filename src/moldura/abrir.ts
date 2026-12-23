import { ponte, type ArquivoEscolhido } from "../ponte/index.ts";
import { abrirPdf, abrirPdfs } from "./abas.ts";

let escolhendo = false;

/** A janela do Windows para escolher um PDF, e a aba dele. Serve ao "+", ao Ctrl+O e ao botão "Abrir PDF…". */
export async function escolherEAbrir() {
  if (escolhendo) return;
  escolhendo = true;
  try {
    const escolhido = await ponte.escolherPdf();
    if (escolhido) abrirPdf(escolhido.caminho, escolhido.nome);
  } finally {
    escolhendo = false;
  }
}

/** Uma aba para cada um: o que veio de fora (dois cliques no Windows, "Abrir com"). */
export const abrirTodos = (arquivos: readonly ArquivoEscolhido[]) => abrirPdfs(arquivos);

/** O que a pessoa solta na janela. Vindo junto com PDFs, o resto fica de fora; sozinho, a aba diz que não é PDF. */
export function abrirArrastados(arquivos: readonly ArquivoEscolhido[]) {
  const pdfs = arquivos.filter((a) => /\.pdf$/i.test(a.nome));
  abrirTodos(pdfs.length ? pdfs : arquivos.slice(0, 1));
}
