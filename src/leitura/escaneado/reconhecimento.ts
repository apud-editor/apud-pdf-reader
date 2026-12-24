// RECONHECER O TEXTO DENTRO DA LEITURA. As páginas perto da pessoa vêm primeiro, e cada uma vale assim que fica pronta. O
// PDF dela não muda. Trocar de aba não para o trabalho; fechar a aba, sim.
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { LeitorDePaginas } from "../../contratos/reconhecer.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { criarLoja } from "../../pecas/loja.ts";
import { idiomaDo } from "../../reconhecer/idiomas.ts";
import { daParaLer, eImagem } from "../../reconhecer/imagens.ts";
import { lerImagens, linhasDaPagina } from "../../reconhecer/ler-imagens.ts";
import { comandosDe } from "../comandos.ts";
import { motorDeTela } from "../motor/index.ts";
import { senhaDe } from "../senhas.ts";
import { caixaDoComputador } from "./banco.ts";
import { TextosGuardados, type UmPdf } from "./guardado.ts";
import { textoLidoDe, type TextoLido } from "./texto-lido.ts";

export type Fase =
  /** Não há o que oferecer, ou ainda não se sabe. */
  | "nada"
  | "oferece"
  | "lendo"
  /** Acabou agora. Depois de um tempo, volta a "nada". */
  | "pronto"
  /** Acabou agora, e não havia uma palavra. */
  | "vazio"
  | "erro";

/** O que usa do programa. Os testes dão as versões de mentira. */
export interface Meios {
  motor: MotorDeTela;
  criarLeitor(): Promise<LeitorDePaginas>;
  guardados: TextosGuardados;
  /** Quanto o fim do trabalho fica dito, em milésimos. */
  dito: number;
}

/** A leitura tem de continuar lisa: metade dos núcleos, e nunca mais que três páginas de cada vez. */
const quantosNaLeitura = (nucleos: number) => Math.max(1, Math.min(3, nucleos >> 1));

const doPrograma: Meios = {
  motor: motorDeTela,
  criarLeitor: async () => (await import("../../reconhecer/index.ts")).criarLeitor({ maximo: quantosNaLeitura(navigator.hardwareConcurrency || 2) }),
  guardados: new TextosGuardados(caixaDoComputador()),
  dito: 8000,
};

const AMOSTRA = 8;
/** Daqui para cima é um documento escaneado com uma capa feita no computador, e não um livro com fotos: a leitura oferece. */
const METADE = 0.5;
/** Num PDF comum, olhar as páginas espera a primeira aparecer. */
const SOSSEGO = 1500;

export class Reconhecimento {
  readonly fase = criarLoja<Fase>("nada");
  /** Já se sabe que nem todas são imagens. */
  misturado = false;
  #guardado: Promise<UmPdf | null> | null = null;
  #relogio: ReturnType<typeof setTimeout> | undefined;
  readonly conhecido: Promise<void>;

  constructor(
    private readonly leitura: Leitura,
    private readonly lido: TextoLido,
    private readonly meios: Meios,
  ) {
    this.conhecido = this.#conhecer().catch((erro: unknown) => {
      if (!lido.fechou.aborted) console.error("conhecer as páginas:", erro);
    });
  }

  async #conhecer() {
    const { leitura, lido, meios } = this;
    if (!leitura.escaneado) {
      await new Promise((r) => setTimeout(r, SOSSEGO));
      if (lido.fechou.aborted) return;
      const parte = await this.#quantasSaoImagens();
      if (parte > 0) lido.acheiImagens();
      if (parte < METADE) return;
      this.misturado = true;
    }
    if (await meios.guardados.temAlgum().catch(() => false)) {
      const g = await this.#guarda();
      for (const [numero, linhas] of g?.lidas ?? []) lido.por(numero, linhas);
      if (g?.completo) return;
    }
    if (!lido.fechou.aborted && this.fase.ler() === "nada") this.#passa("oferece");
  }

  /** De 0 a 1, numa amostra das páginas. */
  async #quantasSaoImagens(): Promise<number> {
    const { pdf } = this.leitura;
    const quantas = Math.min(AMOSTRA, pdf.paginas);
    let sao = 0;
    for (let i = 0; i < quantas; i++) {
      if (await eImagem(pdf, 1 + Math.floor((i * pdf.paginas) / quantas), this.lido.fechou).catch(() => false)) sao++;
      this.lido.fechou.throwIfAborted();
    }
    return sao / quantas;
  }

  /** O que há guardado deste PDF. Sem poder guardar, o texto só dura até fechar a aba. */
  #guarda(): Promise<UmPdf | null> {
    return (this.#guardado ??= (async () => {
      try {
        const bytes = await this.leitura.pdf.bytes?.();
        return bytes ? await this.meios.guardados.de(bytes, this.leitura.pdf.paginas) : null;
      } catch (erro) {
        if (!this.lido.fechou.aborted) console.warn("sem guardar o texto lido:", erro);
        return null;
      }
    })());
  }

  #passa(fase: Fase) {
    clearTimeout(this.#relogio);
    this.fase.mudar(() => fase);
    if (fase === "pronto" || fase === "vazio") this.#relogio = setTimeout(() => this.fase.mudar(() => "nada"), this.meios.dito);
  }

  /** Lê o que falta. Não rejeita. */
  async comecar(): Promise<void> {
    if (this.fase.ler() === "lendo") return;
    this.#passa("lendo");
    const { fechou } = this.lido;
    try {
      const fim = await this.#ler();
      if (!fechou.aborted) this.#passa(fim);
    } catch (erro) {
      if (fechou.aborted) return;
      console.error("reconhecer o texto:", erro);
      this.#passa("erro");
    }
  }

  async #ler(): Promise<Fase> {
    const { leitura, lido, meios } = this;
    const { pdf } = leitura;
    const parar = lido.fechou;
    const guardado = await this.#guarda();
    for (const [numero, linhas] of guardado?.lidas ?? []) if (!lido.linhas(numero)) lido.por(numero, linhas);
    const idioma = idiomaDo((await pdf.informacoes().catch(() => null))?.idioma);
    const bytes = await pdf.bytes!();
    parar.throwIfAborted();
    // Outra cópia aberta: desenhar para ler não entra na fila das páginas que a pessoa está vendo.
    const copia = await meios.motor.abrir(bytes.buffer as ArrayBuffer, senhaDe(leitura.caminho), parar);
    let leitor: LeitorDePaginas | null = null;
    try {
      leitor = await meios.criarLeitor();
      const imagens = lerImagens({ abrir: async () => copia, leitor: async () => leitor!, idioma, imagens: () => [], parar });
      const faltam = new Set(Array.from({ length: pdf.paginas }, (_, i) => i + 1).filter((n) => !lido.linhas(n)));
      let [leu, falhou] = [0, 0];
      const uma = async () => {
        while (faltam.size) {
          parar.throwIfAborted();
          const numero = maisPerto(faltam, comandosDe(leitura).vista().pagina);
          faltam.delete(numero);
          if (!(await daParaLer(copia, numero, parar))) continue;
          const lida = await imagens.ler(numero);
          if (!lida) {
            falhou++;
            continue;
          }
          const linhas = linhasDaPagina(lida, (await lido.doPdf(numero)).map((t) => t.quadro));
          leu++;
          lido.por(numero, linhas);
          void guardado?.por(numero, linhas).catch((erro: unknown) => console.warn("guardar o texto lido:", erro));
        }
      };
      await Promise.all(Array.from({ length: leitor.trabalhadores }, uma));
      if (!leu && falhou) return "erro";
      void guardado?.acabou().catch(() => {});
      return lido.temTexto ? "pronto" : "vazio";
    } finally {
      await copia.fechar();
      await leitor?.fechar();
    }
  }

  /** O texto que a pessoa precisa ver no canto ou na busca. */
  ouvir = (aviso: () => void) => this.fase.ouvir(aviso);
}

/** Quem lê vai para a frente: a página seguinte vem antes da anterior. */
export function maisPerto(faltam: ReadonlySet<number>, aqui: number): number {
  let [melhor, menor] = [0, Infinity];
  for (const n of faltam) {
    const longe = n >= aqui ? n - aqui : (aqui - n) * 2;
    if (longe < menor) [melhor, menor] = [n, longe];
  }
  return melhor;
}

const todos = new WeakMap<Leitura["pdf"], Reconhecimento>();

/** O de cada PDF aberto. Nulo no que não passou por `abrirLeitura`. */
export function reconhecimentoDe(leitura: Leitura, meios = doPrograma): Reconhecimento | null {
  const feito = todos.get(leitura.pdf);
  if (feito) return feito;
  const lido = textoLidoDe(leitura.pdf);
  if (!lido) return null;
  const novo = new Reconhecimento(leitura, lido, meios);
  todos.set(leitura.pdf, novo);
  return novo;
}
