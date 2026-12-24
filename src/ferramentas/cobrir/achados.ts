// OS ACHADOS: nomes, CPF, endereços, telefones e e-mails, procurados por regras, no próprio computador. O CPF se confere
// pelos dígitos. O resto é palpite, e nome e endereço são os mais incertos: a tela nunca diz que achou todos.
import { semAcento, type Folha } from "./folha.ts";
import { DE_LUGAR, LIGAM, NAO_E_GENTE, NOMES, NUNCA, SOBRENOME_COMUM, SOBRENOMES, TAMBEM_OUTRA_COISA } from "./nomes.ts";

export type Tipo = "nome" | "cpf" | "endereco" | "telefone" | "email";

/** Um pedaço do texto de uma folha (`Folha.texto`). `ate` não entra. */
export interface Pedaco {
  de: number;
  ate: number;
}
export interface Achado extends Pedaco {
  tipo: Tipo;
  /** A folha, a partir de zero. */
  pagina: number;
}

// ─── procurar o que a pessoa escreveu ───────────────────────────────────────────────────────────────────────────────

const LETRA = /[\p{L}\p{N}]/u;
const SEM_ESPACO = /[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

/** Só as letras e os números, e onde uma palavra acaba e outra começa. */
interface Miolo {
  letras: string;
  onde: number[];
  /** Há alguma coisa entre esta letra e a anterior. */
  solta: boolean[];
}

function mioloDe(simples: string): Miolo {
  const onde: number[] = [];
  const solta: boolean[] = [];
  let letras = "";
  for (let i = 0; i < simples.length; i++) {
    const l = simples[i]!;
    if (!LETRA.test(l)) continue;
    solta.push(!letras || onde.at(-1) !== i - 1 || SEM_ESPACO.test(l));
    onde.push(i);
    letras += l;
  }
  return { letras, onde, solta };
}

const miolos = new WeakMap<Folha, Miolo>();
function mioloDaFolha(folha: Folha): Miolo {
  let miolo = miolos.get(folha);
  if (!miolo) miolos.set(folha, (miolo = mioloDe(folha.simples)));
  return miolo;
}

/**
 * Onde um dado aparece, com ou sem acento, maiúscula e pontuação, também partido em duas linhas. Só palavras inteiras; um
 * número comprido é o mesmo com qualquer separação ("529.982.247-25" e "52998224725").
 */
export function procurar(folha: Folha, dado: string): Pedaco[] {
  const pedido = mioloDe(semAcento(dado.normalize("NFKC")));
  const { letras, onde, solta } = mioloDaFolha(folha);
  const quantas = pedido.letras.length;
  const numero = quantas >= 6 && /^\d+$/.test(pedido.letras);
  const achados: Pedaco[] = [];
  if (!quantas) return achados;
  for (let i = letras.indexOf(pedido.letras); i >= 0; i = letras.indexOf(pedido.letras, i + 1)) {
    const fim = i + quantas;
    if (!solta[i] || (fim < letras.length && !solta[fim])) continue;
    if (!numero && pedido.solta.some((s, k) => k > 0 && s !== solta[i + k])) continue;
    achados.push({ de: onde[i]!, ate: onde[fim - 1]! + 1 });
    i = fim - 1;
  }
  return achados;
}

// ─── os que se reconhecem pela forma ────────────────────────────────────────────────────────────────────────────────

export function cpfValido(digitos: string): boolean {
  if (!/^\d{11}$/.test(digitos) || /^(\d)\1+$/.test(digitos)) return false;
  return [9, 10].every((n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(digitos[i]) * (n + 1 - i);
    return ((soma * 10) % 11) % 10 === Number(digitos[n]);
  });
}

/** O que pode haver entre os grupos de um número. Alguns PDFs guardam a pontuação com códigos só deles. */
const SEPARA = String.raw`[\s.,\-–—‐·•/()\uE000-\uF8FF\u02EE]{0,4}`;
const SO_DIGITOS = (s: string) => s.replace(/\D/g, "");

const CPF = new RegExp(String.raw`(?<!\d)\d(?:\s?\d){2}${SEPARA}\d(?:\s?\d){2}${SEPARA}\d(?:\s?\d){2}${SEPARA}\d\s?\d(?!\d)`, "g");
const DIZ_CPF = /(?:cpf|c\.\s?p\.\s?f\.?)[^\d]{0,24}$/;

function* cpfs({ texto, simples }: Folha): Generator<Pedaco> {
  for (const { 0: s, index: de } of texto.matchAll(CPF)) {
    // Com o rótulo na frente, vale também o que foi digitado errado.
    if (cpfValido(SO_DIGITOS(s)) || DIZ_CPF.test(simples.slice(Math.max(0, de - 40), de))) yield { de, ate: de + s.length };
  }
}

const FINAIS = "com|org|net|edu|gov|br|pt|info|biz|app|dev|io|me|tv|jus|adv|eng|med|art|ind|eco|blog|online|site|store|uk|us|es|fr|it|de|ar|cl|uy|py|jp";
const EMAIL = new RegExp(
  // O que vem antes do @ só continua de outra linha depois de "-" ou "_": um ponto ali é quase sempre o fim de uma frase.
  String.raw`(?:[\p{L}\p{N}][\p{L}\p{N}._%+-]*[_-]\n)?[\p{L}\p{N}_][\p{L}\p{N}._%+-]*[\n\f]?@[\n\f]?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+|\.\s(?:${FINAIS})\b|\s\.(?:${FINAIS})\b)+`,
  "gu",
);

function* emails({ texto }: Folha): Generator<Pedaco> {
  for (const { 0: s, index: de } of texto.matchAll(EMAIL)) yield { de, ate: de + s.length };
}

const DDDS = new Set("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99".split(" "));
const S = String.raw`[\s.\-–—‐·•\uE000-\uF8FF\u02EE]{0,3}`;
/** Abre e fecha o DDD. */
const ABRE = String.raw`[(\uE000-\uF8FF\u02EE]`;
const COM_DDD = new RegExp(String.raw`(?<![\d.,/\-])(?:\+\s?55${S})?(?:${ABRE}\s?0?\d{2}\s?[)\uE000-\uF8FF\u02EE]|0?\d{2})${S}(?:9${S})?\d{4}${S}\d{4}(?![\d/]|[.,-]\d)`, "g");
const SEM_DDD = /(?<![\d.,/-]|\d\s)(?:9\s?)?[2-9]\d{3}[-–—‐\uE000-\uF8FF\u02EE]\n?\d{4}(?![\d/]|[.,-]\d)/g;
const GRATIS = new RegExp(String.raw`(?<!\d)(?:0[3589]00${S}\d{3}${S}\d{3,4}|400[34]${S}\d{4})(?!\d)`, "g");
const DE_FORA = new RegExp(String.raw`\+\s?\d{1,3}(?:${S}\(?\d{1,5}\)?){2,6}(?!\d)`, "g");
const COM_ROTULO = /(?<=\b(?:tel|telefones?|fones?|cel|celular(?:es)?|whatsapp|whats|zap|ramal|recados?|ligar para|ligue para|ligue)\b[^\p{L}\d]{0,8})\(?\d[\d\s().\-–]{6,18}\d(?!\d)/gu;
const NAO_E_TELEFONE = /(?:\b(?:n|numero|lote|serie|conta|codigo|protocolo|pedido|nota|processo|modelo|matricula|agencia|contrato|inscricao|registro|rg|cep|cnpj)\b[^\p{L}\d]{0,6}|\bn[º°]\s?)$/u;
/** "2025-2026" e "3000-4000". */
const daAoutro = (s: string) => /(?:19|20)\d\d\D{1,3}(?:19|20)\d\d$/.test(s) || /(?<!\d)\d\d00\D\d\d00$/.test(s);

function* telefones({ texto, simples }: Folha): Generator<Pedaco> {
  const antes = (de: number) => simples.slice(Math.max(0, de - 24), de);
  for (const { 0: s, index: de } of texto.matchAll(COM_DDD)) {
    const digitos = SO_DIGITOS(s).replace(/^55(?=\d{10})/, "").replace(/^0/, "");
    const [ddd, numero] = [digitos.slice(0, 2), digitos.slice(2)];
    const existe = numero.length === 9 ? numero[0] === "9" : /^[2-59]/.test(numero);
    // Dez dígitos corridos podem ser qualquer coisa.
    const corrido = digitos.length === 10 && !/\D/.test(s);
    if (DDDS.has(ddd) && existe && !corrido && !daAoutro(s) && !NAO_E_TELEFONE.test(antes(de))) yield { de, ate: de + s.length };
  }
  for (const { 0: s, index: de } of texto.matchAll(SEM_DDD)) {
    const digitos = SO_DIGITOS(s);
    if ((digitos.length === 9 || /^[2-59]/.test(digitos)) && !daAoutro(s) && !NAO_E_TELEFONE.test(antes(de))) yield { de, ate: de + s.length };
  }
  for (const { 0: s, index: de } of texto.matchAll(GRATIS)) yield { de, ate: de + s.length };
  for (const { 0: s, index: de } of texto.matchAll(DE_FORA)) if (/^\d{8,15}$/.test(SO_DIGITOS(s))) yield { de, ate: de + s.length };
  for (const { 0: s, index: de } of simples.matchAll(COM_ROTULO)) if (/^\d{8,13}$/.test(SO_DIGITOS(s)) && !/[\t\f]/.test(s)) yield { de, ate: de + s.length };
}

// ─── os endereços ───────────────────────────────────────────────────────────────────────────────────────────────────

/** O espaço dentro de um dado: não o vão de uma tabela, nem o fim de um assunto. */
const E = "[ \\n]";
const PATENTE = "(?:Dra?|Cel|Gal|Gen|Pe|Profa?|Eng|Sta|Sto|S|Mal|Cap|Ten|Des|Dep|Sen|Pres|Min|Alm|Brig|Maj|Sgt|D|Ver|[A-Z])\\.";
const MAIUSCULA = String.raw`(?:${PATENTE}|\p{Lu}[\p{L}\d'’\-]*|\d{1,4}(?!\d|[.,-]\d))`;
const NOME_DE_RUA = String.raw`(?:(?:d[aeo]s?|e)${E}){0,2}${MAIUSCULA}(?:${E}(?:(?:d[aeo]s?|e|a|o)${E}){0,2}${MAIUSCULA}){0,5}`;
const VIA = String.raw`(?:[Rr]ua|RUA|[Aa]venida|AVENIDA|Av\.?|AV\.?|[Tt]ravessa|TRAVESSA|Trav\.|Tv\.|[Aa]lameda|ALAMEDA|[Pp]raça|PRAÇA|Pça\.?|[Rr]odovia|RODOVIA|Rod\.|Estrada|ESTRADA|Estr?\.|Ladeira|LADEIRA|Beco|BECO|Viela|VIELA|Servidão|Largo(?=${E}d[aeo]s?${E}))`;
/** Estas só valem com um número: "R. Prado" pode ser alguém, e "Quadra" é também a de esportes. */
const VIA_COM_NUMERO = String.raw`(?:R\.|Al\.|Quadra|QUADRA|Qd\.?|Q\.|SQN|SQS|SHIN|SHIS|Loteamento|Linha|Sítio|Chácara|Fazenda|Colônia|Lote(?=.\d{1,3}(?!\d)))`;
const NUMERO = String.raw`(?:${E}?,${E}?|${E}[-–]${E}|${E})(?:(?:n[º°.o]{0,2}|N[º°.O]{0,2}|número|km|KM|Km)${E}?)?(?:\d{1,5}(?:[.-]\d{1,3})?(?:${E}?[A-Za-z])?(?![\p{L}\d])|s\/n[º°]?|S\/N[º°]?)`;
const COMPLEMENTO = String.raw`(?:[Aa]pto\.?|[Aa]partamento|[Aa]p\.?|[Bb]loco|[Bb]l\.?|[Cc]asa|[Ss]ala|[Cc]onjunto|[Cc]onj\.?|[Cc]j\.?|[Aa]ndar|[Ll]ote|[Qq]uadra|[Ll]oja|[Tt]orre|[Kk]m|[Ff]undos|[Tt]érreo|[Ss]obrado|\d{1,2}\.?[º°]${E}(?:[Aa]ndar|[Ee]sq\.?|[Dd]ir\.?|[Dd]to\.?|[Ff]rente))(?:${E}[\p{Lu}\d][\p{L}\d\-]{0,4}(?![\p{L}\d]))?`;
const CEP = String.raw`(?:CEP:?${E}?)?\d{2}\.?\d{3}-${E}?\d{3}(?!\d)`;
const DEPOIS = String.raw`(?:${E}?[,/]${E}?|${E}[-–]${E}|${E}(?=CEP))(?:${CEP}|[Bb]airro${E}${NOME_DE_RUA}|${COMPLEMENTO}|(?:(?:em|no|na)${E})?${NOME_DE_RUA})`;
const ENDERECO = new RegExp(String.raw`(?<![\p{L}\d])(?:${VIA}${E}${NOME_DE_RUA}(?:${NUMERO})?|${VIA_COM_NUMERO}${E}(?:${NOME_DE_RUA})(?:${NUMERO})?)(?:${DEPOIS})*`, "gu");
const SO_CEP = new RegExp(String.raw`(?<![\d.-])(?:CEP:?${E}?\d{8}|${CEP})(?!\d)`, "g");
const COM_O_ROTULO = /(?<=(?:endereco|residencia|logradouro)(?: completo| residencial)?\s?:\s?)[^\t\f\n;]{6,120}/g;

function* enderecos({ texto, simples }: Folha): Generator<Pedaco> {
  for (const { 0: s, index: de } of texto.matchAll(ENDERECO)) {
    if (new RegExp(`^${VIA_COM_NUMERO}`, "u").test(s) && !/\d/.test(s)) continue;
    yield { de, ate: de + semOQueNaoE(s) };
  }
  for (const { 0: s, index: de } of texto.matchAll(SO_CEP)) yield { de, ate: de + s.length };
  for (const { 0: s, index: de } of simples.matchAll(COM_O_ROTULO)) yield { de, ate: de + s.trimEnd().length };
}

/** O endereço acaba onde começa o nome de alguém, ou outro campo do papel. */
function semOQueNaoE(endereco: string): number {
  const partes = [...endereco.matchAll(/[ \n]?[,/][ \n]?|[ \n][-–][ \n]/g)];
  for (const [i, { index, 0: separa }] of partes.entries()) {
    const parte = semAcento(endereco.slice(index + separa.length, partes[i + 1]?.index)).split(/[ \n]/);
    if (NOMES.has(parte[0]!) && parte.length > 1 && !DE_LUGAR.has(parte[0]!)) return index;
  }
  const outroCampo = [...endereco.matchAll(/\n([\p{L}]+)/gu)].find((m) => NUNCA.has(semAcento(m[1]!)) && !LIGAM.has(semAcento(m[1]!)));
  return endereco.slice(0, outroCampo?.index).replace(/[ .\n-]+$/, "").length;
}

// ─── os nomes ───────────────────────────────────────────────────────────────────────────────────────────────────────

const PALAVRA_DE_NOME = String.raw`(?:d['’])?\p{Lu}(?:[\p{L}]|['’](?=\p{L}))*(?:-\p{L}+)*`;
const SEQUENCIA = new RegExp(
  String.raw`(?<![\p{L}\d@])(?:${PALAVRA_DE_NOME})(?:(?:(?:(?<=(?<!\p{L})\p{Lu}\p{Ll}?)\.)?[ ]|\n|\f(?=\p{Lu}[\p{L}'’]+,))(?:(?:${[...LIGAM].join("|")}|${[...LIGAM].join("|").toUpperCase()}|e(?=[ \n]\p{Lu}))[ \n]){0,2}(?:${PALAVRA_DE_NOME}))*`,
  "gu",
);
const TRATAMENTO = /(?:\b(?:sr|sra|srta|dr|dra|prof|profa|exmo|exma|ilmo|ilma)\.?(?:\(a\))?|\b(?:dona|seu|senhora?|doutora?|professora?|tia|tio|vovo|comadre|compadre))[ \n]$/;
const ROTULO = /(?:^|[^\p{L}])(?:nome(?: completo| social| d[aeo]s? \p{L}+)?|mae|pai|filiacao|locadora?|locatari[oa]|paciente|cliente|alun[oa]|responsavel|titular|contratante|contratad[oa]|testemunhas?|beneficiari[oa]|funcionari[oa]|empregad[oa]|professora?|medic[oa]|inquilin[oa]|fiadora?|vendedora?|compradora?|remetente|destinatari[oa]|hospede|proprietari[oa]|outorgante|outorgad[oa]|assinado(?: por)?|assinatura|motorista|passageir[oa]|favorecid[oa]|requerente|declarante|para|de|contato|aos cuidados de|a\/c)(?:\([ao]s?\))?\s?:\s?$/u;
const PEDE_NOME = /\b(?:tratar com|falar com|fale com|procurar por|avisar|me chamo|chama-se|meu nome e|assinado por|filh[oa] de|casad[oa] com|viuv[oa] de|aos cuidados de|recebi(?:do|da)? d[aeo]|pag[ou] a|autorizo|nomeio|agradeco a[o]?|eu,)[ \n]$/;
const E_DE_GENTE = /^,?[ \n](?:brasileir|portugues|estrangeir|solteir|casad|divorciad|viuv|portador|inscrit|nascid|filh[oa] de|residente|morador|domiciliad|maior(?:,| de)|menor de|doravante|cpf|rg\b|c\.\s?p\.\s?f|\(?cpf)/;

/** `ocupados`: o que já se sabe que é outra coisa. O nome de uma rua não é o de alguém. */
function nomes({ texto, simples }: Folha, ocupados: readonly Pedaco[]): Pedaco[] {
  const certos: Pedaco[] = [];
  let talvez: Pedaco[] = [];
  let livre = texto;
  for (const { de, ate } of ocupados) livre = livre.slice(0, de) + "\t".repeat(ate - de) + livre.slice(ate);
  for (const { 0: s, index } of livre.matchAll(SEQUENCIA)) {
    for (const p of partir(s)) {
      const [de, ate] = [index + p.de, index + p.ate];
      const palavras = [...simples.slice(de, ate).matchAll(/[\p{L}'’-]+/gu)].map((m) => ({ texto: m[0], de: de + m.index, ate: de + m.index + m[0].length }));
      const antes = simples.slice(Math.max(0, de - 40), de);
      const depois = simples.slice(ate, ate + 24);
      // "Escola Estadual João Prado" é uma escola, e não o João.
      const lugar = palavras.findIndex((w) => DE_LUGAR.has(w.texto));
      const nome = palavras.findIndex((w) => NOMES.has(w.texto.split("-")[0]!));
      if (lugar >= 0 && (nome < 0 || lugar < nome)) continue;
      const chamado = TRATAMENTO.test(antes) || ROTULO.test(antes) || PEDE_NOME.test(antes);
      const grande = palavras.filter((w) => !LIGAM.has(w.texto)).length > 1;
      if (chamado || (grande && E_DE_GENTE.test(depois))) certos.push({ de, ate });
      else if (grande && palavras.slice(1).some((w) => SOBRENOMES.has(w.texto)) && !palavras.some((w) => NAO_E_GENTE.has(w.texto)) && nome < 0) certos.push({ de, ate });
      else if (nome >= 0 && (palavras.length - nome > 1 || !TAMBEM_OUTRA_COISA.has(palavras[nome]!.texto))) certos.push({ de: palavras[nome]!.de, ate });
      else if (lugar < 0 && !palavras.some((w) => NAO_E_GENTE.has(w.texto))) talvez.push({ de, ate });
    }
  }
  // "Genésio, Hortênsia e Baltazar": quem está numa lista de nomes também é um.
  const juntos = (a: Pedaco, b: Pedaco) => /^(?:,| e)[ \n]$/.test(texto.slice(a.ate, b.de));
  for (let entrou = true; entrou; ) {
    const novos = talvez.filter((t) => certos.some((c) => juntos(c, t) || juntos(t, c)));
    certos.push(...novos);
    talvez = talvez.filter((t) => !novos.includes(t));
    entrou = novos.length > 0;
  }
  return certos;
}

/** Uma sequência de maiúsculas pode ter mais de um assunto: "LOCADORA Helena Duarte", "Ana e Bruno", uma lista. */
function partir(s: string): Pedaco[] {
  const palavras = [...s.matchAll(/[^ \n\f]+/g)].map((m) => ({ de: m.index, ate: m.index + m[0].length, texto: semAcento(m[0]).replace(/\.$/, ""), maiuscula: m[0].length > 2 && m[0] === m[0].toUpperCase() }));
  const partes: Pedaco[] = [];
  let parte: typeof palavras = [];
  const fecha = () => {
    while (parte.length && LIGAM.has(parte.at(-1)!.texto)) parte.pop();
    while (parte.length && LIGAM.has(parte[0]!.texto)) parte.shift();
    if (parte.length) partes.push({ de: parte[0]!.de, ate: parte.at(-1)!.ate });
    parte = [];
  };
  for (const [i, p] of palavras.entries()) {
    const anterior = parte.findLast((w) => !LIGAM.has(w.texto));
    const cheias = parte.filter((w) => !LIGAM.has(w.texto)).length;
    const outraLinha = i > 0 && s.slice(palavras[i - 1]!.ate, p.de).match(/[\n\f]/) !== null;
    if (p.texto === "e") {
      // "Ana Costa e Silva" é uma pessoa; "Ana Costa e Bruno Lima", duas.
      const seguinte = palavras[i + 1];
      if (cheias < 2 || !seguinte || NOMES.has(seguinte.texto)) fecha();
      else parte.push(p);
      continue;
    }
    // Numa lista, cada linha é um nome.
    if (outraLinha && cheias > 1 && NOMES.has(p.texto)) fecha();
    if (anterior && !LIGAM.has(p.texto) && anterior.maiuscula !== p.maiuscula && p.texto.length > 2 && anterior.texto.length > 2) fecha();
    if (NUNCA.has(p.texto) && !LIGAM.has(p.texto)) fecha();
    else parte.push(p);
  }
  fecha();
  return partes;
}

// ─── tudo junto ─────────────────────────────────────────────────────────────────────────────────────────────────────

const toca = (a: Pedaco, b: Pedaco) => a.de < b.ate && b.de < a.ate;

/** Os achados de um PDF inteiro, na ordem em que aparecem. Nenhum fica por cima de outro. */
export function achar(folhas: readonly Folha[]): Achado[] {
  const daFolha: Achado[][] = folhas.map(() => []);
  const por = (pagina: number, tipo: Tipo, p: Pedaco) => {
    const juntos = daFolha[pagina]!.filter((a) => toca(a, p));
    if (juntos.some((a) => a.tipo !== tipo || (a.de <= p.de && a.ate >= p.ate))) return;
    // Duas regras viram o mesmo dado: fica o pedaço maior.
    const de = Math.min(p.de, ...juntos.map((a) => a.de));
    const ate = Math.max(p.ate, ...juntos.map((a) => a.ate));
    daFolha[pagina] = daFolha[pagina]!.filter((a) => !juntos.includes(a));
    daFolha[pagina]!.push({ tipo, pagina, de, ate });
  };
  for (const [i, folha] of folhas.entries()) {
    for (const p of emails(folha)) por(i, "email", p);
    for (const p of cpfs(folha)) por(i, "cpf", p);
    for (const p of telefones(folha)) por(i, "telefone", p);
    for (const p of enderecos(folha)) por(i, "endereco", p);
    for (const p of nomes(folha, daFolha[i]!)) por(i, "nome", p);
  }
  // O que se reconheceu num lugar vale nos outros, escrito de outro jeito ou sem nada em volta que o denuncie.
  const dados = new Map<string, Tipo>();
  for (const a of daFolha.flat()) {
    const texto = folhas[a.pagina]!.simples.slice(a.de, a.ate);
    dados.set(a.tipo === "telefone" ? (/(?:9\D?)?\d{4}\D{0,3}\d{4}$/.exec(texto)?.[0] ?? texto) : texto, a.tipo);
  }
  const partesDeNomes = new Set([...dados].filter(([, tipo]) => tipo === "nome").flatMap(([nome]) => nome.split(/[ \n]/)).filter((p) => p.length > 2 && !LIGAM.has(p) && !NUNCA.has(p) && !DE_LUGAR.has(p)));
  for (const [i, folha] of folhas.entries()) {
    for (const [texto, tipo] of dados) for (const p of procurar(folha, texto)) por(i, tipo, p);
    for (const { index: de, 0: s } of folha.texto.matchAll(/(?<![\p{L}\d])\p{Lu}[\p{L}'’-]*/gu)) {
      const palavra = semAcento(s);
      const p = { de, ate: de + s.length };
      const certa = !(TAMBEM_OUTRA_COISA.has(palavra) || SOBRENOME_COMUM.has(palavra)) || !comecaFrase(folha.texto, de);
      if (partesDeNomes.has(palavra) && certa && !daFolha[i]!.some((a) => toca(a, p))) por(i, "nome", p);
    }
  }
  return daFolha.flatMap((achados) => achados.sort((a, b) => a.de - b.de));
}

/** Ali a maiúscula não diz nada: "Prado verde" e "Reis da casa". */
const comecaFrase = (texto: string, i: number) => i === 0 || /[.!?:\f][ \n\f]*$/.test(texto.slice(Math.max(0, i - 3), i));
