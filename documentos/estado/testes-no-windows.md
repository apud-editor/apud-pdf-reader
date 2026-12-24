# Conserto · Três defeitos achados no Windows

Achados em 24/12/2026, com o instalador #25 (408becf).

## 1. O programa apagava as imagens que acabara de salvar
- **O que era:** as ferramentas que entregam os arquivos aos poucos (PDF em imagens, e as outras que salvam vários) desfazem o que já saiu quando a pessoa cancela. Essa escuta continuava ligada depois de pronto, e sair da ferramenta também manda parar: os arquivos sumiam da pasta.
- **O que mudou:** `sessao.ts` desliga a escuta quando termina. E `Entrega.aceitar()` (`entrega.ts`) é a segunda barreira: aceita, a entrega não se desfaz mais, chame quem chamar.
- **Prova:** `sessao.test.ts`, `entrega.test.ts` e `fica-na-pasta.test.tsx`, com três jeitos de salvar (um arquivo, vários juntos, vários aos poucos) e sete saídas em cada um. Sem o conserto, 7 falham.
- Fechar o programa pela metade continua limpando a pasta; fechar depois de pronto, não. A lista de quem está pela metade foi do `salvar.rs` para a caixa `guarda` (`grupos.rs`), igual, para poder ser testada com arquivos de verdade.

## 2. Reconhecer o texto perdia palavras sem avisar
- **O que era:** numa linha lida com certeza média, toda palavra abaixo de 65 caía. Num livro gasto, isso é a página inteira.
- **O que separa o impresso da letra de mão** não é a certeza, é **a altura em que cada palavra pousa**. Na impressão todas pousam no mesmo risco que as vizinhas; a mão sobe e desce. `certeza.ts` mede isso, já com a folha torta, de lado ou curva. Numa linha impressa, a palavra duvidosa fica. Em rabisco, mancha e letra de mão, vale a regra antiga.

| 133 páginas inventadas, 9 letras impressas e 15 de mão | Certeza média | Desencontro, em tamanhos de letra |
|---|---|---|
| Impresso limpo | 90 a 95 | até 0,002 |
| Impresso gasto | 61 a 88 | até 0,023 |
| Letra de mão legível | 60 a 94 | de 0,055 para cima |

O corte é 0,045.

| Palavras lidas certo e jogadas fora | Antes | Agora |
|---|---|---|
| 42 páginas impressas (14.178 palavras) | 1.191 | 0 |
| 12 páginas de livro, com outras letras, folha curva, títulos e versos | 166 | 5 |
| `testes/pdfs/livro-antigo.pdf`, a página de livro (230 palavras) | 84 somem | 0 |

- As 5 que ainda saem são linhas soltas (um título, o alto da página) lidas com certeza abaixo de 48. Dali para baixo não se separam de uma mancha ou de um rabisco.
- Na letra de mão quase nada mudou: em 40 páginas, 651 palavras erradas ficam (eram 624). Num formulário impresso e preenchido à mão, passam algumas a mais (de 14 para 19, e de 11 para 16).
- Numa página quase ilegível, em que menos da metade se lê, o filtro ainda tira muito (de 2.870 para 2.351).
- **Prova:** `certeza.test.ts` (o caso antigo da letra de mão não foi tocado) e `reconhecer.chrome.test.ts`, que lê o livro e a carta com o reconhecimento de verdade.
- **O PDF em Word** nunca passou por esse filtro: a palavra duvidosa sempre vai para o Word, e a página fica em "Vale conferir". Agora há um teste (`converter.test.ts`).

## 3. O PDF em português que se diz em inglês
- **O que era:** o idioma vinha só do que o PDF diz, e muitos programas escrevem ali o ajuste do computador.
- **O que mudou:** `src/reconhecer/idiomas.ts` conta as palavras mais comuns que só um dos quatro idiomas usa. `idiomaDoPdf(pdf)` olha até 8 páginas espalhadas. Com menos de 10 dessas palavras, ou sem um vencedor claro (o dobro do segundo), vale o que o PDF diz; sem nada, português. Se o texto e o PDF dizem o mesmo, fica o do PDF, que ainda diz o país ("pt-PT").
- **Quem usa:** o PDF em Word, "Ouvir esta página", "Reconhecer o texto" e o reconhecimento na leitura. Num PDF misturado, o idioma das imagens é o das páginas que já têm texto. O que a pessoa escolhe na lista vale mais que tudo.
- **Prova:** `idiomas.test.ts` (os quatro idiomas, com o PDF certo, errado e calado, e com pouco texto) e um teste em cada lugar que usa. `oficio.pdf` e `apostila.pdf` tinham o mesmo defeito do contrato.

## Decisões tomadas sem o Francisco
- Se o PDF diz um idioma que o leitor não sabe (italiano, catalão), pede-se mais do texto para contrariá-lo. O galego fica com o português: por estas contas não se separam.
- Palavra duvidosa numa linha impressa só cai quando a caixa dela não tem tamanho de letra: sujeira do papel.

## Conferido no programa montado, no Linux, com arquivos no disco
- Imagens, dividir e numerar: tudo continua na pasta depois de converter de novo, abrir outra ferramenta, ir ao Início e fechar a janela. O programa de antes apagava as 6 imagens.
- Cancelar ou fechar a janela no meio de 60 imagens: não sobra nenhuma.
- `livro-antigo.pdf` reconhecido e `contrato.pdf` em Word (sai em `pt-BR`).

## Ficou para depois
- **PDF em Word de um PDF misturado:** a lista "Idioma do texto" ainda começa em Português. Usar ali o idioma das outras páginas muda o que se vê.
- As anotações exportadas em Word saem sempre como português.

## O que as próximas partes precisam saber
- Precisa do idioma de um PDF? `idiomaDoPdf`, e nunca `informacoes().idioma`.
- Quem entregar arquivos aos poucos por fora do molde chama `concluir()` e depois `aceitar()`.
