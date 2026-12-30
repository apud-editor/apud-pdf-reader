// @vitest-environment node
// A escolha do caminho, e o que a pessoa fica sabendo. As páginas em si são testadas em src/conversor/word; o Word e a
// impressão do Windows, na oficina (Rust).
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Folhas } from "../../conversor/word/index.ts";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { motorDosTestes } from "../../leitura/motor/para-testes.ts";
import { pdfDeFolhas } from "../../ponte/imagens-em-pdf-de-mentira.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import type { ConversorDoWord } from "../../ponte/word-em-pdf.ts";
import type { ArquivoDoTrabalho } from "../molde/tipos.ts";
import { dasFaltas, dasLetras, dasPalavras, PODE_SAIR_DIFERENTE, PODEM_SAIR_DIFERENTES } from "./conferir.ts";
import { molde } from "./molde.ts";

const jpg = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), largura: 1, altura: 1 };
const pdf = (paginas: number, texto: string) => pdfDeFolhas(Array.from({ length: paginas }, () => ({ largura: 595, altura: 842, imagem: { x: 0, y: 0, largura: 595, altura: 842 }, jpg, texto }))) as Uint8Array<ArrayBuffer>;
const folhas = (paginas: number, mais: Partial<Folhas> = {}): Folhas => ({ html: "", recursos: [], tamanhos: Array(paginas).fill({ largura: 595, altura: 842 }), temMais: false, faltas: [], letras: [], ...mais });

let motor: MotorDeTela;
beforeAll(async () => void (motor = await motorDosTestes()));
beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));

/** `doWord`: o que o Word da pessoa faz com cada arquivo. Sem ele, ela não o tem. */
function programa({ doWord, doLeitor = () => folhas(2), impressas = 2 }: { doWord?: (caminho: string) => { cortou?: boolean } | never; doLeitor?: () => Folhas; impressas?: number }) {
  const pedidos: string[] = [];
  const fechar = vi.fn();
  const conversor: ConversorDoWord = {
    temWord: async () => !!doWord,
    abrir: async () => ({
      async peloWord(caminho) {
        pedidos.push(`Word: ${caminho}`);
        return { cortou: false, ...doWord!(caminho), pdf: pdf(3, "feito pelo Word") };
      },
      async imprimir() {
        pedidos.push("leitor");
        return pdf(impressas, "feito pelo leitor");
      },
      fechar,
    }),
  };
  const palavras = vi.fn(async (_bytes: Uint8Array, _paginas: string[], _cadaVez: boolean): Promise<string[]> => []);
  return { pedidos, fechar, palavras, ferramenta: molde({ motor, conversor, emFolhas: async () => doLeitor(), palavrasQueFaltam: palavras }) };
}

const original = new Uint8Array([1, 2, 3]);
function converter(ferramenta: ReturnType<typeof molde>, nomes: string[], parar = new AbortController().signal) {
  const arquivos = nomes.map((nome): ArquivoDoTrabalho => ({ nome, caminho: `C:\\Casa\\${nome}`, paginas: [1], total: 1, perdidas: [], ler: async () => original.slice().buffer, medidas: () => Promise.reject(new Error("não se usa")) }));
  const andou: number[] = [];
  return { andou, feito: ferramenta.trabalho({ arquivos, opcoes: {}, andar: (n) => void andou.push(n), parar, entregar: () => Promise.reject(new Error("não entrega aos poucos")) }) };
}
const deu = (motivo: ErroDaOficina["motivo"]) => () => {
  throw new ErroDaOficina(motivo);
};

it("com o Word, quem faz é ele, e não há o que conferir", async () => {
  const { ferramenta, pedidos, fechar, palavras } = programa({ doWord: () => ({}) });
  const { feito, andou } = converter(ferramenta, ["Pão.docx"]);
  const { arquivos, conferir, legenda } = await feito;
  expect(pedidos).toEqual(["Word: C:\\Casa\\Pão.docx"]);
  expect(arquivos).toHaveLength(1);
  expect(conferir).toEqual([]);
  expect(legenda!("Documentos › Casa")).toBe("3 páginas, em Documentos › Casa");
  expect(palavras.mock.calls[0]!.slice(1)).toEqual([Array(3).fill("feito pelo Word\n"), false]);
  // Um arquivo só não se conta.
  expect(andou).toEqual([]);
  expect(fechar).toHaveBeenCalledOnce();
});

it("sem o Word, ou quando ele falha, quem faz é o leitor, e a pessoa fica sabendo", async () => {
  for (const doWord of [undefined, deu("caiu"), deu("outro"), deu("demorou")]) {
    const { ferramenta, pedidos, palavras } = programa({ doWord });
    const { conferir, legenda } = await converter(ferramenta, ["Pão.docx"]).feito;
    expect(pedidos.at(-1)).toBe("leitor");
    expect(conferir).toEqual([{ texto: PODE_SAIR_DIFERENTE }]);
    expect(legenda!("Casa")).toBe("2 páginas, em Casa");
    expect(palavras.mock.calls[0]![2]).toBe(true);
  }
});

it("um Word que travou não faz os outros arquivos esperarem por ele", async () => {
  const { ferramenta, pedidos } = programa({ doWord: deu("demorou") });
  const { feito, andou } = converter(ferramenta, ["A.docx", "B.docx"]);
  await feito;
  expect(pedidos).toEqual(["Word: C:\\Casa\\A.docx", "leitor", "leitor"]);
  expect(andou).toEqual([0, 1, 1, 2]);
  const outro = programa({ doWord: deu("outro") });
  await converter(outro.ferramenta, ["A.docx", "B.docx"]).feito;
  expect(outro.pedidos.filter((x) => x.startsWith("Word"))).toHaveLength(2);
});

it("diz o que faltou, de que arquivo é, e uma vez só o que vale para todos", async () => {
  const doLeitor = () => folhas(2, { faltas: [{ qual: "grafico", quantas: 2, paginas: [1, 2] }], letras: ["Montserrat"] });
  const { ferramenta, palavras } = programa({ doLeitor });
  palavras.mockResolvedValueOnce(["forno"]);
  const { conferir, legenda } = await converter(ferramenta, ["A.docx", "B.docx"]).feito;
  const resto = [{ texto: "Os gráficos não apareceram", paginas: [1, 2] }, { texto: "A letra Montserrat foi trocada por uma parecida" }];
  expect(conferir).toEqual([
    { texto: PODEM_SAIR_DIFERENTES },
    { texto: "A palavra “forno” não apareceu no PDF", arquivo: "A" },
    ...resto.map((r) => ({ ...r, arquivo: "A" })),
    ...resto.map((r) => ({ ...r, arquivo: "B" })),
  ]);
  expect(legenda).toBeUndefined();
  // Só um dos dois pelo leitor: diz de qual é. E o Word que não achou uma figura de fora também conta.
  const misto = programa({ doWord: (c) => (c.includes("B.") ? deu("outro")() : { cortou: true }) });
  expect((await converter(misto.ferramenta, ["A.docx", "B.docx"]).feito).conferir).toEqual([
    { texto: "Uma figura que o arquivo busca na internet não apareceu", arquivo: "A" },
    { texto: PODE_SAIR_DIFERENTE, arquivo: "B" },
  ]);
});

it("o .doc antigo só se faz pelo Word, e a senha é a pessoa quem tira", async () => {
  const antigo = programa({ doWord: deu("outro") });
  await expect(converter(antigo.ferramenta, ["Ata.doc"]).feito).rejects.toThrow("O Word não conseguiu converter “Ata”.");
  expect(antigo.pedidos).not.toContain("leitor");
  expect(antigo.fechar).toHaveBeenCalledOnce();
  const senha = programa({ doWord: deu("pede-senha") });
  await expect(converter(senha.ferramenta, ["Ata.docx"]).feito).rejects.toThrow("Este arquivo do Word tem senha. Tire a senha no Word e tente de novo.");
  // As palavras de um .doc não se sabem ler.
  const { ferramenta, palavras } = programa({ doWord: () => ({}) });
  await converter(ferramenta, ["Ata.DOC"]).feito;
  expect(palavras).not.toHaveBeenCalled();
});

it("um PDF com páginas a menos não sai", async () => {
  await expect(converter(programa({ impressas: 1 }).ferramenta, ["Pão.docx"]).feito).rejects.toThrow("O PDF novo saiu com defeito");
});

it("quem cancela não cai no outro caminho", async () => {
  const parar = new AbortController();
  const { ferramenta, pedidos, fechar } = programa({
    doWord: () => {
      parar.abort();
      return deu("cancelou")();
    },
  });
  await expect(converter(ferramenta, ["Pão.docx"], parar.signal).feito).rejects.toThrow("aborted");
  expect(pedidos).toEqual(["Word: C:\\Casa\\Pão.docx"]);
  expect(fechar).toHaveBeenCalledOnce();
});

it("as frases, no singular e no plural", () => {
  expect(dasPalavras([])).toEqual([]);
  expect(dasPalavras(["a", "b", "c"])[0]!.texto).toBe("As palavras “a”, “b” e “c” não apareceram no PDF");
  expect(dasPalavras(["a", "b", "c", "d", "e", "f"])[0]!.texto).toBe("6 palavras não apareceram no PDF, como “a”, “b” e “c”");
  expect(dasLetras(["Lora", "Inter"])[0]!.texto).toBe("As letras Lora e Inter foram trocadas por parecidas");
  expect(dasFaltas([{ qual: "numero", quantas: 2, paginas: [1, 3] }])).toEqual([{ texto: "Os números automáticos não apareceram", paginas: [1, 3] }]);
  expect(dasFaltas([{ qual: "desenho", quantas: 1, paginas: [4] }, { qual: "figura", quantas: 2, paginas: [2] }])).toEqual([
    { texto: "As figuras não apareceram", paginas: [2] },
    { texto: "O desenho não saiu como no Word", paginas: [4] },
  ]);
});

it("o arquivo da pessoa só se lê: o Word e o leitor recebem os bytes, nunca o arquivo", async () => {
  const rust = readFileSync("src-tauri/src/word_em_pdf.rs", "utf8");
  // As duas leituras, e nada que abra para gravar, mova ou apague. O Word recebe `&arquivo`, os bytes.
  expect(rust.match(/fs::\w+|File::\w+|OpenOptions/g)).toEqual(["fs::read", "fs::read"]);
  expect(rust).toContain("word.converter(&arquivo,");
  const { ferramenta } = programa({});
  const { arquivos } = await converter(ferramenta, ["Pão.docx"]).feito;
  expect(original).toEqual(new Uint8Array([1, 2, 3]));
  // O que se salva é um PDF novo, pelo caminho de todas as ferramentas.
  expect(arquivos).toHaveLength(1);
});
