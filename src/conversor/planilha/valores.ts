// O que está escrito numa célula vira número, data, hora ou continua texto. Na dúvida, texto: um número errado numa conta é
// pior do que um que não soma.

export type Valor =
  | { tipo: "vazio" }
  | { tipo: "texto"; texto: string }
  /** `formato` é o código do Excel, e mostra o número como o PDF mostrava. */
  | { tipo: "numero"; numero: number; formato: string };

/** Uma data ou uma hora: para o Excel também é um número. */
export const ehQuando = (v: Valor): boolean => v.tipo === "numero" && /[ymh]/.test(v.formato.replace(/"[^"]*"/g, ""));

/** Qual sinal separa os centavos neste PDF. */
export type Decimal = "," | ".";
export type Ordem = "dia" | "mes";
export interface Costume {
  decimal: Decimal;
  /** `null`: não dá para saber se "05/10/2026" é outubro ou maio. */
  ordem: Ordem | null;
}

const MOEDA = "(?:R\\$|US\\$|U\\$|\\$|€|£|BRL|USD|EUR)";
const NUMERO = "\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d{1,3}(?: \\d{3})+(?:[.,]\\d{1,2})?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:[.,]\\d+)?";
const FORMA = new RegExp(`^(\\()?\\s*([-−–+])?\\s*(${MOEDA})?\\s*([-−–+])?\\s*(${NUMERO})\\s*([-−])?\\s*(${MOEDA})?\\s*(%)?\\s*(\\))?\\s*([CD]|\\([-−+]\\))?$`, "u");
// Com ponto ou traço, o ano tem de vir inteiro: "10.1.26" pode ser o número de um capítulo.
const DATA = /^(\d{1,2})(?:(\/)(\d{1,2})\/(\d{4}|\d{2})|([.-])(\d{1,2})\5(\d{4}))(?:,?\s+(?:às\s+)?(\d{1,2})[:h](\d{2})(?::(\d{2}))?)?$/;
const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?$/;
const HORA = /^(\d{1,2})([:h])(\d{2})(?::(\d{2}))?$/;

const limpar = (t: string) => t.replace(/[\u00a0\u202f\s]+/g, " ").trim();

/** Um número, uma data ou uma hora: é assim que se reconhece a coluna de uma tabela. */
export function pareceValor(cru: string): boolean {
  const t = limpar(cru);
  return FORMA.test(t) || DATA.test(t) || DATA_ISO.test(t) || HORA.test(t);
}

/** Só o sinal do dinheiro, sem o número. */
export const soMoeda = (cru: string): boolean => new RegExp(`^${MOEDA}$`, "u").test(limpar(cru));

/** O que os próprios números dizem: em "1.234,56" os centavos vêm depois da vírgula; em "1,234.56", do ponto. */
export function costumeDe(textos: Iterable<string>, padrao: Costume): Costume {
  let [virgula, ponto, dia, mes] = [0, 0, 0, 0];
  for (const cru of textos) {
    const t = limpar(cru);
    const n = FORMA.exec(t)?.[5];
    if (n) {
      // "0,850" e "1234,567" também dizem: ninguém separa o milhar assim.
      if (/[. ]\d{3},\d|^\d+,(?:\d{1,2}|\d{4,})$|^(?:0|\d{4,}),\d|\d\.\d{3}\.\d{3}/.test(n)) virgula++;
      else if (/,\d{3}\.\d|^\d+\.(?:\d{1,2}|\d{4,})$|^(?:0|\d{4,})\.\d|\d,\d{3},\d{3}/.test(n)) ponto++;
    }
    const d = DATA.exec(t);
    if (d && Number(d[1]) > 12) dia++;
    else if (d && Number(d[3] ?? d[6]) > 12) mes++;
  }
  return { decimal: virgula === ponto ? padrao.decimal : virgula > ponto ? "," : ".", ordem: dia === mes ? padrao.ordem : dia > mes ? "dia" : "mes" };
}

/** Uma coluna inteira, porque os vizinhos dizem o que a célula é: um "060816" entre códigos de seis algarismos é código. */
export function valoresDaColuna(textos: readonly string[], costume: Costume): Valor[] {
  const limpos = textos.map(limpar);
  // As colunas de um PDF podem não seguir o mesmo costume: vale o da coluna, quando ela o diz.
  const dela = costumeDe(limpos, costume);
  const inteiros = limpos.filter((t) => /^\d+$/.test(t));
  const codigo = inteiros.some((t) => (t.length > 1 && t.startsWith("0")) || t.length > 15);
  // "12 345" é doze mil se a coluna toda separa assim. Com um "12 5" ou um "2.150" ao lado, são dois números que se juntaram.
  const comEspaco = limpos.filter((t) => /^\d+(?: \d+)+(?:[.,]\d+)?$/.test(t));
  const juntos = comEspaco.length > 0 && limpos.some((t) => (comEspaco.includes(t) ? !/^\d{1,3}(?: \d{3})+(?:\D|$)/.test(t) : /\d[.,]\d{3}(?:\D|$)/.test(t)));
  return limpos.map((t) => ((codigo && /^\d+$/.test(t)) || (juntos && comEspaco.includes(t)) ? { tipo: "texto", texto: t } : valorDe(t, dela)));
}

export function valorDe(cru: string, { decimal, ordem }: Costume): Valor {
  const t = limpar(cru);
  if (!t) return { tipo: "vazio" };
  return numero(t, decimal) ?? data(t, ordem) ?? { tipo: "texto", texto: cru.trim() };
}

const COM_ASPAS: Record<string, string> = { "R$": '"R$" ', BRL: '"BRL" ', "US$": '"US$" ', U$: '"U$" ', $: '"$"', USD: '"USD" ', "€": '"€" ', EUR: '"EUR" ', "£": '"£"' };

function numero(t: string, decimal: Decimal): Valor | null {
  const m = FORMA.exec(t);
  if (!m) return null;
  const [, abre, sinal1, moeda1, sinal2, cru, sinal3, moeda2, cento, fecha, lado] = m;
  if (!!abre !== !!fecha || (moeda1 && moeda2)) return null;
  const milhar = decimal === "," ? "." : ",";
  const n = cru!.replaceAll(" ", milhar);
  // "1.234" com vírgula de centavos é mil duzentos e trinta e quatro; "1.23" não é número nenhum neste PDF.
  const grupos = new RegExp(`^\\d{1,3}(?:\\${milhar}\\d{3})+(?:\\${decimal}\\d+)?$`).test(n);
  const simples = new RegExp(`^\\d+(?:\\${decimal}\\d+)?$`).test(n);
  if (!grupos && !simples) return null;
  const [inteira, casas = ""] = n.split(decimal) as [string, string?];
  const so = inteira.replaceAll(milhar, "");
  // Um código, e não uma quantia. E mais de quinze algarismos o Excel não guarda.
  if ((so.length > 1 && so.startsWith("0")) || so.length + casas.length > 15) return null;
  const negativo = !!abre || [sinal1, sinal2, sinal3].some((s) => s && s !== "+");
  let valor = Number(`${so}.${casas || 0}`);
  if (cento) valor = Number((valor / 100).toFixed(casas.length + 2));
  const corpo = `${grupos ? "#,##0" : "0"}${casas ? `.${"0".repeat(casas.length)}` : ""}${cento ? "%" : ""}`;
  const moeda = moeda1 ?? moeda2;
  const com = (c: string) => (moeda1 ? `${COM_ASPAS[moeda1]}${c}` : moeda ? `${c} "${moeda}"` : c);
  // Débito e crédito, como nos extratos: o débito é negativo, e a letra ou o sinal do fim continua a aparecer.
  if (lado) {
    const debito = /[D−-]/.test(lado);
    // "10 C" pode ser qualquer coisa, e "−2,0 C" são graus.
    if (!casas || (negativo && !debito)) return null;
    const [mais, menos] = lado.length > 1 ? ["(+)", "(-)"] : ["C", "D"];
    return { tipo: "numero", numero: debito && valor ? -valor : valor, formato: `${com(corpo)}" ${mais}";${negativo ? "-" : ""}${com(corpo)}" ${menos}"` };
  }
  const comMais = sinal1 === "+" || sinal2 === "+";
  const formato = abre ? `${com(corpo)};(${com(corpo)})` : comMais ? `+${com(corpo)};-${com(corpo)}` : com(corpo);
  // Com mais de onze algarismos, o Excel sozinho mostraria "7,89E+12".
  return { tipo: "numero", numero: negativo && valor ? -valor : valor, formato: formato === "0" && so.length <= 11 ? "General" : formato };
}

function data(t: string, ordem: Ordem | null): Valor | null {
  const h = HORA.exec(t);
  if (h) {
    const [hora, minuto, segundo] = [Number(h[1]), Number(h[3]), Number(h[4] ?? 0)];
    if (hora > 23 || minuto > 59 || segundo > 59) return null;
    return { tipo: "numero", numero: (hora * 3600 + minuto * 60 + segundo) / 86400, formato: `${h[1]!.length > 1 ? "hh" : "h"}${h[2] === "h" ? '"h"' : ":"}mm${h[4] ? ":ss" : ""}` };
  }
  const iso = DATA_ISO.exec(t);
  const d = iso ? [iso[3]!, iso[2]!, iso[1]!, ...iso.slice(4)] : partesDaData(t);
  if (!d) return null;
  const [um, dois, ano] = d as [string, string, string];
  const emDuvida = !iso && !ordem && Number(um) <= 12 && Number(dois) <= 12 && Number(um) !== Number(dois);
  const mesAntes = !iso && ordem === "mes";
  const [dia, mes] = mesAntes ? [dois, um] : [um, dois];
  const anoCheio = ano.length === 2 ? Number(ano) + (Number(ano) < 50 ? 2000 : 1900) : Number(ano);
  const quando = Date.UTC(anoCheio, Number(mes) - 1, Number(dia));
  const certa = new Date(quando);
  // 31/02 não existe, e o Excel conta os dias a partir de 1900.
  if (emDuvida || certa.getUTCMonth() + 1 !== Number(mes) || certa.getUTCDate() !== Number(dia) || anoCheio < 1901 || anoCheio > 2999) return null;
  const [hora, minuto, segundo] = [Number(d[3] ?? 0), Number(d[4] ?? 0), Number(d[5] ?? 0)];
  if (hora > 23 || minuto > 59 || segundo > 59) return null;
  // Com as mesmas casas e os mesmos sinais: "5/1/26" não vira "05/01/2026".
  const sinal = /[-.]/.exec(t.slice(0, 5))?.[0] ?? "/";
  const [dd, mm, aa] = [dia.length > 1 ? "dd" : "d", mes.length > 1 ? "mm" : "m", ano.length > 2 ? "yyyy" : "yy"];
  const dias = (iso ? [aa, mm, dd] : mesAntes ? [mm, dd, aa] : [dd, mm, aa]).join(sinal === "." ? "\\." : sinal);
  return { tipo: "numero", numero: quando / 86_400_000 + 25569 + (hora * 3600 + minuto * 60 + segundo) / 86400, formato: dias + (d[3] ? ` hh:mm${d[5] ? ":ss" : ""}` : "") };
}

/** O primeiro número, o segundo, o ano e, se houver, a hora. */
function partesDaData(t: string): (string | undefined)[] | null {
  const d = DATA.exec(t);
  return d && [d[1], d[3] ?? d[6], d[4] ?? d[7], ...d.slice(8)];
}
