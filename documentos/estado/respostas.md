# As respostas ficam embaixo do comentário

Alguém respondia a um comentário no Acrobat, e a resposta aparecia como uma nota solta, no alto da página e sem nome. Agora ela fica embaixo do comentário, com o nome de quem escreveu.

Fotos: [o painel](respostas-fotos/painel.webp), [o cartão](respostas-fotos/cartao.webp) e [a página](respostas-fotos/pagina.webp), antes e depois; [escuro e contraste](respostas-fotos/escuro-e-contraste.webp); [uma conversa comprida](respostas-fotos/conversa-comprida.webp).

## O que existe
- **O contrato:** `Nota.respondeA`, o código da anotação que começou a conversa (só acréscimo). `testes/contratos/respostas.json` é o que a oficina lê em `respostas.pdf`; o navegador, sem a oficina, mostra esse mesmo.
- **A oficina** (`ler.rs`): é resposta a nota com `/IRT` para outra que se mostra, menos em `/RT /Group`. `primeiras` acha quem começou e desfaz as voltas sem fim. `anotar.rs` (`ligar`) escreve a ligação só onde ela mudou; de uma anotação de outro programa, só o `/IRT` e o `/RT` podem mudar, e a conferência recusa o resto.
- **As telas:** `src/anotacoes/conversas.ts` (`conversasDe(lista)`) separa quem começa e quem responde. Quem conta, filtra, desenha ou exporta usa `comecam`, e não a lista. `apagar.ts` é o mesmo para a página e o painel.

## O que não pode se perder, e o que prova
Cada linha do pedido tem um teste que muda, grava, fecha e abre: na oficina (`tests/anotacoes.rs`, no arquivo) e na tela (`src/anotacoes/respostas.test.ts`).
- **No programa montado (no Linux), com arquivo de verdade:** comentar, responder por fora do jeito do Acrobat, pintar, apagar, desfazer, grifar por cima, apagar uma resposta, fechar e abrir. O autor, a data e a ligação voltaram iguais.
- **Os bytes do PDF não mudam**, e os arquivos novos abrem no qpdf e no poppler sem erro.
- **Os outros 24 PDFs de prova** se leem como na versão de antes, anotação por anotação.
- **"Cobrir dados"** tira as respostas e os nomes da cópia (`tests/cobrir.rs`).

## Medidas
No Chrome deste computador, versão de desenvolvimento, 700 páginas. "Hoje" é a versão de antes, medida na mesma hora:

| | Hoje, 2.000 anotações | 1.000 anotações e 1.000 respostas |
|---|---|---|
| Abrir o painel (o do meio de seis) | 0,27 s | 0,27 s |
| Rolar devagar | 60 quadros por segundo, o pior em 25 ms | 60, o pior em 22 ms |
| Rolar depressa | 47 a 60, o pior em 48 ms | 55 a 61, o pior em 42 ms |
| Apagar e desfazer | 0,31 s e 0,11 s | 0,30 s e 0,11 s |
| A oficina ler o arquivo | cerca de 1 s | cerca de 1 s |

## Decisões tomadas sem o Francisco
- O aviso diz o que saiu: "Comentário e 2 respostas apagados", "Grifo e 1 resposta apagados" (quando não havia comentário), "Anotação e 3 respostas apagadas" (uma nota), "Resposta apagada".
- Apagada a última resposta de um trecho sem cor e sem comentário, o trecho sai junto: não sobrou nada nele. Desfazer devolve os dois.
- "Copiar", numa resposta, copia só ela, com o nome.
- No Word, a resposta é um parágrafo recuado, com o nome em negrito.
- No painel, as setas passam também pelas respostas. No cartão, o Tab chega à lista delas, e as setas a rolam.
- No lado a lado, o balão de uma conversa comprida é mais alto e rola: ali não há cartão que a mostre.
- A resposta a uma parte de um trecho que atravessa páginas aparece, no painel, embaixo dessa parte; na página, no cartão e ao exportar, vale para o trecho inteiro.
- Se alguém responde, em outro programa, ao comentário que a pessoa apagou aqui sem gravar ainda, a resposta nova fica, como nota solta.

## O que mudou fora das pastas da parte
- `montar.rs`: numa página que entra duas vezes no PDF montado, as respostas da segunda apontavam para o comentário da primeira. E a resposta a uma nota "do PDF todo" ficava para trás quando a página dela saía.
- `src/leitura/texto/`: para quem ouve, o grifo que só tem resposta também se diz "comentado".
- `src/ponte/`: a loja aceita que uma resposta de fora mude de comentário (nada mais nela), e a cópia de mentira leva a resposta com o comentário.
- `Flutuante.tsx`: com o cartão aberto e as folhas longe dele, o Tab entrava num cartão que não se via. Agora elas voltam ao trecho. Já era assim antes.
- `src/moldura/prova/exame.ts`: o exame das telas entende a peça que o mouse atravessa e o balão que é só do mouse. Nenhuma tela dele tinha anotação na página.

## Ficou para depois
- Responder de dentro do leitor; o nome no comentário que começou a conversa; "Aceita" e "Rejeitada".
- O "Aceita" de um comentário apagado continua no arquivo, escondido, como antes.
- Num trecho de duas páginas coberto por um grifo de uma só, a resposta da outra página passa a responder a uma anotação de página diferente. O leitor mostra certo; outro programa pode não mostrar.

## NÃO verificado
- O Acrobat de verdade, nos dois sentidos: uma resposta feita nele, e o arquivo gravado aqui aberto lá. O PDF de prova imita os campos que ele grava.
- O Windows e o Narrador.

## Para as próximas partes
- Tela nova que lista anotações: `conversasDe(lista).comecam`. Quem apaga: `apagarDaLoja`.
- Uma peça que recebe `Conversas` inteira faz o React de desenvolvimento comparar milhares de anotações a cada mudança (7 s para apagar uma). Passe só `respostas`.
