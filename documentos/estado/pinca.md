# A pinça do touchpad

**O que era:** no Windows (versão 285deb3), abrir e fechar dois dedos no touchpad sobre a página não fazia nada.

**Causa (lida no código, falta provar no Windows):** o Tauri vem com `zoomHotkeysEnabled: false`, e no Windows o `wry`
(0.58.2, `src/webview2/mod.rs`) faz disso `SetIsPinchZoomEnabled(false)` no WebView2. A pinça não chega à página
(tauri#9528). A leitura já sabia o que fazer com ela (`ligarARoda`, `src/leitura/teclas.ts`).

## O que mudou
- `tauri.conf.json`: `zoomHotkeysEnabled: true` na janela. Isso liga também o zoom do programa inteiro.
- `src/moldura/zoom-da-janela.ts` (novo), ligado pela `Moldura`: cala esse zoom. Roda com Ctrl, Ctrl com + = - _ 0, e a
  pinça na tela de toque (`touch-action: pan-x pan-y` no `html`). Os eventos seguem o caminho deles: quem aumenta o PDF
  continua a aumentar.
- Fora do combinado: a pinça em cima das abas rolava a tira delas. Agora não (`src/moldura/Tira.tsx`).

Provas: `zoom-da-janela.test.tsx` (acusa se a opção sair do `tauri.conf.json` ou o guarda sair da moldura) e
`pinca.chrome.test.ts` (o programa inteiro no Chrome).

## Decisões tomadas sem o Francisco
- Ctrl com Alt não é calado: é o AltGr, que escreve "§".
- Na tela de toque, a pinça não faz nada: nem a janela, nem o PDF. O dedo rola como antes.

## Falta provar no Windows (com o instalador novo)
1. Pinça sobre a página na leitura: aumenta e diminui, no ponto do mouse.
2. A mesma coisa nos dois lados do lado a lado e no "Só o texto".
3. No Início e em Configurações, pinça e Ctrl + roda: nada cresce. Também Ctrl + e Ctrl − nesses dois lugares.
4. Rolar com dois dedos além do fim continua sem faixa cinza (`janela-parada.md`).

**Se a janela ainda ampliar por algum caminho:** tirar `zoomHotkeysEnabled` e ligar só a pinça pelo Rust
(`ICoreWebView2Settings5`), que só vale depois da navegação seguinte.

## Ficou para depois
- Dar zoom no PDF com a pinça na tela de toque.
- No Linux e no macOS, com a opção ligada, o Tauri põe um script próprio de zoom que o programa não deixa agir. O
  programa é só para Windows.
