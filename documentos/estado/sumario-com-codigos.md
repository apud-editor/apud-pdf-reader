# Códigos do Word no lugar dos títulos do sumário

## A causa
O Word e o Google Docs põem marcas escondidas no texto, com nomes automáticos (`_Hlk45902232`, `_gjdgxs`). Alguns programas, como o InDesign, gravam essas marcas no sumário do PDF como se fossem títulos. O leitor mostrava o que estava no arquivo, e o código aparecia no painel Sumário (F4), no painel Anotações e nas anotações exportadas em Word.

## A regra
`src/leitura/motor/marcas.ts`, chamada no fim de `sumario()` do motor:
- só mexe no sumário que tem pelo menos uma marca certa (`_Toc…`, `_Ref…`, `_Hlk…`, `_Hlt…` com número, `_GoBack`, `_gjdgxs`, `_heading=h.…`);
- aí somem as certas e também os códigos sorteados do Google Docs (traço baixo e 5 a 7 letras minúsculas ou números). Sem uma marca certa, `_thread` pode ser um título de verdade e fica;
- o que estava dentro de uma marca sobe um nível;
- sumário só de marcas fica vazio: F4 abre em "Páginas", o Sumário diz "Este PDF não tem sumário" e as anotações mostram só a página.

Nada é gravado no PDF. O grifo já feito continua igual: o código nunca foi gravado nele.

## O que foi conferido
- Testes em `marcas.test.ts`, um deles com o PDF inventado `testes/pdfs/marcas-do-word.pdf` (falha sem o conserto).
- No Chrome, com esse PDF: F4, a aba Sumário e um grifo na p. 1.
- NÃO conferido: o artigo de verdade na versão montada, no Windows.
- O PDF em Word lê o sumário por outro caminho, mas só o usa para reconhecer títulos que estão escritos na página: os códigos não aparecem lá.

## Ficou para depois
- Tirar as marcas das cópias que Dividir, Organizar e Juntar salvam.
