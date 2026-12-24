// As palavras lidas na imagem, postas no lugar delas na página. Cada linha tem uma letra só, de um tamanho só, apoiada num
// risco só, como num texto escrito: é o que faz a seleção, a cópia e o grifo saírem iguais aos de um PDF comum.
import type { Pagina, Quadro } from "../contratos/pdf.ts";
import type { Exame, LinhaLida, PaginaLida, Palavra } from "../contratos/reconhecer.ts";
import { pontoNaPagina, tamanhoNaTela, type Ponto } from "../leitura/medidas.ts";
import { anguloDaArrumacao, type Tamanho } from "./imagem.ts";

/** Até onde a letra vai acima e abaixo do risco em que se apoia, em pedaços do tamanho dela. */
export const ACIMA = 0.9;
export const ABAIXO = 0.22;

// Quanto sobe e quanto desce cada tipo de letra: um "a" e um "g" do mesmo tamanho têm caixas diferentes na imagem.
const COM_ACENTO_ALTO = /[À-ÖØ-ÝŠŽ]/;
const ALTA = /[\p{Lu}\p{N}bdfhkltijß!?%&()[\]{}/|§ªº°'"“”‘’*]|[à-öø-ýÿšž]/u;
const DESCE = /[gjpqyçÇQ()[\]{}/|§]/;
const DE_CORPO = /[\p{L}\p{N}]/u;

const subida = (texto: string) => (COM_ACENTO_ALTO.test(texto) ? 0.88 : ALTA.test(texto) ? 0.71 : 0.49);
const descida = (texto: string) => (DESCE.test(texto) ? 0.21 : /[,;]/.test(texto) ? 0.13 : 0.01);

const doMeio = (lista: number[]) => lista.sort((a, b) => a - b)[lista.length >> 1]!;

/** Uma palavra, com a página virada para o texto dela ficar deitado. */
interface Deitada {
  texto: string;
  /** O meio dela, ao longo da linha e para cima. */
  meio: Ponto;
  mede: number;
  altura: number;
}

/**
 * `imagem` é a página inteira, desenhada como aparece na tela (já com o giro dela). `escritos` são os textos que a página
 * já tem: a palavra que cai num deles não se repete.
 */
export function emLinhas({ blocos, giro, inclinacao }: PaginaLida, imagem: Tamanho, pagina: Pagina, escritos: readonly Quadro[] = []): LinhaLida[] {
  const arrumar = anguloDaArrumacao({ giro, inclinacao } satisfies Exame);
  // Na tela, o texto corre para onde a imagem teve de girar; na página, soma-se o giro dela, que a tela já desfez.
  const inteiro = (((arrumar + pagina.giro) % 360) + 360) % 360;
  const angulo = inteiro > 180 ? inteiro - 360 : inteiro;
  const torta = ((arrumar - giro) * Math.PI) / 180;
  const deLado = giro === 90 || giro === 270;
  const folha = tamanhoNaTela(pagina, 1);
  const [sx, sy] = [folha.largura / imagem.largura, folha.altura / imagem.altura];
  const unidade = pagina.unidade ?? 1;
  const rad = (angulo * Math.PI) / 180;
  const [cos, sen] = [Math.cos(rad), Math.sin(rad)];

  const deitar = (p: Palavra): Deitada | null => {
    const naPagina = pontoNaPagina(pagina, 1, { x: ((p.x1 + p.x2) / 2) * sx, y: ((p.y1 + p.y2) / 2) * sy });
    if (escritos.some((q) => naPagina.x > q.x1 && naPagina.x < q.x2 && naPagina.y > q.y1 && naPagina.y < q.y2)) return null;
    // A caixa que veio é reta, em volta da palavra torta: daí se tira o tamanho da palavra.
    const [l, a] = [((p.x2 - p.x1) * sx) / unidade, ((p.y2 - p.y1) * sy) / unidade];
    const [aoLongo, atravessado] = deLado ? [a, l] : [l, a];
    const [c, s] = [Math.cos(torta), Math.abs(Math.sin(torta))];
    const mede = Math.max((aoLongo * c - atravessado * s) / (c * c - s * s), 0.1);
    const altura = Math.max((atravessado * c - aoLongo * s) / (c * c - s * s), 0.1);
    return { texto: p.texto, meio: { x: naPagina.x * cos + naPagina.y * sen, y: naPagina.y * cos - naPagina.x * sen }, mede, altura };
  };

  return blocos.flatMap((b) => {
    const linhas = b.linhas.map((l) => l.palavras.flatMap((p) => deitar(p) ?? [])).filter((l) => l.length);
    const tamanhos = linhas.map(tamanhoDa);
    const comum = doMeio([...tamanhos]);
    return linhas.map((palavras, i): LinhaLida => {
      // Num parágrafo a letra é uma só: a diferença pequena entre duas linhas é da medida, e não do texto.
      const tamanho = Math.abs(tamanhos[i]! / comum - 1) < 0.15 ? comum : tamanhos[i]!;
      const apoio = doMeio(comLetras(palavras).map((p) => p.meio.y - p.altura / 2 + descida(p.texto) * tamanho));
      const comeco = Math.min(...palavras.map((p) => p.meio.x - p.mede / 2));
      return {
        x: arredonda(comeco * cos - apoio * sen),
        y: arredonda(comeco * sen + apoio * cos),
        angulo: arredonda(angulo),
        tamanho: arredonda(tamanho),
        palavras: palavras.map((p) => [p.texto, arredonda(p.meio.x - p.mede / 2 - comeco), arredonda(p.mede)]),
      };
    });
  });
}

const arredonda = (n: number) => Math.round(n * 100) / 100;

/** Um traço ou um ponto não dizem o tamanho da letra. */
function comLetras(palavras: readonly Deitada[]): readonly Deitada[] {
  const com = palavras.filter((p) => DE_CORPO.test(p.texto));
  return com.length ? com : palavras;
}

const tamanhoDa = (palavras: readonly Deitada[]) => doMeio(comLetras(palavras).map((p) => p.altura / (subida(p.texto) + descida(p.texto))));
