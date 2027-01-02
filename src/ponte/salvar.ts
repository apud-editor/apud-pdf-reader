// SALVAR O QUE AS FERRAMENTAS FAZEM. Sempre arquivos novos, ao lado dos da pessoa: quem cria é a caixa `guarda`
// (src-tauri/src/salvar.rs), que nunca passa por cima. Nome já usado vira "Horta em vasos (2).docx".
import { invoke } from "@tauri-apps/api/core";
import { audioDir, desktopDir, documentDir, downloadDir, homeDir, pictureDir, videoDir } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";
import { nomeDo } from "./do-tauri.ts";
import { ponte } from "./index.ts";

/** Os mesmos, na mesma ordem, de src-tauri/caixas/guarda/src/novos.rs (um teste de lá confere). */
export const MOTIVOS_DE_SALVAR = [
  "nome-proibido",
  // O nome e a pasta, juntos, passam do que o Windows aguenta.
  "caminho-longo",
  "tipo-errado",
  // A pasta não deixa gravar.
  "so-leitura",
  "trancado",
  // A pasta não existe mais.
  "sumiu",
  "sem-espaco",
  "outro",
] as const;
export type MotivoDeSalvar = (typeof MOTIVOS_DE_SALVAR)[number];

/** O arquivo existe, mas nada neste computador abre aquele tipo. Só `abrir` diz isto. */
const SEM_PROGRAMA = "sem-programa";

export class ErroAoSalvar extends Error {
  constructor(
    readonly motivo: MotivoDeSalvar | typeof SEM_PROGRAMA,
    /** O arquivo que não entrou. */
    readonly nome = "",
  ) {
    super(`${motivo}: ${nome}`);
    this.name = "ErroAoSalvar";
  }
}

export interface ParaSalvar {
  /** Com o final: "Horta em vasos.docx". Só `pdf`, `docx`, `xlsx`, `png`, `jpg` e `md`. */
  nome: string;
  bytes: Uint8Array | Blob;
}

export interface Salvo {
  caminho: string;
  /** O nome que ele ganhou, que pode ter um número a mais. */
  nome: string;
}

/** Arquivos que se entregam um de cada vez e valem como um só grupo: no fim tudo fica, ou tudo sai. */
export interface Grupo {
  salvar(arquivo: ParaSalvar): Promise<Salvo>;
  /** Deu tudo certo: os arquivos ficam. */
  concluir(): Promise<void>;
  /** Não se completou: os que entraram saem. */
  desfazer(): Promise<void>;
}

export interface Salvador {
  /** Como os arquivos se chamariam se fossem salvos agora. */
  prever(pasta: string, nomes: readonly string[]): Promise<string[]>;
  /** Ou entram todos, ou nenhum. Rejeita com ErroAoSalvar ou, se `parar` foi chamado, com AbortError. */
  salvar(pasta: string, arquivos: readonly ParaSalvar[], parar?: AbortSignal): Promise<Salvo[]>;
  /** Para quem não pode ter todos na memória. Se o programa fechar antes de `concluir`, o grupo é desfeito. */
  abrirGrupo(pasta: string): Promise<Grupo>;
  /** A janela do Windows para escolher o nome e a pasta. O final do nome não muda. */
  escolherNome(pasta: string, nome: string): Promise<{ pasta: string; nome: string } | null>;
  escolherPasta(pasta: string): Promise<string | null>;
  /** Abre no programa que o Windows escolheu para aquele tipo. Só vale para o que foi salvo aqui. */
  abrir(caminho: string): Promise<void>;
  /** "Documentos › Casa". */
  escreverPasta(pasta: string): Promise<string>;
}

/** Uma gravação de cada vez: um arquivo que se cria e como se desfaz o grupo dele. */
interface Gravador {
  um(grupo: string, pasta: string, arquivo: ParaSalvar): Promise<string>;
  desfazer(grupo: string): Promise<void>;
  /** Só para os grupos entregues aos poucos, que o programa desfaz se fechar no meio. */
  abrir?(grupo: string): Promise<void>;
  concluir?(grupo: string): Promise<void>;
}

export async function abrirGrupoCom(gravador: Gravador, pasta: string): Promise<Grupo> {
  const grupo = crypto.randomUUID();
  await gravador.abrir?.(grupo);
  return {
    async salvar(arquivo) {
      const caminho = await gravador.um(grupo, pasta, arquivo);
      return { caminho, nome: nomeDo(caminho) };
    },
    concluir: async () => gravador.concluir?.(grupo),
    desfazer: () => gravador.desfazer(grupo),
  };
}

/** Um depois do outro, para não ter todos na memória duas vezes. Se um falha, os que já entraram saem. */
export async function salvarTodos(gravador: Gravador, pasta: string, arquivos: readonly ParaSalvar[], parar?: AbortSignal): Promise<Salvo[]> {
  const grupo = crypto.randomUUID();
  const salvos: Salvo[] = [];
  try {
    for (const arquivo of arquivos) {
      parar?.throwIfAborted();
      const caminho = await gravador.um(grupo, pasta, arquivo);
      salvos.push({ caminho, nome: nomeDo(caminho) });
    }
    parar?.throwIfAborted();
    return salvos;
  } catch (erro) {
    if (salvos.length) await gravador.desfazer(grupo);
    throw erro;
  }
}

export const pastaDe = (caminho: string) => caminho.replace(/[\\/][^\\/]*$/, "") || caminho;

/** O final do nome, com o ponto: ".docx". */
export const finalDe = (nome: string) => /\.[^.\\/]+$/.exec(nome)?.[0] ?? "";
export const semFinal = (nome: string) => nome.slice(0, nome.length - finalDe(nome).length) || nome;

/** O final é da ferramenta: se a pessoa o apagou ou trocou, ele volta. */
export const comFinal = (nome: string, final: string) => (nome.toLowerCase().endsWith(final.toLowerCase()) ? nome : nome + final);

const chave = (pasta: string) => pasta.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();

/** `conhecidas`: as pastas que o Windows mostra com outro nome, e a da pessoa, que não se escreve. */
export function escreverPasta(pasta: string, conhecidas: readonly { pasta: string; nome: string }[]): string {
  const dentro = conhecidas
    .filter((c) => c.pasta && (chave(pasta) === chave(c.pasta) || chave(pasta).startsWith(`${chave(c.pasta)}\\`)))
    .sort((a, b) => b.pasta.length - a.pasta.length)[0];
  const resto = dentro ? pasta.slice(dentro.pasta.replace(/[\\/]+$/, "").length) : pasta;
  const partes = resto.split(/[\\/]/).filter(Boolean);
  // A pasta da pessoa só aparece quando é nela mesma que o arquivo fica.
  const comeco = dentro?.nome || (dentro && !partes.length ? nomeDo(dentro.pasta) : "");
  return [comeco, ...partes].filter(Boolean).join(" › ");
}

let conhecidas: Promise<{ pasta: string; nome: string }[]> | null = null;
const acharConhecidas = () =>
  (conhecidas ??= Promise.all(
    [
      { nome: "Documentos", acha: documentDir },
      { nome: "Downloads", acha: downloadDir },
      { nome: "Imagens", acha: pictureDir },
      { nome: "Área de Trabalho", acha: desktopDir },
      { nome: "Vídeos", acha: videoDir },
      { nome: "Músicas", acha: audioDir },
      { nome: "", acha: homeDir },
    ].map(async ({ nome, acha }) => ({ nome, pasta: await acha().catch(() => "") })),
  ));

/** O cabeçalho só leva letras simples: as outras vão no jeito do JSON (é = \u00e9). */
export const noCabecalho = (pedido: object) =>
  JSON.stringify(pedido).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

const motivoDe = (erro: unknown): MotivoDeSalvar => MOTIVOS_DE_SALVAR.find((m) => m === erro) ?? "outro";

const noDisco: Gravador = {
  async um(grupo, pasta, { nome, bytes }) {
    const conteudo = bytes instanceof Blob ? new Uint8Array(await bytes.arrayBuffer()) : bytes;
    try {
      return await invoke<string>("salvar_arquivo", conteudo, { headers: { pedido: noCabecalho({ grupo, pasta, nome }) } });
    } catch (erro) {
      const motivo = motivoDe(erro);
      if (motivo === "outro") console.error("salvar:", erro);
      throw new ErroAoSalvar(motivo, nome);
    }
  },
  desfazer: (grupo) => invoke("desfazer_grupo", { grupo }),
  abrir: (grupo) => invoke("abrir_grupo", { grupo }),
  concluir: (grupo) => invoke("concluir_grupo", { grupo }),
};

const NOMES_DOS_TIPOS: Record<string, string> = { pdf: "PDF", docx: "Word", xlsx: "Excel", png: "PNG", jpg: "JPG", md: "Markdown" };

const doPrograma: Salvador = {
  prever: (pasta, nomes) => invoke("prever_nomes", { pasta, nomes }),
  salvar: (pasta, arquivos, parar) => salvarTodos(noDisco, pasta, arquivos, parar),
  abrirGrupo: (pasta) => abrirGrupoCom(noDisco, pasta),
  async escolherNome(pasta, nome) {
    const final = finalDe(nome);
    const tipo = final.slice(1).toLowerCase();
    const caminho = await save({ defaultPath: `${pasta}${pasta.includes("\\") ? "\\" : "/"}${nome}`, filters: [{ name: NOMES_DOS_TIPOS[tipo] ?? tipo, extensions: [tipo] }] });
    return caminho ? { pasta: pastaDe(caminho), nome: comFinal(nomeDo(caminho), final) } : null;
  },
  async escolherPasta(pasta) {
    const escolhida = await open({ directory: true, multiple: false, defaultPath: pasta });
    return typeof escolhida === "string" ? escolhida : null;
  },
  async abrir(caminho) {
    try {
      await invoke("abrir_criado", { caminho });
    } catch (erro) {
      throw new ErroAoSalvar(erro === SEM_PROGRAMA ? erro : motivoDe(erro), nomeDo(caminho));
    }
  },
  escreverPasta: async (pasta) => escreverPasta(pasta, await acharConhecidas()),
};

/** No navegador e nos testes: os arquivos ficam na memória, com as mesmas regras. Cada um ganha um endereço `blob:`. */
export function salvadorDeMentira(
  usados: Iterable<string> = [],
  enderecar: (conteudo: Blob) => string = URL.createObjectURL,
): Salvador & { arquivos: Map<string, Blob>; fecharOPrograma(): void } {
  const arquivos = new Map([...usados].map((nome) => [nome, new Blob()]));
  const enderecos = new Map<string, string>();
  const grupos = new Map<string, string[]>();
  /** Os entregues aos poucos que ainda não se concluíram. */
  const abertos = new Set<string>();
  const livre = (nome: string, tambem: readonly string[] = []) => {
    const ocupado = (n: string) => [...arquivos.keys(), ...tambem].some((x) => x.toLowerCase() === n.toLowerCase());
    let achado = nome;
    for (let n = 2; ocupado(achado); n++) achado = `${semFinal(nome)} (${n})${finalDe(nome)}`;
    return achado;
  };
  const gravador: Gravador = {
    async um(grupo, _pasta, { nome, bytes }) {
      const certo = livre(nome);
      const conteudo = bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>]);
      arquivos.set(certo, conteudo);
      grupos.set(grupo, [...(grupos.get(grupo) ?? []), certo]);
      // O nome vai depois do #, que o endereço ignora: assim ele continua sendo o fim do caminho.
      const endereco = enderecar(conteudo);
      enderecos.set(`${endereco}#/${certo}`, certo);
      return `${endereco}#/${certo}`;
    },
    async desfazer(grupo) {
      abertos.delete(grupo);
      for (const nome of grupos.get(grupo) ?? []) arquivos.delete(nome);
    },
    abrir: async (grupo) => void abertos.add(grupo),
    concluir: async (grupo) => void abertos.delete(grupo),
  };
  return {
    arquivos,
    /** O que o programa de verdade faz quando a janela fecha (`Grupos::fechar`, na caixa `guarda`). */
    fecharOPrograma: () => [...abertos].forEach((grupo) => void gravador.desfazer(grupo)),
    prever: async (_pasta, nomes) => nomes.reduce<string[]>((dados, nome) => [...dados, livre(nome, dados)], []),
    salvar: (pasta, lista, parar) => salvarTodos(gravador, pasta, lista, parar),
    abrirGrupo: (pasta) => abrirGrupoCom(gravador, pasta),
    escolherNome: async (pasta, nome) => ({ pasta, nome: `Outro nome${finalDe(nome)}` }),
    escolherPasta: async () => "Documentos/Outra pasta",
    async abrir(caminho) {
      if (!enderecos.has(caminho)) throw new ErroAoSalvar("sumiu", nomeDo(caminho));
      console.info("abrir:", nomeDo(caminho));
    },
    // Os PDFs de prova moram em /testes/pdfs.
    escreverPasta: async (pasta) => (/^(blob:|\/testes)/.test(pasta) ? "Documentos › Casa" : escreverPasta(pasta, [])),
  };
}

export const salvador: Salvador = ponte.noPrograma ? doPrograma : salvadorDeMentira();
