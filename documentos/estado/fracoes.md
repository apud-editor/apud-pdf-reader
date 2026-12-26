# Conserto · Frações, sumário e capa no PDF em Word

Seis defeitos achados em 26/12/2026 no Windows, com a 0.1.41 e o Word de verdade, num trabalho de 44 páginas que não entra no repositório. O PDF de prova é `testes/pdfs/fracoes.pdf`, inventado, feito por `scripts/pdf-de-fracoes.py`. Fotos de antes e depois: `fracoes-fotos/`.

## O que mudou
- **Frações** (`src/conversor/entender/formulas.ts`): a raiz pendurada se reconhece antes do traço da fração; o expoente e o índice contam na largura; o sinal grande da linha vizinha não entra; e `½` no meio de uma conta vale. Conserta junto o "Só o texto".
- **O número da fórmula** no meio de duas linhas sai uma vez só: as duas linhas são uma conta. **A fórmula larga** anda para o lado livre, e encolhe só se faltar lugar, para o número caber à direita dela (`montar.ts`, `caberComONumero`).
- **Sumário** (`montar.ts`): há uma parada da tabulação onde o nome começa.
- **As folhas de antes do texto** (`entender/abertura.ts`, novo): são as primeiras páginas do PDF, enquanto tiverem menos de 40% do texto de uma página cheia. Nelas:
  - o logotipo que passa da margem, ou que fica ao lado de um nome, se prende ao lugar dele na folha e não empurra o texto;
  - a figura não diz onde é a margem, e o nome repetido na capa e na folha de rosto não vira cabeçalho;
  - a folha que começa mais em cima ou mais embaixo que as outras tem a margem dela;
  - uma folha de pouco texto nunca se junta com a seguinte.
- **O título centrado** guarda a quebra de linha de quem escreveu, mesmo no meio da frase.
- **Linhas de assinar** (`entender/assinaturas.ts`, novo): um traço sozinho, com espaço em cima e um nome logo embaixo, fica. Dois lado a lado também.
- **A opção escolhida na lista da ficha** se lê com o campo em uso (`src/formulario/Campos.module.css`).

## Decisões tomadas sem o Francisco
- A linha de assinar é uma tabulação riscada, e não uma borda: assim ela fica do tamanho certo, e a pessoa pode apagá-la ou escrever em cima.
- O nome embaixo da linha de assinar não é título, mesmo em negrito, e não se separa dela na virada da página.
- Um traço de lado a lado, um traço encostado no texto de cima e o da nota de rodapé não são linhas de assinar.
- Consertado junto: num tema de contraste do Windows, as outras opções da lista ficavam escuras no preto.

## Medidas
- **Os outros 26 PDFs de `testes/pdfs`** saem iguais aos de antes, no Word e no "Só o texto".
- **Capas:** quatro trabalhos inventados na hora, de 7 páginas, com outras capas (dois logotipos e o nome da escola; um no meio; dois com o nome embaixo; uma foto de lado a lado). Antes, as páginas se misturavam nos quatro. Agora são 7 de 7, cada uma com o seu texto.
- **As páginas do Word**, pelo LibreOffice, ao lado das originais: `fracoes.pdf` tem 6 e sai com 6. O arquivo passa na conferência das regras do formato.
- **A opção escolhida**, com o campo em uso, medida na tela (o mínimo é 4,5):

| | Página branca | Papel | Escura | Tema de contraste |
|---|---|---|---|---|
| Antes | 1,3 | 1,5 | 1,8 | 1,4 (as outras opções) |
| Depois | 11,3 | 9,8 | 6,8 | 11,3 (a menor de todas) |

- **"Cobrir dados" no `fracoes.pdf`:** 44 palavras das frases cobertas, e nenhuma página virou imagem. Cobrir um pedaço de dentro das contas das páginas 4 e 5 as transforma em imagem, de propósito (`cobrir-formulas.md`); a prova da oficina (`cobrir/provas.rs`) passou a dizer isso.
- **Converter 700 páginas**, neste computador (a volta do meio):

| | Antes | Depois |
|---|---|---|
| Só texto, montado na hora (5 voltas) | 5,9 s | 5,9 s |
| `fracoes.pdf` repetido até 700 páginas (3 voltas) | 18,0 s | 19,4 s |

## Conferido no Windows, com a 0.1.41 (antes deste conserto)
- **Passou:** a altura da fórmula na linha, no Word; "Cobrir dados" no trabalho de 44 páginas (61 trechos, nada sobrou dentro da cópia, nenhuma página virou imagem); a aba aberta à vista com 11 PDFs, com a janela restaurada e na metade da tela; o grifo e a cópia que passam pela raiz; a figura 10 na página escura.
- **Adobe Acrobat:** grifo, sublinhado, comentário, texto e área aparecem no lugar, com o autor e os acentos; a ficha preenchida abre certa; o que foi anotado lá aparece aqui; com o PDF aberto nos dois, o leitor avisa e depois grava, sem perder nada.
- **OneDrive ligado:** cinco grifos seguidos gravados numa pasta que sincroniza, sem cópia de conflito.
- **Não conferido:** PDF só na nuvem, outro antivírus, Narrador, papel.

## Falta ver no Windows
- Este conserto no Word de verdade: aqui só há o LibreOffice. O que mais importa é a capa e as linhas de assinar.
- O trabalho de 44 páginas: páginas 1 a 3, 10, 17, 20 e 44.

## Ficou para depois
- **O começo de capítulo sobe um pouco.** O Word 2013 em diante joga fora o espaço que vem antes de um parágrafo no alto da página. Nas folhas de antes do texto isso está resolvido; num "Capítulo 1" que começa mais embaixo, no meio do trabalho, ainda não. Já era assim.
- O número da fórmula fica na altura da última linha dela, e não no meio. Já era assim.
- Equação do Word que se edita.

## Para quem vier depois
- `ReguaColocada.assinar` e `TextoColocado.assina` marcam a linha de assinar e o nome dela; no `Documento`, é um parágrafo com `paradas` `riscada`.
- `paraFigura(…, naFolha)` deixa a figura passar da margem, com `recuo` negativo. Numa coluna ou numa célula, não.
- Para comparar o conversor antes e depois: um `git worktree` do commit de antes, converter todos os PDFs dos dois lados e comparar o XML.
