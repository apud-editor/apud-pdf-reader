// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import { motorDosTestes, pdfDeProva } from "../../leitura/motor/para-testes.ts";
import { arrumar, type TextoDaPagina } from "../../leitura/texto/linhas.ts";
import { pdfDeMentira } from "./para-testes.ts";
import { esticar, outraPalavra, palavras, type Andando, type Seta } from "./teclado.ts";
import { palavrasInteiras, paragrafoDoTrecho, textoEmbaixo } from "./trecho.ts";

vi.mock("../../leitura/texto/regua.ts", () => ({ regua: (t: string) => t.length }));

const inteiro = (t: TextoDaPagina) => t.linhas.map((l) => l.texto).join("");

describe("o trecho", () => {
  const t = arrumar([
    { texto: "Regue (sempre) cedo, na sombra.", quadro: { x1: 0, y1: 20, x2: 310, y2: 30 }, fimDaLinha: true },
    { texto: "Depois descanse.", quadro: { x1: 0, y1: 5, x2: 160, y2: 15 }, fimDaLinha: true },
  ]);
  const pega = (de: number, ate: number) => inteiro(t).slice(...palavrasInteiras(t, de, ate));
  it.each([
    [2, 4, "Regue"],
    // O branco das pontas sai, e a pontuação de depois não entra.
    [5, 16, "(sempre) cedo"],
    [22, 27, "na sombra"],
    [22, 31, "na sombra."],
    // Só branco não é nada.
    [5, 6, ""],
  ])("de %i a %i: %j", (de, ate, trecho) => expect(pega(de, ate)).toBe(trecho));
});

describe("em horta.pdf", () => {
  let t: TextoDaPagina;
  beforeAll(async () => void (t = arrumar(await (await (await motorDosTestes()).abrir(pdfDeProva("horta.pdf"))).texto(2))));
  const linha = (comeca: string) => t.linhas.find((l) => l.texto.startsWith(comeca))!;
  const quadro = (l: ReturnType<typeof linha>) => ({ x1: l.de + 1, y1: l.baixo + 1, x2: l.ate - 1, y2: l.alto - 1 });

  it("o parágrafo do trecho vai da primeira à última linha dele, e não pega o vizinho", () => {
    const p = paragrafoDoTrecho(t, [quadro(linha("observe a janela"))]);
    expect(p.y2).toBeGreaterThan(linha("Uma horta").alto - 2);
    expect(p.y1).toBeGreaterThan(linha("Hortaliças").alto - 2);
  });

  it("acha o texto que está embaixo de um grifo de outro programa", () => {
    expect(textoEmbaixo(t, [quadro(linha("Em andares"))])).toBe("Em andares altos, o vento seca a terra mais depressa e quebra os galhos novos.");
  });
});

describe("selecionar com as setas", () => {
  const pdf = pdfDeMentira();
  const textos = new Map<number, Promise<TextoDaPagina>>();
  const textoDe = (n: number) => {
    if (!textos.has(n)) textos.set(n, pdf.texto(n).then(arrumar));
    return textos.get(n)!;
  };
  const le = async (a: Andando | null) => {
    if (!a) return null;
    if (a.ancora.pagina !== a.ponta.pagina) return `${a.ancora.pagina}:${a.ancora.letra} ${a.ponta.pagina}:${a.ponta.letra}`;
    const [de, ate] = [a.ancora.letra, a.ponta.letra].sort((x, y) => x - y) as [number, number];
    return inteiro(await textoDe(a.ancora.pagina)).slice(de, ate);
  };
  const palavra = async (pagina: number, qual: number): Promise<Andando> => {
    const [de, ate] = palavras(await textoDe(pagina)).at(qual)!;
    return { ancora: { pagina, letra: de }, ponta: { pagina, letra: ate } };
  };
  const anda = async (a: Andando, ...setas: Seta[]) => {
    let onde: Andando | null = a;
    for (const s of setas) onde = onde && (await outraPalavra(textoDe, 3, onde, s));
    return le(onde);
  };
  const estica = async (a: Andando, porPalavra: boolean, ...setas: Seta[]) => {
    let onde: Andando | null = a;
    for (const s of setas) onde = onde && (await esticar(textoDe, 3, onde, s, porPalavra));
    return le(onde);
  };

  it("de palavra em palavra, passando de linha", async () => {
    expect(await anda(await palavra(1, 0), "→")).toBe("horta");
    expect(await anda(await palavra(1, 4), "→")).toBe("Observe");
    expect(await anda(await palavra(1, 5), "←")).toBe("luz");
  });

  it("para a linha de baixo e a de cima, na mesma altura da página", async () => {
    expect(await anda(await palavra(1, 0), "↓")).toBe("Observe");
    expect(await anda(await palavra(1, 0), "↓", "↓", "↑")).toBe("Observe");
  });

  it("atravessa as páginas, e para no começo e no fim do PDF", async () => {
    expect(await anda(await palavra(1, -1), "→")).toBe("O");
    expect(await anda(await palavra(2, 0), "←")).toBe("sol");
    expect(await anda(await palavra(1, -1), "↓")).toBe("O");
    expect(await anda(await palavra(1, 0), "←")).toBeNull();
    expect(await anda(await palavra(3, -1), "→")).toBeNull();
  });

  it("com Shift estica letra por letra; com Ctrl também, de palavra em palavra; ↓ leva uma linha", async () => {
    expect(await estica(await palavra(1, 0), false, "→", "→")).toBe("A h");
    expect(await estica(await palavra(1, 0), true, "→", "→", "←")).toBe("A horta ");
    expect(await estica(await palavra(1, 1), false, "↓")).toBe("horta começa pela luz.Observe");
    // Para trás, a âncora fica e a ponta passa para o outro lado.
    expect(await estica(await palavra(1, 1), true, "←", "←")).toBe("A ");
  });

  it("esticar passa para a página seguinte", async () => {
    const fim = (await textoDe(1)).tamanho;
    const ultima = await palavra(1, -1);
    expect(await estica({ ...ultima, ponta: { pagina: 1, letra: fim } }, true, "→")).toBe(`1:${ultima.ancora.letra} 2:1`);
  });
});
