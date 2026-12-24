// SEM O MOUSE: "Selecionar área" e "Escrever" começam no meio do que a pessoa está vendo, e as setas ajeitam.
import type { Leitura } from "../../encaixes/index.ts";
import { quadroNaPagina, tamanhoNaTela } from "../../leitura/medidas.ts";
import { mesaDe } from "../../leitura/mesa.ts";
import { caixaNova, folhaEmPontos, quadroDaCaixa } from "./caixa-do-texto.ts";
import { escreverNaPagina } from "./gestos.ts";
import { arredondar } from "./quadros.ts";
import { ligar, sessaoDe } from "./sessao.ts";

/** Que parte do que se vê da folha a área ocupa. */
const PARTE = { largura: 0.5, altura: 0.3 };

export function porNoMeio(leitura: Leitura, janela: HTMLElement) {
  const sessao = sessaoDe(leitura);
  sessao.mudar((s) => ({ ...s, noMeio: false }));
  const f = mesaDe(leitura.pdf).folhaNoPonto({ x: janela.clientWidth / 2, y: janela.clientHeight / 2 });
  if (!f) return;
  const { pagina, escala, dentro } = f;
  const folha = tamanhoNaTela(pagina, escala);
  const vista = (meio: number, janela: number, folha: number) => [Math.max(0, meio - janela / 2), Math.min(folha, meio + janela / 2)] as const;
  const [x1, x2] = vista(dentro.x, janela.clientWidth, folha.largura);
  const [y1, y2] = vista(dentro.y, janela.clientHeight, folha.altura);
  const meio = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };

  if (sessao.ler().ferramenta === "escrever") {
    const porPonto = escala * (pagina.unidade ?? 1);
    escreverNaPagina(leitura, { pagina: pagina.numero, quadro: quadroDaCaixa(pagina, caixaNova({ x: meio.x / porPonto, y: meio.y / porPonto }, folhaEmPontos(pagina))) });
    ligar(leitura, null);
  } else if (sessao.ler().ferramenta === "area") {
    const [l, a] = [((x2 - x1) * PARTE.largura) / 2, ((y2 - y1) * PARTE.altura) / 2];
    const quadro = arredondar(quadroNaPagina(pagina, escala, { x: meio.x - l, y: meio.y - a }, { x: meio.x + l, y: meio.y + a }));
    sessao.mudar((s) => ({ ...s, area: { pagina: pagina.numero, quadro, pronta: true } }));
  }
}
