// Uma loja completa que não grava nada. Serve para fazer e testar as telas sem o programa (no Chrome) e é a base
// da loja de verdade, que acrescenta a gravação pela oficina.
import { ficouVazia, type Anotacao, type EstadoDaGravacao, type LojaDeAnotacoes } from "../contratos/anotacoes.ts";

const iguais = (a: readonly Anotacao[], b: readonly Anotacao[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export class LojaNaMemoria implements LojaDeAnotacoes {
  #agora: readonly Anotacao[];
  #antes: (readonly Anotacao[])[] = [];
  #depois: (readonly Anotacao[])[] = [];
  #ouvintes = new Set<() => void>();
  #estado: EstadoDaGravacao = "gravado";
  #juntando = false;
  /** A chave do último passo, enquanto ele ainda pode continuar. */
  #chave: string | undefined;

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

  juntar(faz: () => void, chave?: string) {
    // Um dentro do outro: já é um passo só.
    if (this.#juntando) return faz();
    const antes = this.#agora;
    const continua = chave !== undefined && chave === this.#chave;
    this.#juntando = true;
    try {
      faz();
    } finally {
      this.#juntando = false;
      if (this.#agora !== antes) {
        if (!continua) this.#antes.push(antes);
        // Escreveu e apagou: voltou ao que era, e não há o que desfazer.
        const nada = iguais(this.#agora, this.#antes.at(-1)!);
        if (nada) this.#antes.pop();
        this.#chave = nada ? undefined : chave;
        this.#depois = [];
        this.#avisa();
      }
    }
  }

  desfazer() {
    this.#chave = undefined;
    const antes = this.#antes.pop();
    if (!antes) return;
    this.#depois.push(this.#agora);
    this.#poe(antes);
  }

  refazer() {
    this.#chave = undefined;
    const depois = this.#depois.pop();
    if (!depois) return;
    this.#antes.push(this.#agora);
    this.#poe(depois);
  }

  /** Outra lista no lugar desta, sem volta: o que havia para desfazer era da antiga. */
  protected recomecar(lista: readonly Anotacao[]) {
    this.#antes = [];
    this.#depois = [];
    this.#chave = undefined;
    this.#poe(lista);
  }

  protected mudaEstado(estado: EstadoDaGravacao) {
    this.#estado = estado;
    this.#avisa();
  }

  #troca(nova: readonly Anotacao[]) {
    if (this.#juntando) return void (this.#agora = nova);
    this.#chave = undefined;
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
