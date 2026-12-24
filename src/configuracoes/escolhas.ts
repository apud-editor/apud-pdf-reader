// O QUE SE ESCOLHE NAS CONFIGURAÇÕES e não morava em lugar nenhum. O resto da tela mexe em lojas que já existiam: o tema, a
// cor da página e uma ou duas páginas (src/tema/tema.ts, a mesma do "Aa") e a cor do grifo (src/anotacoes/pagina/marca.ts).
import { guardado } from "../inicio/escolhas.ts";

export interface Escolhas {
  /** Onde um PDF que já foi lido começa. */
  comecar: "onde-parei" | "primeira";
  /** Trazer, ao abrir o programa, as abas da última vez. */
  reabrir: boolean;
  /** Vai no autor das anotações novas. */
  nome: string;
}

export const ESCOLHAS_DE_SEMPRE: Escolhas = { comecar: "onde-parei", reabrir: true, nome: "" };

/** O que faltar ou não servir vira o de sempre. */
function ler(lido: unknown): Escolhas | null {
  if (!lido || typeof lido !== "object" || Array.isArray(lido)) return null;
  const e = lido as Partial<Record<keyof Escolhas, unknown>>;
  return {
    comecar: e.comecar === "primeira" ? "primeira" : "onde-parei",
    reabrir: e.reabrir !== false,
    nome: typeof e.nome === "string" ? e.nome : "",
  };
}

export const escolhas = guardado<Escolhas>("leitor:configuracoes", ESCOLHAS_DE_SEMPRE, ler, "A escolha não ficou guardada");

export const mudarEscolhas = (novas: Partial<Escolhas>) => escolhas.mudar((e) => ({ ...e, ...novas }));

/** O autor das anotações novas. Vazio: a pessoa não disse o nome, e o PDF não diz nada. */
export const autor = () => escolhas.ler().nome.trim();
