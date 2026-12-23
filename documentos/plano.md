# O plano

Escrito em 23/12/2026. **Etapa** é o assunto; **onda** é o que se faz ao mesmo tempo. As partes de uma onda não dependem umas das outras. O andamento não se marca aqui: uma parte está pronta quando o registro dela existe em `documentos/estado/` no `main`.

## As ondas
| Onda | Partes | Começa quando |
|---|---|---|
| 1 | 1a, 1b, 1c, 1d, 1e, 1f | já |
| 2 | 1g | 1a, 1b e 1d estão no `main` |
| 3 | 2a, 2b, 2c, 2d, 2f, 3a, 3b, 4a | 1g está no `main` (3a pede também a 1c) |
| 4 | 2e, 2g, 3c, 3d, 3e, 4b, 4c, 4d, 4e, 4f, 4g | conforme a coluna "Depende de" |
| 5 | 5a, 5b | as etapas 2, 3 e 4 estão no `main` |
| 6 | 5c, 5d | a onda 5 está no `main` |

Não é preciso rodar a onda inteira de uma vez. Se for escolher, comece pelas partes de que outras dependem: **1a, 1b e 1d**, depois **1c**; na onda 3, **3a e 4a**.

## Etapa 1: a base
| Parte | O que é | Mexe em | Depende de | Modelo | Espera o "sim"? |
|---|---|---|---|---|---|
| 1a | A janela, as peças e a marca | `src/moldura`, `src/pecas`, `src/tema`, `src/marca`, `src/App.tsx` | nada | Opus | não |
| 1b | As páginas na tela | `src/leitura` | nada | Opus | não |
| 1c | A oficina do PDF e a gravação segura | `src-tauri/caixas`, `src-tauri/src/oficina.rs`, `src/ponte/oficina.ts` | nada | Opus | **sim** |
| 1d | O instalador e o PDF no Windows | `.github`, `src-tauri/windows`, `src-tauri/tauri.conf.json`, `src-tauri/src/abrir.rs`, `src/ponte/abrir.ts` | nada | Sonnet | não |
| 1e | Reconhecer o texto: o miolo | `src/reconhecer`, `public/reconhecer` | nada | Sonnet | não |
| 1f | PDF em Word: o miolo | `src/conversor` | nada | Opus | não |
| 1g | Juntar tudo e medir no Windows | `src/App.tsx`, `src/leitura`, `src/moldura` | 1a, 1b, 1d | Sonnet | não |

**No fim da etapa 1:** um programa instalado no computador do Francisco que abre e mostra PDFs, com a cara aprovada, e as medidas de rapidez feitas nele.

## Etapa 2: ler
| Parte | O que é | Telas do protótipo | Depende de | Modelo | Espera o "sim"? |
|---|---|---|---|---|---|
| 2a | Ir e voltar: a página na barra, páginas e sumário, links, ver a figura sem sair do lugar, "Voltar para a p. N", reabrir onde parou | Ler 1, 3, 4 | 1g | Opus | não |
| 2b | Jeitos de ver: "Aa", só o texto, página papel e escura, margens cortadas, duas páginas, tela cheia | Ler 5, 8 | 1g | Opus | não |
| 2c | Procurar no PDF e ouvir a página | Ler 1 | 1g | Sonnet | não |
| 2d | O Início: continuar a ler, recentes, favoritos, pastas, busca pelo nome e pelo texto, a primeira vez | Ler 6, 7 | 1g | Opus | não |
| 2e | Preencher formulário | Ler 9 | 3a | Opus | **sim** |
| 2f | Imprimir e Informações do PDF | Ler 14, 15 | 1g, 1c | Opus | não |
| 2g | Dois PDFs lado a lado | Ler 13 | 2a | Sonnet | não |

## Etapa 3: anotar
| Parte | O que é | Telas do protótipo | Depende de | Modelo | Espera o "sim"? |
|---|---|---|---|---|---|
| 3a | Grifar, sublinhar e comentar na página, e gravar no PDF | Ler 2 | 1c, 1g | Opus | **sim** |
| 3b | O painel Anotações (com a loja de mentira até a 3a entrar) | Ler 2 | 1g | Opus | não |
| 3c | Selecionar uma área, escrever na página, copiar como imagem | Ler 10, 11 | 3a | Opus | **sim** |
| 3d | Nada se perde: salvar uma cópia, PDF que não aceita, mudou de pasta, sumiu ou está estragado | Ler 17 a 22 | 3a, 2d | Opus | **sim** |
| 3e | Exportar as anotações (PDF, Word, copiar) e enviar para o Apud Editor | Ler 2 | 3b | Sonnet | não |

## Etapa 4: as ferramentas
Todas salvam uma cópia nova, nunca por cima.

| Parte | O que é | Telas do protótipo | Depende de | Modelo | Espera o "sim"? |
|---|---|---|---|---|---|
| 4a | A página Ferramentas e o molde comum: escolher, esperar, pronto, não deu certo, e o menu "Mais › Ferramentas" | Ferramentas 1, 9, 10, 11 | 1g | Opus | não |
| 4b | Juntar, organizar, dividir e numerar páginas | Ferramentas 2 a 5 | 4a, 1c | Sonnet | não |
| 4c | PDF em imagens e imagens em PDF | Ferramentas 12, 18 | 4a, 1c | Sonnet | não |
| 4d | Diminuir o tamanho, colocar e tirar a senha; abrir PDF com senha | Ferramentas 6, 15, 16; Ler 12 | 4a, 1c | Opus | não |
| 4e | Cobrir dados | Ferramentas 14 | 4a, 1c | Opus | **sim** |
| 4f | Reconhecer o texto e o PDF escaneado | Ferramentas 7; Ler 11 | 4a, 1c, 1e | Opus | não |
| 4g | PDF em Word, também o escaneado | Ferramentas 8 a 11, 19 | 4a, 1e, 1f | Opus | não |

A 4e espera o "sim" porque um dado mal coberto é um dano que não se desfaz.

**Desenhadas, mas fora da primeira versão:** PDF em Excel e Word em PDF. Não aparecem no programa até existirem. "Assinar" também fica para depois.

## Etapa 5: acabar
| Parte | O que é | Depende de | Modelo |
|---|---|---|---|
| 5a | Configurações e o leitor padrão do Windows | etapas 2 a 4 | Sonnet |
| 5b | Teclado, leitor de tela, contraste e movimento, em todas as telas | etapas 2 a 4 | Opus |
| 5c | Revisão no Windows, com os PDFs do Francisco, e as medidas outra vez | 5a, 5b | Opus |
| 5d | O nome definitivo, o repositório público, a atualização automática e a primeira versão para as pessoas | 5c | Opus |

## Os prompts
Ficam fora do repositório: o Francisco cola o de cada parte na sessão. Os da onda 1 e o da 1g estão escritos. Os seguintes são escritos no Projeto do Claude depois da 1g, com o código já no `main`: escrever agora seria adivinhar.

## Em aberto (decide o Francisco)
- O nome definitivo.
- Quando o repositório vira público. A atualização automática e o site dependem disso; o prazo é a 5d.
- O que acontece com as cores laranja, lilás e azul ao enviar uma anotação para o Apud Editor, que só tem três (3e).
