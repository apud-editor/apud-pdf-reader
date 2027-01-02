# Exportar as anotações em Markdown

No menu "Exportar…" do painel Anotações entrou "Só as anotações, em Markdown…". Sai um arquivo de texto, "Horta em vasos (anotações).md", que abre em qualquer editor e entra no Apud Editor pelo "Importar…" das anotações dele.

Fotos: [o menu, claro e escuro](markdown-fotos/menu.webp) e [um arquivo importado no Apud Editor](markdown-fotos/no-apud.webp). O arquivo que saiu de `testes/pdfs/respostas.pdf`: [respostas-anotacoes.md](markdown-fotos/respostas-anotacoes.md).

## O que existe
- `src/anotacoes/exportar/markdown.ts`: monta o texto. `limpar` e `paginasDo` moram em `escolhidas.ts` (de `word.ts`, a biblioteca `docx` iria para a abertura do programa).
- A caixa `guarda` cria também `.md`, que tem de começar por `# ` (o nome do PDF vem sempre no alto: não tire esse título).
- "Abrir" e as frases de erro são os mesmos do Word (`noOutroPrograma`, em `saidas.ts`).

## As formas (as que o Apud Editor escreve e lê)
Conferidas em `src/anotacoes/markdown/`, no repositório dele (f326ce7). Não há dependência entre os dois programas.
- O trecho do PDF é uma citação (`>`) que termina na página: "(p. 2)" ou "(p. 4–5)".
- O comentário é o parágrafo de baixo, com "Comentário:". As respostas vão nele, uma por linha, com o nome: separadas, o Apud as soltaria do trecho.
- O que a pessoa escreveu solto é um parágrafo, com a página no fim. Se ela começou com "Comentário:" ou "Referência:", os dois-pontos levam uma barra.
- "Área marcada" e "Trecho da página" vão como parágrafo, nunca como citação: alguém os citaria num trabalho.
- Cada capítulo aparece uma vez; as anotações do PDF todo vêm antes deles.

## Decisões
- A área vai sem a imagem, como em "Copiar tudo", e o grifo vai sem a cor. Um arquivo só.
- O texto aparece lá como aqui: um sinal do Markdown (`*`, `#`, `<b>`, dois `R$` no mesmo parágrafo…) ganha uma barra invertida, só onde mudaria alguma coisa. Os endereços de sites ficam iguais.
- A ordem, o filtro e o trecho que atravessa páginas são os do Word.

## O Apud já recebe por arquivo
O registro 3e diz que o Apud não tem como receber de fora. Isso valia em 24/12/2026: hoje o "Importar…" das anotações dele lê este arquivo. "Enviar para o Apud Editor…" (mandar direto) continua sem existir.

## O que foi provado
- Testes da exportação, da ponte e da `guarda`.
- No Chrome, claro e escuro, 1400 e 1000 px, pelo teclado, sem erro no console.
- 2.000 anotações em 700 páginas (versão de desenvolvimento): 1,6 s na primeira vez e 0,4 s depois; o maior intervalo entre quadros foi de 0,12 s.
- No Apud Editor (a versão de navegador do mesmo código), pela janela "Importar anotações": o trecho, a página, o comentário, as respostas, a área e os sinais apareceram no lugar certo, com o texto igual.
- Dito no pedido, de antes desta sessão e sem os testes no repositório: 10 mil arquivos sorteados lidos pelo leitor do Apud, e 15 mil por `remark` e `markdown-it`.
- NÃO verificado: o programa no Windows ("Abrir", também num computador em que nada abre `.md`, e a janela do nome) e o Obsidian e o Notion.

## O que mudou fora das pastas da parte
- `src/ponte/salvar.ts`: a janela do Windows chamava o tipo do Excel de "xlsx"; agora diz "Excel" (`salvar-janela.test.ts`).

## Ficou para depois
- As imagens das áreas e a cor do grifo.
- Copiar já em Markdown; escolher o modelo do arquivo.
- "Enviar para o Apud Editor…", sem passar por um arquivo.
- A página impressa: o leitor diz a página do PDF, que num artigo de revista ou num livro pode não ser a do papel.
