// A fila dos trabalhadores: divide os pedidos, para de verdade quando mandam e fecha quem fica parado.
import type { Idioma } from "../contratos/reconhecer.ts";

/** Um trabalhador: faz um pedido por vez e pode ser derrubado no meio dele. */
export interface Motor<P, R> {
  rodar(pedido: P): Promise<R>;
  matar(): void;
}

interface Pedido<P, R> {
  dados: P;
  idioma: Idioma;
  resolver: (r: R) => void;
  rejeitar: (erro: unknown) => void;
  soltar: () => void;
}

interface Vaga<P, R> {
  motor: Motor<P, R>;
  idioma: Idioma;
  pedido: Pedido<P, R> | null;
}

export interface Ajustes {
  maximo: number;
  /** Depois de quantos milésimos de segundo sem nada para fazer os trabalhadores fecham. */
  parado: number;
}

export class Fila<P, R> {
  private espera: Pedido<P, R>[] = [];
  private vagas: Vaga<P, R>[] = [];
  private relogio: ReturnType<typeof setTimeout> | undefined;
  private fechada = false;

  constructor(
    private readonly criar: () => Motor<P, R>,
    readonly ajustes: Ajustes,
  ) {}

  /** Quantos trabalhadores estão abertos agora. */
  get abertos(): number {
    return this.vagas.length;
  }

  rodar(dados: P, idioma: Idioma, parar?: AbortSignal): Promise<R> {
    if (this.fechada) return Promise.reject(new Error("O leitor já foi fechado"));
    if (parar?.aborted) return Promise.reject(parar.reason);
    return new Promise<R>((resolver, rejeitar) => {
      const pedido: Pedido<P, R> = { dados, idioma, resolver, rejeitar, soltar: () => parar?.removeEventListener("abort", aoParar) };
      const aoParar = () => this.desistir(pedido, parar!.reason);
      parar?.addEventListener("abort", aoParar);
      this.espera.push(pedido);
      this.andar();
    });
  }

  fechar(): void {
    this.fechada = true;
    const erro = new DOMException("O leitor foi fechado", "AbortError");
    for (const p of [...this.espera, ...this.vagas.flatMap((v) => v.pedido ?? [])]) {
      p.soltar();
      p.rejeitar(erro);
    }
    this.espera = [];
    for (const v of this.vagas) v.motor.matar();
    this.vagas = [];
    clearTimeout(this.relogio);
  }

  private desistir(pedido: Pedido<P, R>, motivo: unknown): void {
    pedido.soltar();
    this.espera = this.espera.filter((p) => p !== pedido);
    const vaga = this.vagas.find((v) => v.pedido === pedido);
    if (vaga) this.derrubar(vaga);
    pedido.rejeitar(motivo);
    this.andar();
  }

  private derrubar(vaga: Vaga<P, R>): void {
    this.vagas = this.vagas.filter((v) => v !== vaga);
    vaga.motor.matar();
  }

  private andar(): void {
    clearTimeout(this.relogio);
    while (this.espera.length) {
      const idioma = this.espera[0]!.idioma;
      const livres = this.vagas.filter((v) => !v.pedido);
      let vaga = livres.find((v) => v.idioma === idioma);
      if (!vaga && this.vagas.length < this.ajustes.maximo) {
        vaga = { motor: this.criar(), idioma, pedido: null };
        this.vagas.push(vaga);
      }
      vaga ??= livres[0];
      if (!vaga) return;
      this.entregar(vaga, this.espera.shift()!);
    }
    if (this.vagas.length && this.vagas.every((v) => !v.pedido)) {
      this.relogio = setTimeout(() => {
        for (const v of [...this.vagas]) this.derrubar(v);
      }, this.ajustes.parado);
    }
  }

  private entregar(vaga: Vaga<P, R>, pedido: Pedido<P, R>): void {
    vaga.pedido = pedido;
    vaga.idioma = pedido.idioma;
    // A resposta de um trabalhador já derrubado, ou de um pedido abandonado, não vale mais.
    const ainda = () => vaga.pedido === pedido && this.vagas.includes(vaga);
    vaga.motor.rodar(pedido.dados).then(
      (resposta) => {
        if (!ainda()) return;
        vaga.pedido = null;
        pedido.soltar();
        pedido.resolver(resposta);
        this.andar();
      },
      (erro: unknown) => {
        if (!ainda()) return;
        // Depois de um erro não se sabe em que estado o trabalhador ficou.
        this.derrubar(vaga);
        pedido.soltar();
        pedido.rejeitar(erro);
        this.andar();
      },
    );
  }
}
