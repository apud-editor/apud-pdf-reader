# Conserto · O fio de mel anda com a rolagem

## O que existe
- O fio e a bolinha embaixo da barra de leitura andam aos poucos, junto com a rolagem: no alto do PDF, vazio; no fim, cheio. Nas páginas, em duas páginas, em tela cheia e no "Só o texto".
- Quem os move é o navegador (`scroll-timeline: --leitura` em `Folhas` e `SoTexto`, `timeline-scope` no `QuadroDaLeitura`), sem JavaScript.
- Sem o que rolar, vale a conta de antes (página). As capas do Início não mudaram.
- Teste: `src/moldura/fio-com-a-rolagem.chrome.test.ts`.

## Decisões
- Anda também com o movimento reduzido: só se mexe quando a pessoa rola, como a barra de rolagem.
- Um PDF de uma página mais alta que a janela começa com o fio vazio (antes, cheio).

## Para as próximas partes
- Dentro do mesmo `QuadroDaLeitura`, só uma janela que rola pode ter `scroll-timeline: --leitura`. Com duas à vista, o fio para de segui-las. O lado a lado fica numa camada fora do quadro e não interfere.

## Não conferido
- O programa montado no Windows (roda e touchpad de verdade).

## Ficou para depois
- Clicar ou arrastar o fio para ir a um ponto do PDF.
