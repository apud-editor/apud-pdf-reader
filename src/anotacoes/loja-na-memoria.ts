// Uma loja completa que não grava nada. Serve para fazer e testar as telas sem o programa (no Chrome) e é a base
// da loja de verdade, que acrescenta a gravação pela oficina.
import { ficouVazia, irmas, type Anotacao, type EstadoDaGravacao, type LojaDeAnotacoes } from "../contratos/anotacoes.ts";
import { mesmoValor, type Campo } from "../contratos/formulario.ts";
import { conversasDe } from "./conversas.ts";

/** O que o desfazer guarda de cada passo: as anotações e os campos juntos, para voltarem na ordem em que foram feitos. */
interface Tudo {
  lista: readonly Anotacao[];
  campos: readonly Campo[];
}

const iguais = (a: Tudo, b: Tudo) =>
  a.lista.length === b.lista.length && a.lista.every((x, i) => x === b.lista[i]) && a.campos.every((c, i) => c === b.campos[i] || mesmoValor(c.valor, b.campos[i]!.valor));

export class LojaNaMemoria implements LojaDeAnotacoes {
  #agora: Tudo;
  #antes: Tudo[] = [];
  #depois: Tudo[] = [];
  #ouvintes = new Set<() => void>();
  #estado: EstadoDaGravacao = "gravado";
  #juntando = false;
  /** A chave do último passo, enquanto ele ainda pode continuar. */
  #chave: string | undefined;

  constructor(lista: readonly Anotacao[] = [], campos: readonly Campo[] = []) {
    this.#agora = { lista, campos };
  }

  lista = () => this.#agora.lista;
  campos = () => this.#agora.campos;
  estado = () => this.#estado;
  podeDesfazer = () => this.#antes.length > 0;

  ouvir = (aviso: () => void) => {
    this.#ouvintes.add(aviso);
    return () => void this.#ouvintes.delete(aviso);
  };

  criar(a: Anotacao) {
    if (this.lista().some((x) => x.id === a.id)) throw new Error(`Já há uma anotação com o código ${a.id}`);
    this.#trocaALista([...this.lista(), a]);
  }

  mudar(a: Anotacao) {
    const lista = this.lista();
    if (!lista.some((x) => x.id === a.id)) return;
    // A que tem resposta fica, mesmo sem cor e sem comentário: sem ela, a resposta não seria a nada.
    this.#trocaALista(ficouVazia(a) && !a.deFora && !conversasDe(lista).doTrecho(a).length ? lista.filter((x) => x.id !== a.id) : lista.map((x) => (x.id === a.id ? a : x)));
  }

  /** As respostas vão junto. */
  apagar(id: string) {
    const lista = this.lista();
    const a = lista.find((x) => x.id === id);
    if (!a) return;
    const conversas = conversasDe(lista);
    const saem = new Set([a, ...conversas.respostas(id)]);
    const resta = lista.filter((x) => !saem.has(x));
    // O trecho sem cor e sem comentário só estava lá pela resposta.
    const comeco = conversas.comeco(id);
    const vazio = comeco && !comeco.deFora && ficouVazia(comeco) && !conversasDe(resta).doTrecho(comeco).length;
    const partes = new Set(vazio ? irmas(resta, comeco) : []);
    this.#trocaALista(vazio ? resta.filter((x) => !partes.has(x)) : resta);
  }

  preencher(id: string, valor: readonly string[], chave?: string) {
    const campo = this.campos().find((c) => c.id === id);
    if (!campo || mesmoValor(campo.valor, valor)) return;
    this.juntar(() => this.#troca({ ...this.#agora, campos: this.campos().map((c) => (c === campo ? { ...c, valor } : c)) }), chave);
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

  /** Outras anotações e outros campos no lugar destes, sem volta: o que havia para desfazer era dos antigos. */
  protected recomecar(lista: readonly Anotacao[], campos: readonly Campo[]) {
    this.#antes = [];
    this.#depois = [];
    this.#chave = undefined;
    this.#poe({ lista, campos });
  }

  /** Outras anotações e outros campos no lugar destes, num passo só do desfazer. */
  protected trocar(lista: readonly Anotacao[], campos: readonly Campo[]) {
    this.#troca({ lista, campos });
  }

  protected mudaEstado(estado: EstadoDaGravacao) {
    this.#estado = estado;
    this.#avisa();
  }

  #trocaALista = (lista: readonly Anotacao[]) => this.#troca({ ...this.#agora, lista });

  #troca(nova: Tudo) {
    if (this.#juntando) return void (this.#agora = nova);
    this.#chave = undefined;
    this.#antes.push(this.#agora);
    this.#depois = [];
    this.#poe(nova);
  }

  #poe(nova: Tudo) {
    this.#agora = nova;
    this.#avisa();
  }

  #avisa() {
    for (const f of [...this.#ouvintes]) f();
  }
}
