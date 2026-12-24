// O que se diz à pessoa quando a impressão não vai.
import { ErroDaOficina } from "../ponte/oficina.ts";
import type { Situacao } from "../ponte/imprimir.ts";

const comPonto = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

export function porque(erro: unknown): string {
  if (!(erro instanceof ErroDaOficina)) return "Não deu para imprimir. Tente de novo.";
  switch (erro.motivo) {
    case "nao-deixa-imprimir":
      return "Quem fez este PDF não deixa imprimir.";
    case "impressora-sumiu":
      return "O Windows não encontrou esta impressora.";
    case "sem-servico":
      return "O serviço de impressão do Windows está parado. Reinicie o computador e tente de novo.";
    case "impressora-mudou":
      return "O papel da impressora mudou. Confira a folha e imprima de novo.";
    case "impressora-falhou":
      return erro.detalhe ? `Não imprimiu. O Windows respondeu: “${comPonto(erro.detalhe)}”` : "Não imprimiu: a impressora não aceitou o trabalho.";
    case "ja-existe":
      return "Já existe um arquivo com esse nome. Escolha outro.";
    case "so-leitura":
      return "Não dá para gravar nessa pasta. Escolha outra.";
    case "sumiu":
      return "O PDF não está mais na pasta em que estava.";
    case "trancado":
      return "Outro programa está usando este PDF.";
    case "sem-espaco":
      return "Não há espaço no disco.";
    case "estragado":
    case "grande-demais":
      return "Este PDF tem um defeito e não dá para imprimir.";
    default:
      return "Não deu para imprimir. Tente de novo.";
  }
}

const SITUACOES: Record<Situacao, string> = {
  desligada: "está desligada",
  "sem-papel": "está sem papel",
  "papel-preso": "está com papel preso",
  aberta: "está com a tampa aberta",
  "sem-tinta": "está sem tinta",
  pausada: "está em pausa",
  atencao: "pede atenção",
};

export const enviado = (impressora: string, situacao: Situacao | null) =>
  situacao ? `Enviado para ${impressora}, que ${SITUACOES[situacao]}.` : `Enviado para ${impressora}.`;
