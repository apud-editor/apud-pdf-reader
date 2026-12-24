# Consertos da terceira rodada de testes no Windows

Achados em 24/12/2026 com a versão c1c8380. Os consertos da segunda rodada (PRs 40 e 42) passaram. Nada aqui muda como o programa grava, apaga ou move arquivos.

## O que mudou
- **Lado a lado, com "Rolar juntos": puxar o divisor levava a pessoa da página 4 para a 2** (`src/leitura/ao-lado/juntos.ts`). O PDF curto, parado no fim, muda de lugar quando a largura dele muda, e o programa entendia isso como rolagem. Agora só quem a pessoa rolou por último guia o outro. Vale também para o zoom e para a janela que muda de tamanho.
- **"Salvar uma cópia…" e "Exportar…" com a pasta apagada** (`src/ponte/copia.ts`). O programa só conferia a pasta se já soubesse que o PDF sumiu, e sem anotação nova ele não sabe. Agora confere sempre. Se a pasta não responde em 2 segundos (rede vagarosa) e o PDF não deu sinal de ter sumido, ela continua a oferecida.
- **O aviso "… está pronto" de "Organizar páginas"** fica nela: some em "Voltar à leitura". Também some um "Salvo: …" quando se abre "Organizar páginas", "Imprimir" ou o lado a lado. Quem salva pela pergunta "Sair sem salvar?" já sai da tela, e o aviso aparece onde a pessoa chegou, mesmo que a aba tenha fechado.
- **O pé da leitura** (`src/leitura/canto.ts`). O aviso, os recados ("Faltam 13 campos") e "Voltar para a p. N" se medem, e só sobem quando se encontram: o aviso embaixo, os recados em cima dele, a volta em cima dos dois. Antes havia uma regra pela largura da janela, que não contava os painéis: além do defeito achado, o aviso também cobria o recado.

## Decidido sem o Francisco
- A ordem em que as três peças se empilham.

## O que as próximas partes precisam saber
- Uma tela nova que abre por cima da leitura chama `mudouDeLugar()` ao abrir e ao fechar.
- Uma peça nova no pé da leitura entra em `arrumar`, em `canto.ts`.

## Falta ver no Windows
- `horta.pdf` na página 4, ao lado de `colunas.pdf`, com "Rolar juntos": puxar o divisor de um lado a outro. A página não muda.
- Abrir um PDF, apagar a pasta dele, e, sem anotar nada, "Salvar uma cópia…": oferece Documentos.
- "Organizar páginas", salvar, "Voltar à leitura": o aviso some.
- `ficha.pdf` com os dois painéis abertos, ir à página 2 pela miniatura: "Voltar para a p. 1" fica em cima de "Faltam 13 campos".
