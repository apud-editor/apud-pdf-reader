# Apud PDF Reader: regras para o Claude

Lido no começo de toda sessão. O prompt da parte diz *o que* fazer; este arquivo diz *como* trabalhar. Se discordarem, pergunte ao Francisco.

## O projeto
Um leitor de PDF para Windows, feito para qualquer pessoa: ler com conforto, grifar e anotar, organizar PDFs, e as ferramentas do dia a dia (juntar, dividir, PDF em Word…). Tauri (Rust) e React/TypeScript.

**É um programa separado do Apud Editor.** Do Apud vêm só o visual e uma ligação pontual (enviar anotações). Nenhuma tela, palavra ou exemplo supõe trabalho acadêmico, citação ou obra. Não crie dependência do Apud.

## Começar uma parte
O Francisco cola o pedido da parte (o prompt) na conversa. Então leia, nesta ordem:
1. este arquivo;
2. o pedido inteiro;
3. `documentos/plano.md`: a linha da parte e **o que as outras partes estão fazendo ao mesmo tempo**;
4. as telas dela em `documentos/prototipo/` (a foto **e** a fonte) e `documentos/consulta/desenho.md`;
5. os registros de `documentos/estado/` de que ela depende.

Se ele só disser o nome da parte, sem o pedido, não invente: peça que cole o pedido. **Os prompts não se salvam no repositório.**

## Quem faz o quê
O Claude programa. O Francisco não programa: ele testa, decide e aprova. Fale em português simples, e explique cada termo técnico na primeira vez. Toda parte termina com: o que mudou, o que você decidiu sozinho e como ele testa, passo a passo.

## Várias partes ao mesmo tempo
As partes de uma onda são feitas em sessões paralelas, sem se falarem. Para não se atropelarem:
- **Cada parte tem as suas pastas** (a coluna "Mexe em" do plano). Fora delas, só leia.
- **Ligar algo ao programa é por encaixe** (`src/encaixes/index.ts`): crie um arquivo `.encaixe.tsx` na sua pasta. Não existe lista central para editar.
- **Os contratos** (`src/contratos/`) valem para todos. Precisa mudar um? Só acrescente, de um jeito que não quebre os outros, e diga em destaque no PR. Mudança que quebra: pare e pergunte.
- **Arquivos que muita gente toca** (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `capabilities/default.json`): acrescente uma linha, em ordem alfabética, e nada mais.
- **Conflito em `package-lock.json` ou `Cargo.lock`:** nunca junte à mão. Fique com o do `main` e rode `npm install` ou `cargo check` de novo.
- **O registro é só seu:** `documentos/estado/<parte>.md`. Não edite o de outra parte nem marque andamento no plano.
- **Quem chega depois se refaz sobre o `main`**, roda tudo de novo e só então entra.
- **Precisa de algo que outra parte ainda não entregou?** Use o contrato e uma versão de mentira nos testes (`LojaNaMemoria`, `ponteDeMentira`). Não faça a parte da outra.

## As regras que não se quebram
1. **Nunca perder nem estragar o PDF da pessoa.** Toda gravação passa pela caixa `guarda`. As ferramentas salvam uma cópia nova, nunca por cima. Se uma anotação não pôde ser gravada, a pessoa fica sabendo na hora.
2. **Nada da pessoa sai do computador.** A única conversa do programa com a internet é a da atualização, com o GitHub: pergunta qual é a versão mais nova e, só depois do clique, baixa o instalador. Ela não leva nada dos PDFs, nem nomes de arquivo, nem quem é a pessoa. Quem fala com a internet é o Rust (`src-tauri/src/atualizacao.rs`): a CSP e `capabilities/` não se afrouxam. Sem telemetria, sem fonte ou peça baixada na hora. Fora disso, só a pessoa clicando num link.
3. **O PDF é de fora e pode ser malicioso.** Nunca rode JavaScript de dentro dele, nunca abra sozinho um endereço ou arquivo que ele pede, e mostre o endereço inteiro antes de abrir um link.
4. **Nenhum documento de pessoa de verdade entra no repositório.** Os PDFs de prova são inventados (`testes/pdfs/LEIA-ME.md`).
5. **Licenças:** só bibliotecas livres sem condições (MIT, Apache-2.0, BSD, ISC e parecidas; nas letras, OFL). Nada de GPL ou AGPL (o MuPDF e o PyMuPDF são AGPL). Toda biblioteca nova é dita no PR com a licença dela.

## O desenho
- As telas estão **aprovadas**. Faça o que a foto e a fonte mostram, com as mesmas palavras. O código da fonte não se copia: foi escrito para desenhar, não para durar.
- Cores, letras, cantos e sombras moram em `src/tema/tema.css`. Nenhuma cor solta numa tela. Peça comum mora em `src/pecas/`.
- **O texto da tela:** o botão diz o que faz, com "…" quando abre uma janela. Não escreva avisos nem explicações que o Francisco não pediu.
- Decida sozinho e conte no PR: espaçamento, tamanho e estado que o protótipo não mostra. **Pergunte antes:** disposição, elemento novo, cor, letra, ícone, animação ou o jeito de uma função.
- Tudo funciona pelo teclado e tem nome para o leitor de tela. Área de clique de no mínimo 24 × 24 px. Respeite o movimento reduzido.

## Testar
- Durante o trabalho, só os testes do que mudou. No fim, com tudo no commit, `npm run conferir-tudo` uma vez. Falhou? Corrija e rode de novo.
- **Todo erro corrigido ganha um teste** que falharia sem a correção.
- **Tela nova ou mexida é vista num Chrome de verdade** (`npm run dev`): tema claro e escuro, 1400 e 1000 px de largura, sem erro no console, com a foto do protótipo ao lado.
- O programa inteiro só se confere no Windows. O check do GitHub o monta lá; peça ao Francisco só o que não dá para testar daqui.
- Sem limite de testes quando a mudança grava, apaga ou move arquivo da pessoa.

## PR e merge
- Um PR por parte, a partir do `main` atualizado. Um gancho barra o PR sem o `conferir-tudo` passado.
- Na nuvem, abra com `gh api repos/{dono}/{repo}/pulls`.
- **Faça o merge sozinho** quando o `conferir-tudo` passou e o check "Testes" está verde.
- **Espere o "sim" do Francisco** quando a parte grava, apaga ou move arquivo da pessoa (o plano marca quais). Deixe o PR pronto e diga, em linguagem simples, o que poderia se perder, o que foi testado e o que falta.
- Mudança em `.github/workflows` vai em destaque, com o motivo. As regras de segurança das receitas estão em `documentos/consulta/atualizacoes.md`, e um teste as vigia.
- **O que entra no `main` vira versão de teste** e chega ao computador do Francisco (menos o que só mexe em `documentos/`). Quem libera para as pessoas é só ele.
- **O repositório é público.** Nada pessoal em arquivo, commit, PR ou comentário.
- Achou outra coisa para melhorar? Escreva em "Ficou para depois", no seu registro. Não faça nesta parte.

## O registro da parte
`documentos/estado/<parte>.md`, curto: o que existe agora, as decisões tomadas sem o Francisco, o que ficou para depois e o que a próxima parte precisa saber.

## Onde fica cada coisa
| Pasta | O que é |
|---|---|
| `src/contratos/` | O que as partes combinam entre si |
| `src/encaixes/` | Como uma parte se liga ao programa |
| `src/ponte/` | A interface falando com o programa |
| `src/leitura/`, `src/anotacoes/`, `src/inicio/`, `src/ferramentas/`, `src/conversor/`, `src/reconhecer/` | As telas e o miolo de cada assunto |
| `src/atualizacao/` | Quando procurar uma versão nova, e gravar tudo antes de instalar |
| `src/pecas/`, `src/tema/`, `src/marca/`, `src/moldura/` | O que é comum a todas |
| `src-tauri/caixas/guarda` | A gravação segura |
| `src-tauri/caixas/atualizacao` | As regras da atualização: de onde vem, o que é mais novo, o que se recusa |
| `src-tauri/caixas/oficina` | O que mexe no PDF (PDFium), em processo separado |
| `src-tauri/src/` | O programa: um arquivo por assunto |
| `testes/pdfs/`, `testes/contratos/` | PDFs de prova e exemplos lidos pelos dois lados |
