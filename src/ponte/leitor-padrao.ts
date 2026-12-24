// O LEITOR DE PDF PADRÃO DO WINDOWS (src-tauri/src/leitor_padrao.rs). O programa pergunta se é ele e abre a tela em que a
// pessoa escolhe. Nunca muda o padrão sozinho.
import { invoke } from "@tauri-apps/api/core";
import { ponte } from "./index.ts";

/** `sem-instalador`: o Windows não conhece este programa, que está rodando sem ter sido instalado. */
export type Situacao = "sim" | "nao" | "sem-instalador";

export interface PonteDoLeitorPadrao {
  situacao(): Promise<Situacao>;
  /** Abre a tela do Windows. Não espera a pessoa escolher. */
  escolher(): Promise<void>;
}

const doPrograma: PonteDoLeitorPadrao = {
  situacao: () => invoke("leitor_padrao"),
  escolher: () => invoke("escolher_leitor_padrao"),
};

/** No navegador: `?padrao=sim` ou `?padrao=sem-instalador` no endereço, para ver a tela. */
const deMentira: PonteDoLeitorPadrao = {
  async situacao() {
    const pedida = new URLSearchParams(location.search).get("padrao");
    return pedida === "sim" || pedida === "sem-instalador" ? pedida : "nao";
  },
  escolher: async () => {},
};

export const leitorPadrao: PonteDoLeitorPadrao = ponte.noPrograma ? doPrograma : deMentira;
