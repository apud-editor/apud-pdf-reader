// O QUE SE PERDERIA SE O PROGRAMA FECHASSE AGORA para se atualizar. No Windows, instalar encerra o programa na hora, sem a
// pergunta que ele faz ao fechar a janela: por isso quem tem algo da pessoa que não se grava sozinho diz aqui.
//
// Uso: `impedeDeAtualizar(() => (mesa.mudou() ? "Falta salvar as páginas que você organizou." : null))`. A frase é inteira,
// com ponto, e diz à pessoa o que falta. Devolve como sair da lista.

type Diz = () => string | null;
const quem = new Set<Diz>();

export function impedeDeAtualizar(diz: Diz): () => void {
  quem.add(diz);
  return () => void quem.delete(diz);
}

/** Enquanto a promessa não termina, a atualização não começa. Devolve a mesma promessa. */
export function semInterromper<T>(frase: string, trabalho: Promise<T>): Promise<T> {
  const soltar = impedeDeAtualizar(() => frase);
  trabalho.then(soltar, soltar);
  return trabalho;
}

/** Uma janela com campos (o nome de uma cópia, por exemplo) some com o programa, e o que está escrito nela também. */
const JANELA_COM_CAMPOS = '[role="dialog"][aria-modal="true"] :is(input, textarea)';

/** A frase do primeiro impedimento, ou nulo. */
export function oQueImpede(): string | null {
  for (const diz of quem) {
    const frase = diz();
    if (frase) return frase;
  }
  return document.querySelector(JANELA_COM_CAMPOS) ? "Falta terminar o que está na janela aberta." : null;
}
