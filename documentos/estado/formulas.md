# Conserto · PDF com fórmulas

Seis defeitos achados em 25/12/2026, com o código em f292899. O PDF de prova é `testes/pdfs/formulas.pdf`, inventado, feito por `scripts/pdf-de-formulas.py`. Fotos de antes e depois: `formulas-fotos/`.

## O que mudou
- **No Word, a fórmula vira imagem** (`src/conversor/entender/formulas.ts`). A que fica em linha própria é uma imagem só, com o número em texto, à direita. No meio da frase, a simples continua texto, com índice e expoente; a que tem fração, raiz ou expoente com fração vira uma imagem pequena, na altura da letra. As palavras dela vão na descrição. O "Vale conferir" ganhou o motivo `formula-virou-imagem`.
- **Notas de rodapé** (`notas.ts`): pedaço de fórmula não é nota nem chamada, e o expoente de uma unidade ou de um 10 também não.
- **"Só o texto"** usa as mesmas imagens, no tamanho da letra escolhida. A fórmula muda de cor com a página, porque é texto; a foto, não.
- **A frase não se parte na raiz e no somatório** (`src/leitura/motor/trechos.ts` e `motor/formulas.ts`). Vale para copiar, procurar, ouvir e grifar. Os caracteres invisíveis U+FE00 a U+FE0D não vão no que se copia.
- **Links** (`src/leitura/navegar/links.ts`): só é continuação o que vai até o fim de uma linha e recomeça no começo da seguinte.
- **"Ver a figura"** (`recorte.ts`): a última linha do parágrafo se reconhece pelo vão das outras linhas dele.
- **A figura na página escura** (`src/leitura/aparencia/figuras.ts`): a foto, mais os desenhos e nomes ligados a ela. Parágrafo, legenda e "Fonte:" nunca entram. Uma foto que nada atravessa fica como estava.

## Decisões tomadas sem o Francisco
- O sinal de fórmula é a letra dela, o traço da fração e o que está fora da linha de base. Na dúvida, fica texto.
- **A cópia de uma fração continua em duas linhas.** Junta, "½" viraria "12", que é outro número.
- A figura não passa de 60% da folha: mais que isso é uma página desenhada, e não uma figura no meio do texto. A beira de uma tabela não conta como desenho da foto.
- A figura inteira só se procura na página escura, onde faz diferença. Custa de 15 a 45 ms numa página com foto, e fica guardada. As miniaturas usam o que já foi achado.
- Consertados junto, no mesmo caminho: o texto em duas colunas do LaTeX, com vão estreito, saía misturado no Word; "m³" saía "m3"; um título em negrito com fórmula se partia em dois.

## Medidas
PDF de 700 páginas montado na hora, neste computador, quatro voltas (a do meio):

| | Antes | Depois |
|---|---|---|
| Abrir, até a primeira página (Chrome) | 348 ms | 357 ms |
| Procurar uma palavra em tudo (Chrome) | 965 ms | 945 ms |
| Converter em Word | 6,3 s | 6,6 s |

A diferença é menor que a de uma volta para outra. O arquivo do Word sai do mesmo tamanho.

Os outros PDFs de `testes/pdfs` foram comparados com os de antes no Word, no "Só o texto", na cópia, nos links e nos recortes: **nenhuma diferença**.

## Ficou para depois
- Equação do Word que se edita, e procurar dentro de uma fórmula.
- Em PDFs do LaTeX antigo, a letra dos sinais grandes não diz que sinal é: a cópia de `∑` pode sair "P". No Word e no "Só o texto" ele sai certo.
- **"Cobrir dados" num PDF do LaTeX transforma em imagem toda página com um sinal grande** (`∑`, `∫`, parêntese alto). Já era assim, e é seguro: nada escapa, mas o texto dessas páginas deixa de se copiar. A letra desses sinais não diz quais eles são, o PDFium lê um na página e outro na cópia, e a conferência desconfia. O conserto seria em `caixas/oficina/src/cobrir/letra.rs` (`sem_nome`, código por código), e mexer ali pede o "sim" do Francisco. A prova `cobre_palavras_dos_pdfs_de_prova` já registra o que acontece hoje.
- Uma seta que sai exatamente pelo canto da foto, sem mais nada ligado a ela, não conta como parte da figura.
- Uma fórmula dentro de uma caixa desenhada pode perder um dos lados da caixa.

## Falta ver no Windows
- **No Word de verdade, a altura da imagem na linha.** O arquivo pede que ela desça até a linha de base. O LibreOffice ignora esse pedido e a deixa um pouco alta; o Word o aceita, mas isso não foi visto.

## Para quem vier depois
- `PedacoDeTexto.deFormula` diz que o pedaço é de fórmula; `formula`, que ele já virou imagem.
- Quem precisa saber até onde vai uma figura usa `acharFiguras` (`aparencia/fotos.ts`).
