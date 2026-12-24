// O PDF QUE O PDF.JS LÊ PELA METADE. De um arquivo estragado ele às vezes enxerga menos páginas do que há, sem avisar, ou
// não abre nada. A oficina conta as páginas de outro jeito: se ela vê mais, monta um PDF inteiro (só na memória), e é dele
// que a ferramenta tira tudo, da capa ao trabalho.
import { ErroAoAbrir, type MotorDeTela } from "../../contratos/pdf.ts";
import type { Oficina } from "../../ponte/oficina.ts";
import type { Aberto } from "./prateleira.ts";

export type ParaInteirar = Pick<Oficina, "ler" | "remontar">;

const chaveDe = (caminho: string, senha: string | undefined) => JSON.stringify([caminho, senha]);

export class Inteiros {
  /** Só os que se remontam estão aqui, com as páginas que se perderam. */
  #remontados = new Map<string, readonly number[]>();

  constructor(
    private readonly motor: MotorDeTela,
    private readonly doDisco: (caminho: string) => Promise<ArrayBuffer>,
    private readonly oficina: ParaInteirar,
  ) {}

  /** As páginas que nem a oficina salvou, a partir de 1. No PDF remontado, estão em branco. */
  perdidas = (caminho: string, senha?: string) => this.#remontados.get(chaveDe(caminho, senha)) ?? [];

  /** O arquivo como está no disco ou, se é preciso, remontado. */
  async ler(caminho: string, senha?: string): Promise<ArrayBuffer> {
    return this.#remontados.has(chaveDe(caminho, senha)) ? this.#remontar(caminho, senha) : this.doDisco(caminho);
  }

  async abrir(caminho: string, senha?: string): Promise<Aberto> {
    if (this.#remontados.has(chaveDe(caminho, senha))) return this.motor.abrir(await this.#remontar(caminho, senha), senha);
    let aberto: Aberto | null = null;
    let estragado: unknown;
    try {
      aberto = await this.motor.abrir(await this.doDisco(caminho), senha);
    } catch (erro) {
      if (!(erro instanceof ErroAoAbrir) || erro.motivo !== "estragado") throw erro;
      estragado = erro;
    }
    // Se a oficina não abre, vale o que o PDF.js disse.
    const paginas = await this.oficina.ler(caminho, senha ?? "").then((lido) => lido.paginas, () => 0);
    if (aberto && paginas <= aberto.paginas) return aberto;
    if (!paginas) throw estragado;
    await aberto?.fechar();
    return this.motor.abrir(await this.#remontar(caminho, senha), senha);
  }

  async #remontar(caminho: string, senha: string | undefined): Promise<ArrayBuffer> {
    const { pdf, perdidas } = await this.oficina.remontar(caminho, senha ?? "");
    this.#remontados.set(chaveDe(caminho, senha), perdidas);
    return pdf.slice().buffer;
  }
}
