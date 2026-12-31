// O QUE SE DIZ DO CONSERTO. Nada do que faltou fica calado: cada página que não saiu inteira aparece na lista.
import type { Consertado, Falta, OQueE } from "../../ponte/consertar.ts";
import type { Conferir } from "../molde/tipos.ts";
import { aConferir } from "../montagem.ts";

/** Mais páginas que isto não se dizem pelo número. */
const PELO_NUMERO = 3;

const emLista = (n: readonly number[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n.at(-1)}` : `${n[0]}`);
const quais = (faltas: readonly Falta[]) => faltas.map((f) => f.pagina);

/**
 * "A 4 ficou em branco.", "As 4 e 7 ficaram em branco." ou, quando são muitas, "18 ficaram em branco." Sem o total na frase
 * de antes, o número sozinho pareceria outra conta: "A página 4". O número não se separa do que vem antes no fim de uma linha.
 */
function dizer(paginas: readonly number[], comTotal: boolean, uma: string, varias: string): string {
  if (!paginas.length) return "";
  if (paginas.length > PELO_NUMERO) return ` ${paginas.length} ${varias}.`;
  return paginas.length === 1 ? ` A\u00a0${comTotal ? "" : "página\u00a0"}${paginas[0]} ${uma}.` : ` As\u00a0${comTotal ? "" : "páginas\u00a0"}${emLista(paginas)} ${varias}.`;
}

/** Com outro tipo de letra, a página ainda diz tudo o que dizia. */
const soALetra = (f: Falta) => f.letra && !f.emBranco && !f.pedaco && !f.figura;

/** Pode haver páginas que não vieram, ou que não deviam ter vindo, e o arquivo não diz quantas são. */
const semSaber = ({ incerta, ultimaMudanca, listaAntiga, perdidos, trancados }: Consertado) => incerta || ultimaMudanca || listaAntiga || perdidos + trancados > 0;

/** O que interessa, em cima: quantas páginas voltaram, e o que houve com as outras. */
export function resumo(conserto: Consertado): string {
  const { paginas, faltas, semLugar } = conserto;
  // Sem saber quantas havia, não se diz que são todas.
  const incerto = semSaber(conserto);
  const emBranco = quais(faltas.filter((f) => f.emBranco));
  const pelaMetade = quais(faltas.filter((f) => !f.emBranco && !soALetra(f)));
  const comOutraLetra = quais(faltas.filter(soALetra));
  const total = paginas + semLugar;
  const boas = paginas - emBranco.length - pelaMetade.length;
  if (total === 1 && !boas) return "A página não veio inteira.";
  if (total === 1 && !incerto) return comOutraLetra.length ? "A página foi recuperada, com outro tipo de letra." : "A página foi recuperada.";
  const foram = boas === 1 ? "página foi recuperada" : "páginas foram recuperadas";
  if (boas === total) {
    const todas = `${incerto ? "" : "As "}${total} ${foram}`;
    if (comOutraLetra.length === total) return `${todas}, com outro tipo de letra.`;
    return `${todas}.${dizer(comOutraLetra, !incerto, "ficou com outro tipo de letra", "ficaram com outro tipo de letra")}`;
  }
  const comTotal = !boas || !incerto;
  const comeco = !boas
    ? `Nenhuma das ${total} páginas veio inteira.`
    : incerto
      ? `${boas} ${boas === 1 ? "página veio inteira" : "páginas vieram inteiras"}.`
      : `${boas} de ${total} ${boas === 1 ? "páginas foi recuperada" : foram}.`;
  const metade = boas ? dizer(pelaMetade, comTotal, "não veio inteira", "não vieram inteiras") : "";
  const perdidas = semLugar ? ` ${semLugar === 1 ? "1 se perdeu" : `${semLugar} se perderam`}.` : "";
  return `${comeco}${dizer(emBranco, comTotal, "ficou em branco", "ficaram em branco")}${metade}${perdidas}`;
}

/** Voltou tudo o que havia: só assim o pronto leva o certo. */
export const veioTudo = (c: Consertado, comAnotacoes: boolean): boolean =>
  !c.faltas.length && !c.semLugar && !semSaber(c) && !c.semOrdem && !c.sumario && !c.formulario && !c.anexos && !c.links && !c.escondido && !c.semPdfA && comAnotacoes;

export function valeConferir(conserto: Consertado, comAnotacoes: boolean): Conferir[] {
  const { faltas, semLugar, colados, perdidos, trancados } = conserto;
  const comTexto = faltas.filter((f) => !f.emBranco);
  const de = (paginas: readonly number[], uma: string, varias = uma): Conferir[] => (paginas.length ? [{ texto: paginas.length > 1 ? varias : uma, paginas }] : []);
  const se = (vale: boolean, texto: string): Conferir[] => (vale ? [{ texto }] : []);
  return [
    ...de(quais(faltas.filter((f) => f.emBranco)), "Ficou em branco", "Ficaram em branco"),
    ...de(quais(comTexto.filter((f) => f.pedaco)), "Falta um pedaço"),
    ...de(quais(comTexto.filter((f) => f.figura)), "Uma figura não veio inteira"),
    ...de(quais(comTexto.filter((f) => f.letra)), "O tipo de letra pode ter mudado"),
    ...de(quais(comTexto.filter((f) => !f.pedaco && !f.figura && !f.letra)), "Pode faltar alguma coisa"),
    ...se(semLugar > 0, semLugar === 1 ? "Uma página se perdeu, e não dá para saber onde ela ficava" : `${semLugar} páginas se perderam, e não dá para saber onde elas ficavam`),
    ...se(trancados > 0, trancados === 1 ? "Havia outro PDF neste arquivo, trancado com senha, e ele não veio" : `Havia mais ${trancados} PDFs neste arquivo, trancados com senha, e eles não vieram`),
    ...se(perdidos > 0, perdidos === 1 ? "Havia outro PDF neste arquivo, e ele se perdeu" : `Havia mais ${perdidos} PDFs neste arquivo, e eles se perderam`),
    ...se(conserto.incerta, "Pode haver mais páginas perdidas: o arquivo não diz quantas eram"),
    ...se(conserto.ultimaMudanca, "A última mudança feita no arquivo pode ter se perdido"),
    ...se(conserto.listaAntiga, "A lista das páginas é antiga: uma página apagada pode ter voltado"),
    ...se(conserto.semOrdem, "As páginas podem estar fora de ordem"),
    ...se(colados === 2, "Havia dois PDFs neste arquivo. As páginas do segundo vêm depois das do primeiro"),
    ...se(colados > 2, `Havia ${colados} PDFs neste arquivo. As páginas de cada um vêm depois das do anterior`),
    ...se(conserto.sumario, "O sumário não veio inteiro"),
    ...se(conserto.formulario, "O formulário não veio inteiro"),
    ...se(conserto.anexos, "Um anexo se perdeu, ou não veio inteiro"),
    ...se(conserto.links, "Um link pode não levar mais a lugar nenhum"),
    ...se(conserto.escondido, "Pode faltar alguma coisa que não aparece nas páginas"),
    ...aConferir([...(conserto.assinado ? [{ aviso: "sem-assinatura" as const, fonte: 0 }] : []), ...(conserto.semPdfA ? [{ aviso: "sem-pdf-a" as const, fonte: 0 }] : []), ...(comAnotacoes ? [] : [{ aviso: "sem-anotacoes" as const, fonte: 0 }])]),
  ];
}

/** A primeira página que tem o que mostrar. */
export function aMostrar({ paginas, faltas }: Consertado): number {
  const vazias = new Set(quais(faltas.filter((f) => f.emBranco)));
  for (let n = 1; n <= paginas; n++) if (!vazias.has(n)) return n;
  return 1;
}

const O_QUE_E: Record<Exclude<OQueE, "vazio">, string> = {
  "pagina-da-internet": "Isto não é um PDF: é uma página da internet. Baixe o arquivo de novo.",
  word: "Isto não é um PDF: é um arquivo do Word com o nome trocado.",
  excel: "Isto não é um PDF: é uma planilha do Excel com o nome trocado.",
  "power-point": "Isto não é um PDF: é uma apresentação do PowerPoint com o nome trocado.",
  zip: "Isto não é um PDF: é um arquivo ZIP com o nome trocado.",
  foto: "Isto não é um PDF: é uma imagem com o nome trocado.",
  outro: "Isto não é um PDF.",
};

export const oQueE = (o_que: OQueE): string => (o_que === "vazio" ? "O arquivo está vazio. Baixe ou copie de novo." : O_QUE_E[o_que]);

export const EM_ORDEM = "Este PDF está em ordem.";
export const NADA_SE_SALVOU = "Não deu para recuperar nenhuma página.";
