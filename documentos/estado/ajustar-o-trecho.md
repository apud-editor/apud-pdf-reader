# Ajustar o trecho já marcado

Pedido do Francisco (02/01/2027): mudar de onde até onde vai um grifo já feito, como outros leitores deixam. Fotos: [claro](ajustar-o-trecho-fotos/claro.webp) e [escuro](ajustar-o-trecho-fotos/escuro.webp).

## O que existe
- Com o cartão de um trecho aberto (grifo, sublinhado ou só comentado), há uma **alça** em cada ponta (`Alcas.tsx`). Puxar muda onde ele começa ou acaba, também de uma página para a outra, com as folhas rolando. Esc no meio desiste.
- **Só com o teclado:** com o foco no trecho, Shift e as setas mudam o fim; Ctrl, Shift e as setas, o começo.
- `ajuste.ts` tem as regras das pontas; `ajustar`, em `gestos.ts`, o que fica na loja. Enquanto se puxa, o que se vê está em `sessao.puxada`, e a loja só muda no fim: cada puxada é um passo do desfazer.
- `letrasDoTrecho` (`trecho.ts`) acha as letras embaixo de um trecho marcado, também no texto inclinado: é a volta de `faixas`.
- A gravação no PDF é a mesma de trocar a cor. A prova da oficina ganhou a mudança de lugar do trecho.

## Decisões tomadas sem o Francisco
- O desenho das alças (refeito a pedido do Francisco): uma haste fina na beirada do trecho e a mesma bolinha das cores do cartão, na cor da marca. No sublinhado e no só comentado, cinza. Com o mouse em cima, a bolinha fica cheia.
- Com as alças à vista, o grifo não escurece, o pontinho do comentário dá lugar à alça do fim, e o cartão fica 16 px abaixo do trecho, para não a cobrir.
- A palavra da ponta vai inteira, como ao grifar. A outra ponta não se mexe, e o trecho nunca some: sobra a palavra dela.
- O cartão some enquanto se puxa, para não cobrir o texto, e volta com o que estava escrito.
- Puxado por cima de outro grifo, ele toma o lugar do outro e fica com os dois comentários, como ao grifar por cima. Os que já se cruzavam continuam. O trecho só comentado não toma o lugar de ninguém.
- O grifo de outro programa não tem alças: ele se apaga, mas não muda, como já era.

## O que mudou fora de `src/anotacoes/pagina`
- `src/anotacoes/area/arrastar.ts`: `entreFolhas`, para a rolagem não parar no fim da folha.
- `src/leitura/texto/`: `posicaoEm` e `antes` (`selecao.ts`) e `naLinha` (`linhas.ts`) agora se usam de fora.

## Para quem mexer depois
- Passar de uma página para duas troca o código da anotação (`abc` vira `abc~1` e `abc~2`), e as respostas passam para o código novo.
- Um acento solto em cima de uma letra, nas fórmulas, ocupa o mesmo lugar que ela: as letras achadas podem incluir o acento.

## Não conferido
- No Windows: o dedo e a caneta nas alças, e o Narrador.
