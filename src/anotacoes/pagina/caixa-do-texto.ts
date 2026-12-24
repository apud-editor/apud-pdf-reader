// O TAMANHO E O LUGAR DA CAIXA de quem escreve na página. Em pontos, na folha em pé, como a pessoa a vê, com a origem no
// alto, à esquerda: numa página girada, a caixa também fica em pé. Se a página girou depois de o texto ser escrito, a folha
// em pé é a de quando ele foi escrito, e o texto aparece deitado com ela.
import type { TextoNaPagina } from "../../contratos/anotacoes.ts";
import type { Giro, Pagina, Quadro } from "../../contratos/pdf.ts";
import { quadroNaPagina, quadroNaTela, tamanhoNaTela, type Caixa, type Ponto } from "../../leitura/medidas.ts";
import type { Folha } from "../area/quadro-novo.ts";
import { ENTRELINHA, larguraDe, LETRA, MARGEM, partir } from "./linhas-do-texto.ts";
import { arredondar } from "./quadros.ts";

/** A caixa vazia, e até onde ela cresce para o lado antes de o texto passar para a linha de baixo. */
const VAZIA = 56;
const CRESCE = 335;
/** O menor que a pessoa consegue estreitar. */
const ESTREITA = 28;
/** Um fio de folga: a conta das letras não pode partir a linha que acabou de caber. */
const FOLGA = 1;

const emPontos = (p: Pagina): Pagina => ({ ...p, unidade: 1 });
export const folhaEmPontos = (p: Pagina): Folha => tamanhoNaTela(emPontos(p), 1);
export const caixaDoQuadro = (p: Pagina, q: Quadro): Caixa => quadroNaTela(emPontos(p), 1, q);
export const quadroDaCaixa = (p: Pagina, c: Caixa): Quadro => arredondar(quadroNaPagina(emPontos(p), 1, { x: c.left, y: c.top }, { x: c.left + c.width, y: c.top + c.height }));

/** A página do jeito em que o texto se lê em pé. */
export const paginaDoTexto = (p: Pagina, { giro = p.giro }: Pick<TextoNaPagina, "giro">): Pagina => ({ ...p, giro });
/** Quanto o texto aparece deitado, no sentido do relógio. */
export const deitadoEm = (p: Pagina, { giro = p.giro }: Pick<TextoNaPagina, "giro">) => ((p.giro - giro + 360) % 360) as Giro;
/** O que leva da folha em pé, com estas medidas em pixels, à folha como ela aparece: gira em volta do canto e a traz de volta. */
export const giroNoCss = (giro: Giro, { largura, altura }: Folha): string | undefined =>
  giro === 90 ? `translateX(${altura}px) rotate(90deg)` : giro === 180 ? `translate(${largura}px, ${altura}px) rotate(180deg)` : giro === 270 ? `translateY(${largura}px) rotate(270deg)` : undefined;
/** Um passo na tela (do mouse ou de uma seta), visto pela folha do texto. */
export const passoDoTexto = (giro: Giro, { x, y }: Ponto): Ponto => (giro === 90 ? { x: y, y: -x } : giro === 180 ? { x: -x, y: -y } : giro === 270 ? { x: -y, y: x } : { x, y });

const entre = (v: number, de: number, ate: number) => Math.min(Math.max(v, de), Math.max(de, ate));

/** A largura de quem ainda não foi esticada: a da maior linha. */
function natural(texto: string, limite: number): number {
  const linhas = partir(texto, limite - 2 * MARGEM);
  return entre(Math.max(...linhas.map((l) => larguraDe(l))) + 2 * MARGEM + FOLGA, Math.min(VAZIA, limite), limite);
}

const ateOnde = (left: number, folha: Folha) => entre(folha.largura - left, Math.min(VAZIA, folha.largura), CRESCE);

/** A altura segue o texto, e a caixa sobe se passar do pé da folha. */
function comAltura(c: Caixa, texto: string, folha: Folha): Caixa {
  const height = Math.min(partir(texto, c.width - 2 * MARGEM).length * LETRA * ENTRELINHA + 2 * MARGEM, folha.altura);
  return { ...c, height, top: c.top + height > folha.altura ? Math.min(c.top, Math.max(0, folha.altura - height)) : c.top };
}

/** Onde a pessoa clicou fica o começo da primeira linha. */
export function caixaNova(ponto: Ponto, folha: Folha): Caixa {
  const width = Math.min(VAZIA, folha.largura);
  const height = Math.min(LETRA * ENTRELINHA + 2 * MARGEM, folha.altura);
  return { left: entre(ponto.x - MARGEM, 0, folha.largura - width), top: entre(ponto.y - height / 2, 0, folha.altura - height), width, height };
}

/** O texto mudou de `antes` para `agora`. A que a pessoa esticou fica da largura que ela deu; a outra acompanha o texto. */
export function comOTexto(c: Caixa, antes: string, agora: string, folha: Folha): Caixa {
  const limite = ateOnde(c.left, folha);
  const livre = [limite, CRESCE].some((l) => Math.abs(natural(antes, l) - c.width) < 0.01);
  if (!livre) return comAltura(c, agora, folha);
  const width = natural(agora, limite);
  return comAltura({ ...c, width, left: Math.min(c.left, Math.max(0, folha.largura - width)) }, agora, folha);
}

/** Puxa um dos lados: `lado` -1 é o da esquerda. */
export function alargar(c: Caixa, lado: -1 | 1, d: number, texto: string, folha: Folha): Caixa {
  const fim = c.left + c.width;
  const menor = Math.min(ESTREITA, c.width);
  if (lado > 0) return comAltura({ ...c, width: entre(c.width + d, menor, folha.largura - c.left) }, texto, folha);
  const left = entre(c.left + d, 0, fim - menor);
  return comAltura({ ...c, left, width: fim - left }, texto, folha);
}
