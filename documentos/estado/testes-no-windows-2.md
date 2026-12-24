# Conserto · A segunda rodada de testes no Windows

Achados em 24/12/2026, com a versão f5f5e9a, no Windows 11 com a tela em 150%.

## O que mudou
- **PDF em Word, a tabela mais alta que a do PDF** (`src/conversor/escrever/index.ts`). O Word soma à altura pedida o vão de cima e o de baixo da célula e a borda; o LibreOffice, não. Cada linha crescia uns 9 pontos, e a tabela do pé de `colunas.pdf` passava para uma segunda página. A altura agora já vai descontada. Continua sendo a menor que a linha pode ter: nenhum texto é cortado.
- **Lado a lado, dois "Voltar para a p. 1"** (`src/leitura/AbaDoPdf.tsx`). A aba que empresta o PDF desenhava o dela, no meio da janela, além do que já aparece no lado.
- **Lado a lado, barras horizontais sem precisar** (`src/leitura/disposicao.ts`). O PR 38 resolveu o arredondamento da janela. Faltava o da folha: ajustada à largura, ela dá 409,00000000000006 numa conta de 409, e o papel ganhava um pixel que a janela não tem. Acontecia em algumas larguras, com qualquer ampliação.
- **"Salvar uma cópia" de um PDF apagado** (`pastaDaCopia`, em `src/ponte/copia.ts`; comando `pasta_existe`, em `salvar.rs`). Oferece a pasta do PDF, se ela ainda existe, e só depois Documentos. Vale também para "Exportar…". Uma pasta que não responde em 2 segundos (rede desligada) conta como sumida.
- **O aviso do que deu certo** ("Salvo: …", "… está pronto") some quando a pessoa vai a outra aba, tela ou ferramenta: `passa`, em `src/pecas/Aviso.tsx`. O que não foi gravado, ou pede para conferir algo, continua até a pessoa fechar.

Cada um tem um teste que falha sem o conserto.

## Os botões da janela: não era defeito
Na rodada, com o mouse parado em Minimizar aparecia o quadro de dividir a tela do Windows 11, e em Maximizar, a dica "Fechar" do próprio Windows. **O código deles não mudou.**
- **Com o mouse de verdade, no mesmo computador** e com a janela maximizada, cada botão mostra a nossa dica certa, sem o quadro e sem a dica do Windows.
- **Num Windows 11 limpo** (10.0.26200, 1920 × 1080, 150%, maximizada, o mesmo programa) também: a janela responde "conteúdo", e nunca "botão do Windows", nos pontos dos três botões.
- Na rodada, quem levava o mouse era um programa. É a explicação mais provável, e não foi provada.

## Decisões tomadas sem o Francisco
- O aviso some ao trocar de lugar, e não depois de um tempo: quem fica na mesma tela ainda acha "Abrir" e "Mostrar na pasta".

## Falta ver no Windows
- `colunas.pdf` em Word, no Word de verdade: 1 página. Aqui se conferiu a conta e o LibreOffice.
- Dois PDFs lado a lado em 150%, puxando o divisor: nenhuma barra embaixo.
- Apagar um PDF aberto e pedir "Salvar uma cópia…": a pasta dele. Apagar a pasta também: Documentos.
