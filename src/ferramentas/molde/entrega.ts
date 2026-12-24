// OS ARQUIVOS QUE CHEGAM AOS POUCOS. Uma ferramenta que faz centenas de arquivos entrega um de cada vez, para não ter
// todos na memória. Continua valendo "todos ou nenhum": se algo der errado, ou a pessoa cancelar, os que entraram saem.
import type { Grupo, Salvador, Salvo } from "../../ponte/salvar.ts";

export class Entrega {
  readonly salvos: Salvo[] = [];
  /** Os primeiros, para as capas da tela do pronto. */
  readonly primeiros: Blob[] = [];
  #grupo: Promise<Grupo> | null = null;
  #fila: Promise<unknown> = Promise.resolve();
  #desfeita: Promise<void> | null = null;
  #quantos = 0;

  constructor(
    private readonly salvador: Salvador,
    private readonly pasta: string,
    private readonly nomes: readonly string[],
    private readonly parar: AbortSignal,
    private readonly guardar: number,
  ) {}

  /** O próximo arquivo, na ordem dos nomes. Resolve quando ele está no disco. */
  entregar = (bytes: Uint8Array | Blob): Promise<void> => {
    const i = this.#quantos++;
    const vez = this.#fila.then(async () => {
      this.parar.throwIfAborted();
      const nome = this.nomes[i];
      if (this.#desfeita || nome === undefined) throw new Error("Não há lugar para este arquivo");
      this.#grupo ??= this.salvador.abrirGrupo(this.pasta);
      this.salvos.push(await (await this.#grupo).salvar({ nome, bytes }));
      if (i < this.guardar) this.primeiros.push(bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>]));
    });
    this.#fila = vez.catch(() => {});
    return vez;
  };

  async concluir() {
    await this.#fila;
    await (await this.#grupo)?.concluir();
  }

  /** Tira o que entrou, depois do arquivo que estiver sendo gravado neste instante. */
  desfazer(): Promise<void> {
    this.#desfeita ??= this.#fila.then(async () => (await this.#grupo)?.desfazer()).catch((e) => console.error("desfazer:", e));
    return this.#desfeita;
  }
}
