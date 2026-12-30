// Nenhuma palavra some calada: o que conta como texto do Word, e quando falta mesmo.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Pacote } from "./pacote.ts";
import { palavrasDoWord, palavrasSumidas } from "./palavras.ts";
import { docx, nota, p, secao, t } from "./prova/fazer.ts";
import { queWordE } from "./que-word-e.ts";

const doWord = (bytes: Uint8Array) => [...palavrasDoWord(new Pacote(bytes)).texto.keys()].sort();
const campo = (codigo: string, resultado: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${codigo}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${t(resultado)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

it("só conta o que se lê no papel", () => {
  const corpo =
    p(`${t("Fica")}<w:del>${t("apagada")}</w:del><w:ins>${t(" posta")}</w:ins>${t(" escondida", "<w:vanish/>")}`) +
    p(`${campo("DATE \\@ d", "amanhã")}${campo("REF x", "referência")}${campo("PAGE", "77")}`) +
    p(`${t("chamou")}${nota(2)}`);
  const refs = '<w:headerReference w:type="default" r:id="h1"/><w:headerReference w:type="first" r:id="h2"/>';
  const bytes = docx(corpo, { notas: ["sozinha", "chamada"], secao: secao(400, 400, 50, "", refs), ligadas: { h1: { tipo: "header", corpo: p("timbre") }, h2: { tipo: "header", corpo: p("nunca") } } });
  expect(doWord(bytes)).toEqual(["chamada", "chamou", "fica", "posta", "referência", "timbre"]);
});

it("acha a que falta, e não se engana com a partida no fim da linha nem com o acento solto", () => {
  const bytes = docx(p("Comprei pão, pão e um guarda-chuva. É assim: extraordinário."));
  const inteiro = "Comprei pão, pão e um guarda-\nchuva. E\u0301 assim: extra\nordinário.";
  expect(palavrasSumidas(bytes, [inteiro], true)).toEqual([]);
  expect(palavrasSumidas(bytes, ["Comprei pão, pão e um guarda-chuva. ", "É assim:"], true)).toEqual(["extraordinário"]);
  // Uma das duas vezes: no caminho do leitor, falta; no do Word, basta que esteja em algum lugar.
  const umaSo = [inteiro.replace("pão, ", "")];
  expect(palavrasSumidas(bytes, umaSo, true)).toEqual(["pão"]);
  expect(palavrasSumidas(bytes, umaSo, false)).toEqual([]);
});

it("reconhece o Word pelo que há dentro, e não pelo nome", () => {
  const prova = (nome: string) => queWordE(new Uint8Array(readFileSync(`testes/words/${nome}`)));
  expect(["oficio.docx", "do-google-docs.docx", "antigo.doc", "com-senha.docx"].map(prova)).toEqual(["docx", "docx", "doc", "com-senha"]);
  expect(queWordE(new TextEncoder().encode("oi, sou um texto"))).toBe("nenhum");
  expect(queWordE(new Uint8Array())).toBe("nenhum");
  expect(queWordE(new Uint8Array(readFileSync("testes/pdfs/horta.pdf")))).toBe("nenhum");
});
