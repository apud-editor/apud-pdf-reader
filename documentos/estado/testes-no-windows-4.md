# Sobras da 11ª rodada de testes no Windows

Achadas em 31/12/2026 com a versão 0.1.61. Nada aqui muda como o programa grava, apaga ou move arquivos.

## O que mudou
- **A barra de rolagem deitada em Assinar, "Na página"** (`src/ferramentas/assinar/Painel.module.css`). Com uma assinatura guardada aparece o botão "Apagar", e ele passava 2 px da folga do painel, que então rolava para o lado. Acontecia em qualquer tamanho de tela, e não só em 150%. A palavra "Apagar" continua no mesmo lugar.
- **PDF/A: o PDF recusado sozinho travava os que vinham depois** (`semJeito`, em `src/ferramentas/molde/sessao.ts`). A tela só oferece escolher outro, mas o escolhido se somava ao recusado, e a conversão falhava de novo. Agora o próximo entra no lugar dele. Fechar a janela sem escolher nada não tira nada. Só o PDF/A muda: das ferramentas que aceitam vários arquivos, é a única com um erro que só outro arquivo resolve.

## Conferido, sem mudar nada
- As três cópias em PDF/A feitas no Windows (uma como o Word faz, uma com letra que falta e um trabalho) passaram no veraPDF: seguem o PDF/A-2b.

## Limite
- **PDF/A com vários na lista:** se um é recusado, os outros esperam a pessoa tirá-lo. É de propósito: a tela diz qual é, e nada sai pela metade.

## Falta ver no Windows
- Assinar, com uma assinatura guardada: sem barra deitada no painel.
- PDF/A: uma folha com mais de 5 metros, sozinha, e depois "Escolher PDF…" com outros: só os novos ficam, e se convertem.
