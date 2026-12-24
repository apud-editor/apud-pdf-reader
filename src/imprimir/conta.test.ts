import { describe, expect, it } from "vitest";
import { folhaLida, lerPaginas, paraAImpressora, quantasFolhas, repartir, utilNoLado, type Lado, type Papel, type Pedido, type Tamanho } from "./conta.ts";

const A4: Tamanho = { largura: 595, altura: 842 };
const DEITADA: Tamanho = { largura: 842, altura: 595 };
/** Margens desiguais, como as de verdade: assim uma conta trocada aparece. */
const PAPEL: Papel = { ...A4, util: { x: 12, y: 10, largura: 567, altura: 812 } };
const SEM_MARGEM: Papel = { ...A4, util: { x: 0, y: 0, ...A4 } };

const pedido = (tamanhos: Tamanho[], mais: Partial<Pedido> = {}): Pedido => ({
  tamanhos,
  quais: tamanhos.map((_, i) => i + 1),
  papel: PAPEL,
  porFolha: 1,
  frenteEVerso: false,
  ...mais,
});
const seis = Array.from({ length: 6 }, () => A4);
const numeros = (lados: Lado[]) => lados.map((l) => l.paginas.map((p) => p.numero));
const onde = (lados: Lado[]) => lados.map((l) => `${l.folha}${l.verso ? "v" : ""}${l.deitada ? " deitada" : ""}`);

describe("que página vai em que folha", () => {
  it("uma por folha", () => {
    const lados = repartir(pedido(seis));
    expect(numeros(lados)).toEqual([[1], [2], [3], [4], [5], [6]]);
    expect(onde(lados)).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(quantasFolhas(lados)).toBe(6);
  });

  it("frente e verso", () => {
    const lados = repartir(pedido(seis, { frenteEVerso: true }));
    expect(onde(lados)).toEqual(["1", "1v", "2", "2v", "3", "3v"]);
    expect(quantasFolhas(lados)).toBe(3);
    expect(quantasFolhas(repartir(pedido(seis, { frenteEVerso: true, quais: [1, 2, 3] })))).toBe(2);
  });

  it("duas por folha: a folha deita, e elas ficam lado a lado", () => {
    const lados = repartir(pedido(seis, { porFolha: 2, frenteEVerso: true }));
    expect(numeros(lados)).toEqual([[1, 2], [3, 4], [5, 6]]);
    expect(onde(lados)).toEqual(["1 deitada", "1v deitada", "2 deitada"]);
    const [um, dois] = lados[0]!.paginas;
    expect(um!.y).toBeCloseTo(dois!.y);
    expect(dois!.x).toBeGreaterThan(um!.x + um!.largura);
  });

  it("quatro por folha: na ordem de ler, e a última com as que sobraram", () => {
    const lados = repartir(pedido(seis, { porFolha: 4 }));
    expect(numeros(lados)).toEqual([[1, 2, 3, 4], [5, 6]]);
    expect(onde(lados)).toEqual(["1", "2"]);
    const [a, b, c, d] = lados[0]!.paginas;
    expect([a!.y, c!.y]).toEqual([b!.y, d!.y]);
    expect([a!.x, b!.x]).toEqual([c!.x, d!.x]);
    expect(b!.x > a!.x && c!.y > a!.y).toBe(true);
    // As que sobraram ficam do mesmo tamanho e no mesmo lugar.
    expect(lados[1]!.paginas[0]).toEqual({ ...a!, numero: 5 });
  });

  it("nenhuma página, nenhuma folha", () => {
    expect(quantasFolhas(repartir(pedido(seis, { quais: [] })))).toBe(0);
  });
});

describe("de que tamanho e onde", () => {
  it("a que cabe sai do tamanho dela, no meio do papel; nunca aumenta", () => {
    const [lado] = repartir(pedido([{ largura: 300, altura: 400 }]));
    expect(lado!.paginas[0]).toEqual({ numero: 1, x: 147.5, y: 221, largura: 300, altura: 400 });
    expect(repartir(pedido([A4], { papel: SEM_MARGEM }))[0]!.paginas[0]).toEqual({ numero: 1, x: 0, y: 0, ...A4 });
  });

  it("a que não cabe encolhe por igual, e não passa das margens da impressora", () => {
    const casos: Tamanho[] = [A4, DEITADA, { largura: 1191, altura: 1684 }, { largura: 200, altura: 3000 }, { largura: 3000, altura: 200 }];
    for (const porFolha of [1, 2, 4] as const) {
      for (const frenteEVerso of [false, true]) {
        const lados = repartir(pedido([...casos, ...casos], { porFolha, frenteEVerso }));
        for (const lado of lados) {
          const u = utilNoLado(PAPEL, lado);
          for (const p of lado.paginas) {
            const t = casos[(p.numero - 1) % casos.length]!;
            expect(p.largura / p.altura).toBeCloseTo(t.largura / t.altura);
            expect(p.x).toBeGreaterThanOrEqual(u.x - 1e-6);
            expect(p.y).toBeGreaterThanOrEqual(u.y - 1e-6);
            expect(p.x + p.largura).toBeLessThanOrEqual(u.x + u.largura + 1e-6);
            expect(p.y + p.altura).toBeLessThanOrEqual(u.y + u.altura + 1e-6);
          }
        }
        // E no papel em pé, depois de girar, também não.
        const u = PAPEL.util;
        for (const p of paraAImpressora(PAPEL, lados, 1, frenteEVerso).flat()) {
          expect(p.x >= u.x - 1e-6 && p.y >= u.y - 1e-6).toBe(true);
          expect(p.x + p.largura <= u.x + u.largura + 1e-6 && p.y + p.altura <= u.y + u.altura + 1e-6).toBe(true);
        }
      }
    }
  });

  it("página deitada gira para caber, e misturada com as em pé cada folha se vira", () => {
    const lados = repartir(pedido([A4, DEITADA, A4]));
    expect(onde(lados)).toEqual(["1", "2 deitada", "3"]);
    expect(lados[1]!.paginas[0]!.largura).toBeGreaterThan(780);
    // Duas deitadas numa folha em pé, uma embaixo da outra.
    expect(onde(repartir(pedido([DEITADA, DEITADA], { porFolha: 2 })))).toEqual(["1"]);
    expect(onde(repartir(pedido([DEITADA, DEITADA, DEITADA, DEITADA], { porFolha: 4 })))).toEqual(["1 deitada"]);
  });

  it("a página que não abre guarda o lugar dela", () => {
    const [, falha] = repartir(pedido([A4, { largura: 0, altura: 0 }]));
    expect(falha!.paginas[0]!.altura).toBeGreaterThan(700);
  });
});

describe("no papel em pé, como a impressora recebe", () => {
  it("em pé, igual ao que se vê", () => {
    const lados = repartir(pedido([A4]));
    expect(paraAImpressora(PAPEL, lados, 1, false)).toEqual([[{ ...lados[0]!.paginas[0]!, giro: 0 }]]);
  });

  it("deitada, a frente e o verso giram para lados contrários", () => {
    const lados = repartir(pedido([DEITADA, DEITADA], { frenteEVerso: true }));
    const [frente, verso] = paraAImpressora(PAPEL, lados, 1, true).map((l) => l[0]!);
    expect([frente!.giro, verso!.giro]).toEqual([3, 1]);
    for (const [no, lido] of [[frente!, lados[0]!], [verso!, lados[1]!]] as const) {
      const p = lido.paginas[0]!;
      expect([no.largura, no.altura]).toEqual([p.altura, p.largura]);
      // O canto de cima, à esquerda, de quem lê: na frente, embaixo à esquerda do papel; no verso, em cima à direita.
      if (no.giro === 3) expect([no.x, no.y + no.altura]).toEqual([p.y, PAPEL.altura - p.x]);
      else expect([no.x + no.largura, no.y]).toEqual([PAPEL.largura - p.y, p.x]);
    }
    expect(folhaLida(PAPEL, true)).toEqual({ largura: 842, altura: 595 });
  });

  it("cópias: cada uma começa numa folha nova", () => {
    const quais = (copias: number, frenteEVerso: boolean, ate: number) =>
      paraAImpressora(PAPEL, repartir(pedido(seis, { frenteEVerso, quais: [1, 2, 3].slice(0, ate) })), copias, frenteEVerso).map((l) => l[0]?.numero ?? 0);
    expect(quais(2, false, 3)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(quais(2, true, 2)).toEqual([1, 2, 1, 2]);
    // O verso da última folha da primeira cópia fica em branco.
    expect(quais(3, true, 3)).toEqual([1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]);
    // Uma página só, com o frente e verso ligado: a segunda cópia não pode sair nas costas da primeira.
    expect(quais(2, true, 1)).toEqual([1, 0, 1]);
  });
});

describe("quais páginas", () => {
  const paginas = (texto: string, total = 20) => {
    const r = lerPaginas(texto, total);
    return "erro" in r ? r.erro : r.paginas;
  };
  it("números, intervalos e repetidas", () => {
    expect(paginas("2-4, 9")).toEqual([2, 3, 4, 9]);
    expect(paginas("9; 2 – 4")).toEqual([2, 3, 4, 9]);
    expect(paginas("2 a 4")).toEqual([2, 3, 4]);
    expect(paginas("3,3, 2-4,")).toEqual([2, 3, 4]);
    expect(paginas("18-")).toEqual([18, 19, 20]);
  });
  it("ao contrário, e passando do fim", () => {
    expect(paginas("4-2")).toEqual([2, 3, 4]);
    expect(paginas("19-30")).toEqual([19, 20]);
    expect(paginas("0-2")).toEqual([1, 2]);
    expect(paginas("1-999999999", 3)).toEqual([1, 2, 3]);
  });
  it("fora do PDF, ou que não se entende", () => {
    expect(paginas("7-9", 6)).toBe("Este PDF tem 6 páginas.");
    expect(paginas("2, 30", 6)).toBe("Este PDF tem 6 páginas.");
    expect(paginas("0", 1)).toBe("Este PDF só tem 1 página.");
    expect(paginas("30-", 6)).toBe("Este PDF tem 6 páginas.");
    for (const x of ["", " , ", "abc", "2-3-4", "-3", "2.5"]) expect(paginas(x)).toBe("Escreva assim: 2-4, 9");
  });
});
