// O QUE SE DIZ DO CONSERTO. Nada do que faltou fica calado: cada página que não saiu inteira aparece na lista.
import type { Consertado, Falta, OQueE } from "../../ponte/consertar.ts";
import type { Conferir } from "../molde/tipos.ts";
import { aConferir } from "../montagem.ts";

/** Mais páginas que isto não se dizem pelo número. */
const PELO_NUMERO = 3;

const emLista = (n: readonly number[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n.at(-1)}` : `${n[0]}`);
const quais = (faltas: readonly Falta[]) => faltas.map((f) => f.pagina);

/** O número não se separa do "A" no fim de uma linha. "A 4 ficou em branco.", "As 4 e 7 ficaram em branco." ou, quando são muitas, "18 ficaram em branco." */
function dizer(paginas: readonly number[], uma: string, varias: string): string {
  if (!paginas.length) return "";
  if (paginas.length === 1) return ` A\u00a0${paginas[0]} ${uma}.`;
  return paginas.length > PELO_NUMERO ? ` ${paginas.length} ${varias}.` : ` As\u00a0${emLista(paginas)} ${varias}.`;
}

/** Com outra letra, a página ainda diz tudo o que dizia. */
const soALetra = (f: Falta) => f.letra && !f.emBranco && !f.pedaco && !f.figura;

/** O que interessa, em cima: quantas páginas voltaram, e o que houve com as outras. */
export function resumo({ paginas, faltas, semLugar, incerta, ultimaMudanca }: Consertado): string {
  // Sem saber quantas havia, não se diz que são todas.
  const semSaber = incerta || ultimaMudanca;
  const emBranco = quais(faltas.filter((f) => f.emBranco));
  const pelaMetade = quais(faltas.filter((f) => !f.emBranco && !soALetra(f)));
  const comOutraLetra = quais(faltas.filter(soALetra));
  const total = paginas + semLugar;
  const boas = paginas - emBranco.length - pelaMetade.length;
  if (total === 1 && !semSaber) {
    if (!boas) return "A página não veio inteira.";
    return comOutraLetra.length ? "A página foi recuperada, com outra letra." : "A página foi recuperada.";
  }
  const foram = boas === 1 ? "página foi recuperada" : "páginas foram recuperadas";
  if (boas === total) {
    const todas = `${semSaber ? "" : "As "}${total} ${foram}`;
    return comOutraLetra.length === total ? `${todas}, com outra letra.` : `${todas}.${dizer(comOutraLetra, "ficou com outra letra", "ficaram com outra letra")}`;
  }
  const comeco = !boas ? `Nenhuma das ${total} páginas veio inteira.` : semSaber ? `${boas} ${foram}.` : `${boas} de ${total} ${boas === 1 ? "páginas foi recuperada" : foram}.`;
  const metade = boas ? dizer(pelaMetade, "não veio inteira", "não vieram inteiras") : "";
  const perdidas = semLugar ? ` ${semLugar === 1 ? "1 se perdeu" : `${semLugar} se perderam`}.` : "";
  return `${comeco}${dizer(emBranco, "ficou em branco", "ficaram em branco")}${metade}${perdidas}`;
}

export function valeConferir({ faltas, semLugar, incerta, ultimaMudanca, semOrdem, colados, sumario, assinado }: Consertado, comAnotacoes: boolean): Conferir[] {
  const comTexto = faltas.filter((f) => !f.emBranco);
  const de = (paginas: readonly number[], uma: string, varias = uma): Conferir[] => (paginas.length ? [{ texto: paginas.length > 1 ? varias : uma, paginas }] : []);
  const se = (vale: boolean, texto: string): Conferir[] => (vale ? [{ texto }] : []);
  return [
    ...de(quais(faltas.filter((f) => f.emBranco)), "Ficou em branco", "Ficaram em branco"),
    ...de(quais(comTexto.filter((f) => f.pedaco)), "Falta um pedaço"),
    ...de(quais(comTexto.filter((f) => f.figura)), "Uma figura não veio inteira"),
    ...de(quais(comTexto.filter((f) => f.letra)), "A letra pode ter mudado"),
    ...de(quais(comTexto.filter((f) => !f.pedaco && !f.figura && !f.letra)), "Pode faltar alguma coisa"),
    ...se(semLugar > 0, semLugar === 1 ? "Uma página se perdeu, e não dá para saber onde ela ficava" : `${semLugar} páginas se perderam, e não dá para saber onde elas ficavam`),
    ...se(incerta, "Pode haver mais páginas perdidas: o arquivo não diz quantas eram"),
    ...se(ultimaMudanca, "A última mudança feita no arquivo pode ter se perdido"),
    ...se(semOrdem, "A ordem das páginas se perdeu, e pode ser outra"),
    ...se(sumario, "O sumário não veio inteiro"),
    ...se(colados > 1, `Havia ${colados} PDFs neste arquivo. As páginas de um vêm depois das do outro`),
    ...aConferir([...(assinado ? [{ aviso: "sem-assinatura" as const, fonte: 0 }] : []), ...(comAnotacoes ? [] : [{ aviso: "sem-anotacoes" as const, fonte: 0 }])]),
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
