# Conserto · A janela restaurada cabe na tela

Achado na 4ª rodada no Windows do Francisco (0.1.37; tela de 1920×1200, escala de 150%): ao sair do maximizado, a janela ficava com 1942×1226 pixels numa área livre de 1920×1128, com o pé atrás da barra de tarefas.

## O defeito
O tamanho pedido (1280×840) é em pontos, e cada ponto cresce com a escala do Windows: a 150% são 1920×1260 pixels. O mínimo (800×600) tinha o mesmo problema em telas pequenas.

## O conserto
- `src-tauri/src/janela.rs`: o Windows avisa cada mudança de tela, de escala ou da barra de tarefas, e a janela se ajusta. A conta está em `janela/caber.rs`, com testes.
- Enquanto a janela está maximizada, o que se ajusta é o lugar para onde ela vai voltar. Nada anda na frente da pessoa.
- O programa não guarda o tamanho nem o lugar da janela: abre sempre maximizado.

## Decidido sem o Francisco
- O lado que não cabe fica com 90% do espaço, no meio. O que cabe não muda: em tela grande a janela continua com 1280×840.
- O mínimo continua 800×600, ou 90% da área livre quando a tela é menor.
- Uma janela que a pessoa pôs meio para fora da tela volta para onde estava.

## A prova
`scripts/prova-da-janela.ts`, no Windows do GitHub, com o programa instalado (na receita "Prova da atualização").

## Ficou para depois
- Puxar a janela, com o mouse, de um monitor para outro menor: ela mantém o tamanho, como nos outros programas.
