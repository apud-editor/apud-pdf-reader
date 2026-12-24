// NÃO INVENTAR PALAVRAS, E NÃO PERDER NENHUMA. Numa mancha, num rabisco ou numa letra de mão, o reconhecimento devolve letras
// assim mesmo, com a certeza baixa: isso se joga fora. Só que num livro velho e gasto a certeza também é baixa, e lá uma
// palavra com uma letra errada é melhor que um buraco. Por isso, numa linha impressa, a palavra duvidosa fica.
//
// A certeza não separa um caso do outro: o impresso gasto e a letra de mão legível dão os mesmos números. O que separa é o
// risco em que as palavras se apoiam. Na impressão, cada palavra pousa na mesma altura que as vizinhas, por mais gasta que
// esteja; a mão sobe e desce a cada uma. As medidas estão em documentos/estado/testes-no-windows.md.
import type { Bloco, Exame, Palavra } from "../contratos/reconhecer.ts";
import { anguloDaArrumacao } from "./imagem.ts";
import { DE_CORPO, descida, doMeio, semATorcao, subida } from "./linhas.ts";
import { CERTEZA_NA_TABELA } from "./ordem.ts";

/** Abaixo disto, a linha toda é de adivinhação. */
const LINHA_ADIVINHADA = 60;
/** Daqui para cima a linha é boa, e uma palavra duvidosa no meio dela quase sempre está certa. */
const LINHA_BOA = 85;
/** Entre uma e outra, só ficam as palavras lidas com esta certeza. */
const PALAVRA_BOA = 65;

/** O desencontro, em pedaços do tamanho da letra, até o qual um texto é impresso. */
const DESENCONTRO_DO_IMPRESSO = 0.045;
/** Com menos palavras que isto, o desencontro é acaso; e com tão poucas, também não desmente a página. */
const PARA_AFIRMAR = 12;
const PARA_DESMENTIR = 5;

/** Uma linha solta com menos palavras que isto (um título, o número da página) não se mede. */
const LINHA_SOLTA = 4;
/** Ela tem de ter sido lida mais ou menos bem: pode ser uma mancha ou um rabisco, que não passam de 47. */
const CERTEZA_DA_SOLTA = 48;

/** Uma palavra com a página arrumada. As alturas crescem para baixo. */
interface Medida {
  palavra: Palavra;
  alto: number;
  baixo: number;
  /** O tamanho da letra, e a altura em que ela se apoia. */
  tamanho: number;
  apoio: number;
  /** Tem letra ou número, e não um traço ou um ponto só. */
  escrita: boolean;
}

function medir(palavra: Palavra, exame: Exame): Medida {
  const { texto, x1, y1, x2, y2 } = palavra;
  const { altura } = semATorcao(x2 - x1, y2 - y1, exame);
  const rad = (anguloDaArrumacao(exame) * Math.PI) / 180;
  const meio = ((x1 + x2) / 2) * Math.sin(rad) + ((y1 + y2) / 2) * Math.cos(rad);
  const tamanho = altura / (subida(texto) + descida(texto));
  const baixo = meio + altura / 2;
  return { palavra, alto: meio - altura / 2, baixo, tamanho, apoio: baixo - descida(texto) * tamanho, escrita: DE_CORPO.test(texto) };
}

/** As vizinhas de uma palavra, até `quantas` de cada lado. A folha pode estar curva: só as de perto têm a mesma altura. */
const vizinhas = (linha: readonly Medida[], i: number, quantas: number) => [...linha.slice(Math.max(0, i - quantas), i), ...linha.slice(i + 1, i + 1 + quantas)];

/** De cada palavra, quanto ela sobe ou desce das vizinhas: conta a segunda que mais combina, das duas de cada lado. */
function desencontros(linha: readonly Medida[]): number[] {
  // Nas que têm letra que desce ("g", "p") o apoio não se vê: é uma conta, que também erra.
  const pousadas = linha.filter((m) => m.escrita && descida(m.palavra.texto) < 0.1);
  if (pousadas.length < 3) return [];
  return pousadas.map((m, i) => vizinhas(pousadas, i, 2).map((v) => Math.abs(v.apoio - m.apoio)).sort((a, b) => a - b)[1]!);
}

const certezaDe = (linha: readonly Medida[]) => linha.reduce((soma, m) => soma + m.palavra.certeza, 0) / linha.length;

/** O que se leu com certeza, numa linha em que se leu alguma coisa. */
function comCerteza(linha: readonly Medida[]): Set<Medida> {
  const certezas = linha.map((m) => m.palavra.certeza);
  // Numa tabela a certeza de toda palavra boa é a mesma, porque a ordem é que não é certa (ver ordem.ts).
  const boas = certezas.filter((c) => c === CERTEZA_NA_TABELA).length;
  const naTabela = certezas.every((c) => c <= CERTEZA_NA_TABELA) && boas >= certezas.length / 2;
  const media = certezaDe(linha);
  const minima = naTabela ? CERTEZA_NA_TABELA : media >= LINHA_BOA ? 30 : media >= LINHA_ADIVINHADA ? PALAVRA_BOA : Infinity;
  return new Set(linha.filter((m) => m.palavra.certeza >= minima));
}

/** As palavras de uma linha impressa: as duvidosas também, se enchem a altura de uma letra no risco das vizinhas. Uma sujeira não enche. */
function daLinhaImpressa(linha: readonly Medida[], comum: number): Set<Medida> {
  const escritas = linha.filter((m) => m.escrita);
  const tamanho = escritas.length < LINHA_SOLTA ? comum : doMeio(escritas.map((m) => m.tamanho));
  const corpo = subida("a") * tamanho;
  const daLinha = doMeio(escritas.map((m) => m.apoio));
  const enche = (m: Medida, risco: number) => Math.min(m.baixo, risco) - Math.max(m.alto, risco - corpo) > corpo / 2;
  const cabe = (m: Medida, i: number) => {
    const dasVizinhas = doMeio([m, ...vizinhas(escritas, i, 3)].map((v) => v.apoio));
    return m.baixo - m.alto < tamanho * 3 && (enche(m, dasVizinhas) || enche(m, daLinha));
  };
  return new Set(escritas.filter((m, i) => m.palavra.certeza >= PALAVRA_BOA || cabe(m, i)));
}

/** Só o que se leu de verdade. `exame` é como a página estava na imagem. */
export function soOQueSeLeu(blocos: readonly Bloco[], exame: Exame = { giro: 0, inclinacao: 0 }): Bloco[] {
  const medidas = blocos.map((b) => b.linhas.map((l) => l.palavras.map((p) => medir(p, exame))));
  const escritas = medidas.flat(2).filter((m) => m.escrita);
  const comum = escritas.length ? doMeio(escritas.map((m) => m.tamanho)) : 1;
  const doBloco = medidas.map((linhas) => linhas.flatMap(desencontros));
  /** Se esta parte das palavras combina com as vizinhas. */
  const combina = (lista: readonly number[], parte: number) => [...lista].sort((a, b) => a - b)[Math.floor((lista.length - 1) * parte)]! <= DESENCONTRO_DO_IMPRESSO * comum;
  const eImpresso = (lista: readonly number[]) => lista.length >= PARA_AFIRMAR && combina(lista, 1 / 2);
  const pagina = eImpresso(doBloco.flat());
  // Um bilhete à mão no pé da folha não faz dela um manuscrito, nem um parágrafo impresso faz do bilhete um impresso.
  const impressos = doBloco.map((d) => eImpresso(d) || (pagina && (d.length < PARA_DESMENTIR || combina(d, 1 / 3))));
  const temImpresso = impressos.includes(true);

  return medidas
    .map((linhas, i) => ({
      linhas: linhas
        .map((linha) => {
          const solta = linhas.length === 1 && linha.length < LINHA_SOLTA;
          const certas = comCerteza(linha);
          const cabem = (solta ? temImpresso && certezaDe(linha) >= CERTEZA_DA_SOLTA : impressos[i]) ? daLinhaImpressa(linha, comum) : null;
          return { palavras: linha.filter((m) => certas.has(m) || cabem?.has(m)).map((m) => m.palavra) };
        })
        .filter((l) => l.palavras.length),
    }))
    .filter((b) => b.linhas.length);
}
