// As imagens da prévia. Cada uma é pedida uma vez, e as últimas ficam guardadas: ir e voltar de folha é na hora.
import type { Impressao, Imagem, Jeito, QualPdf } from "../ponte/imprimir.ts";
import type { NaFolha } from "./conta.ts";

/** Numa tela muito nítida, uma folha inteira pesa uns 20 MB. */
const GUARDA = 96 * 2 ** 20;

interface Guardada {
  promessa: Promise<Imagem | null>;
  /** `undefined` enquanto não chegou. */
  pronta?: Imagem | null;
}

export class Previas {
  #guardadas = new Map<string, Guardada>();

  constructor(
    readonly impressao: Pick<Impressao, "pagina">,
    readonly qual: QualPdf,
  ) {}

  /** `escala`: pontos da tela por ponto do papel. */
  pedir({ numero, largura, altura }: NaFolha, escala: number, jeito: Jeito): Guardada {
    const em = (v: number) => Math.max(1, Math.round(v * escala));
    const tamanho = { largura: em(largura), altura: em(altura) };
    const chave = [numero, tamanho.largura, tamanho.altura, jeito.grifos, jeito.cor].join();
    let g = this.#guardadas.get(chave);
    if (!g) {
      const nova: Guardada = { promessa: this.impressao.pagina(this.qual, numero, tamanho, jeito) };
      nova.promessa.then(
        (imagem) => {
          nova.pronta = imagem;
          this.#esquecer();
        },
        () => void this.#guardadas.delete(chave),
      );
      g = nova;
    }
    // A última usada vai para o fim da fila.
    this.#guardadas.delete(chave);
    this.#guardadas.set(chave, g);
    return g;
  }

  #esquecer() {
    let soma = 0;
    for (const [chave, g] of [...this.#guardadas].reverse()) {
      soma += g.pronta?.pontos.length ?? 0;
      if (soma > GUARDA && g.pronta) this.#guardadas.delete(chave);
    }
  }
}
