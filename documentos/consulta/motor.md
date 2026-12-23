# O motor

Aprovado pelo Francisco em 23/12/2026: **PDF.js na tela, PDFium por trás, Tesseract para reconhecer o texto.**

- **PDF.js** (Apache-2.0) desenha e cuida de seleção, links, formulário e busca, dentro da área protegida da janela.
- **PDFium** (BSD/Apache-2.0) mexe no arquivo: anotações, juntar, dividir, girar, virar imagem, imprimir. Roda em processo separado.
- **Tesseract** pelo `tesseract.js` 7 (Apache-2.0), dentro da janela, com os idiomas instalados junto. Assim não há nada para compilar no Windows.
- A tela só conhece `src/contratos/pdf.ts`. Se o Windows mostrar que os PDFs pesados ficam lentos, troca-se quem desenha sem refazer as telas.

Fora: MuPDF (AGPL), o reconhecimento do Windows (só é suportado em programa instalado por MSIX), `docx-from-pdf` (testado: aumentou as páginas, colou palavras e não marcou títulos).

## As medidas (Linux, 2 núcleos, sem placa de vídeo; página em 2x; milésimos de segundo, o tempo do meio)
| PDF | PDF.js | PDFium nativo* |
|---|---|---|
| Três PDFs de texto (15 a 48 p.) | 17 a 31 | 8 a 12 |
| Livro (720 p.) | 21 | 7 |
| Escaneado, JPEG | 95 | 77 |
| Escaneado, JPEG 2000 | 612 | 187 |
| Desenho com milhares de linhas | 788 | 399 |

*Mais cerca de 40 para levar a página até a janela. Abrir e ver a primeira página, no PDF.js: de 126 a 198. **Servem para comparar, não para prever o Windows:** isso é a parte 1g.

**Onde o PDF.js perde:** desenho muito cheio e JPEG 2000. Mostre uma versão provisória da página enquanto a boa não chega.

## Cuidados descobertos
- **O JPEG 2000 sai em branco, sem erro,** se o `wasmUrl` do PDF.js não apontar para a pasta certa. Copie as pastas `wasm`, `cmaps`, `standard_fonts` e `iccs` do `pdfjs-dist` para o programa e aponte para elas.
- **Um objeto de página estragado:** em `pagina-estragada.pdf` o PDF.js conta 4 páginas e perde as duas últimas, que estão boas. O PDFium conta 6 e só falha na 4. Por isso a oficina tem o pedido "remontar" (1c), e a 3d o usa. Com o desenho estragado (`conteudo-estragado.pdf`), o PDF.js conta 6 e a página 4 sai **vazia, sem erro**.
- **O PDFium acrescenta no fim do arquivo:** um grifo com comentário e acentos foi gravado sem mudar os bytes originais, e apareceu certo em três leitores. Mudar e apagar funcionaram na memória.

## O reconhecimento de texto
Páginas de texto corrido viradas imagem, inclusive uma torta e suja de propósito: 97% a 100% das palavras, de 3,5 a 7 segundos por página com o `tesseract.js` (um trabalhador). O arquivo de idioma `4.0.0_best_int` (1,4 MB) acertou o mesmo que o de 6,8 MB. Para achar as palavras, 300 pontos por polegada.
**Tabela sai fora de ordem.** Serve para selecionar e procurar; no Word, entra em "Vale conferir". Não foi testado com papel de verdade nem letra de mão.

## PDF em Word
O caminho testado: ler com o PDF.js o texto, as linhas e a estrutura que muitos PDFs guardam por dentro, e escrever com a biblioteca `docx`. A versão de teste manteve o número de páginas em dois de três PDFs. Defeitos dela, que a 1f precisa resolver: sem a estrutura por dentro, não reconhecia tabela nenhuma; marcava o texto como inglês; abria em Modo de Compatibilidade; numerava a partir da capa; perdia linhas vazias e o fundo cinza das tabelas; punha caixinha onde havia marcador de lista; perdia as notas e a cor do texto.
