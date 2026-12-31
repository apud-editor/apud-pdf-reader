// QUAL PALAVRA DE UM É QUAL DO OUTRO. Recebe as chaves já em números e devolve, para cada palavra do antigo, a posição dela no
// novo, ou -1. As que casam estão sempre na mesma ordem nos dois.
//
// Primeiro se prendem os trechos que só aparecem uma vez em cada um: num contrato, quase tudo. No que sobra entre dois deles, a
// conta inteira, que prefere trechos seguidos a palavras soltas. Com isso o tempo cresce com o tamanho do texto, e não com o
// quadrado do que mudou: dois livros diferentes não travam o programa.

/** Até este tanto de combinações, faz-se a conta inteira. */
const CONTA_INTEIRA = 400_000;

export function casar(a: Int32Array, b: Int32Array): Int32Array {
  const par = new Int32Array(a.length).fill(-1);
  const vaos: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (vaos.length) {
    let [a0, a1, b0, b1] = vaos.pop()!;
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) par[a0++] = b0++;
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) par[--a1] = --b1;
    if (a0 === a1 || b0 === b1) continue;
    if ((a1 - a0) * (b1 - b0) <= CONTA_INTEIRA) {
      porConta(a, b, a0, a1, b0, b1, par);
      continue;
    }
    const presas = [8, 4, 2, 1].map((k) => unicas(a, b, a0, a1, b0, b1, k)).find((p) => p.length);
    // Nada em comum num trecho enorme: saiu tudo, e entrou tudo.
    if (!presas) continue;
    let [i, j] = [a0, b0];
    for (const [x, y] of presas) {
      if (x < i || y < j) continue;
      vaos.push([i, x, j, y]);
      par[x] = y;
      [i, j] = [x + 1, y + 1];
    }
    vaos.push([i, a1, j, b1]);
  }
  return par;
}

/** Os começos dos trechos de `k` palavras que aparecem uma vez só em cada lado, na maior fila que está em ordem nos dois. */
function unicas(a: Int32Array, b: Int32Array, a0: number, a1: number, b0: number, b1: number, k: number): [number, number][] {
  const onde = (t: Int32Array, de: number, ate: number) => {
    const m = new Map<number, number>();
    for (let i = de; i + k <= ate; i++) {
      let h = 0;
      // Cabe num número inteiro do JavaScript sem perder nada: 2^21 vezes 2^31.
      for (let n = 0; n < k; n++) h = ((h % 0x1fffff) * 0x7fffffff + t[i + n]! * 31 + n) % 0x1fffffffffffff;
      m.set(h, m.has(h) ? -1 : i);
    }
    return m;
  };
  const [daqui, dela] = [onde(a, a0, a1), onde(b, b0, b1)];
  const pares: [number, number][] = [];
  for (const [h, i] of daqui) {
    const j = dela.get(h);
    if (i < 0 || j === undefined || j < 0) continue;
    let igual = true;
    for (let n = 0; n < k && igual; n++) igual = a[i + n] === b[j + n];
    if (igual) pares.push([i, j]);
  }
  return emFila(pares.sort((x, y) => x[0] - y[0]));
}

/** A maior parte que está em ordem também no segundo número. */
function emFila(pares: [number, number][]): [number, number][] {
  const pontas: number[] = [];
  const antes = new Int32Array(pares.length).fill(-1);
  pares.forEach(([, y], i) => {
    let [de, ate] = [0, pontas.length];
    while (de < ate) {
      const m = (de + ate) >> 1;
      if (pares[pontas[m]!]![1] < y) de = m + 1;
      else ate = m;
    }
    if (de > 0) antes[i] = pontas[de - 1]!;
    pontas[de] = i;
  });
  const saida: [number, number][] = [];
  for (let i = pontas.at(-1) ?? -1; i >= 0; i = antes[i]!) saida.push(pares[i]!);
  return saida.reverse();
}

/** Uma palavra igual vale 2; logo depois de outra igual, vale 3: um trecho seguido ganha de palavras espalhadas. */
function porConta(a: Int32Array, b: Int32Array, a0: number, a1: number, b0: number, b1: number, par: Int32Array): void {
  const [n, m] = [a1 - a0, b1 - b0];
  const l = m + 1;
  // De trás para a frente, para refazer o caminho do começo. `seguida`: o melhor que há a partir daqui quando este par casa.
  const melhor = new Int32Array((n + 1) * l);
  const casando = new Int32Array((n + 1) * l).fill(-1);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const c = i * l + j;
    if (a[a0 + i] === b[b0 + j]) casando[c] = Math.max(2 + melhor[c + l + 1]!, casando[c + l + 1]! >= 0 ? 3 + casando[c + l + 1]! : 0);
    melhor[c] = Math.max(melhor[c + l]!, melhor[c + 1]!, casando[c]!);
  }
  let [i, j] = [0, 0];
  let dentro = false;
  while (i < n && j < m) {
    const c = i * l + j;
    if (casando[c]! >= 0 && (dentro || casando[c] === melhor[c])) {
      par[a0 + i] = b0 + j;
      dentro = casando[c + l + 1]! >= 0 && casando[c] === 3 + casando[c + l + 1]!;
      i++;
      j++;
    } else if (melhor[c + l] === melhor[c]) i++;
    else j++;
  }
}
