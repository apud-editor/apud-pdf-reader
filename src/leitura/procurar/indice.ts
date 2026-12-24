// O TEXTO DE UMA PÁGINA PRONTO PARA PROCURAR: sem maiúscula nem acento, as letras coladas da tipografia ("ﬁ")
// separadas, a palavra cortada no fim da linha emendada e as linhas unidas por um espaço. Cada letra lembra de onde
// veio no texto da página (ver ../texto/linhas.ts), que é o que o grifo do achado precisa.
import type { TextoDaPagina } from "../texto/linhas.ts";

export interface Indice {
  texto: string;
  /** Para cada letra de `texto`, a posição dela no texto da página. */
  onde: Uint32Array;
  /** Onde, em `texto`, caiu um hífen de fim de linha: a palavra composta ("guarda-chuva") se acha com ele. */
  cortes: number[];
}

/** Um achado, contado no texto da página. */
export interface Achado {
  de: number;
  ate: number;
}

const HIFENS = /[\u2010\u2011]/g;
const ASPAS = /[\u2018\u2019]/g;
const ACENTOS = /\p{M}/gu;

/** Uma letra como a busca a vê. Pode virar nenhuma (um acento solto) ou mais de uma ("ﬁ"). */
function simples(letra: string): string {
  const codigo = letra.charCodeAt(0);
  if (codigo < 128) return letra.toLowerCase();
  if (codigo === 0xad) return ""; // o hífen que só existe no corte
  return letra.normalize("NFKD").replace(ACENTOS, "").replace(HIFENS, "-").replace(ASPAS, "'").toLowerCase();
}

/** O que a pessoa escreveu, do mesmo jeito que o texto da página. */
export function arrumarPedido(consulta: string): string {
  return [...consulta].map(simples).join("").replace(/\s+/g, " ").trim();
}

const CORTE = /[\p{L}\p{N}][-\u2010\u00ad]$/u;

export function indexar(t: TextoDaPagina): Indice {
  const saida: string[] = [];
  const onde: number[] = [];
  const cortes: number[] = [];
  const poe = (letra: string, posicao: number) => {
    for (const s of simples(letra)) {
      const espaco = /\s/.test(s);
      if (espaco && (!saida.length || saida[saida.length - 1] === " ")) continue;
      // Um código por vez, para `onde` e `texto` terem sempre o mesmo comprimento.
      for (let i = 0; i < s.length; i++) {
        saida.push(espaco ? " " : s[i]!);
        onde.push(posicao);
      }
    }
  };
  const tiraEspacos = () => {
    while (saida[saida.length - 1] === " ") {
      saida.pop();
      onde.pop();
    }
  };

  for (const [n, linha] of t.linhas.entries()) {
    const proxima = t.linhas[n + 1]?.texto.trimStart() ?? "";
    let texto = linha.texto.trimEnd();
    let emenda = false;
    // As mesmas regras da cópia (ver ../texto/copiar.ts): "ma-" e "nhã", "guarda-" e "-chuva", "2025-" e "2026".
    if (proxima && CORTE.test(texto)) {
      emenda = /^([-\u2010]\p{L}|[\p{L}\p{N}])/u.test(proxima);
      if (/^\p{Ll}/u.test(proxima) || /^[-\u2010]\p{L}/u.test(proxima)) texto = texto.slice(0, -1);
    }
    const cortou = texto.length < linha.texto.trimEnd().length && !/^[-\u2010]/.test(proxima);
    let posicao = linha.desvio;
    for (const letra of texto) {
      poe(letra, posicao);
      posicao += letra.length;
    }
    if (emenda) {
      tiraEspacos();
      if (cortou) cortes.push(saida.length);
    } else if (proxima) poe(" ", posicao);
  }
  tiraEspacos();
  return { texto: saida.join(""), onde: Uint32Array.from(onde), cortes };
}

/** Os achados do pedido (já arrumado) na página, em ordem, sem se cruzarem. */
export function achar(indice: Indice, pedido: string): Achado[] {
  if (!pedido) return [];
  const achados = procurar(indice.texto, pedido).map(([i, j]) => ({ de: indice.onde[i]!, ate: indice.onde[j - 1]! + 1 }));
  if (!pedido.includes("-") || !indice.cortes.length) return achados;

  // De novo, com os hífens do corte de volta: "guarda-chuva" partido no hífen.
  let comHifens = "";
  const volta: number[] = [];
  let antes = 0;
  for (const corte of [...indice.cortes, indice.texto.length]) {
    for (let i = antes; i < corte; i++) volta.push(i);
    comHifens += indice.texto.slice(antes, corte);
    if (corte < indice.texto.length) {
      comHifens += "-";
      volta.push(corte - 1);
    }
    antes = corte;
  }
  for (const [i, j] of procurar(comHifens, pedido)) {
    const achado = { de: indice.onde[volta[i]!]!, ate: indice.onde[volta[j - 1]!]! + 1 };
    if (!achados.some((a) => a.de < achado.ate && achado.de < a.ate)) achados.push(achado);
  }
  return achados.sort((a, b) => a.de - b.de);
}

function procurar(texto: string, pedido: string): [number, number][] {
  const saida: [number, number][] = [];
  for (let i = texto.indexOf(pedido); i >= 0; i = texto.indexOf(pedido, i + pedido.length)) saida.push([i, i + pedido.length]);
  return saida;
}
