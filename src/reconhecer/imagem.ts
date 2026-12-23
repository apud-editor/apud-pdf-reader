// As contas sobre os pontos da imagem, sem tela nem navegador: clarear o fundo, achar a torção e o lado de cima,
// e levar de volta à imagem original o que foi lido na imagem arrumada.
import type { Exame } from "../contratos/reconhecer.ts";
import type { Giro } from "../contratos/pdf.ts";

/** Uma imagem em tons de cinza: um byte por ponto, 0 é preto. */
export interface Cinza {
  largura: number;
  altura: number;
  dados: Uint8Array;
}

export interface Tamanho {
  largura: number;
  altura: number;
}

export interface Caixa {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function paraCinza(rgba: Uint8ClampedArray, largura: number, altura: number): Cinza {
  const dados = new Uint8Array(largura * altura);
  for (let i = 0, j = 0; i < dados.length; i++, j += 4) {
    const cor = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8;
    const opaco = rgba[j + 3]!;
    // O que é transparente é papel: branco.
    dados[i] = opaco === 255 ? cor : (cor * opaco + 255 * (255 - opaco)) / 255;
  }
  return { largura, altura, dados };
}

/** Abaixo disto o "fundo" é uma faixa escura de propósito, e não sujeira: não se clareia até virar branco. */
const FUNDO_MAIS_ESCURO = 100;

/** Tira a sombra, o amarelado e as manchas do papel: acha o tom do fundo em cada pedaço e o leva a branco. */
export function clarearFundo({ largura, altura, dados }: Cinza): Cinza {
  const lado = Math.max(16, Math.round(Math.max(largura, altura) / 60));
  const colunas = Math.ceil(largura / lado);
  const linhas = Math.ceil(altura / lado);
  const bruto = new Float32Array(colunas * linhas);
  const conta = new Uint32Array(256);
  for (let l = 0; l < linhas; l++) {
    for (let c = 0; c < colunas; c++) {
      conta.fill(0);
      let total = 0;
      for (let y = l * lado; y < Math.min(altura, (l + 1) * lado); y += 2) {
        for (let x = c * lado; x < Math.min(largura, (c + 1) * lado); x += 2) {
          conta[dados[y * largura + x]!]!++;
          total++;
        }
      }
      // O papel é o tom claro: o que só 1 em cada 10 pontos ultrapassa.
      let tom = 255;
      for (let soma = 0; tom > 0; tom--) {
        soma += conta[tom]!;
        if (soma >= total / 10) break;
      }
      bruto[l * colunas + c] = tom;
    }
  }

  // A mediana dos vizinhos, para uma figura ou um título grosso não passar por fundo.
  const fundo = new Float32Array(bruto.length);
  const vizinhos: number[] = [];
  for (let l = 0; l < linhas; l++) {
    for (let c = 0; c < colunas; c++) {
      vizinhos.length = 0;
      for (let j = Math.max(0, l - 1); j <= Math.min(linhas - 1, l + 1); j++) {
        for (let i = Math.max(0, c - 1); i <= Math.min(colunas - 1, c + 1); i++) vizinhos.push(bruto[j * colunas + i]!);
      }
      vizinhos.sort((a, b) => a - b);
      fundo[l * colunas + c] = Math.max(FUNDO_MAIS_ESCURO, vizinhos[vizinhos.length >> 1]!);
    }
  }

  const saida = new Uint8Array(dados.length);
  for (let y = 0; y < altura; y++) {
    const fy = Math.min(linhas - 1, Math.max(0, (y + 0.5) / lado - 0.5));
    const l0 = Math.floor(fy);
    const l1 = Math.min(linhas - 1, l0 + 1);
    for (let x = 0; x < largura; x++) {
      const fx = Math.min(colunas - 1, Math.max(0, (x + 0.5) / lado - 0.5));
      const c0 = Math.floor(fx);
      const c1 = Math.min(colunas - 1, c0 + 1);
      const alto = fundo[l0 * colunas + c0]! + (fundo[l0 * colunas + c1]! - fundo[l0 * colunas + c0]!) * (fx - c0);
      const baixo = fundo[l1 * colunas + c0]! + (fundo[l1 * colunas + c1]! - fundo[l1 * colunas + c0]!) * (fx - c0);
      const papel = alto + (baixo - alto) * (fy - l0);
      saida[y * largura + x] = Math.min(255, (dados[y * largura + x]! * 255) / papel);
    }
  }
  return { largura, altura, dados: saida };
}

/** Entrega cada mancha escura (pontos vizinhos, também os de canto, abaixo do tom `limiar`). */
function paraCadaMancha({ largura, altura, dados }: Cinza, limiar: number, usar: (pontos: number[]) => void): void {
  const visto = new Uint8Array(dados.length);
  const mancha: number[] = [];
  for (let comeco = 0; comeco < dados.length; comeco++) {
    if (visto[comeco] || dados[comeco]! >= limiar) continue;
    visto[comeco] = 1;
    mancha.length = 0;
    mancha.push(comeco);
    for (let k = 0; k < mancha.length; k++) {
      const i = mancha[k]!;
      const x = i % largura;
      const y = (i - x) / largura;
      for (let v = Math.max(0, y - 1); v <= Math.min(altura - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(largura - 1, x + 1); u++) {
          const j = v * largura + u;
          if (!visto[j] && dados[j]! < limiar) {
            visto[j] = 1;
            mancha.push(j);
          }
        }
      }
    }
    usar(mancha);
  }
}

/**
 * Apaga os pontinhos soltos de sujeira: manchas escuras menores que o menor sinal da escrita (um ponto final a
 * 300 pontos por polegada tem uns 25). Sem isto o Tesseract os lê como acentos e vírgulas. Muda a própria imagem.
 */
export function tirarPontinhos(imagem: Cinza): Cinza {
  const maximo = Math.round(((Math.max(imagem.largura, imagem.altura) / 3500) * 3.6) ** 2);
  paraCadaMancha(imagem, 200, (mancha) => {
    if (mancha.length <= maximo) for (const i of mancha) imagem.dados[i] = 255;
  });
  return imagem;
}

/**
 * Uma cópia sem o que é grande demais para ser letra: riscos e grades de tabela, molduras, figuras. Eles
 * enganam a procura do lado de cima (uma grade em pé parece um monte de linhas de texto em pé).
 */
export function semRiscos(imagem: Cinza): Cinza {
  const { largura, altura } = imagem;
  const lado = Math.max(largura, altura) / 12;
  const dados = imagem.dados.slice();
  paraCadaMancha(imagem, 160, (mancha) => {
    let x1 = largura;
    let x2 = 0;
    let y1 = altura;
    let y2 = 0;
    for (const i of mancha) {
      const x = i % largura;
      const y = (i - x) / largura;
      x1 = Math.min(x1, x);
      x2 = Math.max(x2, x);
      y1 = Math.min(y1, y);
      y2 = Math.max(y2, y);
    }
    if (x2 - x1 > lado || y2 - y1 > lado) for (const i of mancha) dados[i] = 255;
  });
  return { largura, altura, dados };
}

export function reduzir({ largura, altura, dados }: Cinza, ladoMaior: number): Cinza {
  const passo = Math.ceil(Math.max(largura, altura) / ladoMaior);
  if (passo <= 1) return { largura, altura, dados };
  const l = Math.floor(largura / passo);
  const a = Math.floor(altura / passo);
  const saida = new Uint8Array(l * a);
  for (let y = 0; y < a; y++) {
    for (let x = 0; x < l; x++) {
      let soma = 0;
      for (let j = 0; j < passo; j++) for (let i = 0; i < passo; i++) soma += dados[(y * passo + j) * largura + x * passo + i]!;
      saida[y * l + x] = soma / (passo * passo);
    }
  }
  return { largura: l, altura: a, dados: saida };
}

interface Tinta {
  x: Float32Array;
  y: Float32Array;
}

/** Os pontos escritos da página (mais escuros que o meio do caminho até o papel), no máximo `maximo`. */
function tintaDe({ largura, altura, dados }: Cinza, maximo = 80_000): Tinta {
  let total = 0;
  for (const v of dados) if (v < 160) total++;
  const salto = Math.max(1, total / maximo);
  const x = new Float32Array(Math.ceil(total / salto));
  const y = new Float32Array(x.length);
  let n = 0;
  for (let i = 0, visto = 0, proximo = 0; i < largura * altura && n < x.length; i++) {
    if (dados[i]! >= 160) continue;
    if (visto++ < proximo) continue;
    proximo += salto;
    x[n] = i % largura;
    y[n] = Math.floor(i / largura);
    n++;
  }
  return { x: x.subarray(0, n), y: y.subarray(0, n) };
}

/** Quanta tinta há em cada altura, depois de girar para que as linhas no ângulo dado fiquem deitadas. */
function perfil({ x, y }: Tinta, graus: number, comeco = 0, fim = x.length, indices?: Uint32Array): Float32Array {
  const rad = (graus * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sen = Math.sin(rad);
  let menor = Infinity;
  let maior = -Infinity;
  const alturas = new Float32Array(fim - comeco);
  for (let k = comeco; k < fim; k++) {
    const i = indices ? indices[k]! : k;
    const v = y[i]! * cos - x[i]! * sen;
    alturas[k - comeco] = v;
    if (v < menor) menor = v;
    if (v > maior) maior = v;
  }
  if (!alturas.length) return new Float32Array(0);
  const saida = new Float32Array(Math.ceil(maior - menor) + 2);
  for (const v of alturas) {
    // Cada ponto se divide entre as duas faixas vizinhas, para nenhum ângulo levar vantagem.
    const p = v - menor;
    const i = Math.floor(p);
    saida[i]! += 1 - (p - i);
    saida[i + 1]! += p - i;
  }
  return saida;
}

/** Quanto mais as linhas de texto estão alinhadas, mais o perfil salta entre tinta e branco. */
function nitidez(tinta: Tinta, graus: number): number {
  const p = perfil(tinta, graus);
  let soma = 0;
  for (let i = 1; i < p.length; i++) soma += (p[i]! - p[i - 1]!) ** 2;
  return soma;
}

const TORCAO_MAXIMA = 15;

/** O ângulo mais nítido em volta de `meio` (0: linhas deitadas; 90: linhas em pé). */
function melhorAngulo(tinta: Tinta, meio: number): { graus: number; nota: number } {
  let melhor = { graus: meio, nota: nitidez(tinta, meio) };
  const tentar = (graus: number) => {
    const nota = nitidez(tinta, graus);
    if (nota > melhor.nota) melhor = { graus, nota };
  };
  for (let d = -TORCAO_MAXIMA; d <= TORCAO_MAXIMA; d += 1) tentar(meio + d);
  const grosso = melhor.graus;
  for (let d = -9; d <= 9; d++) tentar(grosso + d / 10);
  return melhor;
}

/**
 * Nas letras latinas há muito mais traço acima do corpo (b, d, h, l, t, maiúsculas, acentos) do que abaixo
 * (g, p, q, y, ç). Se numa página deitada for o contrário, ela está de cabeça para baixo.
 */
function deCabecaParaBaixo(tinta: Tinta, graus: number, largura: number): boolean {
  let acima = 0;
  let abaixo = 0;
  // Em fatias, para duas colunas com as linhas desencontradas não se misturarem.
  const rad = (graus * Math.PI) / 180;
  const fatias: number[][] = Array.from({ length: 8 }, () => []);
  const ao = new Float32Array(tinta.x.length);
  let menor = Infinity;
  let maior = -Infinity;
  for (let i = 0; i < ao.length; i++) {
    ao[i] = tinta.x[i]! * Math.cos(rad) + tinta.y[i]! * Math.sin(rad);
    menor = Math.min(menor, ao[i]!);
    maior = Math.max(maior, ao[i]!);
  }
  const passo = Math.max(1, (maior - menor) / fatias.length);
  for (let i = 0; i < ao.length; i++) fatias[Math.min(fatias.length - 1, Math.floor((ao[i]! - menor) / passo))]!.push(i);

  for (const fatia of fatias) {
    const p = perfil(tinta, graus, 0, fatia.length, Uint32Array.from(fatia));
    for (let i = 0; i < p.length; ) {
      if (p[i]! < 0.5) {
        i++;
        continue;
      }
      let fim = i;
      let pico = 0;
      while (fim < p.length && p[fim]! >= 0.5) pico = Math.max(pico, p[fim++]!);
      // Uma linha de texto, e não um risco nem uma figura.
      if (fim - i >= 5 && fim - i <= largura / 15) {
        let corpo = i;
        while (p[corpo]! < pico * 0.4) corpo++;
        let pe = fim - 1;
        while (p[pe]! < pico * 0.4) pe--;
        for (let j = i; j < corpo; j++) acima += p[j]!;
        for (let j = pe + 1; j < fim; j++) abaixo += p[j]!;
      }
      i = fim;
    }
  }
  return abaixo > acima * 1.15;
}

/** Descobre para que lado está o alto da página e quanto ela está torta. A imagem já vem com o fundo claro. */
export function examinar(imagem: Cinza): Exame {
  const pequena = semRiscos(reduzir(imagem, 1800));
  const tinta = tintaDe(pequena);
  if (tinta.x.length < 200) return { giro: 0, inclinacao: 0 };
  const deitada = melhorAngulo(tinta, 0);
  const empe = melhorAngulo(tinta, 90);
  const deLado = empe.nota > deitada.nota * 1.3;
  const linhas = deLado ? empe.graus : deitada.graus;
  const virada = deCabecaParaBaixo(tinta, linhas, Math.max(pequena.largura, pequena.altura));
  const giro: Giro = deLado ? (virada ? 90 : 270) : virada ? 180 : 0;
  const inclinacao = Math.round((deLado ? linhas - 90 : linhas) * 10) / 10;
  return { giro, inclinacao };
}

/** O ângulo, no sentido do relógio, que arruma a imagem. Torção que não se vê não vale um redesenho. */
export function anguloDaArrumacao({ giro, inclinacao }: Exame): number {
  return giro - (Math.abs(inclinacao) >= 0.15 ? inclinacao : 0);
}

/** O tamanho da tela em que cabe a imagem inteira depois de girada. */
export function tamanhoGirado({ largura, altura }: Tamanho, graus: number): Tamanho {
  const rad = (graus * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sen = Math.abs(Math.sin(rad));
  // O arredondamento antes do teto evita ganhar um ponto a mais em 90 e 180 graus.
  const teto = (v: number) => Math.ceil(Math.round(v * 1000) / 1000);
  return { largura: teto(largura * cos + altura * sen), altura: teto(largura * sen + altura * cos) };
}

/** Uma caixa da imagem arrumada, de volta à imagem original: a menor caixa reta que a contém. */
export function caixaNaOriginal(caixa: Caixa, original: Tamanho, graus: number): Caixa {
  const girada = tamanhoGirado(original, graus);
  const rad = (graus * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sen = Math.sin(rad);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [
    [caixa.x1, caixa.y1],
    [caixa.x2, caixa.y1],
    [caixa.x2, caixa.y2],
    [caixa.x1, caixa.y2],
  ] as const) {
    const dx = x - girada.largura / 2;
    const dy = y - girada.altura / 2;
    xs.push(dx * cos + dy * sen + original.largura / 2);
    ys.push(-dx * sen + dy * cos + original.altura / 2);
  }
  const dentro = (v: number, limite: number) => Math.round(Math.min(limite, Math.max(0, v)) * 10) / 10;
  return {
    x1: dentro(Math.min(...xs), original.largura),
    y1: dentro(Math.min(...ys), original.altura),
    x2: dentro(Math.max(...xs), original.largura),
    y2: dentro(Math.max(...ys), original.altura),
  };
}

/** PGM: o formato de imagem mais simples que o Tesseract lê, e o que não gasta tempo comprimindo. */
export function paraPgm({ largura, altura, dados }: Cinza): Uint8Array<ArrayBuffer> {
  const cabeca = new TextEncoder().encode(`P5\n${largura} ${altura}\n255\n`);
  const saida = new Uint8Array(cabeca.length + dados.length);
  saida.set(cabeca);
  saida.set(dados, cabeca.length);
  return saida;
}
