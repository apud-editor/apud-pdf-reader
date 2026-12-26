# Conserto · Linhas centradas e palavra partida no PDF em Word

Três defeitos vistos em 26/12/2026 no Word de verdade, com a 0.1.44, num trabalho que não entra no repositório. O PDF de prova é `testes/pdfs/centrado.pdf`, inventado, feito por `scripts/pdf-de-centrado.py`. Com o código de antes, ele mostra os três.

## A causa
- **Duas linhas centradas** só eram reconhecidas quando a diferença de começo entre elas passava do tamanho da letra. Com larguras parecidas, a diferença era lida como recuo da primeira linha: o parágrafo ia para a esquerda, e as duas linhas viravam uma. Era isso na folha de rosto e no título da folha de aprovação.
- **O hífen no sumário:** antes de uma letra maiúscula, o hífen ficava sempre, por causa de "Norte-Sul". Num nome todo em maiúsculas, "CRESCI-" e "MENTO" são uma palavra só.

## O que mudou
- **Linhas centradas** (`entender/paragrafos.ts`, `centradasNaColuna`): o meio de todas é o da coluna, e nenhuma chega à margem. Num título sem número na frente, vale mesmo encostando na margem, porque título não tem recuo na primeira linha.
- **O título centrado** guarda a quebra sempre que a palavra seguinte ainda caberia em cima. Antes, precisava sobrar bem mais.
- **Palavra partida em maiúsculas** (`entender/trechos.ts`, `emendar`): emenda se a palavra inteira aparece no PDF, ou se os dois pedaços têm vogal e o segundo tem três letras ou mais. "PUC-SP", "Norte-Sul" e "GUARDA-CHUVA" (se o PDF a escreve assim em outro lugar) ficam com o hífen.
- **Consertado junto:** no sumário, um nome de duas linhas sem palavra partida virava dois parágrafos. Agora é um item só (`continuaNoSumario`).

## Medidas
- **Os outros 28 PDFs de `testes/pdfs`**, no Word, antes e depois: só muda a `nota-fiscal.pdf`, em que "Nº", "SÉRIE" e "FOLHA" passam a ser centrados de verdade, com a mesma cara.
- `centrado.pdf` tem 6 páginas e sai com 6, no LibreOffice.

## Decisões tomadas sem o Francisco
- Duas linhas centradas do mesmo tamanho exato só contam como centradas com muita folga dos lados e com cada uma começando em maiúscula: podem ser uma citação com as duas margens para dentro.
- Em maiúsculas, um hífen de verdade que caia bem no fim da linha ("NORTE-SUL") some, se o PDF não escrever a palavra com hífen em outro lugar. Com minúsculas já era assim.

## Ficou para depois
- **A fórmula muito alta que não cabe no resto da página** vai inteira para a seguinte e deixa um branco (visto no apêndice do mesmo trabalho). A fórmula de várias linhas com um número só é uma imagem só, e o Word não parte uma imagem. No PDF ela cabia; no Word, o que vem antes ocupa um pouco mais. Partir a imagem entre as linhas da conta resolveria, mas muda como a pessoa a move e edita, e o número dela teria de ir para um dos pedaços. Não foi repetido aqui.

## A segunda linha do título (depois da 0.1.45)
No Word de verdade, com a 0.1.45, tudo acima saiu certo. Sobrou um caso da mesma família, que já existia na 0.1.44: na folha de rosto, com a entrelinha grande, as duas linhas do título são dois parágrafos, e a segunda saía uns 25 pontos à esquerda do centro.
- **Causa:** uma linha sozinha só contava como centrada com uma sobra de cada lado de 1,5 vez a letra, e a segunda linha, mais comprida, tinha menos. E a letra da raiz, que não é negrito, punha a linha num nível de título abaixo.
- **Conserto:** o título de uma linha, sem número na frente, está no meio se o meio dele é o da coluna e sobram 6 pontos de cada lado (`tituloNoMeio`). Para o negrito do título, a fórmula não conta (`titulos.ts`).
- O título da página 1 do `centrado.pdf` ganhou essa entrelinha, e o arquivo repete o defeito.
- **Os outros 28 PDFs de `testes/pdfs`:** só muda o "QTD" do cabeçalho da `nota-fiscal.pdf`, que passa a ser centrado de verdade, com a mesma cara.
- As duas linhas continuam sendo dois parágrafos: com essa distância, não dá para saber se são um título só ou dois nomes seguidos.

## Falta ver no Windows
- No Word de verdade: a segunda linha do título, na página 1 do `centrado.pdf` e na página 2 do trabalho em que apareceu.
