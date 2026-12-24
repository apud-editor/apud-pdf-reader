// O TEXTO LIDO DE UMA PÁGINA QUE É IMAGEM, nas medidas em que o miolo do "PDF em Word" lê as páginas comuns.
import type { Pagina } from "../../contratos/pdf.ts";
import type { LinhaLida } from "../../contratos/reconhecer.ts";
import type { PaginaSeparada } from "../../conversor/entender/separar.ts";
import type { LetraLida, Pedaco } from "../../conversor/ler/tipos.ts";
import { pontoNaTela, tamanhoNaTela } from "../medidas.ts";

export interface Lida {
  pagina: Pagina;
  linhas: readonly LinhaLida[];
}

const LETRA: LetraLida = { nome: "", negrito: false, italico: false, serifa: false, mono: false };
/** As medidas balançam de um bloco para outro: o que está perto da letra comum é a letra comum. */
const PERTO = 0.22;

/** Quanto o papel foi escaneado de lado, no sentido do relógio, e o que sobra de torto, em graus. */
function comoEsta(angulo: number) {
  const reto = Math.round(angulo / 90) * 90;
  return { giro: ((reto % 360) + 360) % 360, sobra: angulo - reto };
}

/** Troca a imagem da página pelas palavras dela, em pé. */
export function comOTextoLido(p: PaginaSeparada, { pagina, linhas }: Lida): PaginaSeparada {
  if (!linhas.length) return p;
  const escala = p.largura / tamanhoNaTela(pagina, 1).largura;
  // Na página, o ângulo não conta o giro dela; na tela, sim.
  const { giro, sobra } = comoEsta(linhas[0]!.angulo - pagina.giro);
  const [largura, altura] = giro % 180 ? [p.altura, p.largura] : [p.largura, p.altura];
  const [cos, sen] = [Math.cos((sobra * Math.PI) / 180), Math.sin((sobra * Math.PI) / 180)];
  /** Vira a folha até o texto ficar em pé e desentorta: torta, a margem anda de uma linha para outra, e cada linha pareceria um parágrafo. */
  const emPe = ({ x, y }: { x: number; y: number }) => {
    const [vx, vy] = giro === 90 ? [p.altura - y, x] : giro === 180 ? [p.largura - x, p.altura - y] : giro === 270 ? [y, p.largura - x] : [x, y];
    const [dx, dy] = [vx - largura / 2, vy - altura / 2];
    return { x: largura / 2 + dx * cos - dy * sen, y: altura / 2 + dx * sen + dy * cos };
  };
  const letras = linhas.flatMap((l) => Array<number>(l.palavras.length).fill(l.tamanho)).sort((a, b) => a - b);
  const comum = letras[letras.length >> 1]!;
  const unidade = escala * (pagina.unidade ?? 1);

  const textos = linhas.flatMap((l, linha): Pedaco[] => {
    const rad = (l.angulo * Math.PI) / 180;
    const em = (aoLongo: number) => emPe(pontoNaTela(pagina, escala, { x: l.x + aoLongo * Math.cos(rad), y: l.y + aoLongo * Math.sin(rad) }));
    const base = em(0).y;
    const tamanho = Math.max(4, Math.round((Math.abs(l.tamanho / comum - 1) < PERTO ? comum : l.tamanho) * unidade * 2) / 2);
    return l.palavras.map(([texto, de, mede], i) => {
      const seguinte = l.palavras[i + 1];
      const xs = Array.from({ length: texto.length + 1 }, (_, n) => em(de + (mede * n) / texto.length).x);
      if (seguinte) xs.push(em(Math.max(de + mede, seguinte[1])).x);
      return { texto: seguinte ? `${texto} ` : texto, xs, base, tamanho, letra: LETRA, cor: "000000", marca: null, op: -1, lido: { bloco: 0, linha } };
    });
  });
  return { ...p, largura, altura, textos, figuras: [], tracosDaPagina: [], fundosDaPagina: [], ehImagem: false, reconhecida: true };
}
