# Apud PDF Reader

Um leitor de PDF para Windows, grátis e em português. Serve para ler com conforto, grifar e comentar, preencher formulários, imprimir e fazer o que se precisa no dia a dia: juntar, dividir, diminuir o tamanho, pôr e tirar senha, reconhecer o texto de um PDF escaneado, passar para o Word.

Os seus PDFs não saem do seu computador. Não há conta nem propaganda. O programa só usa a internet para saber se há uma versão nova dele, e não conta nada sobre você nem sobre os seus arquivos.

## Baixar e instalar

1. Baixe o [**instalador**](https://github.com/apud-editor/apud-pdf-reader/releases/latest/download/Apud-PDF-Reader-instalador.exe). Se a página disser que não existe, a primeira versão ainda não saiu.
2. Abra o arquivo que baixou (`Apud-PDF-Reader-instalador.exe`, na pasta Downloads).
3. O Windows pode mostrar uma tela azul: "O Windows protegeu o computador". Ela aparece porque o programa é novo e o Windows ainda não o conhece. Clique em **Mais informações** e depois em **Executar assim mesmo**.
4. Siga o instalador até o fim. Não precisa de senha de administrador.

O navegador também pode dizer que o arquivo "não costuma ser baixado". No Edge, clique nos três pontos ao lado dele, em **Manter** e em **Manter assim mesmo**.

Para abrir os seus PDFs sempre com ele: no programa, **Configurações › Tornar o leitor padrão…**

**Versões novas:** o programa avisa quando há uma, e você clica em **Atualizar**. Para sair dele de vez: Configurações do Windows › Aplicativos › Apud PDF Reader › Desinstalar. Os seus PDFs e as anotações continuam onde estão.

## Para quem programa

Tauri (Rust) e React/TypeScript. Licença MIT.

- **As regras de trabalho:** [CLAUDE.md](CLAUDE.md)
- **O plano, em etapas e partes:** [documentos/plano.md](documentos/plano.md)
- **O desenho aprovado das telas:** [documentos/prototipo](documentos/prototipo/LEIA-ME.md)
- **Como o programa se atualiza e como se lança uma versão:** [documentos/consulta/atualizacoes.md](documentos/consulta/atualizacoes.md)

```
npm install
npm run dev            # as telas no navegador, com os PDFs de testes/pdfs
npm run tauri dev      # o programa
npm run conferir-tudo  # todos os testes
```
