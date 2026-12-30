import type { Ponto } from "../ponte/arrastar.ts";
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

/** Uma aba para cada um. */
export const abrirTodos = (arquivos: readonly ArquivoEscolhido[]) => abrirPdfs(arquivos);

/** Se este é o PDF que alguém espera: o que a pessoa foi assinar no site do gov.br, por exemplo. */
type EEle = (arquivo: ArquivoEscolhido) => Promise<boolean>;
const esperando = new Set<EEle>();

/** Enquanto se espera um PDF, ele pode chegar também com dois cliques no Windows. Quem não é ele se abre como sempre. Devolve como parar. */
export function esperarDeFora(eEle: EEle): () => void {
  esperando.add(eEle);
  return () => void esperando.delete(eEle);
}

/** O que o Windows manda abrir. O que alguém espera não ganha aba: quem espera cuida dele. */
export function abrirDeFora(arquivos: readonly ArquivoEscolhido[]) {
  if (!esperando.size) return abrirTodos(arquivos);
  const ficaCom = async (arquivo: ArquivoEscolhido) => {
    for (const eEle of esperando) if (await eEle(arquivo).catch(() => false)) return true;
    return false;
  };
  void Promise.all(arquivos.map(ficaCom)).then((dela) => {
    const outros = arquivos.filter((_, i) => !dela[i]);
    if (outros.length) abrirTodos(outros);
  });
}

type Recebe = (arquivos: readonly ArquivoEscolhido[], onde?: Ponto) => boolean;
const donos = new Set<Recebe>();

/**
 * A tela que está na frente fica com o que a pessoa soltar (uma ferramenta). `recebe` devolve `false` quando não era com
 * ela, e então os PDFs abrem em abas. Devolve como parar.
 */
export function receberArrastados(recebe: Recebe): () => void {
  donos.add(recebe);
  return () => void donos.delete(recebe);
}

/** O que a pessoa solta na janela. Vindo junto com PDFs, o resto fica de fora; sozinho, a aba diz que não é PDF. */
export function abrirArrastados(arquivos: readonly ArquivoEscolhido[], onde?: Ponto) {
  if ([...donos].some((recebe) => recebe(arquivos, onde))) return;
  const pdfs = arquivos.filter((a) => /\.pdf$/i.test(a.nome));
  abrirDeFora(pdfs.length ? pdfs : arquivos.slice(0, 1));
}
