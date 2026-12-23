// Uma loja completa que não grava nada. Serve para fazer e testar as telas sem o programa (no Chrome) e é a base
// da loja de verdade, que acrescenta a gravação pela oficina.
import { ficouVazia, type Anotacao, type EstadoDaGravacao, type LojaDeAnotacoes } from "../contratos/anotacoes.ts";

export class LojaNaMemoria implements LojaDeAnotacoes {
  #agora: readonly Anotacao[];
  #antes: (readonly Anotacao[])[] = [];
  #depois: (readonly Anotacao[])[] = [];
  #ouvintes = new Set<() => void>();
  #estado: EstadoDaGravacao = "gravado";

  constructor(inicio: readonly Anotacao[] = []) {
    this.#agora = inicio;
  }

  lista = () => this.#agora;
  estado = () => this.#estado;
  podeDesfazer = () => this.#antes.length > 0;

  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };

  criar(a: Anotacao) {
    if (this.#agora.some((x) => x.id === a.id)) throw new Error(`Já há uma anotação com o código ${a.id}`);
    this.#troca([...this.#agora, a]);
  }

  mudar(a: Anotacao) {
    if (!this.#agora.some((x) => x.id === a.id)) return;
    this.#troca(ficouVazia(a) ? this.#agora.filter((x) => x.id !== a.id) : this.#agora.map((x) => (x.id === a.id ? a : x)));
  }

  apagar(id: string) {
    if (this.#agora.some((x) => x.id === id)) this.#troca(this.#agora.filter((x) => x.id !== id));
  }

  desfazer() {
    const antes = this.#antes.pop();
    if (!antes) return;
    this.#depois.push(this.#agora);
    this.#poe(antes);
  }

  refazer() {
    const depois = this.#depois.pop();
    if (!depois) return;
    this.#antes.push(this.#agora);
    this.#poe(depois);
  }

  protected mudaEstado(estado: EstadoDaGravacao) {
    this.#estado = estado;
    this.#avisa();
  }

  #troca(nova: readonly Anotacao[]) {
    this.#antes.push(this.#agora);
    this.#depois = [];
    this.#poe(nova);
  }

  #poe(nova: readonly Anotacao[]) {
    this.#agora = nova;
    this.#avisa();
  }

  #avisa() {
    for (const f of [...this.#ouvintes]) f();
  }
}
