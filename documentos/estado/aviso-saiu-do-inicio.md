# Conserto · O aviso "saiu do Início" na frente da leitura

Visto em 25/12/2026 num vídeo do computador do Francisco, com a versão 0.1.36.

## O defeito
"… saiu do Início · Desfazer" tem um botão, por isso espera a pessoa. Mas ia junto para qualquer outra aba: aberto o PDF de novo (dois cliques no Explorador), ficava na frente do texto até ela fechar.

## O conserto
- O aviso agora é `passa` (`src/pecas/Aviso.tsx`): fica enquanto a pessoa está onde ele apareceu, e some quando ela vai a outra aba, tela ou ferramenta.
- "Anotação apagada · Desfazer" tinha o mesmo jeito, e ia parar em cima de outro PDF. Some do mesmo modo. Ctrl+Z continua desfazendo no PDF dela.
- Na tela "Não encontrei…", "Tirar do Início" fecha a aba **antes** de avisar, senão o aviso sumiria na mesma hora.

## Decidido sem o Francisco
- Quem vai a outra aba e volta ao Início já não vê o "Desfazer". Nada foi apagado: abrir o PDF de novo o devolve ao Início.

## Falta ver no Windows
- No Início, tirar um PDF (botão direito): o aviso aparece com "Desfazer". Abrir esse PDF com dois cliques no Explorador: o aviso some.
