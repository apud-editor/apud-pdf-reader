// AS IMAGENS DAS PÁGINAS QUE ESTÃO NA MESA.
import { createContext, useContext, useEffect, useState, type RefObject } from "react";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import { abrirCom, Prateleira } from "../molde/prateleira.ts";
import { desenharPagina } from "../molde/sessao.ts";
import type { Fonte } from "./mesa.ts";

/** A caixa em que a página cabe. Um pouco mais larga para a que se girou de lado. */
const LARGURA = 144;
const ALTURA = 204;
const DE_LADO = 160;

export interface Imagem {
  tela: HTMLCanvasElement;
  largura: number;
  altura: number;
}

/** As que saíram da vista há pouco: ao voltar, a página já está lá. */
const GUARDADAS = 150;

export class Desenhos {
  #prateleira: Prateleira;
  #prontas = new Map<string, Imagem>();

  constructor(motor: MotorDeTela, ler: (caminho: string) => Promise<ArrayBuffer>) {
    this.#prateleira = new Prateleira(abrirCom("pdf", motor, ler));
  }

  /** Abre o PDF para saber quantas páginas ele tem. Rejeita com ErroAoAbrir. */
  contar = (caminho: string, senha?: string) => this.#prateleira.com(caminho, senha, async (pdf) => pdf.paginas);

  pronta = (fonte: Fonte, numero: number) => this.#prontas.get(chaveDe(fonte, numero)) ?? null;

  desenhar({ caminho, senha }: Fonte, numero: number, parar: AbortSignal): Promise<Imagem | null> {
    return this.#prateleira.com(caminho, senha, async (pdf) => {
      if (parar.aborted) return null;
      const { largura, altura } = tamanhoNaTela(await pdf.pagina(numero), 1);
      const cabe = Math.min(LARGURA / largura, ALTURA / altura);
      const medidas = { largura: largura * cabe, altura: altura * cabe };
      // Se girada ela cresce, a imagem já sai do tamanho maior: girar não pode embaçar.
      const tela = await desenharPagina(pdf, numero, medidas.largura * Math.max(1, escalaDe(medidas, 90)), parar);
      if (parar.aborted) return null;
      const imagem = { tela, ...medidas };
      this.#prontas.set(chaveDe({ caminho }, numero), imagem);
      if (this.#prontas.size > GUARDADAS) this.#prontas.delete(this.#prontas.keys().next().value!);
      return imagem;
    });
  }

  fechar() {
    this.#prontas.clear();
    this.#prateleira.fechar();
  }
}

const chaveDe = ({ caminho }: Pick<Fonte, "caminho">, numero: number) => `${numero} ${caminho}`;

export const DosDesenhos = createContext<Desenhos | null>(null);

/** A imagem de uma página enquanto ela está perto da vista. */
export function usarImagem(lugar: RefObject<HTMLElement | null>, fonte: Fonte, numero: number): Imagem | null {
  const desenhos = useContext(DosDesenhos)!;
  const [perto, setPerto] = useState(false);
  const [imagem, setImagem] = useState<Imagem | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return setPerto(true);
    const olho = new IntersectionObserver(([e]) => setPerto(e!.isIntersecting), { root: lugar.current!.closest("[data-rola]"), rootMargin: "700px" });
    olho.observe(lugar.current!);
    return () => olho.disconnect();
  }, [lugar]);

  useEffect(() => {
    if (!perto) return;
    const pronta = desenhos.pronta(fonte, numero);
    if (pronta) return setImagem(pronta);
    const parar = new AbortController();
    // Uma página estragada fica em branco: as outras não têm culpa.
    desenhos.desenhar(fonte, numero, parar.signal).then((feita) => feita && !parar.signal.aborted && setImagem(feita), () => {});
    return () => parar.abort();
  }, [desenhos, fonte, numero, perto]);

  return perto ? imagem : null;
}

/** Quanto a página encolhe, ou cresce, para continuar cabendo depois de girada. */
export const escalaDe = ({ largura, altura }: { largura: number; altura: number }, giro: number) =>
  giro % 180 ? Math.min(DE_LADO / altura, ALTURA / largura) : 1;

export const TAMANHO_DE_COMECO = { largura: LARGURA, altura: ALTURA };
