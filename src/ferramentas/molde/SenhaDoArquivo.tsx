import { noCartao } from "./motivos.ts";
import type { ArquivoDaLista } from "./tipos.ts";

interface Props {
  arquivo: ArquivoDaLista;
  /** Confere a senha e, se ela estiver certa, o arquivo passa a valer em toda ferramenta. */
  aoDar: (senha: string) => void;
}

/** O lugar da parte 4d: aqui a pessoa vai escrever a senha do arquivo. Por enquanto, só diz que ele tem uma. */
export function SenhaDoArquivo({ arquivo }: Props) {
  return <>{noCartao(arquivo.estado as "pede-senha" | "senha-errada", "pdf")}</>;
}
