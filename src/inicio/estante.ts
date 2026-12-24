// A ESTANTE: junta o que há nas pastas escolhidas, os PDFs que a pessoa abriu e os favoritos, e diz o que cada tela mostra.
import { chaveDoCaminho, type Parada } from "../leitura/onde-parou.ts";
import { semPdf } from "../moldura/abas.ts";
import { criarLoja } from "../pecas/loja.ts";
import { recusaDe, type FichaDoPdf, type PonteDasPastas, type Recusa } from "../ponte/pastas.ts";
import { marcaDe, type ComCapa } from "./capas.ts";
import type { Favorito, Tirados } from "./escolhas.ts";
import { palavrasDe, simplificar, temTodas } from "./procurar.ts";

/** Um PDF no Início. Enquanto nada muda, é sempre o mesmo objeto: a lista não se refaz à toa. */
export interface PdfNoInicio extends ComCapa {
  /** Como o arquivo se chama, com ".pdf". */
  arquivo: string;
  /** Sem o ".pdf". */
  nome: string;
  /** O nome da pasta em que ele está. */
  pasta: string;
  /** A última vez que foi aberto ou, se nunca foi, quando o arquivo mudou. Milésimos de segundo. */
  quando: number;
  parada?: Parada;
}

export interface PastaNoInicio {
  caminho: string;
  nome: string;
  /** `lendo` só na primeira vez; depois, a lista antiga fica até a nova chegar. */
  estado: "lendo" | "pronta" | Recusa;
  pdfs: readonly FichaDoPdf[];
}

const pedacos = (caminho: string) => caminho.split(/[\\/]/).filter(Boolean);
/** "C:\Casa" é "Casa"; "D:\" é "D:". */
export const nomeDaPasta = (caminho: string) => pedacos(caminho).at(-1) ?? caminho;
const pastaDo = (caminho: string) => pedacos(caminho).at(-2) ?? "";

/** Duas pastas de mesmo nome levam junto o nome da pasta de cima: "PDFs (Casa)" e "PDFs (Trabalho)". */
export function nomesDasPastas(caminhos: readonly string[]): string[] {
  const nomes = caminhos.map(nomeDaPasta);
  return nomes.map((n, i) => (nomes.some((o, k) => k !== i && o === n) && pastaDo(caminhos[i]!) ? `${n} (${pastaDo(caminhos[i]!)})` : n));
}

const iguais = (a: readonly FichaDoPdf[], b: readonly FichaDoPdf[]) =>
  a.length === b.length && a.every((x, i) => x.caminho === b[i]!.caminho && x.tamanho === b[i]!.tamanho && x.mudou === b[i]!.mudou && x.naNuvem === b[i]!.naNuvem);

/** Nulo enquanto o programa não disse quais são. */
export type Pastas = readonly PastaNoInicio[] | null;

export function criarEstante(ponte: PonteDasPastas, naoLeu: () => void = () => {}) {
  const loja = criarLoja<Pastas>(null);
  const listando = new Set<string>();
  const deNovo = new Set<string>();

  const trocar = (caminho: string, nova: Partial<PastaNoInicio>) =>
    loja.mudar((ps) => {
      const p = ps?.find((x) => x.caminho === caminho);
      if (!ps || !p) return ps;
      const pdfs = nova.pdfs && iguais(p.pdfs, nova.pdfs) ? p.pdfs : (nova.pdfs ?? p.pdfs);
      if (pdfs === p.pdfs && (nova.estado ?? p.estado) === p.estado) return ps;
      return ps.map((x) => (x === p ? { ...p, ...nova, pdfs } : x));
    });

  async function listar(caminho: string) {
    // Uma pasta demorada (da rede) não se lista duas vezes ao mesmo tempo: quem pede de novo ganha mais uma volta no fim.
    if (listando.has(caminho)) return void deNovo.add(caminho);
    listando.add(caminho);
    try {
      const { pdfs, cortada } = await ponte.listar(caminho);
      if (cortada) console.warn("a pasta tem mais do que o Início mostra:", pdfs.length);
      trocar(caminho, { estado: "pronta", pdfs });
    } catch (erro) {
      const estado = recusaDe(erro);
      // O que sumiu, sumiu; um tropeço do disco não apaga o que se via.
      trocar(caminho, estado === "outro" ? { estado } : { estado, pdfs: [] });
    } finally {
      listando.delete(caminho);
    }
    if (deNovo.delete(caminho)) await listar(caminho);
  }

  /** Olha o disco de novo. Responde se o programa soube dizer quais são as pastas. */
  async function atualizar(): Promise<boolean> {
    let caminhos: string[];
    try {
      caminhos = await ponte.escolhidas();
    } catch (erro) {
      console.error("as pastas do Início:", erro);
      naoLeu();
      loja.mudar((ps) => ps ?? []);
      return false;
    }
    const nomes = nomesDasPastas(caminhos);
    loja.mudar((ps) => {
      const novas = caminhos.map((caminho, i) => {
        const p = ps?.find((x) => x.caminho === caminho);
        return p ? (p.nome === nomes[i] ? p : { ...p, nome: nomes[i]! }) : { caminho, nome: nomes[i]!, estado: "lendo" as const, pdfs: [] };
      });
      return ps && novas.length === ps.length && novas.every((n, i) => n === ps[i]) ? ps : novas;
    });
    await Promise.all(caminhos.map(listar));
    return true;
  }

  return {
    pastas: loja,
    atualizar,
    /** A janela do Windows. Devolve a pasta escolhida. */
    async escolher(): Promise<string | null> {
      const caminho = await ponte.escolher();
      if (caminho) void atualizar();
      return caminho;
    },
    async tirar(caminho: string) {
      await ponte.tirar(caminho);
      await atualizar();
    },
  };
}
export type Estante = ReturnType<typeof criarEstante>;

export interface TudoDoInicio {
  /** O último que a pessoa abriu. */
  ultimo: PdfNoInicio | null;
  recentes: PdfNoInicio[];
  favoritos: PdfNoInicio[];
  /** De cada pasta, pelo caminho dela, por ordem de nome. */
  daPasta: ReadonlyMap<string, PdfNoInicio[]>;
  /** Todos os que a busca do Início alcança, o mais recente primeiro. */
  todos: PdfNoInicio[];
}

const RECENTES = 60;
const porNome = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" }).compare;
const porData = (a: PdfNoInicio, b: PdfNoInicio) => b.quando - a.quando || porNome(a.nome, b.nome);

/** Monta os PDFs, aproveitando os objetos da vez passada para o que não mudou. */
export function criarMontagem() {
  let antes = new Map<string, PdfNoInicio>();

  return function montar(pastas: Pastas, paradas: readonly Parada[], favoritos: readonly Favorito[], tirados: Tirados): TudoDoInicio {
    const agora = new Map<string, PdfNoInicio>();
    const daParada = new Map(paradas.map((p) => [chaveDoCaminho(p.caminho), p]));
    const por = (caminho: string, arquivo: string, f?: FichaDoPdf): PdfNoInicio => {
      const chave = chaveDoCaminho(caminho);
      const ja = agora.get(chave);
      if (ja) return ja;
      const parada = daParada.get(chave);
      const pdf: PdfNoInicio = {
        chave,
        caminho,
        arquivo,
        nome: semPdf(arquivo),
        pasta: pastaDo(caminho),
        quando: (parada && Date.parse(parada.quando)) || (f?.mudou ?? 0),
        parada,
        marca: f && marcaDe(f),
        naNuvem: f?.naNuvem,
      };
      const velho = antes.get(chave);
      const mesmo = velho && (Object.keys(pdf) as (keyof PdfNoInicio)[]).every((k) => velho[k] === pdf[k]);
      agora.set(chave, mesmo ? velho : pdf);
      return mesmo ? velho : pdf;
    };

    const daPasta = new Map((pastas ?? []).map((p) => [p.caminho, p.pdfs.map((f) => por(f.caminho, f.nome, f)).sort((a, b) => porNome(a.nome, b.nome))]));
    const saiu = (p: PdfNoInicio) => {
      const t = tirados[p.chave];
      return t !== undefined && !(p.parada && p.parada.quando > t);
    };
    const abertos = paradas.map((p) => por(p.caminho, p.nome)).filter((p) => !saiu(p));
    const favoritosAgora = favoritos.map((f) => por(f.caminho, f.nome)).sort(porData);
    const ultimo = [...abertos].sort(porData)[0] ?? null;
    const dasPastas = new Set([...daPasta.values()].flat());
    const recentes = [...new Set([...abertos, ...[...dasPastas].filter((p) => !saiu(p))])].filter((p) => p !== ultimo).sort(porData).slice(0, RECENTES);
    const todos = [...new Set([...abertos, ...favoritosAgora, ...dasPastas])].sort(porData);
    antes = agora;
    return { ultimo, recentes, favoritos: favoritosAgora, daPasta, todos };
  };
}

const simples = new WeakMap<PdfNoInicio, string>();
const nomeSimples = (p: PdfNoInicio) => {
  let s = simples.get(p);
  if (s === undefined) simples.set(p, (s = simplificar(p.nome)));
  return s;
};

/** Os que têm no nome todas as palavras da busca. */
export function peloNome(pdfs: readonly PdfNoInicio[], busca: string): PdfNoInicio[] {
  const palavras = palavrasDe(busca);
  return palavras.length ? pdfs.filter((p) => temTodas(nomeSimples(p), palavras)) : [...pdfs];
}

/** O que continua guardado: o que está no Início e o que é de uma pasta que, por ora, não se deixou ler. */
export function oQueFica(pastas: NonNullable<Pastas>, todos: readonly { chave: string }[], paradas: readonly Parada[]) {
  const chaves = new Set([...todos.map((p) => p.chave), ...paradas.map((p) => chaveDoCaminho(p.caminho))]);
  const semLer = pastas.filter((p) => p.estado !== "pronta").map((p) => `${chaveDoCaminho(p.caminho).replace(/\\$/, "")}\\`);
  return (chave: string) => chaves.has(chave) || semLer.some((p) => chave.startsWith(p));
}
