# Conserto · "Cobrir dados" em páginas com fórmulas

Num PDF do LaTeX, bastava cobrir uma palavra para a página com um sinal grande (`∑`, `∫`, parêntese alto) virar imagem: nada escapava, mas o texto dela deixava de se copiar. Agora ela continua texto. **O que não mudou: na dúvida, vira imagem.**

## O que mudou (`caixas/oficina/src/cobrir`)
- **O nome diz que sinal é** (`letra.rs`, `nomes-dos-sinais.txt`): a letra feita de novo agora sabe que `summationtext` é `∑`, e a conferência lê o mesmo na página e na cópia. Sem nome conhecido, `trabalho.rs` (`na_copia`) diz como o PDFium vai ler cada código.
- **A fórmula anda inteira com a linha** (`linhas.rs`, `acompanhar`): fração, raiz, limites e expoentes. Os sinais grandes se escrevem pendurados abaixo da linha; `Glifo::medir` acha a altura de verdade pela tinta.
- **A conferência não desconfia de um fio** (`conferencia.rs`, `LADOS`): o PDFium põe cada letra num ponto inteiro do desenho, e uma linha que anda um centésimo pode pular um ponto. A página que parece ter mudado se compara de novo em outros quatro tamanhos; o que mudou de verdade aparece em todos.

## Vazamentos achados e fechados
Já existiam, com fórmula ou sem ela. Todos pedem alguém que desconfie do dado e queira confirmar; nenhum mostrava o dado escrito.
- **Duas letras com o mesmo arquivo ou a mesma lista de sinais:** só uma se refazia, e a outra ainda dizia que sinais o texto coberto usava. Agora se refazem juntas (`letras_irmas`).
- **O risco e a figura que andam com a linha** guardavam o lugar antigo, que dava a largura exata do dado.
- **Uma margem que não era margem** fazia a linha terminar no ponto exato de antes.
- **A sobra das contas:** os milésimos de ponto de cada lugar dependem do que veio antes na linha. Agora o começo de cada trecho, os espaços, os riscos e os cantos da tarja são redondos (`redondo`).
- **O nome dos sinais numa letra que não veio no PDF** podia ser um número na ordem do texto. Só passa nome conhecido (`fontes.rs`, `de_fora`).

## Como se prova
`cargo test cobrir::` na oficina. Os PDFs novos (`tests/fazer_formulas.py`) são de três tipos de LaTeX, cada um com duas pessoas inventadas. Cobertas, as cópias dos dois mais comuns saem **iguais byte por byte**. No terceiro (dvips e Ghostscript), as letras são as mesmas, e o lugar pode diferir em até 2,5 pt, porque o programa que o fez arredonda muito.

## Medidas
Este computador, três PDFs montados na hora, uma palavra coberta em cada 40:

| | Antes | Depois |
|---|---|---|
| 79 páginas com fórmulas | 78 s, 77 viram imagem, 25 MB | 23 s, 19 viram imagem, 6,5 MB |
| 88 páginas só de texto | 41 s, nenhuma imagem | 46 s, nenhuma imagem |
| 49 páginas de tabela | 55 s, nenhuma imagem | 66 s, nenhuma imagem |

As 19 são aquelas em que se cobriu um pedaço de dentro da própria fórmula.

## Decisões tomadas sem o Francisco
- Cobrir um pedaço de dentro de uma fórmula com sinal grande (o `x` de uma fração ao lado do `∑`) vira imagem. O que fica em volta diria a largura do que saiu.
- Também vira imagem a linha que uma chave, ou um parêntese de três linhas ou mais, abraça junto com outras.
- A lista de nomes da Adobe entrou no programa (Apache-2.0, a mesma do PDFium), com a licença em Configurações.

## Ficou para depois
- Em equações alinhadas e tabelas que se ajustam ao texto, as outras linhas ainda dizem a largura da coluna. Já era assim.
- As linhas depois da coberta, no mesmo parágrafo, guardam os espaços que o dado ajudou a decidir. Já era assim.
- Nome de sinal desconhecido numa letra de códigos largos: a página vira imagem.

## NÃO verificado
- O programa no Windows, com um PDF do LaTeX de verdade, e a cópia aberta no Adobe.

## Para as próximas partes
- Lugar novo escrito numa página coberta passa por `redondo`. Um número exato demais conta o que estava ali.
