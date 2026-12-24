# Conserto · O Início com poucos PDFs

Fotos, nos dois temas: [um PDF](poucos-pdfs-fotos/um-pdf.webp), [três](poucos-pdfs-fotos/tres-pdfs.webp), [seis](poucos-pdfs-fotos/seis-pdfs.webp), [um PDF por cima da janela](poucos-pdfs-fotos/pdf-por-cima.webp). Para ver aqui: `npm run dev` e abrir `/?abertos=1` (ou 3, 6; com `&parou=2`, `&paginas=1`, `&nome=…`).

## O que existe
- **O cartaz de quem parou na página 1** (`Destaque.tsx`): sem a capa e sem o fio, com "26 páginas" e "Começar a ler". Da página 2 em diante, como antes. A altura é 300 px em todos os casos.
- **A faixa do jardim** (`Faixa.tsx`) e **as seis ferramentas** (`AlgumasFerramentas.tsx`): com 1 a 5 PDFs e nenhuma pasta. Com 6, com uma pasta ou durante uma busca, não aparecem.
- `src/marca/Jardim.tsx`: `<JardimDeitado aceso>`, o desenho do sistema de design sem mudar um traço, com as cores do tema.
- `src/ferramentas/Cartao.tsx`: `<CartaoDaFerramenta ferramenta baixo>`, o mesmo cartão na página Ferramentas (alto) e no Início (baixo).

## Exceção aprovada pelo Francisco
A abelha e a flor só aparecem quando não há documento na tela. **A faixa do jardim é uma exceção:** aparece no Início junto com as capas de quem tem de 1 a 5 PDFs.

## Decisões tomadas sem o Francisco
- **A estrela de favorito** ficava no canto da capa. Sem a capa, fica no canto da página ao lado.
- **O cartaz em janela estreita:** na página 1 não há capa, e por isso a página ao lado encolhe em vez de sumir. Some abaixo de 600 px de cartaz.
- **O jardim em janela estreita:** o voo é cortado aos poucos. A abelha e cada flor somem inteiras quando não cabem, nunca pela metade.
- Os cartões passam a três por fileira quando "Diminuir o tamanho" não cabe mais numa linha (menos de 920 px de conteúdo).
- O canto do cartaz foi de 18 para 16 px, o do sistema de design e o da faixa logo abaixo.
- O único PDF, tirado do Início, volta para a primeira vez mesmo quando é favorito. Antes aparecia "Nenhum PDF nas suas pastas", sem haver pasta. Ele continua em Favoritos.

## Corrigido de passagem
- Nos Recentes, a segunda linha de um nome comprido ficava espremida quando havia o fio de mel embaixo.
- Saíram da raiz `--1.png` e `--2.png`, duas páginas de prova que entraram sem querer com a 4f.
- `src/leitura/mesa.test.ts` não desligava a mesa, e com o computador carregado a rodada inteira acusava erro com todos os testes certos.

## Ficou para depois
- A faixa diz "Pode soltar" para qualquer arquivo, não só PDF: `aoPassarArquivos` não diz o que é. Solto, o que não é PDF abre a aba que explica isso, como no resto do programa.
- Arrastar de verdade, do Explorador do Windows: aqui foi conferido no Chrome.
