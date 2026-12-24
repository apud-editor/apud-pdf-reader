// O QUE SE DIZ DO ARQUIVO MEDIDO: o tamanho já fala; a frase diz o que se perdeu.
import type { Tamanho } from "./medida.ts";
import type { Medido } from "./medida.ts";

/** Sem PDF novo: o original já é o menor, ou quase. */
export const valeAPena = ({ pdf }: Medido) => pdf.length > 0;

export const emMegas = (tamanho: Tamanho) => `${tamanho / 1_000_000} MB`;

export function comoFica(medido: Medido, tamanho: Tamanho, escaneado: boolean): string {
  const { cabe, porPolegada } = medido.resumo;
  if (!valeAPena(medido)) return cabe ? "O PDF já cabe." : `Não cabe em ${emMegas(tamanho)}. O PDF já está no menor tamanho.`;
  const qualidade = daQualidade(porPolegada, escaneado);
  return cabe ? qualidade : `Não cabe em ${emMegas(tamanho)}. Este é o menor tamanho a que ele chega. ${qualidade}`;
}

function daQualidade(porPolegada: number | null, escaneado: boolean): string {
  if (porPolegada === null) return "Fica igual ao original.";
  if (porPolegada >= 185) return "Quase não se nota a diferença.";
  const oque = escaneado ? "as páginas" : "as fotos";
  if (porPolegada >= 120) return `Boa na tela. Na impressão, ${oque} ficam um pouco moles.`;
  return escaneado ? "As páginas são fotos, e perdem detalhe." : "As fotos perdem detalhe. O texto continua nítido.";
}
