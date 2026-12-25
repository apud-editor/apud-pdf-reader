# Conserto · A aba aberta continua à vista

Achado nos testes no Windows do Francisco (0.1.38): com umas 10 abas, ao encolher a janela (restaurar, encaixar na metade da tela), a aba do PDF aberto ficava fora da parte visível da fila.

## O que existe agora
Quando a janela muda de tamanho, a fila anda o bastante para a aba aberta continuar à vista (`src/moldura/Tira.tsx`). A prova está em `src/moldura/aba-a-vista.chrome.test.ts`.

## Decidido sem o Francisco
- Se a pessoa rolou a fila até a aba aberta sair da vista, mudar o tamanho da janela não a puxa de volta. Ao voltar a ela (rolando ou escolhendo uma aba), a fila volta a segui-la.

## Falta provar no Windows
Com 10 ou mais PDFs abertos, clicar numa das últimas abas, maximizada, e restaurar ou encaixar a janela na metade da tela: a aba aberta continua à vista.
