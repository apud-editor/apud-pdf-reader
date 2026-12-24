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
  #aceita = false;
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

  /** Os arquivos passam a ser da pessoa: daqui em diante nada os tira da pasta, chame quem chamar. Só depois de `concluir`. */
  aceitar(): readonly Salvo[] {
    this.parar.throwIfAborted();
    if (this.#desfeita) throw new Error("Os arquivos já saíram da pasta");
    this.#aceita = true;
    return this.salvos;
  }

  /** Tira o que entrou, depois do arquivo que estiver sendo gravado neste instante. Do que já foi aceito, não tira nada. */
  desfazer(): Promise<void> {
    if (this.#aceita) return Promise.resolve();
    this.#desfeita ??= this.#fila.then(async () => (await this.#grupo)?.desfazer()).catch((e) => console.error("desfazer:", e));
    return this.#desfeita;
  }
}
