# PDFs de prova
Todos inventados por `scripts/pdfs-de-prova.py` (as fichas, por `scripts/pdfs-de-formulario.py`). **Nunca ponha aqui um documento de pessoa de verdade.**

| Arquivo | Para quê |
|---|---|
| `horta.pdf` | O de sempre: 6 páginas, sumário, links de dentro e de fora, figura, tabela e a estrutura por dentro |
| `colunas.pdf` | Duas colunas, palavras cortadas no fim da linha e tabela com linhas desenhadas |
| `escaneado.pdf` | 2 páginas que são imagem, um pouco tortas |
| `livro-antigo.pdf` | Uma página de livro antigo, impressa e gasta, e uma carta à mão, as duas em imagem. O texto certo está em `livro-antigo.json`. Inventado por `scripts/livro-antigo.py` |
| `senha.pdf` | Pede senha para abrir: `vaso` |
| `nao-aceita-mudancas.pdf` | Abre sem senha, mas não deixa anotar |
| `anotado-em-outro.pdf` | Anotações com cara de outro programa: grifo comentado, sublinhado, nota e desenho |
| `respostas.pdf` | Conversas como o Acrobat as grava: comentário com duas respostas, grifo sem comentário com resposta, resposta da resposta, resposta sem nome, resposta a uma nota escondida, um grupo e duas notas que respondem uma à outra |
| `formulario.pdf` | Campos de texto, opções, caixa de marcar e lista |
| `ficha.pdf` | A ficha da tela aprovada, com todos os tipos de campo: o mesmo nome em duas páginas, casas separadas, senha, só leitura, valores que já vêm escritos, botão de enviar e uma folha girada |
| `ficha-com-senha.pdf` | A mesma ficha, que pede senha para abrir: `vaso` |
| `ficha-com-contas.pdf` | Um pedido que somaria o total e arrumaria a data sozinho, com JavaScript que aqui não roda |
| `cores.pdf` | Foto no meio do texto, tabela de fundo colorido, nota na margem, foto de página inteira e folha deitada. Pede a primeira página sozinha |
| `formulas.pdf` | Duas páginas feitas em LaTeX: fórmulas na frase e em linha própria, raiz e somatório, a mesma citação várias vezes e uma figura feita de foto com setas e nomes por cima. Inventado por `scripts/pdf-de-formulas.py`, que pede o LaTeX |
| `fracoes.pdf` | Seis páginas feitas em LaTeX, com cara de trabalho entregue: capa com dois logotipos fora da margem, folha de aprovação com linhas de assinar, sumário e contas cheias de frações, raízes e integrais. Inventado por `scripts/pdf-de-fracoes.py`, que pede o LaTeX |
| `centrado.pdf` | Seis páginas feitas em LaTeX: linhas centradas de larguras parecidas na folha de rosto e na de aprovação, um título com raiz no começo da segunda linha e um sumário com nomes de duas linhas, um deles com a palavra partida em maiúsculas. Inventado por `scripts/pdf-de-centrado.py`, que pede o LaTeX |
| `giradas.pdf` | Páginas giradas em 90, 180 e 270 graus |
| `marcas-do-word.pdf` | O `horta.pdf` com o sumário trocado só pelas marcas escondidas do Word e do Google Docs (`_gjdgxs`, `_Hlk45902232`) |
| `pagina-estragada.pdf` | O objeto da página 4 virou lixo. As outras cinco têm de abrir |
| `conteudo-estragado.pdf` | A página 4 existe, mas o desenho dela não se lê |
| `sem-indice.pdf` | O índice do arquivo está errado, mas dá para remontar: abre inteiro |
| `cortado.pdf` | O arquivo termina no meio, como um download que caiu: não abre |
| `estragado.pdf` | Nada abre |

## `dia-a-dia/`
Parecidos com os que as pessoas mais convertem em Word. Inventados por `scripts/pdfs-do-dia-a-dia.py` (pede o LibreOffice, o Chrome e `python-docx`, `reportlab` e `pikepdf`).

| Arquivo | Para quê |
|---|---|
| `oficio.pdf` | Ofício com brasão, parágrafos numerados, itens com letra e um telefone no começo da linha |
| `contrato.pdf` | 2 páginas de cláusulas, com as assinaturas lado a lado |
| `apostila.pdf` | Tabela com células juntas, quadro de aviso e exercícios que passam de uma página para outra |
| `curriculo.pdf` | Lateral colorida com retrato e barrinhas, ao lado do texto |
| `folheto.pdf` | Folha deitada em três partes, com fundo colorido e mapa desenhado |
| `nota-fiscal.pdf` | Muitas tabelas justas, código de barras e um produto por linha sem traço entre eles |
| `misturado.pdf` | Uma página de texto, uma escaneada e uma em branco de propósito |

## `planilhas/`
Para o PDF em Excel. Inventados por `scripts/pdfs-de-planilha.py` (pede o LibreOffice, o Chrome e `reportlab`, `openpyxl`, `pikepdf` e `playwright`; com nomes na linha de comando, só refaz esses). Ao lado de cada um, o `.json` diz o que cada casa da planilha tem de ter.

| Arquivo | Para quê |
|---|---|
| `extrato.pdf` | 3 páginas de banco sem linhas desenhadas, com valores negativos e documentos que começam com zero |
| `precos.pdf` | 2 páginas com linhas desenhadas e o cabeçalho repetido; códigos com zero na frente, CEP, data, preço e desconto |
| `balanco.pdf` | Sem linhas, duas de nomes em cima (2026 e 2025), despesas entre parênteses e traço onde não houve |
| `relatorio.pdf` | Duas tabelas listradas da mesma largura, impressas de um site |
| `escala.pdf` | Folha deitada com horários, casas vazias e o título junto com a tabela |
| `escaneada.pdf` | A primeira página do extrato, em imagem |
| `sem-tabela.pdf` | Uma carta: não pode virar planilha |
| `holerite.pdf` | Um traço só entre as colunas e nenhum entre as linhas, sem negrito nos nomes delas |
| `fatura.pdf` | A mesma lista em duas metades da folha, "R$" longe do número e um total que atravessa as colunas |
| `lado-a-lado.pdf` | Duas tabelas uma ao lado da outra, cada uma com o seu título |
| `turmas.pdf` | O mesmo cabeçalho em três páginas, com três títulos: são três |
| `presenca.pdf` | Listras de cor que passam de página, com a primeira linha sem cor |
| `ingles.pdf` | Ponto nos centavos e o mês antes do dia, numa folha deitada escrita de lado |
| `titulos.pdf` | Relatório de sistema antigo: letra de máquina e réguas feitas de tracinhos |
| `indice.pdf` | Índice do fim de um livro e lista de compras, alinhados em três colunas: não podem virar planilha |

## `comparar/`
Os pares de Comparar dois PDFs: o antigo e o novo do mesmo papel. Inventados por `scripts/pdfs-para-comparar.py` (pede o LibreOffice, o Chrome e `python-docx`, `pikepdf`, `pypdfium2`, `img2pdf`, `reportlab` e `playwright`; com nomes na linha de comando, só refaz esses). O `pares.json` diz, para cada par, a lista certa do que mudou.

| Par | Para quê |
|---|---|
| `valor`, `nao` | Um valor trocado; um "não" a mais |
| `clausula-nova`, `clausula-tirada` | A numeração de todas as seguintes anda, e conta como uma mudança |
| `mudou-de-lugar` | A mesma frase em outra cláusula |
| `letra-e-margens`, `outro-programa`, `gerador`, `salvo-de-novo` | O mesmo texto com outra cara, ou feito por outro programa: nenhuma mudança |
| `cabecalho` | O número do contrato mudou no cabeçalho de todas as páginas: conta uma vez |
| `tabela`, `tabela-sem-linhas`, `tabela-comprida` | Um número diferente numa casa; sem linhas desenhadas; de três páginas, com o cabeçalho repetido |
| `duas-colunas`, `prova-em-colunas` | Uma palavra trocada em duas colunas; colunas separadas por um risco, com outra letra |
| `nota-de-rodape` | Só a nota mudou |
| `figura`, `figura-igual` | Um número trocado dentro da planta; a mesma planta, maior |
| `escaneado` | O antigo com texto e o novo em imagem |
| `empurrado` | Um parágrafo a mais no começo empurra tudo: o cabeçalho fica, e as tabelas quebram em outra linha. Só ele mudou |
| `ficha-preenchida` | Outras respostas numa ficha, e um campo cujo desenho ficou antigo |
| `datas-na-direita` | As datas na ponta direita da linha |
| `nada-em-comum` | O contrato e uma receita |

### `comparar/disfarces/`, `comparar/listas/`, `comparar/salvos/` e `comparar/acaso/`
Os três primeiros são inventados por `scripts/pdfs-que-nao-sao-iguais.py` (pede `reportlab`, `pikepdf` e `Pillow`, o `pdftocairo` e o LibreOffice; com nomes na linha de comando, só refaz esses).
- **`disfarces/`**: pares que parecem iguais a quem só lê as palavras, e não são. O `pares.json` diz o que é cada um, o que tem de aparecer (`mudancas`, `conferir`) e o que a tela tem de declarar (`declara`). Com `navegador`, só se vê pela imagem da página.
- **`listas/`**: a mesma lista com 28 linhas em cada página e com 33. Nada mudou.
- **`salvos/`**: PDFs desta pasta salvos de novo por outro programa. Nenhum mudou. Os `draw-` foram desenhados de novo inteiros pelo LibreOffice, e nos `medida-` a altura da folha tem menos casas.
- **`duas-vezes-antes.pdf` e `duas-vezes-depois.pdf`** (em `comparar/`): a mesma folha, passada duas vezes no escaner. Nada mudou.
- **`carimbada-antes.pdf` e `carimbada-depois.pdf`** (em `comparar/`): outra folha, com tabela e carimbo, passada duas vezes, um pouco torta. Nada mudou. Em `carimbada-outro-carimbo.pdf`, o carimbo é outro. Em `carimbada-com-uma-marca.pdf`, um quadrinho foi feito na margem, por cima da imagem de `carimbada-antes.pdf`.
- **`acaso/`**: páginas sorteadas com uma mudança só, numa casa, num traço, num selo, com o texto parado ou empurrado, e com ou sem outro programa no meio. São as que já enganaram a comparação. Feitas por `scripts/pares-ao-acaso.py`, que também faz quantas mais se quiser: `python3 scripts/pares-ao-acaso.py 5000 5200 zz-novos` e depois `PARES=zz-novos npx vitest run src/comparar/acaso.chrome.test.ts`. O `lista.json` diz o que mudou em cada uma.

## `pdf-a/`
Para o PDF em PDF/A. Inventados por `scripts/pdfs-para-pdf-a.py` (pede o LibreOffice, o LaTeX, o Ghostscript, o Chrome e `pikepdf`, `fonttools`, `Pillow` e `reportlab`; com nomes na linha de comando, só refaz esses).

| Arquivo | Para quê |
|---|---|
| `letras-que-faltam.pdf` | Nenhuma letra vai dentro: as quatorze de sempre, as do Windows e uma que ninguém tem |
| `letra-do-japao.pdf` | Japonês sem a letra dentro: a página vira imagem |
| `letra-sem-mapa.pdf` | Letras que vão dentro, sem dizer que letra é cada desenho |
| `letras-com-erro.pdf` | Larguras que não batem, índice errado, letra que falta no arquivo dela |
| `letra-de-tres-tipos.pdf` | Letras desenhadas dentro do próprio PDF |
| `cores-de-impressao.pdf` | Tintas de gráfica (CMYK) em texto, foto, degradê e padrão, e tinta por cima de tinta |
| `cores-ja-marcadas.pdf` | Cores que já dizem de que perfil são, tabela de cores, Lab e cinza calibrado |
| `transparencia.pdf` | Sombra macia, folha que se vê através, jeitos de misturar e grupos |
| `anotacoes-de-fora.pdf` | Anotações de outros programas, de todo tipo, sem desenho próprio |
| `som-video-e-anexos.pdf` | JavaScript, som, vídeo, 3D, um anexo que é PDF/A e outro que não é |
| `camadas.pdf` | Camadas sem nome na lista, uma apagada e uma que só aparece no papel |
| `de-antigamente.pdf` | Compressão LZW, fotos dentro do desenho, ajustes de gráfica e PostScript |
| `folhas-estranhas.pdf` | "q" sem par, comando que não existe, página sem nada |
| `folha-enorme.pdf` | Um painel de mais de cinco metros: não cabe em PDF/A nenhum |
| `fotos-modernas.pdf` | JPEG 2000 em cores, em cinza e com transparência, e um preto e branco de fax |
| `cifrado.pdf` | Trancado contra cópia, mas abre sem senha |
| `com-erro-de-escrita.pdf` | Texto antes do começo e depois do fim, linhas coladas, tamanho errado |
| `so-diz-que-e.pdf` | A ficha diz que é PDF/A-2b, e não é |
| `do-ghostscript.pdf`, `do-libreoffice-a1.pdf`, `-a2`, `-a3` | Já são PDF/A |
| `do-word.pdf` | Escrito como o Word escreve (não foi feito nele) |
| `do-libreoffice.pdf`, `do-latex.pdf`, `do-latex-antigo.pdf`, `do-latex-em-pontos.pdf`, `do-xelatex.pdf`, `do-chrome.pdf`, `do-reportlab.pdf` | O que cada programa faz |
| `um-defeito.zip` | 506 vezes o mesmo PDF/A, com um defeito só em cada um (`scripts/pdfs-com-um-defeito.py`). Os `acaso-` foram achados estragando PDFs ao acaso (`scripts/estragar-ao-acaso.py`) e inventando outros do nada (`scripts/inventar-ao-acaso.py`) |
| `veraPDF.json` | O que o veraPDF, o validador de referência, diz de todos os PDFs desta pasta e das outras (`scripts/o-que-o-verapdf-diz.py`). A conferência do leitor é comparada com isto |
