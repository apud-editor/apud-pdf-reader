import { ponte } from "../ponte/index.ts";
import { abrirPdf } from "./abas.ts";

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
