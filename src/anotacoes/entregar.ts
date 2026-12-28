// O QUE AINDA ESTÁ NA MÃO DA PESSOA. Um comentário só chega à loja quando ela para de escrever ou sai do campo. Quem vai
// salvar ou fechar pede antes: `entregarTudo()`.
type Entrega = (terminou: boolean) => void;
const quem = new Set<Entrega>();

/** Este campo tem algo que pode não ter chegado à loja. Devolve como sair da lista. */
export function entregar(faz: Entrega): () => void {
  quem.add(faz);
  return () => void quem.delete(faz);
}

/** `terminou`: o campo vai sair da tela. Se não, ela continua escrevendo nele. */
export const entregarTudo = (terminou: boolean) => [...quem].forEach((faz) => faz(terminou));
