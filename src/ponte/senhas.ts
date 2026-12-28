// COLOCAR E TIRAR A SENHA (src-tauri/src/senhas.rs). Devolve o PDF novo; quem salva é o molde das ferramentas. As senhas só
// passam: não ficam guardadas aqui nem vão em erro nenhum.
import { noDiscoComoNaTela } from "./como-na-tela.ts";
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";

export interface ComOutraSenha {
  pdf: Uint8Array;
  /** `false`: algo que a pessoa anotou não pôde vir. */
  comAnotacoes: boolean;
}

/** Tudo aqui rejeita com ErroDaOficina. */
export interface Senhas {
  /** `senha`: a que o PDF já tem, ou vazia. */
  colocar(caminho: string, senha: string, nova: string, parar: AbortSignal): Promise<ComOutraSenha>;
  /** Tira também o que quem fez o PDF proibiu (mudar, imprimir). */
  tirar(caminho: string, senha: string, parar: AbortSignal): Promise<ComOutraSenha>;
}

async function fazer(comando: string, caminho: string, senhas: Record<string, string>, parar: AbortSignal): Promise<ComOutraSenha> {
  const naTela = await noDiscoComoNaTela(caminho, parar);
  const id = crypto.randomUUID();
  const cancelar = () => void chamar("cancelar_senha", { id }).catch(console.error);
  parar.addEventListener("abort", cancelar, { once: true });
  try {
    return { pdf: new Uint8Array(await chamar<ArrayBuffer>(comando, { id, caminho: naTela.caminho, ...senhas })), comAnotacoes: naTela.completo };
  } finally {
    parar.removeEventListener("abort", cancelar);
    await naTela.largar();
  }
}

const doPrograma: Senhas = {
  colocar: (caminho, senha, nova, parar) => fazer("colocar_senha", caminho, { senha, nova }, parar),
  tirar: (caminho, senha, parar) => fazer("tirar_senha", caminho, { senha }, parar),
};

/** No navegador não há oficina: colocar devolve o mesmo PDF, e tirar, a horta, que é `senha.pdf` sem a senha. */
const deMentira: Senhas = {
  colocar: async (caminho) => ({ pdf: new Uint8Array(await ponte.lerArquivo(caminho)), comAnotacoes: true }),
  tirar: async () => ({ pdf: new Uint8Array(await ponte.lerArquivo("/testes/pdfs/horta.pdf")), comAnotacoes: true }),
};

export const senhas: Senhas = ponte.noPrograma ? doPrograma : deMentira;
