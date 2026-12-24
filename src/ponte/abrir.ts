// ABRIR DE FORA: os PDFs que o Windows manda abrir (dois cliques, "Abrir com", arrastar para o ícone).
// Os caminhos esperam numa fila no programa (src-tauri/src/abrir.rs) até alguém ouvir aqui.
//
// Uso, num efeito do React: `useEffect(() => aoAbrirDeFora((arquivos) => …), [])`
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ponte, type ArquivoEscolhido } from "./index.ts";

export interface FonteDeFora {
  /** Tira da fila o que está esperando. */
  pegar(): Promise<ArquivoEscolhido[]>;
  /** Chama `chegou` quando entra algo na fila. */
  vigiar(chegou: () => void): Promise<unknown>;
}

type Ouvinte = (arquivos: ArquivoEscolhido[]) => void;

/** Há um ouvinte por vez (o último). Sem nenhum, os arquivos ficam guardados para o próximo. */
export function criarAbrirDeFora(fonte: FonteDeFora) {
  let ouvinte: Ouvinte | null = null;
  const guardados: ArquivoEscolhido[] = [];
  let ligado: Promise<void> | null = null;

  const entregar = () => {
    if (ouvinte && guardados.length) ouvinte(guardados.splice(0));
  };
  const buscar = async () => {
    guardados.push(...(await fonte.pegar()));
    entregar();
  };
  const falhou = (erro: unknown) => console.error("abrir de fora:", erro);

  /** Entrega os que já esperavam e os próximos. Devolve como parar de ouvir. */
  function aoAbrirDeFora(novo: Ouvinte): () => void {
    ouvinte = novo;
    entregar();
    // Primeiro vigia e só depois busca: assim nada entra na fila sem ser visto.
    ligado ??= fonte
      .vigiar(() => void buscar().catch(falhou))
      .then(buscar)
      .catch((erro) => {
        ligado = null;
        falhou(erro);
      });
    return () => {
      if (ouvinte === novo) ouvinte = null;
    };
  }
  /** Só os que já esperavam, para quem precisa saber deles antes de arrumar as abas. */
  aoAbrirDeFora.pegar = async () => [...guardados.splice(0), ...(await fonte.pegar())];
  return aoAbrirDeFora;
}

const doPrograma: FonteDeFora = {
  pegar: () => invoke<ArquivoEscolhido[]>("arquivos_para_abrir"),
  vigiar: (chegou) => listen("abrir", chegou),
};

/** No navegador, nada chega de fora. */
const deMentira: FonteDeFora = {
  pegar: async () => [],
  vigiar: async () => {},
};

export const aoAbrirDeFora = criarAbrirDeFora(ponte.noPrograma ? doPrograma : deMentira);
export const pegarDeFora = aoAbrirDeFora.pegar;
