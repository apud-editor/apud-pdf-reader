// OS ENCAIXES: como uma parte põe algo no programa sem mexer no arquivo de outra.
//
// Crie, na pasta da sua parte, um arquivo terminado em `.encaixe.ts` ou `.encaixe.tsx` com um `export default`
// de um Encaixe (ou de uma lista deles). O programa acha todos sozinho. Ninguém edita uma lista central, e por isso
// várias partes podem ser feitas ao mesmo tempo.
import type { ComponentType } from "react";
import type { Pagina, PdfAberto } from "../contratos/pdf.ts";
import type { LojaDeAnotacoes } from "../contratos/anotacoes.ts";
import type { NomeDoIcone } from "../pecas/icones.tsx";

/** O que as peças da leitura recebem do PDF que está na aba. */
export interface Leitura {
  caminho: string;
  nome: string;
  pdf: PdfAberto;
  anotacoes: LojaDeAnotacoes;
  /** O PDF não tem texto nenhum: as páginas são imagens. */
  escaneado: boolean;
}

interface Comum {
  /** Não se repete no mesmo lugar. */
  id: string;
  /** Menor vem antes. Use de 10 em 10, para sobrar lugar. */
  ordem: number;
}

export type Encaixe =
  /**
   * Uma tela inteira dentro da moldura (Início, Ferramentas, Configurações). Com `nome`, ganha uma linha na barra lateral;
   * com `noPe`, a linha fica embaixo, longe das outras. O `id` da tela inicial é "inicio".
   */
  | (Comum & { onde: "tela"; nome?: string; icone?: NomeDoIcone; noPe?: boolean; Componente: ComponentType })
  /** Um pedaço da barra lateral, abaixo das telas (as pastas). `fina`: a barra está recolhida, só com os desenhos. */
  | (Comum & { onde: "lateral"; Componente: ComponentType<{ fina: boolean }> })
  /** Um grupo de botões da barra de leitura, numa das três zonas aprovadas. */
  | (Comum & { onde: "barra"; zona: "fazer" | "pagina" | "ver"; Componente: ComponentType<{ leitura: Leitura }> })
  /** Uma camada em cima de cada folha (texto, links, grifos, formulário). A ordem é a de empilhar. */
  | (Comum & { onde: "folha"; Componente: ComponentType<{ leitura: Leitura; pagina: Pagina; escala: number }> })
  /** Um painel ao lado das folhas. */
  | (Comum & { onde: "painel"; lado: "esquerda" | "direita"; Componente: ComponentType<{ leitura: Leitura; fechar: () => void }> })
  /**
   * Um item do menu "Mais". `aparece` esconde o que não serve para o PDF aberto. Se a resposta dele muda sozinha
   * (uma leitura em voz alta que começa e acaba), `quandoMudar` avisa, e o menu se refaz. `desligado`: o item aparece
   * apagado. O atalho chama `aoClicar` do mesmo jeito: algo pode ter mudado agora, e quem o ouve confere.
   */
  | (Comum & {
      onde: "mais";
      rotulo: string;
      atalho?: string;
      aparece?: (l: Leitura) => boolean;
      desligado?: (l: Leitura) => boolean;
      aoClicar: (l: Leitura) => void;
      quandoMudar?: (aviso: () => void, l: Leitura) => () => void;
    })
  /** Uma ferramenta: entra na página Ferramentas e no menu "Mais › Ferramentas". */
  | (Comum & {
      onde: "ferramenta";
      grupo: "organizar" | "converter" | "proteger" | "conferir";
      nome: string;
      noMenu: string;
      aparece?: (l: Leitura) => boolean;
      /** Pelo menu "Mais" de um PDF, em vez de ir para a tela dela: abre por cima da leitura (Organizar páginas). */
      naLeitura?: (l: Leitura) => void;
      /** Como no "mais": avisa quando a resposta de `aparece` muda sozinha. */
      quandoMudar?: (aviso: () => void) => () => void;
      Componente: ComponentType<{ arquivo?: string }>;
    });

type Onde = Encaixe["onde"];
export type EncaixeDe<O extends Onde> = Extract<Encaixe, { onde: O }>;

/** Põe em ordem e recusa dois encaixes com o mesmo código no mesmo lugar. */
export function organizar(todos: readonly Encaixe[]): Map<Onde, Encaixe[]> {
  const mapa = new Map<Onde, Encaixe[]>();
  for (const e of todos) {
    const lista = mapa.get(e.onde) ?? [];
    if (lista.some((x) => x.id === e.id)) throw new Error(`Dois encaixes "${e.id}" em "${e.onde}"`);
    lista.push(e);
    mapa.set(e.onde, lista);
  }
  for (const lista of mapa.values()) lista.sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
  return mapa;
}

let pronto: Map<Onde, Encaixe[]> | null = null;

export function encaixesDe<O extends Onde>(onde: O): EncaixeDe<O>[] {
  if (!pronto) {
    const achados = import.meta.glob<{ default: Encaixe | Encaixe[] }>("../**/*.encaixe.{ts,tsx}", { eager: true });
    pronto = organizar(Object.values(achados).flatMap((m) => m.default));
  }
  return (pronto.get(onde) ?? []) as EncaixeDe<O>[];
}
