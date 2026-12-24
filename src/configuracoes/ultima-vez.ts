// OS PDFs DA ÚLTIMA VEZ: quais estavam abertos, em que ordem e qual estava na frente. Guarda-se a cada mudança, e não ao
// fechar: assim vale também depois de uma queda. Fica só o endereço de cada um, nunca a senha.
import { abas, ativarAba, ouvirAbas, trazerAbas } from "../moldura/abas.ts";
import { abrirTodos } from "../moldura/abrir.ts";
import { pegarDeFora } from "../ponte/abrir.ts";
import type { ArquivoEscolhido } from "../ponte/index.ts";
import { pastas } from "../ponte/pastas.ts";
import { escolhas } from "./escolhas.ts";

const CHAVE = "leitor:ultima-vez";
/** Um disco da rede que não responde não segura o programa: ele fica no Início, com as abas lá. */
const ESPERA = 2000;

interface UltimaVez {
  pdfs: readonly ArquivoEscolhido[];
  /** A posição do que estava na frente. -1: nenhum, era o Início. */
  frente: number;
}

const ePdf = (p: Partial<ArquivoEscolhido> | null): p is ArquivoEscolhido => typeof p?.caminho === "string" && !!p.caminho && typeof p.nome === "string";

/** A lista estragada vale por nenhuma. */
export function lerGuardada(texto: string | null): UltimaVez {
  try {
    const lida = JSON.parse(texto ?? "null") as Partial<UltimaVez> | null;
    if (Array.isArray(lida?.pdfs) && lida.pdfs.every(ePdf)) {
      const frente = Number.isInteger(lida.frente) && lida.pdfs[lida.frente!] ? lida.frente! : -1;
      return { pdfs: lida.pdfs.map(({ caminho, nome }) => ({ caminho, nome })), frente };
    }
  } catch (erro) {
    console.warn(CHAVE, erro);
  }
  return { pdfs: [], frente: -1 };
}

let escrita: string | null = null;
function guardar() {
  const { pdfs, ativa } = abas();
  const agora: UltimaVez = { pdfs: pdfs.map(({ caminho, nome }) => ({ caminho, nome })), frente: pdfs.findIndex((p) => p.id === ativa) };
  const nova = escolhas.ler().reabrir && pdfs.length ? JSON.stringify(agora) : null;
  if (nova === escrita) return;
  try {
    if (nova) localStorage.setItem(CHAVE, nova);
    else localStorage.removeItem(CHAVE);
    escrita = nova;
  } catch (erro) {
    console.warn(CHAVE, erro);
  }
}

/** Ler um PDF que está só na nuvem faria o Windows baixá-lo. O que não se conseguiu olhar se abre, e a aba diz o que houve. */
async function podeLer(caminho: string): Promise<boolean> {
  const olhou = pastas.ficha(caminho).then(
    (f) => !f.naNuvem,
    (recusa) => recusa !== "na-nuvem",
  );
  return Promise.race([olhou, new Promise<boolean>((r) => setTimeout(() => r(false), ESPERA))]);
}

async function trazer() {
  const texto = localStorage.getItem(CHAVE);
  const { pdfs, frente } = escolhas.ler().reabrir ? lerGuardada(texto) : lerGuardada(null);
  // Quem abriu o programa com dois cliques num PDF quer aquele: os da última vez ficam atrás.
  const deFora = await pegarDeFora().catch((erro) => (console.error("abrir de fora:", erro), []));
  const ids = trazerAbas(pdfs);
  escrita = texto;
  if (deFora.length) abrirTodos(deFora);
  const estavaNaFrente = !deFora.length && ids[frente];
  if (estavaNaFrente) {
    const antes = abas();
    // Enquanto isso, a pessoa pode ter ido a outro lugar: aí vale o que ela fez.
    if ((await podeLer(pdfs[frente]!.caminho)) && abas() === antes) ativarAba(estavaNaFrente);
  }
  guardar();
  ouvirAbas(guardar);
  escolhas.ouvir(guardar);
}

let trazendo: Promise<void> | null = null;
/** Uma vez só, quando o programa abre. Cumprida quando as abas estão no lugar. */
export const trazerDaUltimaVez = () => (trazendo ??= trazer());
