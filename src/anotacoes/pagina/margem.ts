// OS BALÕES NA MARGEM: um para cada comentário, ao lado do parágrafo, na altura em que o trecho acaba.
import type { Anotacao } from "../../contratos/anotacoes.ts";
import type { Pagina } from "../../contratos/pdf.ts";
import { pontoNaTela, quadroNaTela, tamanhoNaTela, type Caixa } from "../../leitura/medidas.ts";
import type { TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { quadrosDe } from "./na-pagina.ts";
import { caixaDaLinha, paragrafoDoTrecho } from "./trecho.ts";

export const LADO = 28;
/** O menor vão entre o balão e a beirada da folha, e entre um balão e outro. */
const VAO = 2;

export interface Balao {
  anotacao: Anotacao;
  /** Em pixels da folha. */
  left: number;
  top: number;
  /** Onde o mouse faz o balão aparecer: o parágrafo e o caminho dele até o balão. */
  zona: Caixa;
}

const fim = (c: Caixa) => c.left + c.width;
const pe = (c: Caixa) => c.top + c.height;

export function lugarDoBalao(a: Anotacao, texto: TextoDaPagina | null, pagina: Pagina, escala: number): Balao {
  const { largura } = tamanhoNaTela(pagina, escala);
  const naTela = (q: Parameters<typeof quadroNaTela>[2]) => quadroNaTela(pagina, escala, q);
  const paragrafo = naTela(paragrafoDoTrecho(texto, quadrosDe(a)));
  const ultima = naTela(quadrosDe(a).at(-1)!);
  const meio = ultima.top + ultima.height / 2;
  const top = Math.max(VAO, Math.min(meio - LADO / 2, tamanhoNaTela(pagina, escala).altura - LADO - VAO));

  // As linhas da página que estão na altura do balão: ele não fica em cima de nenhuma.
  const vizinhas = (texto?.linhas ?? [])
    .map((l) => naTela(caixaDaLinha(l)))
    .filter((l) => l.top < top + LADO && pe(l) > top);
  const [de, ate] = [Math.min(paragrafo.left, ...vizinhas.map((l) => l.left)), Math.max(fim(paragrafo), ...vizinhas.map(fim))];
  // Na margem da direita; na da esquerda quando há outra coluna entre o parágrafo e a da direita.
  const naEsquerda = vizinhas.some((l) => l.left >= fim(paragrafo) - 1) && !vizinhas.some((l) => fim(l) <= paragrafo.left + 1);
  const left = naEsquerda ? Math.max(VAO, (de - LADO) / 2) : Math.min(largura - LADO - VAO, ate + Math.max(VAO, (largura - ate - LADO) / 2));

  const [esquerda, direita] = [Math.min(paragrafo.left, left), Math.max(fim(paragrafo), left + LADO)];
  const [alto, baixo] = [Math.min(paragrafo.top, top), Math.max(pe(paragrafo), top + LADO)];
  return { anotacao: a, left, top, zona: { left: esquerda, top: alto, width: direita - esquerda, height: baixo - alto } };
}

const MEIO_PONTINHO = 3.5;
/** O meio do pontinho: logo depois da última letra, no alto. Numa página girada, "depois" e "alto" giram com ela. */
export function lugarDoPontinho(a: Anotacao, pagina: Pagina, escala: number): { left: number; top: number } {
  const { x1, y1, x2, y2 } = quadrosDe(a).at(-1)!;
  if (a.tipo === "area") {
    const c = quadroNaTela(pagina, escala, { x1, y1, x2, y2 });
    // Na beirada da folha, o pontinho encosta nela em vez de sair cortado.
    const folha = tamanhoNaTela(pagina, escala);
    const dentro = (v: number, ate: number) => Math.max(MEIO_PONTINHO, Math.min(v, ate - MEIO_PONTINHO));
    return { left: dentro(fim(c), folha.largura), top: dentro(c.top, folha.altura) };
  }
  const [canto, comeco, embaixo] = [pontoNaTela(pagina, escala, { x: x2, y: y2 }), pontoNaTela(pagina, escala, { x: x1, y: y2 }), pontoNaTela(pagina, escala, { x: x2, y: y1 })];
  const [frente, cima] = [comeco, embaixo].map((p) => ({ x: Math.sign(Math.round(canto.x - p.x)), y: Math.sign(Math.round(canto.y - p.y)) })) as [{ x: number; y: number }, { x: number; y: number }];
  return { left: canto.x + 5 * frente.x - 3 * cima.x, top: canto.y + 5 * frente.y - 3 * cima.y };
}

/** Dois comentários na mesma altura: o segundo desce, para nenhum ficar escondido. */
export function separar(baloes: readonly Balao[]): Balao[] {
  const postos: Balao[] = [];
  for (const b of [...baloes].sort((x, y) => x.top - y.top || x.left - y.left)) {
    let { top } = b;
    for (const p of postos) if (Math.abs(p.left - b.left) < LADO && top < p.top + LADO + VAO && p.top < top + LADO + VAO) top = p.top + LADO + VAO;
    postos.push({ ...b, top, zona: { ...b.zona, height: Math.max(b.zona.height, top + LADO - b.zona.top) } });
  }
  return postos;
}
