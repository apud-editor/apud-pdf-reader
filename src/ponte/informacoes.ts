// O que só o disco sabe de um PDF (src-tauri/src/informacoes.rs). No navegador, um tamanho e umas datas de mentira.
import { ponte } from "./index.ts";
import { chamar } from "./oficina.ts";

export interface DadosDoArquivo {
  bytes: number;
  /** Em milissegundos desde 1970. Nulo quando o disco não sabe. */
  criado: number | null;
  mudado: number | null;
}

/** Rejeita com ErroDaOficina. */
export type PedirDados = (caminho: string) => Promise<DadosDoArquivo>;

const deMentira: PedirDados = async (caminho) => ({
  bytes: (await ponte.lerArquivo(caminho)).byteLength,
  criado: new Date(2026, 2, 12, 15, 20).getTime(),
  mudado: new Date().setHours(9, 40, 0, 0),
});

export const dadosDoArquivo: PedirDados = ponte.noPrograma ? (caminho) => chamar("dados_do_arquivo", { caminho }) : deMentira;
