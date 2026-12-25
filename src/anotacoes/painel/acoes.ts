// O que se faz com uma anotação a partir do painel. Só pede à loja: quem grava, e avisa quando não consegue, é ela.
import { irmas, type Anotacao, type Cor, type LojaDeAnotacoes, type Nota } from "../../contratos/anotacoes.ts";
import { autor } from "../../configuracoes/escolhas.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { avisar } from "../../pecas/Aviso.tsx";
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

/** Nulo quando não há o que mudar. Clicar de novo na mesma cor tira o marca-texto, se sobra o comentário. */
export function comCor(a: Anotacao, cor: Cor): Anotacao | null {
  if (a.tipo === "sublinhado") return { ...a, tipo: "grifo", cor };
  if (a.tipo !== "grifo" && a.tipo !== "area") return null;
  if (a.cor !== cor) return { ...a, cor };
  return a.comentario.trim() ? { ...a, cor: null } : null;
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
  const a = leitura.anotacoes.lista().find((x) => x.id === id);
  if (a) filtroDe(leitura).mudar((f) => (passa(a, f) ? f : "todas"));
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
  const partes = irmas(anotacoes.lista(), a);
  juntar(anotacoes, () => partes.forEach((p) => anotacoes.apagar(p.id)));
  const depois = anotacoes.lista();
  focoDe(leitura).mudar((f) => ({
    escolhida: f.escolhida === a.id ? null : f.escolhida,
    olhada: f.olhada === a.id ? null : f.olhada,
    escrevendo: f.escrevendo?.id === a.id ? null : f.escrevendo,
  }));
  avisar({
    texto: "Anotação apagada",
    passa: true,
    acoes: [
      {
        nome: "Desfazer",
        aoClicar: () => {
          // Se a pessoa já fez outra coisa depois, "desfazer" desfaria essa outra: aí a apagada é posta de volta.
          if (anotacoes.lista() === depois) anotacoes.desfazer();
          else juntar(anotacoes, () => partes.filter((p) => !anotacoes.lista().some((x) => x.id === p.id)).forEach((p) => anotacoes.criar(p)));
          focoDe(leitura).mudar((f) => ({ ...f, escolhida: a.id }));
        },
      },
    ],
  });
}

export async function copiar(a: Anotacao, trecho: string) {
  const dela = a.tipo === "area" ? `Área da p. ${a.pagina}` : trecho;
  try {
    await navigator.clipboard.writeText([dela, escritoEm(a)].filter(Boolean).join("\n"));
    avisar({ texto: "Anotação copiada" });
  } catch {
    avisar({ texto: "Não consegui copiar" });
  }
}
