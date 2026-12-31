// A OFICINA: o que lê e grava dentro do PDF (src-tauri/caixas/oficina). As telas não a chamam para anotar: usam a loja
// de `loja-no-pdf.ts`, que cuida de quando gravar.
import { invoke } from "@tauri-apps/api/core";
import type { Anotacao } from "../contratos/anotacoes.ts";
import type { Formulario } from "../contratos/formulario.ts";
import { assinadoDeProva } from "./de-mentira.ts";
import { ponte } from "./index.ts";

/** Os mesmos, na mesma ordem, de src-tauri/caixas/oficina/src/falha.rs (um teste de lá confere). */
export const MOTIVOS = [
  "pede-senha",
  "senha-errada",
  // Não abre de jeito nenhum.
  "estragado",
  // Abre, mas está montado de um jeito em que não dá para acrescentar com segurança.
  "estrutura",
  // Tem uma assinatura digital, que uma anotação poria em dúvida.
  "assinado",
  // Quem fez o PDF não deixa anotar.
  "protegido",
  "grande-demais",
  // Nem com as páginas como imagem ele passaria na conferência do PDF/A.
  "nao-vira-pdf-a",
  // Tem uma folha com mais de cinco metros, que um PDF/A não aceita.
  "folha-enorme",
  // Era para tirar a senha, e ele não tem.
  "sem-senha",
  // A senha nova tem um sinal que nem todo leitor entende, ou é comprida demais.
  "senha-nao-serve",
  // O arquivo ou a pasta não deixam gravar.
  "so-leitura",
  // Outro programa está segurando o arquivo.
  "trancado",
  // Outro programa mudou o arquivo depois que o leitor o abriu.
  "mudou-no-disco",
  "sumiu",
  "sem-espaco",
  "ja-existe",
  // Quem fez o PDF não deixa imprimir.
  "nao-deixa-imprimir",
  "cancelou",
  "impressora-sumiu",
  // O serviço de impressão do Windows não está rodando.
  "sem-servico",
  // Trocaram o papel ou as margens da impressora depois que a tela mostrou a folha.
  "impressora-mudou",
  // O detalhe traz as palavras do Windows, que são para a pessoa.
  "impressora-falhou",
  // A oficina caiu no meio do pedido. Ela sobe de novo sozinha no próximo.
  "caiu",
  "demorou",
  "pedido-errado",
  "outro",
] as const;
export type Motivo = (typeof MOTIVOS)[number];

export class ErroDaOficina extends Error {
  constructor(
    readonly motivo: Motivo,
    /** Para quem programa; não é texto de tela, a não ser em "impressora-falhou". */
    readonly detalhe = "",
  ) {
    super(detalhe ? `${motivo}: ${detalhe}` : motivo);
    this.name = "ErroDaOficina";
  }
}

export type Mudanca =
  /** Cria, ou troca a de mesmo id. */
  | { fazer: "por"; anotacao: Anotacao }
  | { fazer: "apagar"; id: string }
  /** O valor novo de um campo do formulário (parte 2e). */
  | { fazer: "preencher"; campo: string; valor: readonly string[] };

/** O id da anotação ou o do campo que a mudança muda. */
export const deQuem = (m: Mudanca): string => (m.fazer === "por" ? m.anotacao.id : m.fazer === "apagar" ? m.id : m.campo);

export interface PdfLido {
  /** Identifica o conteúdo do arquivo. Vai junto na gravação, para não passar por cima do que outro programa mudou. */
  marca: string;
  paginas: number;
  anotacoes: Anotacao[];
  /** Por que não dá para anotar neste PDF, se não der. */
  recusa: Motivo | null;
  /** Tem uma assinatura digital, que uma cópia escrita de novo perde. */
  assinado?: boolean;
  /** Do id de cada anotação para o nome que o PDF.js dá a ela ("12R"). */
  noPdfJs: Record<string, string>;
  /** Os campos, e por que não dá para preencher, se não der: há PDF que deixa preencher e não deixa anotar. */
  formulario?: Formulario & { recusa: Motivo | null };
}

export interface PdfRemontado {
  pdf: Uint8Array;
  /** As páginas que se perderam, a partir de 1. No PDF, estão em branco. */
  perdidas: number[];
}

/** Tudo aqui rejeita com ErroDaOficina. */
export interface Oficina {
  ler(caminho: string, senha: string): Promise<PdfLido>;
  /** Ou entram todas as mudanças, ou o arquivo fica como estava. Devolve a marca nova. */
  gravar(caminho: string, senha: string, marca: string, mudancas: readonly Mudanca[]): Promise<string>;
  /**
   * Rejeita com "so-leitura" se o Windows não deixaria mudar este arquivo. Pergunta sem escrever nada nele: é assim que quem
   * escolheu salvar só quando manda fica sabendo já na primeira marcação. Pode faltar, nos testes.
   */
  aceitaMudancas?(caminho: string): Promise<void>;
  /** Um PDF que o PDF.js abre inteiro, só na memória, para os estragados. */
  remontar(caminho: string, senha: string): Promise<PdfRemontado>;
}

/** Chama um comando do programa que responde com uma `Falha` (src-tauri/caixas/oficina/src/falha.rs) quando não dá. */
export async function chamar<T>(comando: string, dados: Record<string, unknown> | Uint8Array): Promise<T> {
  try {
    return await invoke<T>(comando, dados);
  } catch (e) {
    throw comoFalha(e);
  }
}

export function comoFalha(e: unknown): ErroDaOficina {
  const { motivo, detalhe } = (e ?? {}) as { motivo?: Motivo; detalhe?: string };
  return motivo && MOTIVOS.includes(motivo) ? new ErroDaOficina(motivo, detalhe) : new ErroDaOficina("outro", String(e));
}

/** O programa manda quantas páginas se perderam, o número de cada uma (4 bytes cada) e, daí em diante, o PDF. */
export function abrirRemontado(bytes: ArrayBuffer): PdfRemontado {
  const numeros = new DataView(bytes);
  const quantas = numeros.getUint32(0, true);
  const perdidas = Array.from({ length: quantas }, (_, i) => numeros.getUint32(4 + 4 * i, true));
  return { pdf: new Uint8Array(bytes, 4 + 4 * quantas), perdidas };
}

const doPrograma: Oficina = {
  ler: (caminho, senha) => chamar("ler_anotacoes", { caminho, senha }),
  gravar: (caminho, senha, marca, mudancas) => chamar("gravar_anotacoes", { caminho, senha, marca, mudancas }),
  aceitaMudancas: (caminho) => chamar("aceita_mudancas", { caminho }),
  remontar: async (caminho, senha) => abrirRemontado(await chamar<ArrayBuffer>("remontar_pdf", { caminho, senha })),
};

type LidoDeMentira = PdfLido["formulario"];

/**
 * No navegador e nos testes: guarda na memória, com as mesmas regras. Recarregar a página esquece tudo. `formulario` diz
 * os campos de cada PDF: quem os lê de verdade é a oficina, que o navegador não tem.
 */
export function oficinaDeMentira(inicio: Record<string, readonly Anotacao[]> | ((caminho: string) => Promise<readonly Anotacao[]>) = {}, formulario: (caminho: string) => Promise<LidoDeMentira> = async () => undefined): Oficina {
  interface Arquivo {
    vez: number;
    anotacoes: Anotacao[];
    formulario: LidoDeMentira;
  }
  const arquivos = new Map<string, Promise<Arquivo>>();
  const arquivo = (caminho: string) => {
    const novo = async (): Promise<Arquivo> => ({ vez: 0, anotacoes: [...(typeof inicio === "function" ? await inicio(caminho) : (inicio[caminho] ?? []))], formulario: await formulario(caminho) });
    const a = arquivos.get(caminho) ?? novo();
    arquivos.set(caminho, a);
    return a;
  };
  return {
    async ler(caminho) {
      const a = await arquivo(caminho);
      const assinado = assinadoDeProva(caminho) !== null;
      return { marca: String(a.vez), paginas: 0, anotacoes: [...a.anotacoes], recusa: assinado ? "assinado" : null, assinado, noPdfJs: {}, formulario: a.formulario };
    },
    async gravar(caminho, _senha, marca, mudancas) {
      const a = await arquivo(caminho);
      if (marca !== String(a.vez)) throw new ErroDaOficina("mudou-no-disco");
      for (const m of mudancas) {
        if (m.fazer === "preencher") {
          if (!a.formulario?.campos.some((c) => c.id === m.campo)) throw new ErroDaOficina("pedido-errado");
          a.formulario = { ...a.formulario, campos: a.formulario.campos.map((c) => (c.id === m.campo ? { ...c, valor: m.valor } : c)) };
          continue;
        }
        a.anotacoes = a.anotacoes.filter((x) => x.id !== deQuem(m));
        if (m.fazer === "por") a.anotacoes.push(m.anotacao);
      }
      return String(++a.vez);
    },
    remontar: async (caminho) => ({ pdf: new Uint8Array(await ponte.lerArquivo(caminho)), perdidas: [] }),
  };
}

/** No navegador, só a ficha de prova tem campos: os que a oficina leu nela estão no contrato. */
const daFicha = async (caminho: string): Promise<LidoDeMentira> =>
  caminho.endsWith("/ficha.pdf") ? ((await import("../../testes/contratos/formulario.json")).default as LidoDeMentira) : undefined;

/** Só este PDF de prova já vem anotado: com as conversas que a oficina leu nele. */
const dasRespostas = async (caminho: string): Promise<readonly Anotacao[]> =>
  caminho.endsWith("/respostas.pdf") ? ((await import("../../testes/contratos/respostas.json")).default as Anotacao[]) : [];

export const oficina: Oficina = ponte.noPrograma ? doPrograma : oficinaDeMentira(dasRespostas, daFicha);
