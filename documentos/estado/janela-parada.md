# A janela não desliza inteira

**O que era:** no Windows (versão f5f5e9a), ao rolar com o touchpad além do fim, o programa inteiro (abas, botões, barra
lateral e conteúdo) era puxado para os lados e para cima e para baixo, deixava uma faixa cinza e voltava. É o "efeito
elástico" do WebView2.

**Conserto:** `overscroll-behavior: none` no `html` (`src/tema/tema.css`). Só o `html` vale para a janela; posto no `body`
não serve. Prova: `src/moldura/janela-parada.chrome.test.ts`.

**Falta provar no Windows (próxima rodada):** com o touchpad, arrastar dois dedos além do fim e para os lados no Início,
em Ferramentas, na leitura (também lado a lado e com os painéis abertos) e numa janela ou menu aberto: nada de faixa
cinza. A rolagem de dentro e o zoom de pinça devem continuar como antes.

**Se ainda deslizar:** o próximo passo é desligar no próprio WebView2 (`additionalBrowserArgs` com
`--disable-features=ElasticOverscroll`, mantendo os que o Tauri já passa).
