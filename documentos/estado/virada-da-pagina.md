# Conserto · A frase colada na fórmula, no PDF em Word

Visto em 26/12/2026 no Word de verdade, com a 0.1.43: no `fracoes.pdf`, a fórmula (1.3) fica no pé da página e a frase seguinte, no alto da outra. No Word as duas cabem na mesma página, e a frase encostava no "2" da fração.

## A causa
O espaço entre dois blocos é medido na página do PDF. Quando a página vira entre eles não há o que medir. Entre dois parágrafos o Word usa o espaço do estilo; fórmula, figura e tabela não têm estilo, e o espaço ficava zero.

## O que mudou (`src/conversor/entender/index.ts`, `medirNaVirada`)
- **Fórmula, figura ou tabela na virada da página ou da coluna**, antes ou depois do texto: ganha o espaço que o mesmo par tem no resto do documento. Se não houver outro igual, o do par ao contrário; e, sem nenhum, quase uma linha (0,8 do tamanho da letra).
- **Se a frase de cima veio da outra página e acaba nesta**, a distância está na página, e é ela que vale.
- **Consertado junto:** quando um parágrafo passava por uma figura no alto da página, o que vinha depois da figura guardava o lugar do pedaço que subiu, e sobrava um buraco debaixo dela.
- **Consertado junto:** o título depois de um texto em duas colunas, na outra página, perdia o espaço de cima.

## Medidas
- **Os 28 PDFs de `testes/pdfs`**, antes e depois: 23 saem iguais, e quatro não se convertem (têm senha ou estão estragados), como antes. No `fracoes.pdf` muda uma coisa só: 4,4 pontos em cima daquela frase, como nas outras fórmulas. Continua com 6 páginas no LibreOffice.

## Decisões tomadas sem o Francisco
- Se a página do Word virar bem ali, o espaço não aparece: o Word o joga fora no alto da página. Assim nada desce à toa.

## Falta ver no Windows
- No Word de verdade: `fracoes.pdf`, a frase depois da (1.3), com respiro.
