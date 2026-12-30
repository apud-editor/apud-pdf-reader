# Conserto · Fechar uma aba sem ir até ela

Foto, com o mouse numa aba de trás, nos dois temas: [a fila das abas](fechar-sem-abrir-fotos/aba-com-o-mouse.webp).

## O que existe agora
- Com o mouse numa aba de trás, aparece o ✕ dela; clicar fecha só aquela, e a da frente continua na frente. A aba não muda de tamanho: o nome esmaece embaixo do ✕.
- A aba aberta continua com o ✕ sempre à vista; o Início continua sem.
- Com o dedo, tocar no canto de uma aba de trás vai até ela, e não a fecha.
- O botão do meio fecha também em cima do ✕. Delete e o clique no nome, como antes.
- Fechada de trás com mudanças por salvar (grifos, ou páginas em "Organizar"), a aba vem para a frente com a pergunta.

A prova está em `src/moldura/fechar-sem-abrir.chrome.test.ts`.

## Decidido sem o Francisco
- Fechar uma aba de trás não tira o foco de onde a pessoa lia ou escrevia.
- Achado e consertado junto: quem reescrevia uma anotação no painel, com o campo ainda vazio, e fechava outra aba, perdia a anotação. Fechar uma aba de trás agora não dá por terminado o campo da aba da frente (`src/anotacoes/pagina/Anotar.tsx`).

## Falta provar no Windows
- O ✕ com o mouse numa aba de trás, também num tema de contraste, e o botão do meio em cima dele.
- Numa tela de toque, se houver: tocar no canto de uma aba de trás vai até ela.
