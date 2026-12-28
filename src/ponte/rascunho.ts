// O RASCUNHO: o que a pessoa fez num PDF e ainda não mandou salvar, guardado neste computador para uma queda não levar. O
// PDF não muda. Quem decide quando guardar e quando apagar é a loja (`loja-no-pdf.ts`); quem grava, na pasta do programa e
// cifrado, é o Rust (src-tauri/src/rascunho.rs).
//
// A senha do PDF não entra aqui, e o que se escreveu num campo de senha também não: ele nunca é uma `Mudanca`.
import { invoke } from "@tauri-apps/api/core";
import { fecharEnvelope } from "./copia.ts";
import { ponte } from "./index.ts";
import { chamar, type Mudanca } from "./oficina.ts";

/** O que falta a um PDF, e o PDF a que falta. */
export interface Falta {
  /** A do arquivo quando a pessoa fez estas mudanças. */
  marca: string;
  paginas: number;
  mudancas: readonly Mudanca[];
}

export interface Rascunho {
  agora: Falta;
  /** De uma vez anterior, e que não coube no PDF como ele está hoje. */
  sobrou?: Falta;
}

export interface Rascunhos {
  /** `comSenha`: o PDF tem senha, e o rascunho só pode ficar no disco cifrado. Devolve se ficou guardado. */
  guardar(caminho: string, comSenha: boolean, rascunho: Rascunho): Promise<boolean>;
  achar(caminho: string, marca: string): Promise<Rascunho | null>;
  apagar(caminho: string): Promise<void>;
  /** O PDF mudou de pasta ou de nome. O que o lugar novo já tiver fica. */
  levar(de: string, para: string): Promise<void>;
}

const eFalta = (f: Partial<Falta> | undefined): f is Falta => typeof f?.marca === "string" && typeof f.paginas === "number" && Array.isArray(f.mudancas);

/** O que não se entende não se usa. */
export function lerRascunho(texto: string): Rascunho | null {
  if (!texto) return null;
  try {
    const { agora, sobrou } = JSON.parse(texto) as Partial<Rascunho>;
    if (eFalta(agora)) return { agora, ...(eFalta(sobrou) && { sobrou }) };
  } catch (erro) {
    console.warn("rascunho:", erro);
  }
  return null;
}

/** Um pedido de cada vez, na ordem: guardar depois de apagar faria voltar o que a pessoa jogou fora. */
let fila: Promise<unknown> = Promise.resolve();
function naFila<T>(faz: () => Promise<T>): Promise<T> {
  const vez = fila.then(faz);
  fila = vez.catch(() => {});
  return vez;
}

const guardar: Rascunhos["guardar"] = (caminho, comSenha, rascunho) =>
  chamar("guardar_rascunho", fecharEnvelope({ caminho, marca: rascunho.agora.marca, so_cifrado: comSenha }, new TextEncoder().encode(JSON.stringify(rascunho))));
const achar: Rascunhos["achar"] = async (caminho, marca) => lerRascunho(new TextDecoder().decode(await invoke<ArrayBuffer>("achar_rascunho", { caminho, marca })));
const apagar: Rascunhos["apagar"] = (caminho) => chamar("apagar_rascunho", { caminho });

/** Sem marca, só se procura pelo caminho. E não se sabe daqui se o PDF tem senha: na dúvida, só cifrado. */
const levarCom =
  ({ guardar, achar, apagar }: Omit<Rascunhos, "levar">): Rascunhos["levar"] =>
  async (de, para) => {
    const tem = await achar(de, "");
    if (tem && !(await achar(para, "")) && (await guardar(para, true, tem))) await apagar(de);
  };

const doPrograma: Rascunhos = {
  guardar: (...pedido) => naFila(() => guardar(...pedido)),
  achar: (...pedido) => naFila(() => achar(...pedido)),
  apagar: (...pedido) => naFila(() => apagar(...pedido)),
  levar: (...pedido) => naFila(() => levarCom({ guardar, achar, apagar })(...pedido)),
};

/** No navegador: recarregar a página é a queda. */
export function rascunhosDeMentira(onde: Pick<Storage, "getItem" | "setItem" | "removeItem"> = sessionStorage): Rascunhos {
  const chave = (caminho: string) => `rascunho:${caminho}`;
  const base: Omit<Rascunhos, "levar"> = {
    guardar: async (caminho, _comSenha, rascunho) => (onde.setItem(chave(caminho), JSON.stringify(rascunho)), true),
    achar: async (caminho) => lerRascunho(onde.getItem(chave(caminho)) ?? ""),
    apagar: async (caminho) => onde.removeItem(chave(caminho)),
  };
  return { ...base, levar: levarCom(base) };
}

export const rascunhos: Rascunhos = ponte.noPrograma ? doPrograma : rascunhosDeMentira();
