// O QUE SE DIZ DE UM PDF ASSINADO: a situação, no botão da barra, e cada assinatura, na janelinha. O leitor garante duas
// coisas, e só elas: de quem é a conta ou o certificado, e se o PDF é o que foi assinado. Na dúvida, "vale conferir".
import type { Assinatura } from "../ponte/assinaturas.ts";

/** Uma linha com o ✓, ou o bloco em lavanda. */
export type Linha = { certo: string } | { conferir: string; porque: string };

export interface UmaAssinatura {
  titulo: string;
  /** "4 de janeiro de 2027, às 11h42". Vazio se a assinatura não diz. */
  quando: string;
  linhas: Linha[];
}

export interface Situacao {
  /** O nome do botão. */
  nome: string;
  valeConferir: boolean;
  /** Com mais de uma assinatura, o que vale para o PDF inteiro. */
  doPdf: Linha | null;
  assinaturas: UmaAssinatura[];
}

const PORQUE: Record<NonNullable<Assinatura["porque"]>, string> = {
  desconhecido: "Esta assinatura não foi feita pelo gov.br nem com certificado da ICP-Brasil.",
  autoridade: "O certificado diz ser da ICP-Brasil, mas o leitor não sabe conferir a autoridade que o emitiu.",
  "fora-do-prazo": "O certificado não valia na data desta assinatura.",
  tipo: "O leitor não sabe conferir este tipo de assinatura.",
  "nao-confere": "Esta assinatura está estragada ou foi forjada.",
};
const PODE_NAO_SER = "O que você vê pode não ser o que foi assinado.";
const ORDINAIS = ["primeira", "segunda", "terceira", "quarta", "quinta", "sexta", "sétima", "oitava", "nona", "décima"];

/** A hora é a do computador da pessoa: "4 de janeiro de 2027, às 11h42". */
export function dizerQuando(iso: string | null): string {
  const data = iso === null ? null : new Date(iso);
  if (!data || Number.isNaN(data.getTime())) return "";
  const dia = data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  const [hora, minuto] = [data.getHours(), data.getMinutes()];
  return `${dia.replace(/^1 /, "1º ")}, ${hora < 2 ? "à" : "às"} ${hora}h${minuto ? String(minuto).padStart(2, "0") : ""}`;
}

const comQue = (quem: NonNullable<Assinatura["quem"]>) => (quem === "gov.br" ? "na conta gov.br" : "com o certificado ICP-Brasil");

/** Quem assinou: o que se confirmou ou, em lavanda, por que não deu. */
const quemFoi = ({ nome, quem, porque }: Assinatura): Linha =>
  quem ? { certo: `A assinatura foi feita ${comQue(quem)}${nome && ` de ${nome}`}` } : { conferir: "Não deu para confirmar quem assinou", porque: PORQUE[porque ?? "nao-confere"] };

function uma(a: Assinatura): UmaAssinatura {
  const { nome, quem, mudou } = a;
  const titulo = !nome ? "Assinatura sem nome" : quem ? `${nome} assinou` : nome;
  const quando = dizerQuando(a.quando);
  const mudado: Linha[] = mudou ? [{ conferir: "O PDF mudou depois da assinatura", porque: PODE_NAO_SER }] : [];
  // Com o PDF mudado, um ✓ ao lado do lavanda confundiria: de quem é a assinatura se diz junto da data.
  if (mudou && quem) return { titulo, quando: [quando, quem === "gov.br" ? "pelo gov.br" : "com certificado ICP-Brasil"].filter(Boolean).join(", "), linhas: mudado };
  const igual: Linha[] = mudou === false ? [{ certo: "O PDF não mudou depois da assinatura" }] : [];
  return { titulo, quando, linhas: [...mudado, ...igual, quemFoi(a)] };
}

function doPdf(todas: readonly Assinatura[]): Linha | null {
  const ate = todas.findLastIndex((a) => a.mudou);
  if (ate < 0) return todas.every((a) => a.mudou === false) ? { certo: "O PDF não mudou depois das assinaturas" } : null;
  const { nome } = todas[ate]!;
  // Quem assinou duas vezes, ou não se sabe quem: diz-se qual pela ordem.
  const pelaOrdem = !nome || todas.some((a, i) => i !== ate && a.nome === nome);
  const qual = pelaOrdem ? `da ${ORDINAIS[ate] ?? `${ate + 1}ª`} assinatura` : `da assinatura de ${nome}`;
  return { conferir: `O PDF mudou depois ${ate === todas.length - 1 ? "das assinaturas" : qual}`, porque: PODE_NAO_SER };
}

/** Nulo: não há assinatura nenhuma para mostrar. */
export function dizer(assinaturas: readonly Assinatura[]): Situacao | null {
  if (!assinaturas.length) return null;
  const valeConferir = assinaturas.some((a) => !a.quem || a.mudou !== false);
  const varias = assinaturas.length > 1;
  return {
    nome: `${varias ? `${assinaturas.length} assinaturas` : "Assinado"}${valeConferir ? ": vale conferir" : ""}`,
    valeConferir,
    doPdf: varias ? doPdf(assinaturas) : null,
    assinaturas: varias ? assinaturas.map((a) => ({ titulo: a.nome || "Assinatura sem nome", quando: dizerQuando(a.quando), linhas: [quemFoi(a)] })) : [uma(assinaturas[0]!)],
  };
}
