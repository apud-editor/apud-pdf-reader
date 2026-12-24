// O contrato dos campos de formulário: a tela que os mostra (parte 2e) e a oficina que os lê e grava no PDF falam disto.
// O exemplo em testes/contratos/formulario.json é a ficha de prova como a oficina a lê: se um lado mudar sem o outro, um
// teste falha.
import type { Giro, Quadro } from "./pdf.ts";

export type TipoDeCampo =
  /** Uma linha de texto. */
  | "texto"
  /** Várias linhas. */
  | "linhas"
  /** Uma caixa de marcar. */
  | "marcar"
  /** As bolinhas de que só uma se escolhe. */
  | "opcoes"
  /** Uma lista que se abre. Com `escreve`, a pessoa também escreve o que não está nela. */
  | "escolha"
  /** Uma lista aberta. Com `varias`, dá para escolher mais de uma. */
  | "lista"
  /** Aparece, mas ainda não se assina aqui. */
  | "assinatura";

export interface Opcao {
  /** O que o PDF guarda. */
  valor: string;
  /** O que a pessoa lê. */
  nome: string;
}

/** Um lugar em que o campo aparece. O mesmo campo pode estar em várias páginas, e muda em todas. */
export interface LugarDoCampo {
  pagina: number;
  quadro: Quadro;
  /** O nome que o PDF.js dá a ele ("12R"). */
  noPdfJs: string;
  /** A vez dele com a tecla Tab, no PDF todo. */
  ordem: number;
  /** Quanto o texto está deitado na página sem giro, em graus, contra o relógio. */
  giro: Giro;
  /** O tamanho da letra, em pontos. Zero: o que couber. */
  letra: number;
  alinhar: "inicio" | "meio" | "fim";
  /** Só nas caixas e nas bolinhas: o valor que este lugar põe no campo. */
  estado: string | null;
  /** O nome desta bolinha, se o PDF diz um. */
  nome: string | null;
}

export interface Campo {
  /** Não se repete no PDF. É o nome dele no arquivo. */
  id: string;
  /** O nome que o PDF dá ao campo, para a pessoa. */
  nome: string;
  tipo: TipoDeCampo;
  /** Vazio quando não tem nada. Mais de um só na lista de várias. */
  valor: readonly string[];
  soLeitura: boolean;
  /** Quantas letras cabem. */
  limite: number | null;
  /** Uma casa para cada letra, tantas quanto o `limite`. */
  casas: boolean;
  /** O que se escreve não aparece, e nunca vai para o arquivo. */
  senha: boolean;
  varias: boolean;
  /** Clicar na bolinha escolhida tira a escolha. */
  desmarca: boolean;
  escreve: boolean;
  opcoes: readonly Opcao[];
  lugares: readonly LugarDoCampo[];
}

export interface Formulario {
  campos: readonly Campo[];
  /** O PDF faria contas sozinho, com um programa dentro dele que aqui nunca roda. */
  contas: boolean;
  /** O PDF arrumaria sozinho o que se escreve (os pontos do CPF, as barras da data). */
  mascaras: boolean;
  /** Um formulário que só os programas da Adobe mostram (XFA). */
  soNoAdobe: boolean;
}

export const SEM_FORMULARIO: Formulario = { campos: [], contas: false, mascaras: false, soNoAdobe: false };

export const mesmoValor = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
