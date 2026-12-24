# Correção · A primeira vez com a barra lateral

Fotos: [claro](primeira-vez-fotos/claro.webp), [escuro](primeira-vez-fotos/escuro.webp). Para ver aqui: `npm run dev` e abrir `/`.

## O que mudou em relação ao protótipo, e por quê
A foto `ler-07-PrimeiraVez.webp` e os registros 1a e 2d mostram a primeira vez na largura toda. O Francisco aprovou mostrar a barra lateral também ali: ela é o único caminho até Ferramentas e Favoritos, e antes a pessoa precisava abrir um PDF para usar uma ferramenta.

- A barra aparece aberta ou recolhida, como nas outras telas.
- A marca grande saiu de dentro da tela (ficaria repetida).
- O convite fica no meio da altura; em janela baixa, rola.
- `usarSemLateral` e `usarLateralEscondida` foram apagados. As ferramentas abertas continuam sem a barra.

## Decidido sem o Francisco
- Até 1100 px de largura, a margem dos lados do convite cai de 56 para 28 px. Sem isso, com a barra ao lado, o título quebrava em três linhas e os botões ficavam um embaixo do outro em 1000 px.

## Não verificado
No Windows.
