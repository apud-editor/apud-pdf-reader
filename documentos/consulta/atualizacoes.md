# Como o programa se atualiza

Para o Francisco: ligar o canal de teste, liberar uma versão e o que fazer quando algo dá errado. No fim, [Por dentro](#por-dentro), para quem mexer nas receitas do GitHub ou no código.

## Em poucas palavras
- Cada mudança que entra no `main` (a versão oficial do código) vira uma versão de teste, montada, assinada e publicada pelo GitHub, sem ninguém fazer nada. Mudança só em `documentos/` não conta.
- O programa procura uma versão nova alguns segundos depois de abrir e, aberto, uma vez por dia. Se achar, mostra "Há uma versão nova do Apud PDF Reader", com "Atualizar". Nada é baixado sem o clique.
- Ao clicar: ele baixa, confere a assinatura, grava tudo, fecha, instala e abre de novo. Se algo não puder ser gravado, não instala e diz por quê.
- **Assinatura da atualização** é uma marca que só quem tem a chave secreta consegue pôr no instalador. O programa leva a chave pública, que só serve para conferir, e recusa um instalador sem a marca certa. Não é o certificado do Windows, que tiraria o aviso de "programa desconhecido" e ficou para depois.

## Os dois canais
| Canal | Quem recebe | Quando chega |
|---|---|---|
| **Teste** | Só o computador que tem o arquivo `receber-testes` | A cada mudança que entra no `main`, com os testes verdes |
| **Normal** | Todas as outras pessoas | Só quando o Francisco usa o botão "Liberar versão" |

Nenhuma tela liga o canal de teste nem fala de como ligar.

### Ligar o canal de teste (uma vez só, em cada computador)
1. Abra o **Terminal** do Windows (menu Iniciar, escreva "terminal").
2. Cole esta linha e aperte Enter:

   ```
   New-Item "$env:APPDATA\app.apud.leitor\receber-testes" -Force
   ```
3. No programa, abra Configurações. Em Sobre, ao lado da versão, aparece "Recebe versões de teste".

O arquivo continua lá depois de cada atualização. Para desligar, apague-o: o programa fica na versão em que está até as pessoas receberem uma mais nova.

## Liberar uma versão para todos
1. Teste a versão no seu computador. O número está em Configurações › Sobre (por exemplo, 0.1.60).
2. Abra https://github.com/apud-editor/apud-pdf-reader/actions/workflows/liberar-versao.yml
3. Clique em **Run workflow**. No campo, escreva só o número do teste (60). Vazio libera o último.
4. Clique no botão verde **Run workflow** e espere o ✓, cerca de um minuto.
5. Confira em https://github.com/apud-editor/apud-pdf-reader/releases: a versão se chama "Apud PDF Reader 0.1.60" e tem a etiqueta **Latest**.

As pessoas recebem o mesmo instalador que você testou: o botão não monta nada. Antes, ele confere os arquivos e a assinatura. Se aparecer um ✗, abra a execução: o motivo está no alto, e nada foi liberado. A exceção é um erro depois de "Liberei a 0.1.N": a versão saiu, e só a última conferência não passou.

O link para dar às pessoas não muda nunca: https://github.com/apud-editor/apud-pdf-reader/releases/latest/download/Apud-PDF-Reader-instalador.exe

## Se uma versão com defeito foi liberada
Não dá para voltar: o programa nunca instala um número menor. O caminho é corrigir e liberar a seguinte.
1. Peça a correção ao Claude, como em qualquer mudança.
2. Quando ela entrar no `main`, atualize o seu programa e confira.
3. Libere o número novo. Quem tem a versão com defeito recebe o aviso.

Não apague a versão com defeito antes disso: sem ela, quem for baixar pela primeira vez não acha o instalador.

## A chave
São duas metades. A **secreta** assina, e fica só no GitHub e na sua cópia. A **pública** confere, e vai dentro do programa. Ela é só deste programa: a do Apud Editor não serve aqui.

### Criar a chave
Não precisa instalar nada. O programa que cria a chave é o do Tauri, a ferramenta com que o leitor é montado.

1. Escolha uma senha comprida, só com letras e números, e anote-a no lugar onde você guarda as suas senhas.
2. Abra o **Terminal** do Windows, cole tudo isto de uma vez e aperte Enter:

   ```
   $pasta = "$HOME\chave-do-leitor"
   New-Item -ItemType Directory -Force $pasta | Out-Null
   Invoke-WebRequest "https://github.com/tauri-apps/tauri/releases/download/tauri-cli-v2.13.1/cargo-tauri-x86_64-pc-windows-msvc.zip" -OutFile "$pasta\tauri.zip" -UseBasicParsing
   if ((Get-FileHash "$pasta\tauri.zip").Hash -ne "B4ECDDD30C3150E0C9CA829A2B65D8C56E03ADFB94BB9BB2437CAFB2C0B32F3C") { Write-Host "O arquivo que veio não é o esperado. Pare e conte ao Claude." } else { Expand-Archive "$pasta\tauri.zip" $pasta -Force; & "$pasta\cargo-tauri.exe" signer generate -w "$pasta\leitor.key" }
   ```
3. Ele pede a senha duas vezes. Ela não aparece enquanto você digita.
4. Na pasta `chave-do-leitor`, dentro da sua pasta de usuário, ficam dois arquivos: `leitor.key`, a secreta, e `leitor.key.pub`, a pública.
5. **A cópia de segurança:** copie os dois para um pen drive ou para o seu cofre de senhas. O GitHub não mostra de volta o que se guarda lá: sem esta cópia, uma chave perdida não volta.

### Guardar a chave no GitHub
1. Abra https://github.com/apud-editor/apud-pdf-reader/settings/environments, clique em **New environment**, escreva `atualizacoes` e confirme. (Um "environment" é um cofre: só a receita que assina o abre.)
2. Em **Deployment branches and tags**, troque para **Selected branches and tags**, clique em **Add deployment branch or tag rule**, deixe **Branch**, escreva `main` e clique em **Add rule**. Assim, só o `main` abre o cofre.
3. No Terminal, copie a chave secreta com esta linha:

   ```
   Get-Content "$HOME\chave-do-leitor\leitor.key" -Raw | Set-Clipboard
   ```
4. No GitHub, em **Environment secrets**, clique em **Add environment secret**. Nome: `TAURI_SIGNING_PRIVATE_KEY`. No valor, cole (Ctrl+V). Clique em **Add secret**.
5. De novo **Add environment secret**. Nome: `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. No valor, a senha.
6. Copie agora a pública, que é a única que se manda ao Claude:

   ```
   Get-Content "$HOME\chave-do-leitor\leitor.key.pub" -Raw | Set-Clipboard
   ```
7. Com a cópia de segurança feita, apague a pasta `chave-do-leitor` do computador.

A chave secreta e a senha nunca se colam numa conversa, nem para o Claude.

### Se a chave se perder
Os programas instalados não recebem mais nada, porque só aceitam a assinatura daquela chave. Eles continuam funcionando. O jeito é criar outra, pelos passos de cima, e pedir às pessoas que baixem e instalem à mão, uma vez, a versão com a chave nova.

### Se a chave vazar
Quem tiver a chave e a senha pode assinar um instalador como se fosse nosso.
1. **Tire as duas do GitHub**, na mesma página em que foram postas. A partir daí nada novo é publicado.
2. **Crie outra chave**, com outra senha, e ponha as duas no lugar.
3. **Mande ao Claude a chave pública nova.** Ela vai em `src-tauri/tauri.conf.json`, em `plugins.updater.pubkey`.
4. **Peça às pessoas que baixem de novo** pelo link de cima: os programas instalados só conhecem a chave antiga.

## Por dentro
### O número
`0.1.N`, com N o número da montagem no GitHub, o mesmo do "teste-N". É posto na hora de montar (`scripts/atualizacoes.ts versao`), sem mudar os arquivos do repositório. O programa nunca aceita um número menor ou igual ao dele.

### No GitHub
- `instalador-windows.yml` tem quatro trabalhos: **montar** (sem a chave), **esperar-os-testes** (os dois sinais do check "Testes" do mesmo ponto), **publicar** (assina e publica o "teste-N") e **canal** (aponta o canal de teste para a versão mais nova e confere, pela internet, o que o programa vai baixar). Rodada à mão num ramo, só monta.
- `liberar-versao.yml` é o botão.
- `prova-da-atualizacao.yml` instala uma versão num Windows de verdade, deixa ela se atualizar sozinha e confere tudo, com uma chave de mentira. Prova também, no programa instalado, que o que faltava salvar volta depois de uma queda. Roda no PR que mexe na atualização ou no instalador, ou à mão.
- As contas moram em `scripts/atualizacoes.ts`, com o teste ao lado.
- Cada "teste-N" leva quatro arquivos: o instalador, a assinatura dele (`.sig`), o `latest.json` (a versão, o endereço e a assinatura) e o `Apud-PDF-Reader-instalador.exe`, o mesmo instalador com o nome que não muda.
- O que o programa consulta:
  - normal: `releases/latest/download/latest.json`. Antes da primeira versão liberada ele não existe, e o programa entende "sem novidade";
  - teste: `releases/download/canal-de-teste/latest.json`. O lançamento `canal-de-teste` só guarda esse arquivo: não apague e não baixe por ele.

### As regras de segurança das receitas
O teste `scripts/atualizacoes.test.ts` lê as receitas e barra quem as quebrar:
- a chave só aparece no passo que assina, no trabalho "publicar", que usa o ambiente `atualizacoes`. Quem monta roda centenas de peças de outros e nunca a vê;
- nesse trabalho só entram ações do próprio GitHub e o `@tauri-apps/cli` do `package-lock.json`, sem rodar os scripts de instalação dele;
- toda receita começa só com permissão de ler; escrever, só nos trabalhos que publicam;
- só o `main` publica, e nenhuma receita usa `pull_request_target`, que daria os segredos a um PR de qualquer pessoa;
- ação que não é do GitHub fica presa ao código exato dela (os 40 caracteres do commit), com a versão ao lado;
- o que se escreve no campo do botão nunca é colado num comando.

### No programa
- `src-tauri/caixas/atualizacao/`: os endereços, o que é mais novo, o que se recusa e o que fazer com dois cliques num PDF no meio da instalação.
- `src-tauri/src/atualizacao.rs`: procurar, baixar, conferir e instalar, com o `tauri-plugin-updater`. O canal é olhado ali, a cada procura: a tela não manda canal nem endereço.
- `src/atualizacao/`: quando procurar, quando avisar e a ordem do "Atualizar". **Uma tela nova que guarda algo que não se grava sozinho avisa com `impedeDeAtualizar`** (`impede.ts`): no Windows, instalar encerra o programa sem passar pelo fechar da janela. Sobre os PDFs por salvar, pergunta-se antes de instalar, como ao fechar.
- **Para ver as telas no navegador** (`npm run dev`): ponha no endereço `?atualizacao=nova`, `devagar`, `sem-internet`, `nao-confere` ou `cai`, e `&testes=sim` para ver o que vê quem recebe versões de teste.
