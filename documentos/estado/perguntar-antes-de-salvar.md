# Perguntar antes de salvar no PDF

Fotos: [a pergunta ao fechar, com um e com vários](perguntar-antes-de-salvar-fotos/pergunta.webp); [a escolha, e o aviso depois de uma queda](perguntar-antes-de-salvar-fotos/escolha-e-queda.webp).

## Quando o original muda
- Em **"Perguntar"** (o que vale sem nada escolhido): só com "Salvar", Ctrl+S ou "Salvar" na pergunta ao fechar.
- Em **"Sempre, sem perguntar"**: sozinho, 0,7 s depois de cada mudança, como era antes.

## O que existe
- **A escolha:** `salvar`, em `src/configuracoes/escolhas.ts`. `perguntaAntesDeSalvar()` responde.
- **A loja** (`src/ponte/loja-no-pdf.ts`): em "Perguntar", o estado é `"por-salvar"`. `salvar()`, `descartar()`, `porSalvar()`, `falta()`, `comoCopiar()`. Fechar a loja não grava.
- **A pergunta** (`src/anotacoes/pagina`): `SalvarAoFechar.tsx` é a janela; `ao-sair.ts` junta as abas quando o programa fecha ou se atualiza; `SalvarAntesDeSair.tsx` é a de vários. "Salvar" no Mais: `salvar.encaixe.ts`. O que ainda está num campo ou num comentário aberto entra antes (`src/anotacoes/entregar.ts`).
- **O rascunho:** `src/ponte/rascunho.ts`, `src-tauri/src/rascunho.rs` e `caixas/guarda/src/rascunhos.rs`. Um arquivo por PDF, na pasta de dados do programa, com nome que não diz de que PDF é. No Windows vai cifrado para o usuário (DPAPI). O novo só tira o antigo depois de estar inteiro no disco. `queda.ts` mostra os avisos.
- **O PDF como está na tela** (`src/ponte/como-na-tela.ts`), para as ferramentas e a impressão: `lerComoNaTela` (na memória) e `noDiscoComoNaTela` (num arquivo em `passagem`, na pasta do programa, que se apaga com `largar()` e também ao abrir e ao fechar o programa).

## O que foi provado
- **No programa montado (Linux), pelos bytes, pela data e pelo número do arquivo:** o original ficou igual com grifo, comentário, área, texto escrito e campos; ao trocar de aba, ver as Informações, salvar uma cópia, abrir a impressão, Esc, "Não salvar", desistir da cópia; e ao dividir, numerar, organizar, diminuir, pôr senha, converter em Word e em imagens, cobrir, assinar e reconhecer. O que saiu das ferramentas tem o que faltava salvar. A pasta `passagem` ficou vazia depois de cada uma.
- **Derrubado (`kill -9` e encerrado):** tudo voltou. Com o PDF mudado, movido e com menos páginas também; neste, o que não coube ficou avisado, foi para uma cópia e não se perdeu.
- **A janela do programa** pelo pedido do sistema, com um e com dois PDFs, e com um que não deixa gravar.
- **No programa instalado, num Windows do GitHub** (`scripts/prova-da-atualizacao.ts`): a pergunta vem antes de instalar a versão nova, fechá-la cancela, e "Salvar" grava e instala. Derrubado com algo por salvar em dois PDFs, um deles com senha, tudo voltou, e o rascunho estava cifrado. Fechar a janela pelo pedido da barra de tarefas e do Alt+F4, minimizada ou não, pergunta antes; o desmarcado não mudou.
- **1.000 grifos por salvar, 100 páginas:** no Chrome, a rolagem é a mesma com e sem eles (16,7 ms por quadro; 16,8 ms no pior). O rascunho tem 0,4 MB e chega ao disco 62 ms depois da pausa de 0,7 s. No programa montado, a maior parada da tela ao grifar foi de 44 ms. "Salvar" grava os 1.000 em 0,9 s.

## Dois defeitos achados
- Num PDF com senha, a cifra muda a cada cópia. "Cobrir dados" e "Diminuir", com algo por salvar, achavam que o arquivo tinha mudado e liam tudo de novo. Agora comparam o que se pôs por cima (`marcaDaCopia`).
- Em "Sempre", Word, imagens, diminuir e senhas liam o disco sem esperar a gravação: um grifo feito um instante antes ficava de fora.

## Decisões tomadas sem o Francisco
- Na janela de vários, marcar "salvar sempre" marca todos: ninguém escolhe salvar sempre e joga um fora. Com todos desmarcados, "Salvar" fica apagado.
- Ctrl+S não mostra aviso quando dá certo; o leitor de tela diz "Salvo". Se não dá, vem o motivo.
- Depois de um "Salvar" que falhou, não se tenta sozinho de novo: espera a pessoa.
- Se o rascunho não pôde ir para o disco (disco cheio, por exemplo), o leitor tenta de novo sozinho e não avisa: o PDF não mudou, e a pergunta ao fechar continua vindo.
- A cópia sem as anotações, ou com alguma de fora, não fecha a aba.
- Quem sai com "feche de novo", depois de uma falha, acha tudo de volta ao reabrir.
- Assinado, protegido ou estragado: não aceita mudanças, e a cópia dele perderia a assinatura. As ferramentas usam o original e dizem que as anotações não foram, com a frase que já existia.
- O PDF que mudou de pasta **e** de conteúdo não se reconhece: o rascunho espera no lugar antigo.

## Ficou para depois
- Word e imagens não dizem quando uma anotação ficou de fora (só acontece num PDF que não aceita mudanças).
- Rascunho de um PDF que nunca mais se abre não tem prazo para sair.
- O site diz "Fica tudo gravado no próprio PDF": conferir a frase quando esta versão for liberada.

## NÃO verificado
- No computador do Francisco: desligar o Windows com o programa aberto (derrubar o programa, que é pior, foi provado) e imprimir em papel.
- "Juntar", tirar a senha e exportar foram provados só nos testes automáticos, e não no programa montado.

## Para as próximas partes
- Uma ferramenta nova lê o PDF com `lerComoNaTela` ou `noDiscoComoNaTela`, e nunca direto do caminho. O nome e a pasta que ela sugere continuam os do original.
- `estado()` diferente de "gravado" não quer mais dizer que está gravando ou que falhou.
- Para testar o que grava sozinho, ponha `mudarEscolhas({ salvar: "sempre" })`; em `servirTelas`, `{ escolhas: { salvar: "sempre" } }`.
