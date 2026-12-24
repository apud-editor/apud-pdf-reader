// AS PÁGINAS EM CIMA DA MESA, antes de se salvar qualquer coisa: a ordem, o giro, as escolhidas e o desfazer. Nada aqui
// mexe em arquivo.
import type { Montagem } from "../../ponte/montar.ts";
import { semFinal } from "../../ponte/salvar.ts";
import { criarLoja, type Loja } from "../../pecas/loja.ts";
import { fonteDe } from "../montagem.ts";

/** Um dos PDFs de onde vêm as páginas. O primeiro é o que a pessoa abriu. */
export interface Fonte {
  caminho: string;
  nome: string;
  senha?: string;
  total: number;
}

export interface Folha {
  id: string;
  fonte: Fonte;
  numero: number;
  /** Em graus, no sentido do relógio. Passa de 360: assim, girar é sempre para a frente. */
  giro: number;
}

type Escolhidas = ReadonlySet<string>;

export interface Estado {
  fontes: readonly Fonte[];
  folhas: readonly Folha[];
  escolhidas: Escolhidas;
  antes: readonly { folhas: readonly Folha[]; escolhidas: Escolhidas }[];
  /** Fazendo um PDF novo: nada muda até acabar. */
  salvando: boolean;
}

const DESFAZER_ATE = 200;
const NENHUMA: Escolhidas = new Set();

export class Mesa {
  readonly loja: Loja<Estado>;
  /** As folhas como estão no original ou na última cópia salva. */
  #salvas: readonly Folha[];
  #contador = 0;

  constructor(primeira: Fonte) {
    this.#salvas = this.#folhasDe(primeira);
    this.loja = criarLoja<Estado>({ fontes: [primeira], folhas: this.#salvas, escolhidas: NENHUMA, antes: [], salvando: false });
  }

  get estado() {
    return this.loja.ler();
  }
  mudou = () => this.estado.folhas !== this.#salvas;
  salvou(folhas: readonly Folha[]) {
    this.#salvas = folhas;
  }
  salvando(salvando: boolean) {
    this.loja.mudar((e) => ({ ...e, salvando }));
  }

  #folhasDe(fonte: Fonte): Folha[] {
    const vez = ++this.#contador;
    return Array.from({ length: fonte.total }, (_, i) => ({ id: `${vez}-${i + 1}`, fonte, numero: i + 1, giro: 0 }));
  }

  // ─── escolher ─────────────────────────────────────────────────────────────────────────────────────────────────────

  #escolher(escolhidas: Escolhidas) {
    this.loja.mudar((e) => ({ ...e, escolhidas }));
  }
  alternar(id: string) {
    const escolhidas = new Set(this.estado.escolhidas);
    if (!escolhidas.delete(id)) escolhidas.add(id);
    this.#escolher(escolhidas);
  }
  /** Todas de uma até a outra, somadas às que já estavam. */
  escolherAte(de: string, ate: string) {
    const { folhas, escolhidas } = this.estado;
    const [a, b] = [de, ate].map((id) => folhas.findIndex((f) => f.id === id)).sort((x, y) => x - y) as [number, number];
    if (a >= 0) this.#escolher(new Set([...escolhidas, ...folhas.slice(a, b + 1).map((f) => f.id)]));
  }
  escolherTodas() {
    this.#escolher(new Set(this.estado.folhas.map((f) => f.id)));
  }
  soltarTodas() {
    this.#escolher(NENHUMA);
  }

  // ─── mudar ────────────────────────────────────────────────────────────────────────────────────────────────────────

  #por(folhas: readonly Folha[], escolhidas: Escolhidas = this.estado.escolhidas, mais: Partial<Estado> = {}) {
    if (this.estado.salvando) return;
    this.loja.mudar((e) => ({ ...e, ...mais, folhas, escolhidas, antes: [...e.antes, { folhas: e.folhas, escolhidas: e.escolhidas }].slice(-DESFAZER_ATE) }));
  }

  girar(ids: Escolhidas = this.estado.escolhidas) {
    if (ids.size) this.#por(this.estado.folhas.map((f) => (ids.has(f.id) ? { ...f, giro: f.giro + 90 } : f)));
  }
  apagar(ids: Escolhidas = this.estado.escolhidas) {
    if (ids.size) this.#por(this.estado.folhas.filter((f) => !ids.has(f.id)), new Set([...this.estado.escolhidas].filter((id) => !ids.has(id))));
  }
  /** Leva as folhas, juntas e na ordem em que estão, para o lado de outra. */
  mover(ids: Escolhidas, alvo: string, lado: "antes" | "depois") {
    if (ids.has(alvo)) return;
    const { folhas } = this.estado;
    const ficam = folhas.filter((f) => !ids.has(f.id));
    const lugar = ficam.findIndex((f) => f.id === alvo) + (lado === "depois" ? 1 : 0);
    this.#porEm(ficam, lugar, folhas.filter((f) => ids.has(f.id)));
  }
  /** Pelo teclado: `passo` lugares para a frente ou para trás. */
  andar(ids: Escolhidas, passo: number) {
    const { folhas } = this.estado;
    const ficam = folhas.filter((f) => !ids.has(f.id));
    const vao = folhas.filter((f) => ids.has(f.id));
    if (!vao.length) return;
    // Quantas das que ficam estão antes da primeira que vai, ou da última.
    const pontas = folhas.indexOf(passo < 0 ? vao[0]! : vao.at(-1)!);
    const antes = folhas.slice(0, pontas).filter((f) => !ids.has(f.id)).length;
    this.#porEm(ficam, Math.max(0, Math.min(ficam.length, antes + passo)), vao);
  }
  #porEm(ficam: readonly Folha[], lugar: number, vao: readonly Folha[]) {
    const novas = [...ficam.slice(0, lugar), ...vao, ...ficam.slice(lugar)];
    if (novas.some((f, i) => f !== this.estado.folhas[i])) this.#por(novas);
  }
  /** Põe outro PDF no fim. Devolve a primeira página dele. O mesmo PDF pode entrar de novo. */
  juntar(fonte: Fonte): string {
    const novas = this.#folhasDe(fonte);
    this.#por([...this.estado.folhas, ...novas], undefined, { fontes: [...this.estado.fontes, fonte] });
    return novas[0]!.id;
  }
  desfazer() {
    const ultima = this.estado.antes.at(-1);
    if (ultima && !this.estado.salvando) this.loja.mudar((e) => ({ ...e, ...ultima, antes: e.antes.slice(0, -1) }));
  }
}

/**
 * O pedido do PDF novo. O que a pessoa abriu é o principal, e cada um dos outros vira um item no sumário. Quem não tem
 * nenhuma folha aqui fica de fora; se sobrou um só, o PDF novo é uma versão dele.
 */
export function montagemDe(todas: readonly Fonte[], folhas: readonly Folha[], anexos: boolean): Montagem {
  const usadas = new Set(folhas.map((f) => f.fonte));
  const fontes = todas.filter((f) => usadas.has(f));
  return {
    fontes: fontes.map((f) => fonteDe(f, { anexos, ...(fontes.length > 1 && f !== todas[0] && { titulo: semFinal(f.nome) }) })),
    paginas: folhas.map(({ fonte, numero, giro }) => ({ fonte: fontes.indexOf(fonte), numero, giro: (giro % 360) as 0 | 90 | 180 | 270 })),
  };
}
