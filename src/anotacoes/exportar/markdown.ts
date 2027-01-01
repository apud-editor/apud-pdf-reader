// "SÓ AS ANOTAÇÕES, EM MARKDOWN". As formas são as que o Apud Editor escreve e lê (src/anotacoes/markdown, no repositório dele):
// assim o arquivo entra lá pelo "Importar…", com o trecho, a página e o comentário nos lugares certos. O trecho é uma citação que
// termina na página, "(p. 2)"; o comentário vem embaixo, com "Comentário:"; o que a pessoa escreveu solto é um parágrafo.
import { quemEscreveu } from "../conversas.ts";
import { escrito, limpar, paginasDo, type Item, type Parte } from "./escolhidas.ts";

const LETRA = /[\p{L}\p{N}]/u;

/**
 * O texto tem de aparecer lá como aparece aqui: um asterisco do PDF não pode virar negrito. Só ganha a barra o sinal que
 * mudaria alguma coisa, para o arquivo continuar bom de ler também no Bloco de Notas ("R$ 50" e "nome_do_arquivo" ficam
 * iguais). Conta também o que só alguns programas entendem: ==realce==, $conta$, #etiqueta, [[ligação]] e %%escondido%%.
 * O endereço de um site não ganha barra nenhuma: com ela, o link se quebra.
 * `paragrafo`: tudo o que vai junto com o texto. Um "R$" no comentário e outro na resposta já abrem e fecham uma fórmula.
 */
function semSinais(texto: string, paragrafo = texto): string {
  const temDois = (c: string) => paragrafo.indexOf(c) !== paragrafo.lastIndexOf(c);
  const temLigacao = /\][([:]|\[\[|\[[\^!]|\^\[|^\s*\[.\][ \t]|\[[^\]]*$/m.test(paragrafo);
  return texto.replace(/(?:https?:\/\/|www\.)[^\s<>*`]+|[\\`*_[~<&$=%#]/g, (c, i: number) => {
    if (c.length > 1) return c;
    const antes = texto[i - 1] ?? " ";
    const resto = texto.slice(i + 1, i + 40);
    const vira =
      c === "_" ? !(LETRA.test(antes) && LETRA.test(resto[0] ?? " "))
      : c === "[" ? temLigacao
      : c === "~" || c === "$" ? temDois(c)
      : c === "<" ? /^[a-z/!?]/i.test(resto)
      : c === "&" ? /^#?\w+;/.test(resto)
      : c === "=" || c === "%" ? resto[0] === c || antes === c
      : c === "#" ? /\s/.test(antes) && /^(\d*[\p{L}_]|#*(\s|$))/u.test(resto)
      : c === "\\" ? /^([!-/:-@[-`{-~]|\s*(\n|$))/.test(resto)
      : true;
    return vira ? `\\${c}` : c;
  });
}

/** O que só vale no começo da linha: lista, lista numerada, citação, título, risco e tabela. */
const semComeco = (linha: string) =>
  /^[-+=|:\s]+$/.test(linha) || /^([-+](\s|$)|>|#{1,6}(\s|$))/.test(linha) ? `\\${linha}` : linha.replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2");

const numaLinha = (texto: string) => limpar(texto).replace(/\s+/g, " ").trim();

/** Uma linha embaixo da outra. Depois de um endereço, a barra do fim da linha entraria no link: aí vão dois espaços. */
const emLinhas = (linhas: readonly string[]) => linhas.reduce((tudo, l) => `${tudo}${/(https?:\/\/|www\.)\S*$/.test(tudo) ? "  " : "\\"}\n${l}`);

/** Cada linha da pessoa continua uma linha, também a em branco. `noMeio`: o texto não começa uma linha do arquivo. */
function escrever(texto: string, paragrafo = texto, noMeio = false): string {
  const linhas = semSinais(limpar(texto).trim(), paragrafo).split("\n").map((l) => l.trim());
  return emLinhas(linhas.map((l, i) => (i || !noMeio ? semComeco(l) : l)));
}

function anotacao(item: Item): string {
  const { principal, comentario } = escrito(item);
  const paragrafo = [item.trecho ? "" : principal, comentario, ...item.respostas.flatMap((r) => [quemEscreveu(r), r.texto])].join("\n");
  const respostas = item.respostas.map((r) => `**${semSinais(numaLinha(quemEscreveu(r)), paragrafo)}:** ${escrever(r.texto, paragrafo, true)}`);
  // Uma citação é só o que está no PDF: "Área marcada" não é, e lá alguém a citaria.
  if (item.trecho.trim()) {
    const embaixo = [...(comentario ? [escrever(comentario, paragrafo, true)] : []), ...respostas];
    return `> ${escrever(numaLinha(principal))}${paginasDo(item)}${embaixo.length ? `\n\nComentário: ${emLinhas(embaixo)}` : ""}`;
  }
  // Escrito pela pessoa, "Comentário:" não é o de um trecho: a barra diz isso ao Apud.
  const solto = escrever(principal, paragrafo).replace(/^(Comentário|Referência):/, "$1\\:");
  return emLinhas([`${solto}${paginasDo(item)}`, ...(comentario ? [escrever(comentario, paragrafo)] : []), ...respostas]);
}

/**
 * Começa sempre por "# ": é por isso que a caixa `guarda` reconhece o arquivo. Cada capítulo aparece uma vez, e as anotações do PDF
 * todo, que não têm página, vêm antes deles.
 */
export function comoMarkdown(nome: string, partes: readonly Parte[]): string {
  const titulo = (p: Parte, i: number) => (p.capitulo !== null && p.capitulo !== partes[i - 1]?.capitulo ? [`## ${semSinais(numaLinha(p.capitulo))}`] : []);
  return `${[`# ${semSinais(numaLinha(nome))}`, ...partes.flatMap((p, i) => [...titulo(p, i), ...p.itens.map(anotacao)])].join("\n\n")}\n`;
}
