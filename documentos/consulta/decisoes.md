# O que já foi decidido

Decisões do Francisco até 31/12/2026, salvo onde diz "proposta". O desenho está em [desenho.md](desenho.md); o motor, em [motor.md](motor.md).

## O programa
- Separado do Apud Editor, com nome e logo próprios: **Apud PDF Reader**.
- Projetado para qualquer pessoa. Do Apud vêm só o visual e uma ligação: "Enviar para o Apud Editor…", no menu "Exportar…" das anotações, e só quando o Apud está instalado.
- O centro: ler com conforto, grifar e anotar, organizar os PDFs.
- **A atualização** é como a do Apud Editor: o computador do Francisco recebe cada versão de teste; as pessoas, só as que ele libera. Nenhuma tela liga o canal de teste. O guia é [atualizacoes.md](atualizacoes.md).

## O que entra na primeira versão
- **Ler:** formulário; área em PDF escaneado; copiar uma área como imagem; caixa de texto e sublinhado; desfazer; teclado e leitor de tela; PDF com senha; leitor padrão do Windows; só o texto.
- **Ferramentas:** PDF em Word; juntar, organizar, dividir, numerar; diminuir o tamanho; imagens em PDF e PDF em imagens; colocar e tirar a senha; cobrir dados; reconhecer o texto.
- **Fora (proposta):** PowerPoint; escanear pelo celular; site em PDF; resumo por IA; editar o texto do PDF; exigir conta.

## O que entrou depois dela
Assinar, na página e pelo gov.br; PDF em Excel; marca-d'água; Word em PDF; comparar dois PDFs; consertar PDF; PDF/A. O que cada uma faz está em "As ferramentas", mais abaixo.

**Ficou de fora destas:**
- **Assinar:** certificado digital dentro do programa.
- **Marca-d'água:** repetir em ladrilho, escolher a letra, tirar a marca de um PDF.
- **Word em PDF:** Excel e PowerPoint em PDF, editar o Word.
- **Comparar:** salvar um relatório, comparar três, juntar as duas versões, comparar Word.
- **Consertar:** recuperar arquivo apagado, tirar senha esquecida, vários de uma vez.
- **PDF/A:** os outros níveis (1, 3, 4, "a" e "u"), PDF/X, carimbo do tempo.

## Os princípios (proposta aceita com o protótipo)
1. **Nunca perder o lugar.** Todo salto deixa um "Voltar para a p. N". Zoom, tela cheia e painéis não tiram a pessoa de onde estava. O PDF reabre onde parou.
2. **Ver sem sair do lugar.** O mouse sobre "Figura 1" mostra a figura; "Deixar ao lado" a prende num painel.
3. **As ferramentas ficam paradas e à vista.**
4. **Nenhum painel abre sozinho.**
5. **Os arquivos ficam onde estão.** O Início mostra as pastas do computador, sem importar nem catalogar.

## A barra de leitura
Três zonas. À esquerda, o que se faz no PDF, com nome: Grifar (a cor atual embaixo e uma seta para trocar), Escrever, Selecionar área. No meio, a página e o tamanho. À direita: procurar, "Aa", tela cheia, imprimir, Anotações (com o número) e Mais. Com Grifar ligado, basta arrastar; com um trecho já selecionado, um clique grifa; Esc desliga. Em janela estreita os nomes somem.
"Mais › Ferramentas" mostra só as que servem para o PDF aberto: "Tirar a senha…" no lugar de "Colocar senha…" quando ele tem senha; "Reconhecer o texto…" quando é escaneado.

## As anotações
- **Ficam gravadas dentro do próprio PDF, quando a pessoa salva**, para aparecerem em qualquer leitor. As feitas em outro programa também aparecem. O original só muda quando ela manda: com "Salvar" (Ctrl+S) ou na pergunta ao fechar. Quem prefere escolhe "Sempre, sem perguntar" em Configurações, e aí o leitor grava sozinho durante a leitura. (27/12/2026)
- **Até salvar, o que ela fez fica guardado no computador**, na pasta do programa, para uma queda de luz não levar.
- **Seis cores:** amarelo, laranja, rosa, lilás, azul e verde, mais o sublinhado.
- **Comentar não grifa.** O trecho só comentado fica limpo na página, com o pontinho; a marca, cinza, só aparece com o mouse em cima. Vale também para a área. Dá para pôr uma cor depois; clicar de novo na mesma cor tira o marca-texto e deixa o comentário. Comentário vazio some sozinho.
- **O trecho já marcado se ajusta:** clicado, ele mostra uma alça em cada ponta; puxar muda onde ele começa ou acaba, e a cor e o comentário ficam. (02/01/2027)
- **Enter confirma o comentário**, na página e no painel; Shift+Enter pula linha. Na caixa do "+ Anotar", Enter pula linha e Ctrl+Enter salva.
- **O painel é um índice do que a pessoa marcou.** Uma parte por página, com o capítulo e "p. 2" presos no alto ao rolar. O trecho tem o traço da cor; o comentário, a caixa cinza com o balão, recuado; a anotação solta é texto sem caixa, com o ícone de nota. As do PDF todo ficam em "Sobre o PDF", no alto.
- **A lista acompanha a leitura**, menos quando o mouse está nela ou a pessoa está escrevendo.
- **O filtro é um menu** ("Todas"): por cor, sublinhado, com comentário, só o que a pessoa escreveu. Exporta-se o que está aparecendo.
- **Os três pontos** de cada uma: trocar a cor, comentar, copiar, apagar (com "Desfazer"). Trecho longo aparece em até quatro linhas.
- **Na margem**, a marca do comentário só aparece quando o mouse está no parágrafo.

## Nada se perde
- **Salvar uma cópia:** nome, pasta e "Levar minhas anotações" (marcado). Depois, "Salvo: …", com "Abrir" e "Mostrar na pasta".
- **PDF que não aceita mudanças:** avisa que as anotações não foram gravadas e oferece "Salvar uma cópia…". Salva, a pessoa continua na cópia, na mesma aba.
- **PDF que mudou de pasta:** se há certeza de qual é, abre direto. Só pergunta quando há mais de um parecido. Se não acha: onde ele estava, "Procurar no computador…", "Tentar de novo" e "Tirar do Início".
- **PDF estragado:** se alguma página abre, abre o que dá, com um aviso; a página perdida diz "Esta página não abriu". A tela de erro só aparece quando nenhuma abre.

## As ferramentas
- A pessoa escolhe a ferramenta, põe o arquivo, ajusta poucas opções no painel à direita e aperta um botão só. O painel mostra como o arquivo novo vai se chamar e onde fica.
- **Na espera** aparecem as próprias páginas: o fio de mel desce por cada uma e a tela diz "Página 3 de 6". **No fim**, o arquivo como ficou, com "Abrir" e "Mostrar na pasta". **Se dá errado**, o motivo e "Tentar de novo".
- "Só algumas" páginas se escolhe clicando nelas ou digitando.
- **Cobrir dados:** nunca só desenhar um retângulo por cima. Apagar o texto e a imagem embaixo, e os dados escondidos do arquivo; conferir a cópia antes de dizer que está pronta.
- **PDF em Word:** o fim traz "Vale conferir", com a página de cada ponto. No escaneado, escolhe-se "Reconhecer o texto" (marcado) ou "Deixar como imagem".
- **PDF em Excel:** cada tabela vira uma aba, ou todas ficam juntas. Na dúvida, o valor é texto. Sem tabela, não se cria arquivo.
- **Assinar:** "Na página" ou "Pelo gov.br", nunca "com o gov.br". Nenhuma frase chama quem assinou de "ele" ou "ela". O leitor não assina pelo gov.br: abre o site depois do clique e acha o PDF que a pessoa baixou.
- **PDF assinado:** só se anota numa cópia. A tela não fala de certificado cancelado: para isso há "Conferir no site do governo…".
- **Marca-d'água:** por cima de todas as páginas, clara o bastante para se ler o que está embaixo. O texto continua a se copiar, e a ficha, a se preencher.
- **Word em PDF:** se há Word no computador, quem converte é ele, escondido. Sem ele, converte o leitor, e a tela avisa que pode sair um pouco diferente. O `.doc` antigo e o que tem senha pedem o Word.
- **Comparar dois PDFs:** lado a lado, só para ler. Nunca dizer que é igual quando não é: o que não se leu ou não se comparou aparece na tela.
- **Consertar PDF:** nunca dizer que recuperou tudo se faltou algo. A página que se perdeu fica em branco, e a tela diz qual é.
- **PDF/A:** sai sempre o PDF/A-2b, sem escolha de nível, e só se diz que é PDF/A depois de conferir a cópia.
- **A página Ferramentas** tem quatro fileiras. A última, "Conferir e guardar", tem Reconhecer o texto, Comparar, Consertar e PDF/A.
