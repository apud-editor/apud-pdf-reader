# Conserto · A estrela do cartaz

## O que era
No cartaz do Início, da página 2 em diante, clicar na estrela da capa abria o PDF. Com o mouse por cima, a capa sobe (`transform`), e isso a punha, com a estrela dentro, por baixo do botão que cobre o cartaz. Pelo teclado funcionava.

## O que existe
- `Destaque.module.css`: a capa fica por cima do botão e deixa o clique passar (`pointer-events: none`); só a estrela o segura. O desenho não muda.
- `inicio.chrome.test.ts` clica na estrela com o mouse de verdade: no cartaz, com e sem a capa, e nos Recentes. Sem o conserto, falha.

## Falta conferir
- No Windows, clicar na estrela do cartaz no programa instalado.
