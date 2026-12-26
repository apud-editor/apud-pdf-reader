// O que se faz com uma anotação a partir do painel. Só pede à loja: quem grava, e avisa quando não consegue, é ela.
import { ficouVazia, irmas, type Anotacao, type Cor, type LojaDeAnotacoes, type Nota } from "../../contratos/anotacoes.ts";
import { autor } from "../../configuracoes/escolhas.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { avisar } from "../../pecas/Aviso.tsx";
import { apagarDaLoja } from "../apagar.ts";
import { comONome, conversasDe, type Conversas } from "../conversas.ts";
import { focoDe } from "../foco.ts";
import { filtroDe, passa } from "./filtro.ts";

const agora = () => new Date().toISOString();

/** O que a pessoa escreveu nela: o comentário, ou o próprio texto. */
export const escritoEm = (a: Anotacao): string => ("comentario" in a ? a.comentario : a.texto);

/** As de outro programa se copiam e se apagam, e só. */
export const podeMudar = (a: Anotacao) => !a.deFora;

export function comEscrito(a: Anotacao, texto: string): Anotacao {
  return "comentario" in a ? { ...a, comentario: texto } : { ...a, texto };
}

/** Nulo quando não há o que mudar. Clicar de novo na mesma cor tira o marca-texto, se sobra o comentário ou uma resposta. */
export function comCor(a: Anotacao, cor: Cor, respondida = false): Anotacao | null {
  if (a.tipo === "sublinhado") return { ...a, tipo: "grifo", cor };
  if (a.tipo !== "grifo" && a.tipo !== "area") return null;
  if (a.cor !== cor) return { ...a, cor };
  return respondida || !ficouVazia({ ...a, cor: null }) ? { ...a, cor: null } : null;
}

export function sublinhada(a: Anotacao): Anotacao | null {
  if (a.tipo !== "grifo") return null;
  const { cor: _, ...resto } = a;
  return { ...resto, tipo: "sublinhado" };
}

/** Um passo só do desfazer. */
const juntar = (loja: LojaDeAnotacoes, faz: () => void) => (loja.juntar ? loja.juntar(faz) : faz());

/**
 * Muda a que está na loja agora, e não uma cópia antiga: a cor pode ter mudado enquanto se escrevia. O trecho que
 * atravessa páginas é uma anotação em cada uma, e muda inteiro.
 */
export function mudar(leitura: Leitura, id: string, como: (a: Anotacao) => Anotacao | null) {
  const { anotacoes } = leitura;
  const atual = anotacoes.lista().find((a) => a.id === id);
  if (!atual || !podeMudar(atual)) return;
  const mudadaEm = agora();
  juntar(anotacoes, () => {
    for (const nova of irmas(anotacoes.lista(), atual).map(como)) if (nova) anotacoes.mudar({ ...nova, mudadaEm });
  });
}

/** Trocar a cor com o filtro ligado não pode fazer a anotação sumir debaixo do mouse: aí voltam todas. */
export function pintar(leitura: Leitura, id: string, como: (a: Anotacao) => Anotacao | null) {
  mudar(leitura, id, como);
  semEsconder(leitura, id);
}

function semEsconder(leitura: Leitura, id: string) {
  const lista = leitura.anotacoes.lista();
  const a = lista.find((x) => x.id === id);
  if (a) filtroDe(leitura).mudar((f) => (passa(a, f, conversasDe(lista)) ? f : "todas"));
}

export function escreverEm(leitura: Leitura, id: string) {
  focoDe(leitura).mudar((f) => ({ ...f, escolhida: id, escrevendo: { id, onde: "painel" } }));
}

export function anotar(leitura: Leitura, texto: string, pagina: number | null): Nota {
  const quando = agora();
  const nota: Nota = { tipo: "nota", id: crypto.randomUUID(), autor: autor(), criadaEm: quando, mudadaEm: quando, deFora: false, pagina, texto };
  leitura.anotacoes.criar(nota);
  semEsconder(leitura, nota.id);
  focoDe(leitura).mudar((f) => ({ ...f, escolhida: nota.id }));
  return nota;
}

export function apagar(leitura: Leitura, a: Anotacao) {
  const { anotacoes } = leitura;
  // A resposta não tem lugar seu: quem se acende é o trecho dela.
  const comeco = conversasDe(anotacoes.lista()).comeco(a.id);
  const apagado = apagarDaLoja(anotacoes, a.id);
  if (!apagado) return;
  focoDe(leitura).mudar((f) => ({
    escolhida: f.escolhida === a.id ? null : f.escolhida,
    olhada: f.olhada === a.id ? null : f.olhada,
    escrevendo: f.escrevendo?.id === a.id ? null : f.escrevendo,
  }));
  avisar({
    texto: apagado.aviso,
    passa: true,
    acoes: [
      {
        nome: "Desfazer",
        aoClicar: () => {
          apagado.desfazer();
          focoDe(leitura).mudar((f) => ({ ...f, escolhida: (comeco ?? a).id }));
        },
      },
    ],
  });
}

/** O trecho, o comentário e as respostas a ele. De uma resposta, só ela. */
export function paraCopiar(a: Anotacao, trecho: string, conversas: Conversas): string {
  if (a.tipo === "nota" && conversas.comeco(a.id)) return comONome(a);
  const dela = a.tipo === "area" ? `Área da p. ${a.pagina}` : trecho;
  return [dela, escritoEm(a), ...conversas.doTrecho(a).map(comONome)].filter(Boolean).join("\n");
}

export async function copiar(leitura: Leitura, a: Anotacao, trecho: string) {
  try {
    await navigator.clipboard.writeText(paraCopiar(a, trecho, conversasDe(leitura.anotacoes.lista())));
    avisar({ texto: "Anotação copiada" });
  } catch {
    avisar({ texto: "Não consegui copiar" });
  }
}
