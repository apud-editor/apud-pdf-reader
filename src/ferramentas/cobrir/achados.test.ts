import { describe, expect, it, test } from "vitest";
import { EXEMPLOS, NUNCA_VISTOS, SEGUNDOS } from "./achados-exemplos.ts";
import { achar, cpfValido, procurar, type Tipo } from "./achados.ts";
import { folhaDe } from "./para-testes.ts";

const DE: Record<string, Tipo> = { n: "nome", c: "cpf", e: "endereco", t: "telefone", m: "email" };

/** Separa as marcas do texto: `{n:Ana}` vira "Ana", com o lugar dela. */
function lerExemplo(exemplo: string) {
  const dados: { tipo: Tipo; de: number; ate: number }[] = [];
  let texto = "";
  for (const parte of exemplo.split(/(\{\w:[^}]+\})/)) {
    const [, tipo, dado] = /^\{(\w):([^}]+)\}$/.exec(parte) ?? [];
    if (dado) dados.push({ tipo: DE[tipo!]!, de: texto.length, ate: texto.length + dado.length });
    texto += dado ?? parte;
  }
  return { texto, dados };
}

function acharEm(texto: string) {
  const folha = folhaDe(texto);
  return achar([folha]).map((a) => {
    const [de, ate] = [folha.onde[a.de]!, folha.onde[a.ate - 1]! + 1];
    return { tipo: a.tipo, de, ate, texto: texto.slice(de, ate) };
  });
}
const so = (tipo: Tipo, texto: string) => acharEm(texto).filter((a) => a.tipo === tipo).map((a) => a.texto);

describe("quanto os achados acertam", () => {
  /** De cada tipo: quantos dados há, quantos saíram inteiros, quantos em parte, e quantos achados não eram dado. */
  function conta(exemplos: readonly string[]) {
    const contas: Partial<Record<Tipo, [ha: number, inteiros: number, emParte: number, aMais: number]>> = {};
    for (const { texto, dados } of exemplos.map(lerExemplo)) {
      const achados = acharEm(texto);
      for (const { tipo, de, ate } of dados) {
        const c = (contas[tipo] ??= [0, 0, 0, 0]);
        const perto = achados.filter((a) => a.de < ate && de < a.ate);
        const faltou = [...texto.slice(de, ate)].some((l, i) => /[\p{L}\p{N}]/u.test(l) && !perto.some((a) => a.de <= de + i && de + i < a.ate));
        c[0]++;
        if (perto.length) c[faltou ? 2 : 1]++;
      }
      for (const a of achados) if (!dados.some((d) => a.de < d.ate && d.de < a.ate)) (contas[a.tipo] ??= [0, 0, 0, 0])[3]++;
    }
    return contas;
  }

  // Mudou uma regra? Estes números podem melhorar. Piorar, só com um bom motivo.
  test("nos papéis de que saíram as regras", () => {
    expect(conta([...EXEMPLOS, ...SEGUNDOS])).toEqual({ nome: [119, 117, 0, 2], cpf: [18, 18, 0, 1], telefone: [29, 29, 0, 0], email: [9, 9, 0, 0], endereco: [24, 23, 1, 0] });
  });

  // Na primeira vez, antes de qualquer acerto: nomes, 17 inteiros e 2 em parte; endereços, 3 e 1. O resto, todos.
  test("nos que elas não tinham visto", () => {
    expect(conta(NUNCA_VISTOS)).toEqual({ nome: [25, 22, 1, 2], telefone: [4, 4, 0, 0], endereco: [5, 4, 1, 0], cpf: [4, 4, 0, 0], email: [2, 2, 0, 0] });
  });
});

describe("cada tipo de dado", () => {
  it("confere os dígitos do CPF", () => {
    expect(["52998224725", "52998224724", "11111111111", "5299822472"].map(cpfValido)).toEqual([true, false, false, false]);
  });

  it("acha o CPF partido, sem pontuação, com espaços ou com os sinais trocados", () => {
    for (const cpf of ["529.982.247-25", "52998224725", "529 982 247 25", "529.982.\n247-25", "529.982.247-\n25", "5 2 9 9 8 2 2 4 7 2 5", "529\ue081982\ue081247\ue08825", "529.982.247/25"]) {
      expect(so("cpf", `O número é ${cpf}, e pronto.`), cpf).toEqual([cpf]);
    }
  });

  it("não vê CPF num número com outros dígitos, a não ser que esteja escrito que é um", () => {
    expect(so("cpf", "Pedido 529.982.247-26 e código 1529982247251")).toEqual([]);
    expect(so("cpf", "CPF nº 529.982.247-26")).toEqual(["529.982.247-26"]);
  });

  it("acha telefones com e sem DDD, e não anos nem intervalos", () => {
    expect(so("telefone", "(51) 94444-0192 ou 51 3333 0192, +55 (51) 94444-\n0192, 94444-0192")).toHaveLength(4);
    expect(so("telefone", "De 2019-2020 a 2024-2025, de 3000-4000 peças, lote 3344-5566")).toEqual([]);
  });

  it("acha o e-mail partido depois do @ ou num ponto do fim", () => {
    expect(so("email", "Escreva para nina.prado@\nexemplo.com.br.")).toEqual(["nina.prado@\nexemplo.com.br"]);
    expect(so("email", "Escreva para nina.prado@exemplo.\ncom.br.")).toEqual(["nina.prado@exemplo.\ncom.br"]);
    expect(so("email", "Fale com a escola.\nsecretaria@escola.com")).toEqual(["secretaria@escola.com"]);
  });

  it("acha o mesmo dado escrito de outro jeito, sem nada em volta que o denuncie", () => {
    expect(so("nome", "Paciente: Philomena Ruschel. Assinou philomena ruschel, e depois RUSCHEL.")).toEqual(["Philomena Ruschel", "philomena ruschel", "RUSCHEL"]);
    expect(so("telefone", "Telefone (51) 94444-0192. Recado no 944440192")).toEqual(["(51) 94444-0192", "944440192"]);
  });

  it("não toma por gente o nome de uma rua ou de uma escola", () => {
    const papel = "A Escola Municipal Helena Duarte fica na Rua Joana Prates, 72.";
    expect(so("nome", papel)).toEqual([]);
    expect(so("endereco", papel)).toEqual(["Rua Joana Prates, 72"]);
  });
});

describe("procurar o que a pessoa escreveu", () => {
  const onde = (texto: string, dado: string) => {
    const folha = folhaDe(texto);
    return procurar(folha, dado).map(({ de, ate }) => folha.texto.slice(de, ate));
  };

  it("não liga para acento, maiúscula nem pontuação, e só acha palavras inteiras", () => {
    expect(onde("O caderno, o CADERNO e os cadernos.", "caderno")).toEqual(["caderno", "CADERNO"]);
    expect(onde("Iara Araújo; iara\naraujo. Iara de Araújo", "Iara Araujo")).toEqual(["Iara Araújo", "iara\naraujo"]);
    expect(onde("Jos´e e Jose\u0301", "José")).toHaveLength(2);
  });

  it("acha a palavra cortada no fim da linha", () => {
    expect(onde("Mora na rua das Pitan-\ngueiras, perto do guarda-\nchuva", "Pitangueiras")).toEqual(["Pitangueiras"]);
  });

  it("acha um número comprido com qualquer separação, e um curto só como está", () => {
    expect(onde("52998224725, 529.982.247-25 e 529982247250", "529 982 247 25")).toEqual(["52998224725", "529.982.247-25"]);
    expect(onde("Sala 12, 1.2 e 1 2", "12")).toEqual(["12"]);
  });
});
