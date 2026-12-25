// A ATUALIZAÇÃO DO PROGRAMA (src-tauri/src/atualizacao.rs). Daqui só sai o número da versão que a pessoa aceitou: de onde
// ela vem e a conferência da assinatura moram no programa.
import { Channel, invoke } from "@tauri-apps/api/core";
import { ponte } from "./index.ts";

/** Tudo aqui rejeita com um Error cuja mensagem é o motivo, em português. */
export interface PonteDaAtualizacao {
  /** O número da versão mais nova, ou nulo. */
  procurar(): Promise<string | null>;
  /** Este computador recebe versões de teste? */
  recebeTestes(): Promise<boolean>;
  /** Baixa e confere a assinatura. */
  baixar(versao: string, aoAndar: (porcento: number) => void): Promise<void>;
  /** Abre o instalador. No Windows, o programa se encerra aqui, sem passar pelo fechar da janela. */
  instalar(versao: string): Promise<void>;
}

async function chamar<T>(comando: string, dados?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(comando, dados);
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e));
  }
}

const doPrograma: PonteDaAtualizacao = {
  procurar: () => chamar("procurar_atualizacao"),
  recebeTestes: () => chamar("recebe_versoes_de_teste"),
  baixar: (versao, aoAndar) => chamar("baixar_atualizacao", { versao, aoAndar: new Channel(aoAndar) }),
  instalar: (versao) => chamar("instalar_atualizacao", { versao }),
};

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * No navegador, o endereço diz o caso: `?atualizacao=nova`, `devagar`, `sem-internet`, `nao-confere` ou `cai`. Sem nada, não há versão
 * nova. Com `&testes=sim`, mostra o que mostra a quem recebe versões de teste.
 */
function deMentira(pedido = new URLSearchParams(location.search)): PonteDaAtualizacao {
  const caso = pedido.get("atualizacao");
  return {
    async procurar() {
      await esperar(300);
      if (caso === "sem-internet") throw new Error("sem internet");
      return caso ? "0.1.700" : null;
    },
    recebeTestes: async () => pedido.get("testes") === "sim",
    async baixar(_versao, aoAndar) {
      for (let p = 0; p <= 100; p += 10) {
        aoAndar(p);
        await esperar(caso === "devagar" ? 400 : 30);
        if (caso === "cai" && p === 50) throw new Error("a internet falhou no meio do caminho");
      }
      if (caso === "nao-confere") throw new Error("o arquivo que veio não passou na conferência de segurança");
    },
    // Quem testa uma tela sabe por aqui que se chegou a instalar.
    async instalar(versao) {
      throw new Error(`no navegador não se instala a ${versao}`);
    },
  };
}

export const atualizacao: PonteDaAtualizacao = ponte.noPrograma ? doPrograma : deMentira();
