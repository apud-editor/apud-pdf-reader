import { describe, expect, it } from "vitest";
import { lerFolha, palavrasEm, type Folha } from "./folha.ts";
import { folhaDe, letrasDe } from "./para-testes.ts";

const palavras = ({ letras, palavras: p }: Folha) => p.map(({ de, ate }) => String.fromCodePoint(...letras.sinais.subarray(de, ate)));

describe("as palavras de uma folha", () => {
  it("deixa a pontuação de fora, menos a que é da palavra", () => {
    expect(palavras(folhaDe("Joana Prates, (41) 90000-1234 (recado). “Sim”, disse. 10:30 —"))).toEqual(["Joana", "Prates", "(41)", "90000-1234", "recado", "Sim", "disse", "10:30", "—"]);
  });

  it("separa o rótulo colado no dado", () => {
    expect(palavras(folhaDe("CPF:529.982.247-25 e https://exemplo.com"))).toEqual(["CPF", "529.982.247-25", "e", "https://exemplo.com"]);
  });

  it("cada linha tem as suas, também quando a palavra foi cortada no meio", () => {
    const folha = folhaDe("rua das Pitan-\ngueiras");
    expect(palavras(folha)).toEqual(["rua", "das", "Pitan-", "gueiras"]);
    expect(folha.palavras.map((p) => p.linha)).toEqual([0, 0, 0, 1].map((l) => l + folha.palavras[0]!.linha));
    expect(folha.texto).toBe("rua das Pitangueiras");
  });

  it("diz em que palavras cai um pedaço do texto", () => {
    const folha = folhaDe("rua das Pitan-\ngueiras, 72");
    const de = folha.texto.indexOf("das");
    expect(palavrasEm(folha, de, folha.texto.length - 4)).toEqual([1, 4]);
  });
});

describe("o texto para as buscas", () => {
  it("distingue o espaço, o vão de uma tabela e a linha que acabou antes da margem", () => {
    expect(folhaDe("Ana Lima     Turma B").texto).toBe("Ana Lima\tTurma B");
    expect(folhaDe("Uma linha que vai até a margem da folha\ncontinua aqui.\nOutra coisa").texto).toBe("Uma linha que vai até a margem da folha\ncontinua aqui.\fOutra coisa");
  });

  it("desfaz as letras coladas e os acentos soltos, sem perder o lugar de cada uma", () => {
    const folha = folhaDe("oﬁcina Jos´e");
    expect(folha.texto).toBe("oficina Jose");
    expect([...folha.onde].map((i) => String.fromCodePoint(folha.letras.sinais[i]!)).join("")).toBe("oﬁﬁcinaJJose");
  });

  it("lê do mesmo jeito numa página girada", () => {
    const texto = "Uma linha que vai até a margem da folha\ncontinua aqui.\nOutra     coisa";
    const { sinais, quadros } = letrasDe(texto);
    const girar = (gira: (x: number, y: number) => [number, number]) => {
      const novos = new Float32Array(quadros.length);
      for (let i = 0; i < quadros.length; i += 4) {
        const [a, b] = [gira(quadros[i]!, quadros[i + 1]!), gira(quadros[i + 2]!, quadros[i + 3]!)];
        novos.set([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], i);
      }
      return lerFolha({ sinais, quadros: novos }).texto;
    };
    const certo = folhaDe(texto).texto;
    expect(girar((x, y) => [y, 600 - x])).toBe(certo);
    expect(girar((x, y) => [800 - y, x])).toBe(certo);
    expect(girar((x, y) => [600 - x, 800 - y])).toBe(certo);
  });
});
