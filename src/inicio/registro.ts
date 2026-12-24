// O REGISTRO: as fichas de todos os PDFs, na memória, e quem cuida do tamanho do armário.
import { criarLoja } from "../pecas/loja.ts";
import type { Armario, Conteudos, Ficha } from "./armario.ts";

export interface Limites {
  /** Bytes das capas guardadas. */
  imagens: number;
  /** Bytes do texto guardado para a busca. */
  textos: number;
}
export const LIMITES: Limites = { imagens: 60 * 2 ** 20, textos: 100 * 2 ** 20 };

/** Quantas vezes se tenta abrir um PDF que nunca chega ao fim. */
export const TENTATIVAS = 2;
const UM_DIA = 24 * 60 * 60 * 1000;

const boa = (f: Partial<Ficha> | null): f is Ficha => typeof f?.chave === "string" && typeof f.marca === "string" && typeof f.usada === "number";

export class Registro {
  /** Resolve quando as fichas guardadas chegaram. */
  readonly pronto: Promise<void>;
  /** Muda a cada texto novo: quem procura sabe que vale procurar de novo. */
  readonly textos = criarLoja(0);
  #fichas = new Map<string, Ficha>();
  #visitas = new Map<string, { quantas: number; antes: number }>();
  #imagens = 0;
  #textos = 0;

  constructor(
    readonly armario: Armario,
    private readonly limites = LIMITES,
  ) {
    this.pronto = armario
      .fichas()
      .then((fichas) => {
        for (const f of fichas) if (boa(f) && !this.#fichas.has(f.chave)) this.#por(f);
        this.textos.mudar((n) => n + 1);
      })
      .catch((erro) => console.warn("as fichas do Início:", erro));
  }

  /** Com a marca, só a ficha que ainda vale. Sem ela, a que houver: uma capa de ontem é melhor que nenhuma. */
  ler(chave: string, marca?: string): Ficha | undefined {
    const f = this.#fichas.get(chave);
    return marca === undefined || f?.marca === marca ? f : undefined;
  }

  get cheioDeTexto() {
    return this.#textos >= this.limites.textos;
  }

  /** Acrescenta ao que se sabe do PDF. Se o arquivo mudou, o que se sabia do antigo sai junto. */
  async anotar(chave: string, marca: string, novo: Partial<Omit<Ficha, "chave" | "marca">>, conteudos?: Partial<Conteudos>) {
    const antes = this.ler(chave, marca);
    const velha = this.#fichas.get(chave);
    const ficha: Ficha = { usada: Date.now(), ...antes, ...novo, chave, marca };
    this.#por(ficha);
    try {
      if (velha && !antes) await this.armario.apagar([chave], ["capa", "parou", "texto"]);
      await this.armario.guardar(ficha, conteudos);
      if (conteudos?.texto) this.textos.mudar((n) => n + 1);
      if (conteudos?.capa || conteudos?.parou) await this.#caber();
    } catch (erro) {
      // Sem espaço no disco, por exemplo. O que está na memória serve até fechar.
      console.warn("guardar do Início:", erro);
    }
  }

  /** Vale abrir este PDF para a capa ou para a busca? Não, se tem senha, está estragado ou já deu errado demais. */
  daParaAbrir(chave: string, marca: string): boolean {
    const f = this.ler(chave, marca);
    return !f?.semCapa && (this.#visitas.get(chave)?.antes ?? f?.tentativas ?? 0) < TENTATIVAS;
  }

  /**
   * Abre um PDF sem a pessoa pedir. A tentativa fica anotada antes de começar: se o PDF derrubar o programa, na volta ele
   * sabe. Duas visitas ao mesmo tempo (a capa e a busca) contam como uma.
   */
  async tentar(
    chave: string,
    marca: string,
    faz: () => Promise<{ ficha: Partial<Omit<Ficha, "chave" | "marca">>; conteudos?: Partial<Conteudos> }>,
    oQueFazer: (erro: unknown) => "neutra" | "depois" | "contar",
  ): Promise<void> {
    const visita = this.#visitas.get(chave) ?? { quantas: 0, antes: this.ler(chave, marca)?.tentativas ?? 0 };
    this.#visitas.set(chave, visita);
    visita.quantas++;
    await this.anotar(chave, marca, { tentativas: visita.antes + 1 });
    let ficha: Partial<Ficha> = {};
    let conteudos: Partial<Conteudos> | undefined;
    try {
      ({ ficha, conteudos } = await faz());
      visita.antes = 0;
    } catch (erro) {
      const fazer = oQueFazer(erro);
      if (fazer === "contar") visita.antes++;
      if (fazer === "neutra") ficha = { semCapa: true };
      throw erro;
    } finally {
      if (!--visita.quantas) this.#visitas.delete(chave);
      await this.anotar(chave, marca, { ...ficha, tentativas: visita.antes }, conteudos);
    }
  }

  /** A capa apareceu. Só grava uma vez por dia: a data serve para saber quais saem primeiro, e não precisa ser exata. */
  usou(chave: string) {
    const f = this.#fichas.get(chave);
    if (!f || Date.now() - f.usada < UM_DIA) return;
    void this.anotar(chave, f.marca, { usada: Date.now() });
  }

  /** Tira o que é de PDFs que não estão mais no Início: o texto de um arquivo apagado não fica guardado. */
  async podar(fica: (chave: string) => boolean) {
    await this.pronto;
    const saem = [...this.#fichas.keys()].filter((c) => !fica(c));
    if (!saem.length) return;
    for (const c of saem) this.#tirar(c);
    await this.armario.apagar(saem, ["ficha", "capa", "parou", "texto"]).catch((erro) => console.warn("limpar o Início:", erro));
  }

  /** Passou do limite: saem as capas que há mais tempo não aparecem, um pouco além do que falta. */
  async #caber() {
    if (this.#imagens <= this.limites.imagens) return;
    const saem: string[] = [];
    for (const f of [...this.#fichas.values()].filter((x) => x.capa || x.parou).sort((a, b) => a.usada - b.usada)) {
      if (this.#imagens <= this.limites.imagens * 0.9) break;
      saem.push(f.chave);
      const { capa: _capa, parou: _parou, ...resto } = f;
      this.#por(resto);
    }
    await this.armario.apagar(saem, ["capa", "parou"]);
    for (const c of saem) await this.armario.guardar(this.#fichas.get(c)!);
  }

  #conta(f: Ficha | undefined, vezes: 1 | -1) {
    this.#imagens += vezes * ((f?.capa?.bytes ?? 0) + (f?.parou?.bytes ?? 0));
    this.#textos += vezes * (f?.texto?.bytes ?? 0);
  }
  #por(f: Ficha) {
    this.#conta(this.#fichas.get(f.chave), -1);
    this.#fichas.set(f.chave, f);
    this.#conta(f, 1);
  }
  #tirar(chave: string) {
    this.#conta(this.#fichas.get(chave), -1);
    this.#fichas.delete(chave);
  }
}
