// O QUE UMA FERRAMENTA PREENCHE. O resto (escolher, esperar, salvar, abrir, o que não deu certo) é do molde.
// O passo a passo, com um exemplo, está em documentos/estado/4a.md.
import type { ComponentType } from "react";
import type { Pagina } from "../../contratos/pdf.ts";
import type { TipoDeArquivo } from "../../ponte/escolher.ts";
import type { ArquivoEscolhido } from "../../ponte/index.ts";
import type { NomeDoSelo } from "../desenhos.tsx";
import type { Foto } from "./foto.ts";

/** Por que um arquivo da lista não pode ser usado. Os outros seguem sem ele. */
export type Problema = "pede-senha" | "senha-errada" | "estragado" | "sumiu" | "nao-serve" | "heic" | "sem-word" | "outro";

/** O primeiro lugar ou o segundo. */
export type Qual = 0 | 1;

export interface ArquivoDaLista {
  id: string;
  caminho: string;
  nome: string;
  estado: "lendo" | "pronto" | Problema;
  /** Só com `aceita.lugares`: em qual deles está. */
  lugar?: Qual;
  /** Zero enquanto está lendo e, com `aceita.estragado`, no que não abre. Uma imagem tem uma, e um Word conta como uma. */
  paginas: number;
  escaneado: boolean;
  /** As que são imagem, sem texto que se leia. Só com `acharImagens`, e só depois de procurar em todas. */
  imagens?: readonly number[];
  /** O que o PDF diz ter ("pt-BR") e, um instante depois, o do texto dele. Só com `acharImagens`, para saber em que idioma ler. */
  idioma?: string | null;
  /** Pediu senha para abrir. Continua assim depois que a pessoa a deu. */
  temSenha?: boolean;
  /** A que a pessoa escreveu, depois de conferida (`darSenha`). */
  senha?: string;
  /** Só numa imagem que abriu. */
  foto?: Foto;
  /** Só num Word que abriu: o tamanho em bytes, e se há mais que a primeira página. Quantas são, só depois de converter. */
  word?: { tamanho: number; temMais: boolean };
}

/** O que a pessoa escolheu até aqui. */
export interface Preparo<O> {
  /** Só os que abriram, na ordem da tela. */
  arquivos: readonly ArquivoDaLista[];
  /** As de "Só algumas". `null` quando são todas. */
  paginas: readonly number[] | null;
  opcoes: O;
}

export interface ArquivoDoTrabalho {
  nome: string;
  caminho: string;
  /** As que a pessoa quer, em ordem. Sem "Só algumas", todas. */
  paginas: readonly number[];
  /** Quantas o arquivo tem. */
  total: number;
  senha?: string;
  /** Só numa imagem. */
  foto?: Foto;
  /** As que são imagem (`acharImagens`). Pode chegar no meio do trabalho. */
  imagens?: readonly number[];
  /** O do texto dele (`acharImagens`). */
  idioma?: string | null;
  /** As que se perderam num PDF estragado (`inteiro`). Estão em branco no que `ler` traz. */
  perdidas: readonly number[];
  /** Lê do disco na hora. Peça um arquivo de cada vez, para não ter todos na memória. */
  ler(): Promise<ArrayBuffer>;
  /** O tamanho e o giro de uma página, como o PDF os guarda. Rejeita com ErroDaPagina se ela está estragada. */
  medidas(numero: number): Promise<Pagina>;
}

export interface Trabalho<O> {
  arquivos: readonly ArquivoDoTrabalho[];
  opcoes: O;
  /** Quantas páginas já ficaram prontas, somando as de todos os arquivos. É o que move a tela da espera. */
  andar(prontas: number): void;
  /** A pessoa cancelou. Pare o quanto antes: passe adiante ou chame `parar.throwIfAborted()` a cada página. */
  parar: AbortSignal;
  /**
   * Só com `aosPoucos`: o próximo arquivo novo, na ordem dos nomes de `saida`. Espere-o antes de fazer o seguinte. Quem
   * grava é o molde, e se algo der errado os que já entraram saem.
   */
  entregar(arquivo: Uint8Array | Blob): Promise<void>;
}

export interface Conferir {
  texto: string;
  pagina?: number;
  /** Quando o mesmo vale para várias: "p. 1 e 2". No lugar de `pagina`. */
  paginas?: readonly number[];
  /** De qual arquivo é, quando são vários. Os do mesmo ficam juntos, com o nome dele em cima. */
  arquivo?: string;
  /** Um botão embaixo da frase: a mesma ferramenta outra vez, com o arquivo que acabou de sair e estas opções. */
  seguir?: { nome: string; opcoes: object };
}

export interface Feito {
  /** Um para cada nome de `saida`, na mesma ordem. Vazia com `aosPoucos`: já foram entregues. */
  arquivos: readonly (Uint8Array | Blob)[];
  /** O que saiu diferente do original: vira o "Vale conferir". */
  conferir?: readonly Conferir[];
  /** No alto, no lugar do nome do arquivo, que desce para a linha de baixo. Uma frase inteira, com o ponto. */
  titulo?: string;
  /** No lugar do `selo` do molde, quando o que saiu não é o que se esperava. */
  selo?: NomeDoSelo;
  /** O arquivo novo tem mais de uma página, e isso não se vê no original. */
  varias?: boolean;
  /** Não foi preciso fazer arquivo nenhum: esta frase diz por quê, e o original continua à mão. `arquivos` vem vazia. */
  semArquivo?: string;
  /** A linha embaixo do nome, no lugar de "Salvo em Documentos › Casa". Recebe a pasta já escrita. */
  legenda?: (pasta: string) => string;
  /** A página do arquivo novo que a tela do pronto mostra, quando a que mudou não é a primeira. */
  mostrar?: number;
  /** O arquivo pronto se abre sozinho, sem ninguém escolher. Chamado antes, já com o lugar em que ele ficou. */
  aoAbrir?: (salvo: { caminho: string; nome: string }) => void;
  /** Quando não sai arquivo: leva a pessoa ao que se achou. Chamado quando ela está vendo a tela da ferramenta. */
  mostrarAqui?: () => void;
}

export interface Saida {
  /** Os nomes dos arquivos novos, com o final (`pdf`, `docx`, `xlsx`, `png` ou `jpg`). */
  nomes: readonly string[];
  /** Quando são vários: "2 arquivos do Word". */
  resumo?: string;
  /** No lugar de "Vai se chamar" ("Vão sair"). */
  titulo?: string;
}

export interface DasOpcoes<O> extends Preparo<O> {
  mudar(parte: Partial<O>): void;
  /** A ferramenta está trabalhando, ou não deu certo: a pessoa vê o que escolheu, mas não mexe. */
  desligada: boolean;
  /** Só no `Centro` de uma ferramenta que aceita vários arquivos: abre a janela de escolher mais. */
  adicionar?: () => void;
}

/** A espera de uma ferramenta em que quem trabalha é a pessoa, fora do leitor. O nome que o arquivo vai ter se muda enquanto isso. */
export interface EsperaPropria<O> {
  /** No lugar das folhas sendo lidas. */
  Centro: ComponentType<DasOpcoes<O>>;
  /** No painel, no lugar das opções. */
  Opcoes: ComponentType<DasOpcoes<O>>;
  /** No pé do painel, em cima de "Cancelar". */
  Botoes: ComponentType;
  /** O que a pessoa solta na tela enquanto espera. */
  receber(arquivos: readonly ArquivoEscolhido[]): void;
}

/** Uma frase da tela que muda com as escolhas: "Converter em JPG". */
export type Frase<O> = string | ((preparo: Preparo<O>) => string);

/** A folha de um arquivo na lista, quando a ferramenta a mostra como ela vai sair. */
export interface DoPapel<O> {
  arquivo: ArquivoDaLista;
  opcoes: O;
  /** A primeira página, já desenhada. */
  capa: HTMLCanvasElement | null;
  /** Em pontos da tela. */
  largura: number;
}

export interface Molde<O extends object> {
  aceita: {
    tipo: TipoDeArquivo;
    varios?: boolean;
    /** A ordem importa: os arquivos ganham número, mudam de lugar, e o mesmo pode entrar duas vezes. */
    ordem?: boolean;
    /** O PDF que não abre também serve, com zero páginas: é com ele que a ferramenta trabalha. */
    estragado?: boolean;
    /** São dois, cada um no seu lugar, com este nome em cima. Os lugares aparecem mesmo vazios, e se trocam. */
    lugares?: readonly [string, string];
  };
  /** Mostra "Páginas: Todas ou Só algumas" quando há um PDF só. "depois": embaixo das opções da ferramenta. */
  paginas?: boolean | "depois";
  /** O PDF que o PDF.js lê pela metade é remontado pela oficina, e a ferramenta recebe todas as páginas dele. */
  inteiro?: boolean;
  /** Procura, sem fazer ninguém esperar, as páginas que são imagem (`imagens` de cada arquivo). */
  acharImagens?: boolean;
  /** Como as opções começam. */
  opcoes: O;
  /** As opções da ferramenta, no painel. Use as peças de src/pecas dentro de `<Bloco nome="…">`. */
  Opcoes?: ComponentType<DasOpcoes<O>>;
  /** No lugar da lista de arquivos, quando a ferramenta mostra outra coisa. Desenhe as páginas com `<PaginaDoArquivo>`. */
  Centro?: ComponentType<DasOpcoes<O>>;
  /** O `Centro` é de um arquivo só: com mais de um, aparece a lista deles. */
  centroDeUm?: boolean;
  /** No painel, no lugar da caixa "Vai se chamar" (a lista "Vão sair", de Dividir). `nomes` são os que os arquivos vão ter. */
  Saem?: ComponentType<DasOpcoes<O> & { nomes: readonly string[] }>;
  /** No painel, embaixo da caixa "Vai se chamar" ("Vai ter 30 páginas"). */
  Depois?: ComponentType<DasOpcoes<O>>;
  /** No lugar da capa de cada arquivo da lista. */
  Papel?: ComponentType<DoPapel<O>>;
  /** Sem isto, basta ter um arquivo que abre. */
  podeIr?(preparo: Preparo<O>): boolean;
  /** Depois do clique e antes de começar: uma pergunta, por exemplo. `false`: a pessoa desistiu, e tudo fica como estava. */
  antes?(preparo: Preparo<O>): Promise<boolean>;
  /** Quando a espera não é do leitor trabalhando. O nome do arquivo só aparece quando ela começa. Nulo: a espera comum. */
  espera?(preparo: Preparo<O>): EsperaPropria<O> | null;
  /** Quando `podeIr` depende do que se descobre em segundo plano: avisa que a resposta mudou. Devolve como parar. */
  quandoMudar?(aviso: () => void): () => void;
  /**
   * A senha do PDF se pede no painel, e não no cartão dele: devolve o que a pessoa escreveu ali. Quem ainda está trancado
   * já conta em `Preparo.arquivos`, com zero páginas, e a senha se confere quando ela aperta o botão.
   */
  senhaNoPainel?(opcoes: O): string | undefined;
  /** O que volta ao começo quando o arquivo é outro, e quando fica pronto. É aqui que uma senha se esquece. */
  esquecer?: Partial<O>;
  frases: {
    /** O botão da tela: "Converter em Word". Muda com as escolhas em "Dividir em 2 PDFs". */
    botao: Frase<O>;
    /** "Convertendo em Word…" */
    espera: Frase<O>;
    /** "Não deu para converter" */
    falha: Frase<O>;
    /** "Abrir no Word". Com vários arquivos, o botão é "Abrir a pasta", a não ser que haja `abrirVarios`. Só falta quando não sai arquivo. */
    abrir?: Frase<O>;
    /** "Ver as imagens": abre o primeiro, e "Mostrar na pasta" continua ao lado. */
    abrirVarios?: string;
    /** Começar de novo. Sem isto, "Fazer com outro PDF…" ou "Fazer com outras imagens…". */
    outro?: string;
  };
  /** Sem nenhum nome, a ferramenta não faz arquivo: o que ela achou se vê no programa (`mostrarAqui`). */
  saida(preparo: Preparo<O>): Saida;
  /** A caixa "Abrir no Word ao terminar", já marcada. Só com um arquivo de saída. */
  abrirAoTerminar?: string;
  /** Em cima do arquivo pronto. */
  selo?: NomeDoSelo;
  /**
   * O arquivo pronto se mostra como um leque: `true`, das capas dos originais (Juntar); "prontos", dos primeiros arquivos
   * novos.
   */
  leque?: boolean | "prontos" | ((preparo: Preparo<O>) => boolean | "prontos");
  /**
   * Os arquivos novos são muitos: `trabalho` entrega um de cada vez, com `entregar`, em vez de devolver todos juntos.
   * Continua valendo "todos ou nenhum".
   */
  aosPoucos?: boolean | ((preparo: Preparo<O>) => boolean);
  /**
   * Faz o arquivo novo. Quando não der, `throw new ErroDaFerramenta("O motivo em palavras simples.")`; de outro erro a
   * pessoa só lê uma frase geral.
   */
  trabalho(trabalho: Trabalho<O>): Promise<Feito>;
}

export const dizer = <O>(frase: Frase<O>, preparo: Preparo<O>) => (typeof frase === "function" ? frase(preparo) : frase);

/**
 * A frase aparece na tela, como está. `escolhaResolve`: repetir igual daria no mesmo, e "Tentar de novo" volta para as
 * escolhas, com tudo como estava. "outro-arquivo": com este não há o que fazer, e só se oferece escolher outro.
 */
export class ErroDaFerramenta extends Error {
  constructor(
    readonly frase: string,
    readonly escolhaResolve?: true | "outro-arquivo",
  ) {
    super(frase);
    this.name = "ErroDaFerramenta";
  }
}
