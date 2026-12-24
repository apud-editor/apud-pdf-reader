// A OFICINA: o que lê e grava dentro do PDF (src-tauri/caixas/oficina). As telas não a chamam para anotar: usam a loja
// de `loja-no-pdf.ts`, que cuida de quando gravar.
import { invoke } from "@tauri-apps/api/core";
import type { Anotacao } from "../contratos/anotacoes.ts";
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
  { fazer: "por"; anotacao: Anotacao } | { fazer: "apagar"; id: string };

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
  remontar: async (caminho, senha) => abrirRemontado(await chamar<ArrayBuffer>("remontar_pdf", { caminho, senha })),
};

/** No navegador e nos testes: guarda na memória, com as mesmas regras. Recarregar a página esquece tudo. */
export function oficinaDeMentira(inicio: Record<string, readonly Anotacao[]> = {}): Oficina {
  const arquivos = new Map(Object.entries(inicio).map(([caminho, lista]) => [caminho, { vez: 0, anotacoes: [...lista] }]));
  const arquivo = (caminho: string) => {
    const a = arquivos.get(caminho) ?? { vez: 0, anotacoes: [] };
    arquivos.set(caminho, a);
    return a;
  };
  return {
    async ler(caminho) {
      const a = arquivo(caminho);
      return { marca: String(a.vez), paginas: 0, anotacoes: [...a.anotacoes], recusa: null, noPdfJs: {} };
    },
    async gravar(caminho, _senha, marca, mudancas) {
      const a = arquivo(caminho);
      if (marca !== String(a.vez)) throw new ErroDaOficina("mudou-no-disco");
      for (const m of mudancas) {
        const id = m.fazer === "por" ? m.anotacao.id : m.id;
        a.anotacoes = a.anotacoes.filter((x) => x.id !== id);
        if (m.fazer === "por") a.anotacoes.push(m.anotacao);
      }
      return String(++a.vez);
    },
    remontar: async (caminho) => ({ pdf: new Uint8Array(await ponte.lerArquivo(caminho)), perdidas: [] }),
  };
}

export const oficina: Oficina = ponte.noPrograma ? doPrograma : oficinaDeMentira();
