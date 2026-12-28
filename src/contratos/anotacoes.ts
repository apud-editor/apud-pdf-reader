// O contrato das anotações: a tela (partes 3a a 3c), a oficina que as grava no PDF (parte 1c) e a exportação (3e)
// falam disto. O exemplo em testes/contratos/anotacoes.json é lido pelos testes do TypeScript e do Rust: se um lado
// mudar sem o outro, um dos dois falha.
import type { Campo } from "./formulario.ts";
import type { Giro, Quadro } from "./pdf.ts";

/** Na ordem em que aparecem nos menus. */
export const CORES = ["amarelo", "laranja", "rosa", "lilas", "azul", "verde"] as const;
export type Cor = (typeof CORES)[number];
/** Como se diz cada uma no meio de uma frase ("grifo amarelo"). */
export const NOME_DA_COR: Record<Cor, string> = { amarelo: "amarelo", laranja: "laranja", rosa: "rosa", lilas: "lilás", azul: "azul", verde: "verde" };

interface Comum {
  /** Não se repete no PDF. É o /NM da anotação no arquivo. */
  id: string;
  autor: string;
  /** Data e hora em ISO 8601. */
  criadaEm: string;
  mudadaEm: string;
  /** Feita em outro programa: aparece e se apaga, mas não vira outra coisa. */
  deFora: boolean;
}

/** Um trecho do texto. Sem cor, foi só comentado: a página fica limpa, com o pontinho. */
export interface Grifo extends Comum {
  tipo: "grifo";
  pagina: number;
  cor: Cor | null;
  /** Um por linha do trecho. */
  quadros: Quadro[];
  trecho: string;
  comentario: string;
}

export interface Sublinhado extends Comum {
  tipo: "sublinhado";
  pagina: number;
  quadros: Quadro[];
  trecho: string;
  comentario: string;
}

/** Um pedaço da página (figura, tabela, PDF escaneado). */
export interface Area extends Comum {
  tipo: "area";
  pagina: number;
  cor: Cor | null;
  quadro: Quadro;
  comentario: string;
}

/** O que a pessoa escreveu em cima da página. */
export interface TextoNaPagina extends Comum {
  tipo: "texto";
  pagina: number;
  quadro: Quadro;
  texto: string;
  /** O giro da página em que ele se lê em pé, quando não é o de hoje: a página foi girada depois de escrita. */
  giro?: Giro;
}

/** Uma anotação solta: de uma página ou, com `pagina` nula, do PDF todo. */
export interface Nota extends Comum {
  tipo: "nota";
  pagina: number | null;
  texto: string;
  /**
   * Numa resposta, o código da anotação que começou a conversa: é embaixo dela que a resposta aparece. A resposta a uma
   * resposta também diz a primeira. Quem lê a lista usa `conversasDe` (src/anotacoes/conversas.ts).
   */
  respondeA?: string;
}

export type Anotacao = Grifo | Sublinhado | Area | TextoNaPagina | Nota;

/**
 * "por-salvar": há mudanças, e o PDF só muda quando a pessoa mandar. Não é erro, nem está a caminho do arquivo. Só existe
 * para quem escolheu que o leitor pergunte ao fechar (`Escolhas.salvar`).
 */
export type EstadoDaGravacao = "gravado" | "gravando" | "por-salvar" | "nao-aceita" | "erro";

/** Quem guarda as anotações do PDF aberto. As telas ouvem e pedem; nunca gravam. */
export interface LojaDeAnotacoes {
  lista(): readonly Anotacao[];
  estado(): EstadoDaGravacao;
  /** Avisa a cada mudança da lista ou do estado. Devolve como parar de ouvir. */
  ouvir(aviso: () => void): () => void;
  criar(anotacao: Anotacao): void;
  /** Troca a anotação de mesmo id. */
  mudar(anotacao: Anotacao): void;
  apagar(id: string): void;
  podeDesfazer(): boolean;
  desfazer(): void;
  refazer(): void;
  /**
   * Tudo o que `faz` mudar vira um passo só do desfazer. Chamadas seguidas com a mesma `chave` continuam o mesmo passo: é
   * assim que escrever um comentário não vira um passo por letra. Pode faltar: `loja.juntar ? loja.juntar(faz) : faz()`.
   */
  juntar?(faz: () => void, chave?: string): void;
  /**
   * Os campos do formulário, com o valor de agora (parte 2e). A mesma lista enquanto nada muda neles. Estão aqui, e não
   * numa loja só deles, porque o desfazer é um só e porque duas filas gravando no mesmo arquivo se atropelariam.
   */
  campos?(): readonly Campo[];
  /** Troca o valor de um campo. Seguidas, com a mesma `chave`, são um passo só do desfazer. */
  preencher?(id: string, valor: readonly string[], chave?: string): void;
}

/**
 * O trecho que passa de uma página para outra é uma anotação em cada página, com os códigos "abc~1", "abc~2". Elas têm a
 * mesma cor e o mesmo comentário, e mudam e se apagam juntas.
 */
export const codigoDaParte = (codigo: string, parte: number) => `${codigo}~${parte}`;

/** As partes do trecho de que `a` faz parte, na ordem das páginas; só ela, quando ele não atravessa páginas. */
export function irmas(lista: readonly Anotacao[], a: Anotacao): Anotacao[] {
  const trecho = (x: Anotacao) => (x.deFora ? null : (/^(.+)~\d+$/.exec(x.id)?.[1] ?? null));
  const deste = trecho(a);
  if (deste === null) return [a];
  return lista.filter((x) => trecho(x) === deste).sort((x, y) => (x.pagina ?? 0) - (y.pagina ?? 0));
}

/** O comentário vazio de um trecho sem cor não deixa nada para trás. */
export function ficouVazia(a: Anotacao): boolean {
  if (a.tipo === "grifo" || a.tipo === "area") return a.cor === null && a.comentario.trim() === "";
  if (a.tipo === "texto" || a.tipo === "nota") return a.texto.trim() === "";
  return false;
}
