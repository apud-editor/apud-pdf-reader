// As palavras de cada situação, com o que a oficina respondeu de cada PDF de prova (testes/contratos/assinaturas.json).
import { expect, it } from "vitest";
import contrato from "../../testes/contratos/assinaturas.json" with { type: "json" };
import type { Assinatura } from "../ponte/assinaturas.ts";
import { dizer, dizerQuando, type Linha } from "./dizer.ts";

const de = contrato as unknown as Record<string, Assinatura[]>;
const naHora = (a: Assinatura, quando = "2027-01-04T11:42:10"): Assinatura => ({ ...a, quando: a.quando && quando });
const JOANA = naHora(de.govbr![0]!);
const HELENA = naHora(de.icp![0]!, "2027-01-05T09:10:00");

const escrita = (l: Linha) => ("certo" in l ? `✓ ${l.certo}` : `${l.conferir} | ${l.porque}`);
/** Tudo o que se lê, na ordem: o botão e, embaixo, a janelinha. */
function ler(...assinaturas: Assinatura[]) {
  const s = dizer(assinaturas)!;
  return [s.nome, ...(s.doPdf ? [escrita(s.doPdf)] : []), ...s.assinaturas.flatMap((a) => [a.titulo, ...(a.quando ? [a.quando] : []), ...a.linhas.map(escrita)])];
}

const NAO_E = "O que você vê pode não ser o que foi assinado.";
const QUANDO = "4 de janeiro de 2027, às 11h42";
const DEPOIS = "5 de janeiro de 2027, às 9h10";

it("uma assinatura, tudo certo", () => {
  expect(ler(JOANA)).toEqual(["Assinado", "Joana Prates assinou", QUANDO, "✓ O PDF não mudou depois da assinatura", "✓ A assinatura foi feita na conta gov.br de Joana Prates"]);
  expect(ler(HELENA)).toEqual(["Assinado", "Helena Duarte Pires assinou", DEPOIS, "✓ O PDF não mudou depois da assinatura", "✓ A assinatura foi feita com o certificado ICP-Brasil de Helena Duarte Pires"]);
});

it("o PDF mudou depois da assinatura", () => {
  const mudou = `O PDF mudou depois da assinatura | ${NAO_E}`;
  expect(ler(naHora(de.trocado![0]!))).toEqual(["Assinado: vale conferir", "Joana Prates assinou", `${QUANDO}, pelo gov.br`, mudou]);
  expect(ler(naHora(de["icp-dss-e-nota"]![0]!))).toEqual(["Assinado: vale conferir", "Helena Duarte Pires assinou", `${QUANDO}, com certificado ICP-Brasil`, mudou]);
});

const SEM_CONFIRMAR = "Não deu para confirmar quem assinou";
it.each([
  ["solta", "Joana Prates", "Esta assinatura não foi feita pelo gov.br nem com certificado da ICP-Brasil."],
  ["de-outra-autoridade", "Helena Duarte Pires", "O certificado diz ser da ICP-Brasil, mas o leitor não sabe conferir a autoridade que o emitiu."],
  ["vencida", "Joana Prates", "O certificado não valia na data desta assinatura."],
])("não se sabe quem: %s", (qual, nome, porque) => {
  expect(ler(naHora(de[qual]![0]!))).toEqual(["Assinado: vale conferir", nome, QUANDO, "✓ O PDF não mudou depois da assinatura", `${SEM_CONFIRMAR} | ${porque}`]);
});

it("quando não dá para saber se o PDF mudou, não se diz nada disso", () => {
  expect(ler(de.sha1![0]!)).toEqual(["Assinado: vale conferir", "Assinatura sem nome", ...(de.sha1![0]!.quando ? [dizerQuando(de.sha1![0]!.quando)] : []), `${SEM_CONFIRMAR} | O leitor não sabe conferir este tipo de assinatura.`]);
  expect(ler(de["conta-trocada"]![0]!)).toEqual(["Assinado: vale conferir", "Assinatura sem nome", `${SEM_CONFIRMAR} | Esta assinatura está estragada ou foi forjada.`]);
  expect(ler(de.embrulho![0]!)).toEqual(["Assinado: vale conferir", "Assinatura sem nome", `O PDF mudou depois da assinatura | ${NAO_E}`, `${SEM_CONFIRMAR} | Esta assinatura está estragada ou foi forjada.`]);
});

const NA_CONTA = "✓ A assinatura foi feita na conta gov.br de Joana Prates";
const NO_CERTIFICADO = "✓ A assinatura foi feita com o certificado ICP-Brasil de Helena Duarte Pires";
it("várias", () => {
  const duas = (qual: string) => [naHora(de[qual]![0]!), naHora(de[qual]![1]!, "2027-01-05T09:10:00")] as const;
  const pessoas = ["Joana Prates", QUANDO, NA_CONTA, "Helena Duarte Pires", DEPOIS, NO_CERTIFICADO];
  expect(ler(...duas("duas"))).toEqual(["2 assinaturas", "✓ O PDF não mudou depois das assinaturas", ...pessoas]);
  expect(ler(...duas("tapado-entre-duas"))).toEqual(["2 assinaturas: vale conferir", `O PDF mudou depois da assinatura de Joana Prates | ${NAO_E}`, ...pessoas]);
  expect(ler(...duas("tapado-depois-de-duas"))).toEqual(["2 assinaturas: vale conferir", `O PDF mudou depois das assinaturas | ${NAO_E}`, ...pessoas]);
  const solta = { ...HELENA, quem: null, porque: "desconhecido" as const };
  expect(ler(JOANA, solta)).toEqual([
    "2 assinaturas: vale conferir",
    "✓ O PDF não mudou depois das assinaturas",
    ...["Joana Prates", QUANDO, NA_CONTA, "Helena Duarte Pires", DEPOIS],
    `${SEM_CONFIRMAR} | Esta assinatura não foi feita pelo gov.br nem com certificado da ICP-Brasil.`,
  ]);
  // De uma delas não se sabe se o PDF mudou: do PDF inteiro não se diz nada.
  expect(ler(...duas("govbr-e-curva-521")).slice(0, 2)).toEqual(["2 assinaturas: vale conferir", "Joana Prates"]);
});

it("quem assinou duas vezes, ou sem nome: diz qual pela ordem", () => {
  const mudou = { ...JOANA, mudou: true };
  const doPdf = (...a: Assinatura[]) => dizer(a)!.doPdf;
  expect(doPdf(mudou, JOANA)).toEqual({ conferir: "O PDF mudou depois da primeira assinatura", porque: NAO_E });
  expect(doPdf(mudou, { ...mudou, nome: "" }, HELENA)).toEqual({ conferir: "O PDF mudou depois da segunda assinatura", porque: NAO_E });
  expect(doPdf(mudou, { ...HELENA, mudou: true }, JOANA)).toEqual({ conferir: "O PDF mudou depois da assinatura de Helena Duarte Pires", porque: NAO_E });
});

it("um certificado bom, sem nome nenhum: não se diz “de” ninguém", () => {
  expect(ler({ ...JOANA, nome: "" }).slice(-1)).toEqual(["✓ A assinatura foi feita na conta gov.br"]);
});

it("nenhuma certeza vira tudo certo: só com todas confirmadas e o PDF igual", () => {
  for (const [nome, todas] of Object.entries(de)) {
    const certo = todas.every((a) => a.quem && a.porque === null && a.mudou === false);
    expect([nome, dizer(todas)!.valeConferir], nome).toEqual([nome, !certo]);
    expect(dizer(todas)!.nome.endsWith(": vale conferir"), nome).toBe(!certo);
  }
  expect(dizer([])).toBeNull();
});

it("a data e a hora", () => {
  expect(dizerQuando("2027-01-04T14:00:00")).toBe("4 de janeiro de 2027, às 14h");
  expect(dizerQuando("2027-03-01T01:05:00")).toBe("1º de março de 2027, à 1h05");
  expect(dizerQuando("2027-03-01T00:30:00")).toBe("1º de março de 2027, à 0h30");
  expect([dizerQuando(null), dizerQuando("ontem")]).toEqual(["", ""]);
});
