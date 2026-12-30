// "SALVAR UMA CÓPIA": um PDF novo, com todas as anotações, com algumas ou com nenhuma. O arquivo da pessoa só é lido.
// Quem monta é a oficina (src-tauri/src/copia.rs), que confere o que fez; aqui ele se confere outra vez no PDF.js e se
// salva como arquivo novo, nunca por cima de outro.
import { invoke } from "@tauri-apps/api/core";
import { documentDir } from "@tauri-apps/api/path";
import type { Anotacao } from "../contratos/anotacoes.ts";
import { ponte } from "./index.ts";
import { chamar, comoFalha, ErroDaOficina, oficina, type Motivo, type Mudanca, type PdfLido } from "./oficina.ts";
import { pastaDe, salvador, type Salvo } from "./salvar.ts";

/** Os ids das que vão, ou uma palavra para todas ou nenhuma. */
export type Quais = "todas" | "nenhuma" | readonly string[];

export interface ParaCopiar {
  pasta: string;
  /** Com o ".pdf". Se já houver um com esse nome, este ganha um número. */
  nome: string;
  anotacoes: Quais;
  /** O que a pessoa fez e ainda não está no arquivo. */
  faltam: readonly Mudanca[];
  /** A do arquivo como o leitor o conhece: se ele já é outro, a cópia não sai dele. */
  marca?: string;
  /** O que o leitor tem na memória, para quando o arquivo do disco sumiu, mudou ou não se lê. */
  daMemoria?: DaMemoria;
  /** O do disco está estragado, e o que a pessoa vê é o que se conseguiu remontar na memória. */
  soDaMemoria?: boolean;
  parar?: AbortSignal;
}

export type DaMemoria = () => Promise<{ pdf: Uint8Array; /** O que falta a este PDF, e não ao do disco. */ faltam: readonly Mudanca[] }>;

export interface CopiaSalva extends Salvo {
  /** Os ids das anotações que não couberam, porque a página delas não existe no PDF. Quase sempre vazia. */
  ficaram: string[];
}

interface Montada {
  pdf: Uint8Array<ArrayBuffer>;
  paginas: number;
  ficaram: string[];
}

export interface PedidoDeCopia {
  caminho: string;
  senha: string;
  marca?: string;
  levar: Quais;
  faltam: readonly Mudanca[];
}

/** Quem monta o PDF novo. Rejeita com ErroDaOficina ou, se `parar` foi chamado, com AbortError. */
type Montar = (pedido: PedidoDeCopia, pdf: Uint8Array | null, parar?: AbortSignal) => Promise<Montada>;

/** Uma carta e um PDF juntos: o tamanho da carta (4 bytes), a carta em JSON e o PDF (caixas/oficina/src/envelope.rs). */
export function fecharEnvelope(carta: unknown, pdf: Uint8Array | null): Uint8Array<ArrayBuffer> {
  const texto = new TextEncoder().encode(JSON.stringify(carta));
  const tudo = new Uint8Array(4 + texto.length + (pdf?.length ?? 0));
  new DataView(tudo.buffer).setUint32(0, texto.length, true);
  tudo.set(texto, 4);
  if (pdf) tudo.set(pdf, 4 + texto.length);
  return tudo;
}

export function abrirEnvelope<T>(tudo: ArrayBuffer): { carta: T; pdf: Uint8Array<ArrayBuffer> } {
  const tamanho = new DataView(tudo).getUint32(0, true);
  return { carta: JSON.parse(new TextDecoder().decode(new Uint8Array(tudo, 4, tamanho))) as T, pdf: new Uint8Array(tudo, 4 + tamanho) };
}

/** Os dois comandos que fazem uma cópia recebem o mesmo pedido, e se cancelam do mesmo jeito. */
async function pedir<T>(comando: "montar_copia" | "copia_de_passagem", pedido: PedidoDeCopia, pdf: Uint8Array | null, parar?: AbortSignal): Promise<T> {
  const id = crypto.randomUUID();
  const cancela = () => void invoke("cancelar_copia", { id }).catch(console.error);
  parar?.throwIfAborted();
  parar?.addEventListener("abort", cancela, { once: true });
  try {
    return await invoke<T>(comando, fecharEnvelope({ id, ...pedido }, pdf));
  } catch (erro) {
    parar?.throwIfAborted();
    throw comoFalha(erro);
  } finally {
    parar?.removeEventListener("abort", cancela);
  }
}

const noPrograma: Montar = async (pedido, pdf, parar) => {
  const { carta, pdf: novo } = abrirEnvelope<{ paginas: number; ficaram: string[] }>(await pedir<ArrayBuffer>("montar_copia", pedido, pdf, parar));
  return { ...carta, pdf: novo };
};

/** A cópia que nenhuma pessoa vê, para quem trabalha com o PDF como ele está na tela (como-na-tela.ts). */
export interface DePassagem {
  naMemoria(pedido: PedidoDeCopia): Promise<Uint8Array<ArrayBuffer>>;
  /** Num arquivo da pasta do programa, que existe até `largar`. */
  numArquivo(pedido: PedidoDeCopia, parar?: AbortSignal): Promise<{ caminho: string }>;
  largar(caminho: string): Promise<void>;
}
export const dePassagem: DePassagem = ponte.noPrograma
  ? {
      naMemoria: (pedido) => noPrograma(pedido, null).then((c) => c.pdf),
      numArquivo: (pedido, parar) => pedir("copia_de_passagem", pedido, null, parar),
      largar: (caminho) => invoke("largar_passagem", { caminho }),
    }
  : // No navegador nada se escreve num PDF, e o original serve.
    { naMemoria: async ({ caminho }) => new Uint8Array(await ponte.lerArquivo(caminho)), numArquivo: async ({ caminho }) => ({ caminho }), largar: async () => {} };

/** Como na oficina: a resposta vai com o comentário, ou fica com ele. */
const vai = (levar: Quais, a: Anotacao) => levar === "todas" || (levar !== "nenhuma" && levar.includes((a.tipo === "nota" && a.respondeA) || a.id));

/** No navegador não há quem escreva num PDF: a cópia sai igual ao original, e a oficina de mentira lembra as anotações. */
const deMentira: Montar = async ({ caminho }, pdf) => ({ pdf: new Uint8Array(pdf ? pdf.slice() : await ponte.lerArquivo(caminho)), paginas: 0, ficaram: [] });

async function lembrarAsDeMentira({ caminho, senha, levar, faltam }: PedidoDeCopia, copia: string) {
  const lista = new Map((await oficina.ler(caminho, senha)).anotacoes.map((a) => [a.id, a]));
  for (const m of faltam) {
    if (m.fazer === "por") lista.set(m.anotacao.id, m.anotacao);
    else if (m.fazer === "apagar") lista.delete(m.id);
  }
  const vao: Mudanca[] = [...lista.values()].filter((a: Anotacao) => vai(levar, a)).map((anotacao) => ({ fazer: "por", anotacao }));
  await oficina.gravar(copia, senha, (await oficina.ler(copia, senha)).marca, vao);
}

/** Com estes, o que está no disco não é mais o que a pessoa vê, ou não se consegue ler: a cópia sai da memória. */
const O_DISCO_NAO_SERVE: readonly Motivo[] = ["mudou-no-disco", "sumiu", "trancado", "so-leitura", "estragado", "pede-senha", "senha-errada", "outro"];

/** Abre a cópia no motor da tela, antes de ela sair: tem de mostrar o mesmo número de páginas. */
export type Conferir = (pdf: Uint8Array<ArrayBuffer>, senha: string, paginas: number) => Promise<void>;

const noPdfJs: Conferir = async (pdf, senha, paginas) => {
  const { motorDeTela } = await import("../leitura/motor/index.ts");
  const aberto = await motorDeTela.abrir(pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength), senha || undefined).catch((erro: unknown) => {
    throw new ErroDaOficina("estrutura", `o PDF.js não abriu a cópia: ${String(erro)}`);
  });
  const vistas = aberto.paginas;
  await aberto.fechar();
  if (vistas !== paginas) throw new ErroDaOficina("estrutura", `o PDF.js vê ${vistas} páginas na cópia, e são ${paginas}`);
};

export interface MeiosDaCopia {
  montar: Montar;
  conferir: Conferir;
  salvar: typeof salvador.salvar;
}

const meios: MeiosDaCopia = { montar: ponte.noPrograma ? noPrograma : deMentira, conferir: noPdfJs, salvar: salvador.salvar };

/** Rejeita com ErroDaOficina, com ErroAoSalvar ou, se `parar` foi chamado, com AbortError. Aí nada foi salvo. */
export async function salvarCopia(
  caminho: string,
  senha: string,
  { pasta, nome, anotacoes, faltam, marca, daMemoria, soDaMemoria, parar }: ParaCopiar,
  { montar, conferir, salvar }: MeiosDaCopia = meios,
): Promise<CopiaSalva> {
  const pedido: PedidoDeCopia = { caminho, senha, marca, levar: anotacoes, faltam };
  const montarDaMemoria = async (de: DaMemoria) => {
    const { pdf, faltam } = await de();
    pedido.faltam = faltam;
    return montar({ ...pedido, marca: undefined }, pdf, parar);
  };
  let montada: Montada;
  try {
    montada = soDaMemoria && daMemoria ? await montarDaMemoria(daMemoria) : await montar(pedido, null, parar);
    // Uma página que a pessoa vê e o disco não tem mais.
    if (montada.ficaram.length && daMemoria && !soDaMemoria) montada = await montarDaMemoria(daMemoria);
  } catch (erro) {
    if (soDaMemoria || !(daMemoria && erro instanceof ErroDaOficina && O_DISCO_NAO_SERVE.includes(erro.motivo))) throw erro;
    montada = await montarDaMemoria(daMemoria);
  }
  const { pdf, paginas, ficaram } = montada;
  // Sem nada escrito nele, é o original, byte por byte.
  if (paginas && (anotacoes !== "todas" || pedido.faltam.length)) await conferir(pdf, senha, paginas);
  const [salvo] = await salvar(pasta, [{ nome, bytes: pdf }], parar);
  if (!ponte.noPrograma) await lembrarAsDeMentira(pedido, salvo!.caminho);
  return { ...salvo!, ficaram };
}

/** Uma pasta de rede desligada demora muito para responder. */
const ESPERA_DA_PASTA = 2000;

/**
 * Onde oferecer a cópia: na pasta do PDF ou, se ela não existe mais, em Documentos. `sumiu`: já se sabe que ele não está
 * lá. Só faz diferença se a pasta não responde a tempo: a de um PDF que estava no lugar pode ser só vagarosa.
 */
export async function pastaDaCopia(caminho: string, sumiu: boolean): Promise<string> {
  const pasta = pastaDe(caminho);
  if (!ponte.noPrograma) return sumiu ? "/testes/Documentos" : pasta;
  const naoDisse = new Promise<boolean>((r) => setTimeout(r, ESPERA_DA_PASTA, !sumiu));
  const existe = invoke<boolean>("pasta_existe", { pasta }).catch((e) => (console.error(e), !sumiu));
  return (await Promise.race([existe, naoDisse])) ? pasta : documentDir();
}

/** As anotações de um PDF que só existe na memória. Rejeita com ErroDaOficina. */
export const lerDaMemoria = (pdf: Uint8Array, senha: string): Promise<PdfLido> =>
  ponte.noPrograma ? chamar("ler_da_memoria", fecharEnvelope({ senha }, pdf)) : Promise.resolve({ marca: "", paginas: 0, anotacoes: [], recusa: null, noPdfJs: {} });
