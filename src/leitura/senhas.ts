// A SENHA DOS PDFs ABERTOS, para a ferramenta que vier a seguir não pedir de novo o que a pessoa acabou de escrever.
// Vale também ao contrário: a que se escreveu numa ferramenta serve para a aba que ela abre. Fica só na memória, e só
// enquanto a aba está aberta.
const sabidas = new Map<string, string>();

export const senhaDe = (caminho: string) => sabidas.get(caminho);

/** Devolve como esquecer. */
export function lembrarSenha(caminho: string, senha: string): () => void {
  sabidas.set(caminho, senha);
  return () => void sabidas.delete(caminho);
}
