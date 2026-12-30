// ESCOLHER OS ARQUIVOS DE UMA FERRAMENTA: PDFs, imagens ou arquivos do Word, um ou vários.
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { nomeDo } from "./do-tauri.ts";
import { ponte, type ArquivoEscolhido } from "./index.ts";

export type TipoDeArquivo = "pdf" | "imagem" | "word";

/** Os mesmos de src-tauri/src/imagens.rs. */
export const IMAGENS = ["jpg", "jpeg", "png", "webp", "bmp"];
/** As do iPhone: dá para escolher, e o cartão diz que não entram. */
export const NAO_ENTRAM = ["heic", "heif"];

/** Os mesmos de src-tauri/src/word_em_pdf.rs. */
export const WORDS = ["docx", "docm", "doc"];

const TIPOS: Record<TipoDeArquivo, { nome: string; finais: string[]; ler?: string }> = {
  pdf: { nome: "PDF", finais: ["pdf"] },
  imagem: { nome: "Imagens", finais: [...IMAGENS, ...NAO_ENTRAM], ler: "ler_imagem" },
  word: { nome: "Word", finais: WORDS, ler: "ler_word" },
};
const finais = (tipo: TipoDeArquivo) => TIPOS[tipo].finais;

export const eDoTipo = (tipo: TipoDeArquivo, nome: string) => finais(tipo).some((f) => nome.toLowerCase().endsWith(`.${f}`));

/** Vazio se a pessoa desistiu. */
export async function escolherArquivos(tipo: TipoDeArquivo, varios: boolean): Promise<ArquivoEscolhido[]> {
  if (!ponte.noPrograma) return noNavegador(tipo, varios);
  const escolhidos = await open({ multiple: varios, filters: [{ name: TIPOS[tipo].nome, extensions: finais(tipo) }] });
  return [escolhidos ?? []].flat().map((caminho) => ({ caminho, nome: nomeDo(caminho) }));
}

/** Rejeita com "sumiu" quando o arquivo não está mais lá. */
export const lerArquivoDoTipo = (tipo: TipoDeArquivo, caminho: string): Promise<ArrayBuffer> => {
  const { ler } = TIPOS[tipo];
  return ler && ponte.noPrograma ? invoke<ArrayBuffer>(ler, { caminho }) : ponte.lerArquivo(caminho);
};

function noNavegador(tipo: TipoDeArquivo, varios: boolean): Promise<ArquivoEscolhido[]> {
  return new Promise((pronto) => {
    const campo = document.createElement("input");
    campo.type = "file";
    campo.multiple = varios;
    campo.accept = finais(tipo).map((f) => `.${f}`).join(",");
    campo.onchange = () => pronto([...campo.files!].map((f) => ({ caminho: URL.createObjectURL(f), nome: f.name })));
    campo.oncancel = () => pronto([]);
    campo.click();
  });
}
