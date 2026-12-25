// A raiz, o somatório e o parêntese grande no meio da frase. No LaTeX, a linha de base deles é no alto do desenho: pela
// altura, parecem estar noutra linha; pelo lugar, a frase passa por eles e continua.
import { de, type Posto } from "./trechos.ts";

const GRANDE = /^[√∛∜∑∏∐∫∬∭∮⋀⋁⋂⋃⨀⨁⨂⨄⨆\s]*[√∛∜∑∏∐∫∬∭∮⋀⋁⋂⋃⨀⨁⨂⨄⨆]\s*$/;
/** Têm um número em cima e outro embaixo. Na letra mais comum do LaTeX, que não diz que sinal é, são as maiúsculas. */
const COM_LIMITES = /^\s*[∑∏∐∫∬∭∮⋀⋁⋂⋃⨀⨁⨂⨄⨆P-Z]/;
/** Menor que a letra da linha: um índice, um expoente, um limite. */
const MENOR = 0.86;
/** Nenhuma fórmula de uma linha tem mais pedaços que isto. */
const LIMITE = 60;

/** Desce para a linha os sinais pendurados que são dela, e diz que pedaços continuam a linha do anterior. */
export function porNaLinha(vistos: Posto[]): Set<Posto> {
  const juntos = new Set<Posto>();
  const pendurados = new Set<Posto>();
  vistos.forEach((q, i) => {
    const antes = vistos[i - 1];
    // O espaço depois do sinal vem pendurado como ele.
    const espaco = !q.texto.trim() && !!antes && pendurados.has(antes) && Math.abs(de(antes, q).acima) < 0.1;
    if (q.paraBaixo || GRANDE.test(q.texto) || espaco) pendurados.add(q);
  });
  if (!pendurados.size) return juntos;

  /** Do pedaço `i` em diante, os que são só da fórmula, um depois do outro. */
  const seguidos = (i: number, desde: Posto, altura: number, baixo: number, alto: number) => {
    const da: Posto[] = [];
    let fim = 0;
    for (let k = i; k < vistos.length && k < i + LIMITE; k++) {
      const q = vistos[k]!;
      const { frente, acima } = de(desde, q);
      if (!pendurados.has(q) && q.altura > altura * MENOR) return { da, fim, seguinte: q };
      if (Math.abs(q.angulo - desde.angulo) > 0.02 || acima < baixo * altura || acima > alto * altura || frente < -0.35 * altura || frente > fim + 1.5 * altura) break;
      fim = Math.max(fim, frente + q.comprimento);
      da.push(q);
    }
    return { da, fim, seguinte: null };
  };
  /** O pedaço depois da fórmula está logo adiante? */
  const adiante = (desde: Posto, fim: number, seguinte: Posto, ate: number) => {
    const { frente } = de(desde, seguinte);
    return Math.abs(seguinte.angulo - desde.angulo) < 0.02 && frente > fim - 0.35 * desde.altura && frente < fim + ate * desde.altura;
  };
  const descer = (q: Posto, linha: Posto) => {
    const { acima } = de(linha, q);
    if (!pendurados.has(q) || !pende(linha, q)) return;
    q.x += acima * Math.sin(q.angulo);
    q.y -= acima * Math.cos(q.angulo);
    [q.altura, q.acima, q.abaixo] = [linha.altura, linha.acima, linha.abaixo];
  };

  const juntar = (da: Posto[], linha: Posto) => {
    let grande = "";
    da.forEach((a, k) => {
      const antes = da[k - 1];
      if (pendurados.has(a) && a.texto.trim()) grande = a.texto;
      // Uma fração junta seria outro número: o "1" e o "2" de um meio, lado a lado, são doze.
      const empilhado = antes && !pendurados.has(a) && !pendurados.has(antes) && Math.abs(de(antes, a).acima) > 0.6 * Math.max(a.altura, antes.altura);
      if (!empilhado || COM_LIMITES.test(grande)) juntos.add(a);
      descer(a, linha);
    });
  };

  let linha: Posto | null = null;
  for (let i = 0; i < vistos.length; i++) {
    const q = vistos[i]!;
    if (!pendurados.has(q) && !(linha && q.altura <= linha.altura * MENOR)) {
      linha = q;
      continue;
    }
    // A frase chega à fórmula, passa por ela e continua na mesma linha.
    const meio = linha && seguidos(i, linha, linha.altura, -0.7, 1.4);
    if (linha && meio?.seguinte && meio.da.length && adiante(linha, meio.fim, meio.seguinte, 1.5) && Math.abs(de(linha, meio.seguinte).acima) < 0.1 * linha.altura && meio.seguinte.altura * MENOR < linha.altura) {
      if (meio.da.some((a) => pendurados.has(a))) juntar([...meio.da, meio.seguinte], linha);
      i += meio.da.length - 1;
      continue;
    }
    if (!pendurados.has(q)) {
      linha = q;
      continue;
    }
    // A linha começa pelo sinal, e a letra seguinte é quem diz por onde ela passa.
    const comeco = seguidos(i, { ...q, comprimento: 0 }, q.altura, -1.7, 0.3);
    if (comeco.seguinte && comeco.da.length && adiante({ ...q, comprimento: 0 }, comeco.fim, comeco.seguinte, 1) && pende(comeco.seguinte, q)) {
      juntar([...comeco.da, comeco.seguinte], comeco.seguinte);
      juntos.delete(q);
      i += comeco.da.length - 1;
      continue;
    }
    // A linha acaba nele.
    if (linha && Math.abs(q.angulo - linha.angulo) < 0.02 && pende(linha, q) && adiante(linha, 0, q, 1.5)) {
      juntos.add(q);
      descer(q, linha);
    }
  }
  return juntos;
}

/** O sinal está pendurado nesta linha: a base dele fica no alto das letras dela. */
function pende(linha: Posto, sinal: Posto): boolean {
  const altura = Math.max(linha.altura, sinal.altura);
  const { acima } = de(linha, sinal);
  return acima > 0.3 * altura && acima < 1.4 * altura;
}
