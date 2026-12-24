// O ÍNDICE DA BUSCA: o texto de cada PDF, tirado aos poucos e guardado neste computador. Um PDF por vez, só com o Início
// na frente: quando a pessoa vai ler, ele para na hora e recomeça na volta.
import type { FichaDoPdf } from "../ponte/pastas.ts";
import { marcaDe, oQueFazer, type ComCapa } from "./capas.ts";
import { juntarPaginas } from "./procurar.ts";
import type { Registro } from "./registro.ts";
import type { CapaPronta } from "./visita.ts";

export interface MeiosDoIndice {
  registro: Registro;
  ficha(caminho: string): Promise<FichaDoPdf>;
  /** O texto de cada página e, se `comCapa`, a capa, já que o PDF está aberto. */
  ler(caminho: string, comCapa: boolean, sinal: AbortSignal): Promise<{ paginas: string[]; quantas: number; capa?: CapaPronta }>;
  /** Alguma coisa mais urgente está sendo feita. */
  ocupado(): boolean;
  /** Quanto espera antes de começar, para a tela aparecer primeiro. */
  comeco?: number;
  /** O descanso entre um PDF e outro, em milésimos de segundo. */
  descanso?: number;
}

export class Indice {
  #lista: readonly ComCapa[] = [];
  #parar: AbortController | null = null;
  /** Os que não deu para ler agora (sumiram, foram para a nuvem): de novo, só quando a lista mudar. */
  #pulados = new Set<string>();

  constructor(private readonly meios: MeiosDoIndice) {}

  /** Os PDFs do Início, os mais importantes primeiro. */
  cuidarDe(lista: readonly ComCapa[]) {
    this.#lista = lista;
    this.#pulados.clear();
    if (this.#parar && !this.#andando) void this.#andar(this.#parar.signal);
  }

  ligar() {
    if (this.#parar) return;
    this.#parar = new AbortController();
    void this.#andar(this.#parar.signal);
  }

  pausar() {
    this.#parar?.abort();
    this.#parar = null;
  }

  #andando = false;

  async #andar(sinal: AbortSignal) {
    const { registro, ocupado, descanso = 60, comeco = 1500 } = this.meios;
    // Um de cada vez, mesmo se a pessoa for e voltar depressa.
    while (this.#andando) await espera(descanso);
    if (sinal.aborted) return;
    this.#andando = true;
    try {
      await registro.pronto;
      await espera(comeco);
      while (!sinal.aborted) {
        if (ocupado()) {
          await espera(descanso * 4);
          continue;
        }
        const pdf = registro.cheioDeTexto ? undefined : this.#lista.find((p) => this.#falta(p));
        if (!pdf) return;
        await this.#ler(pdf, sinal);
        await espera(descanso);
      }
    } finally {
      this.#andando = false;
    }
  }

  #falta({ chave, marca, naNuvem }: ComCapa) {
    if (naNuvem || this.#pulados.has(chave)) return false;
    const { registro } = this.meios;
    const f = registro.ler(chave, marca);
    return !f || (!f.texto && registro.daParaAbrir(chave, f.marca));
  }

  async #ler(pdf: ComCapa, sinal: AbortSignal) {
    const { registro } = this.meios;
    const { chave, caminho } = pdf;
    try {
      let marca = pdf.marca;
      if (marca === undefined) {
        const f = await this.meios.ficha(caminho);
        marca = marcaDe(f);
        // Sem a marca, `#falta` olhou uma ficha que podia ser de antes de o arquivo mudar.
        this.#pulados.add(chave);
        if (f.naNuvem || registro.ler(chave, marca)?.texto || !registro.daParaAbrir(chave, marca)) return;
      }
      const faz = async () => {
        const { paginas, quantas, capa } = await this.meios.ler(caminho, !registro.ler(chave, marca)?.capa, sinal);
        const texto = juntarPaginas(paginas);
        return {
          ficha: {
            paginas: quantas,
            texto: { bytes: texto.length },
            ...(capa && { capa: { largura: capa.largura, altura: capa.altura, cor: capa.cor, bytes: capa.imagem.size } }),
          },
          conteudos: { texto, ...(capa && { capa: capa.imagem }) },
        };
      };
      await registro.tentar(chave, marca, faz, (erro) => (sinal.aborted ? "depois" : oQueFazer(erro)));
    } catch {
      // Parado no meio, recomeça na volta. O que deu errado fica anotado, e espera a lista mudar.
      if (sinal.aborted) this.#pulados.delete(chave);
      else this.#pulados.add(chave);
    }
  }
}

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
