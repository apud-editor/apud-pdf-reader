# O desenho

Simples, polido e bem trabalhado. As fotos e as fontes em [../prototipo](../prototipo/LEIA-ME.md) mandam; aqui está o que vale para todas as telas. As cores e medidas moram em `src/tema/tema.css`.

- **A moldura** é cinza-clara (`--moldura`), com a abelha e as abas em cima. A área de trabalho é uma peça de cantos redondos (`--canto-g`). O fundo atrás das folhas é `--mesa`.
- **O painel ao lado da leitura é `--superficie`**, nunca o mesmo cinza da mesa: o Francisco recusou os dois iguais.
- **As letras:** Outfit nos títulos, IBM Plex Sans no resto, Source Serif 4 no trecho citado e em "Só o texto". Vêm junto com o programa.
- **O mel é da marca e do lugar onde a pessoa está.** Não é cor de botão: o principal é tinta (`--texto` com `--sobre-tinta`); os outros são cinza (`--neutro`), sem contorno.
- **A busca é cinza com contorno**, para não se confundir com o grifo azul.
- **Nas ferramentas e em Imprimir**, o painel é um cartão solto e "Voltar" fica em cima da mesa, sem faixa.
- **Botão só com ícone** mostra o nome e o atalho quando o mouse para nele.
- **O tema do programa e a cor da página são duas escolhas.** `data-tema` (claro, escuro) e `data-pagina` (branca, papel, escura).
- **O movimento** responde ao que a pessoa fez e usa `--curva`. Nada se mexe sozinho, a não ser a espera.
- **Avisos** aparecem embaixo, dizem o que aconteceu e oferecem o próximo passo ("Abrir", "Desfazer").
- **Do que ele não gostou:** filtros em fila em cima do painel; animação de espera com a abelha; uma página única "Converter"; faixas e contornos demais; o visual todo em tinta, que parece modo escuro.
