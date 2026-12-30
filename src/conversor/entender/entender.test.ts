// O "entender", com páginas pequenas montadas à mão.
import { describe, expect, it } from "vitest";
import { blocosDe, celulasDe, corrido, deitado, emPe, entendidas, escrita, pagina, paragrafosDe, tabelasDe, textosDe } from "../para-testes.ts";
import { textoDo, type Paragrafo } from "./documento.ts";
import { fazerLinha } from "./linhas.ts";
import { escreverLinhas, Vocabulario } from "./trechos.ts";
import type { Fundo, No, Pedaco, Traco } from "../ler/tipos.ts";

const L1 = "Uma horta em casa começa pela luz e não pela planta que se quer ter nela, porque";
const L2 = "sem sol nenhuma muda cresce direito, e a pessoa desiste antes de colher a primeira";
const L3 = "folha de alface.";
/** Enche a página, para o fim dela não parecer uma quebra. */
const cheia = (de: number, ate: number): Pedaco[] => Array.from({ length: Math.floor((ate - de) / 45) }, (_, i) => corrido([L1, L2, L3], de + i * 45)).flat();

const grade = (xs: number[], ys: number[]): Traco[] => [...ys.map((y) => deitado(xs[0]!, xs.at(-1)!, y)), ...xs.map((x) => emPe(x, ys[0]!, ys.at(-1)!))];
const fundo = (x1: number, y1: number, x2: number, y2: number, cor: string): Fundo => ({ x1, y1, x2, y2, cor, op: 9000, marca: null });

describe("parágrafos", () => {
  it("junta as linhas e separa pelo espaço maior", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 100), ...corrido([L1, L3], 150)] })]);
    expect(textosDe(d)).toEqual([`${L1} ${L2} ${L3}`, `${L1} ${L3}`]);
  });

  it("separa pelo recuo da primeira linha, sem espaço entre eles", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 100, { recuo: 20 }), ...corrido([L1, L2, L3], 139, { recuo: 20 })] })]);
    expect(textosDe(d)).toHaveLength(2);
    expect(paragrafosDe(d)[1]!.recuo.primeira).toBeCloseTo(20);
  });

  it("emenda a palavra cortada, e deixa o hífen de quem o tem", () => {
    const d = entendidas([pagina(1, { textos: [escrita("O guarda-chuva é azul.", 72, 60), ...corrido(["Os vasos que ficam perto da janela pegam mais sol e a dre-", "nagem precisa ser boa quando a chuva entra, com um guarda-", "chuva aberto do lado de fora."], 100)] })]);
    expect(textosDe(d)[1]).toBe("Os vasos que ficam perto da janela pegam mais sol e a drenagem precisa ser boa quando a chuva entra, com um guarda-chuva aberto do lado de fora.");
  });

  it("continua o parágrafo que a página cortou, mesmo no meio de uma palavra", () => {
    const d = entendidas([
      pagina(1, { textos: [...cheia(80, 700), ...corrido([L1, "sem sol nenhuma muda cresce direito, e quem mora em aparta-"], 740, { ate: 520 }).map((p, i) => (i === 1 ? { ...p, xs: p.xs.map((x) => 72 + ((x - 72) * 448) / (p.texto.length * 5)) } : p))] }),
      pagina(2, { textos: corrido(["mento precisa escolher bem o lugar dos vasos antes de comprar a terra e as mudas,", L2, L3], 80) }),
    ]);
    const ps = textosDe(d);
    expect(ps.at(-1)).toContain("e quem mora em apartamento precisa escolher");
    expect(paragrafosDe(d).some((p) => p.novaPagina)).toBe(false);
  });

  it("começa página nova onde a do PDF acabou antes da hora", () => {
    const d = entendidas([pagina(1, { textos: corrido([L1, L2, L3], 80) }), pagina(2, { textos: corrido([L1, L2, L3], 80) })]);
    expect(paragrafosDe(d)[1]!.novaPagina).toBe(true);
  });

  it("não junta as linhas de um endereço", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 100), ...["Rua das Flores, 10, casa dois", "Bairro do Limão", "Telefone 5555-0100"].map((t, i) => escrita(t, 72, 160 + i * 13))] })]);
    expect(textosDe(d).slice(1)).toEqual(["Rua das Flores, 10, casa dois", "Bairro do Limão", "Telefone 5555-0100"]);
  });

  it("cada linha de um sumário é um parágrafo, com o pontilhado feito de tabulação", () => {
    const linha = (t: string, y: number, n: string) => escrita(`${t} ${".".repeat(80 - t.length)} ${n}`, 72, y, { ate: 520 });
    const d = entendidas([pagina(1, { textos: [linha("Introdução", 100, "1"), linha("A feira", 114, "2"), linha("Conclusão", 128, "3")] })]);
    expect(paragrafosDe(d).map((p) => p.trechos.map((t) => (t.tipo === "texto" ? t.texto : `<${t.tipo}>`)).join(""))).toEqual(["Introdução<tab>1", "A feira<tab>2", "Conclusão<tab>3"]);
    expect(paragrafosDe(d).every((p) => p.papel === "sumario" && p.paradas?.[0]?.pontilhada)).toBe(true);
  });

  it("no sumário, o vão largo entre o número e o nome para onde o nome começa, e os pontinhos vêm depois dele", () => {
    const linha = (n: string, t: string, y: number, pagina: string) => [escrita(n, 72, y), escrita(`${t} ${".".repeat(66 - t.length)} ${pagina}`, 120, y, { ate: 520 })];
    const d = entendidas([pagina(1, { textos: [...linha("1.1", "Tipos de fonte", 100, "20"), ...linha("1.2", "A luz da manhã", 114, "21"), ...linha("1.3", "A água", 128, "24")] })]);
    expect(paragrafosDe(d).map((p) => p.trechos.map((t) => (t.tipo === "texto" ? t.texto : `<${t.tipo}>`)).join(""))).toEqual(["1.1<tab>Tipos de fonte<tab>20", "1.2<tab>A luz da manhã<tab>21", "1.3<tab>A água<tab>24"]);
    for (const p of paragrafosDe(d)) expect(p.paradas).toEqual([{ x: 48, pontilhada: false }, { x: expect.closeTo(448, 0), pontilhada: true }]);
  });
});

describe("linhas centradas de larguras parecidas", () => {
  /** A coluna vai de 72 a 520: o meio é 296. */
  const noMeio = (t: string, y: number, como: { tamanho?: number; negrito?: boolean } = {}) => escrita(t, 296 - (t.length * (como.tamanho ?? 10)) / 4, y, como);
  const com = (...textos: Pedaco[]) => paragrafosDe(entendidas([pagina(1, { textos: [...textos, ...cheia(300, 700)] })]));
  const escrito = (p: ReturnType<typeof com>[number]) => p.trechos.map((t) => (t.tipo === "texto" ? t.texto : "|")).join("");

  it.each([["Orientador: Rui Campos Leal", "Orientadora: Joana Dias Melo"], ["Coordenadora: Lia Souza Reis", "Professor: Davi Rocha Lima"], ["Orientador: Rui Campos Leal", "Professora: Bia Nunes Prado"]])("cada uma continua na sua linha, no meio: %s / %s", (a, b) => {
    const ps = com(noMeio(a, 100), noMeio(b, 113)).slice(0, 2);
    expect(ps.map((p) => [escrito(p), p.alinhamento, p.recuo])).toEqual([a, b].map((t) => [t, "centro", { esquerda: 0, primeira: 0 }]));
  });

  it("o título de duas linhas fica no meio e guarda a quebra, mesmo com pouca sobra dos lados", () => {
    const [a, b] = ["Crescimento das hortaliças em canteiro largo", "medido de lado a lado e regado só pela manhã."];
    const p = com(noMeio(a, 100, { tamanho: 16, negrito: true }), noMeio(b, 119, { tamanho: 16, negrito: true }))[0]!;
    expect([escrito(p), p.alinhamento]).toEqual([`${a}|${b}`, "centro"]);
    // Aqui a segunda linha só desceu porque a palavra não cabia em cima.
    const [c, d] = ["Crescimento das hortaliças de folha em um canteiro largo", "extraordinariamente bem regado, sempre e só pela manhã"];
    const q = com(noMeio(c, 100, { tamanho: 16, negrito: true }), noMeio(d, 119, { tamanho: 16, negrito: true }))[0]!;
    expect([escrito(q), q.alinhamento]).toEqual([`${c} ${d}`, "centro"]);
  });

  it("o título comprido de uma linha fica no meio com pouca sobra dos lados; o de número na frente e o texto comum, não", () => {
    const t = "Crescimento das hortaliças em um canteiro largo e raso"; // 432 dos 448 pontos da coluna, no tamanho 16.
    expect(com(noMeio(t, 100, { tamanho: 16, negrito: true }))[0]).toMatchObject({ alinhamento: "centro", recuo: { esquerda: 0, primeira: 0 } });
    expect(com(noMeio(`1.2 ${t.slice(4)}`, 100, { tamanho: 16, negrito: true }))[0]!.alinhamento).not.toBe("centro");
    expect(com(noMeio("Uma frase comum de uma linha só, que começa com um recuo pequeno e quase chega à margem.", 100))[0]!.alinhamento).not.toBe("centro");
  });

  it("a citação com as duas margens para dentro e o recuo da primeira linha continuam como eram", () => {
    const citacao = com(...corrido(["A luz da manhã é a que mais ajuda a planta nova, e a", "Da tarde é a que mais seca a terra do vaso pequeno."], 100, { x: 112, ate: 480 }).map((p) => ({ ...p, xs: p.xs.map((_, i) => 112 + (i * 368) / p.texto.length) })))[0]!;
    expect([citacao.alinhamento, citacao.recuo.esquerda, textoDo(citacao)]).toEqual([null, 40, expect.stringContaining("e a Da tarde")]);
    const recuado = com(...corrido([L1, L2], 100, { recuo: 9, ate: 520 }))[0]!;
    expect(recuado.alinhamento).not.toBe("centro");
    expect(recuado.recuo.primeira).toBeCloseTo(9);
  });
});

describe("a palavra partida em maiúsculas", () => {
  it.each([
    ["A ÁGUA E O CRESCIMEN-", "TO DAS PLANTAS", "A ÁGUA E O CRESCIMENTO DAS PLANTAS"],
    ["OS CANTEIROS DE HORTA-", "LIÇAS", "OS CANTEIROS DE HORTALIÇAS"],
    ["O CURSO DA PUC-", "SP NA HORTA", "O CURSO DA PUC-SP NA HORTA"],
    ["O caminho Norte-", "Sul da horta", "O caminho Norte-Sul da horta"],
    ["O GUARDA-", "CHUVA", "O GUARDA-CHUVA"],
  ])("%s %s", (a, b, certo) => {
    const vocabulario = new Vocabulario();
    vocabulario.juntar("o crescimento das plantas debaixo do guarda-chuva");
    expect(textoDo({ trechos: escreverLinhas([a, b].map((t, i) => fazerLinha([escrita(t, 72, 100 + i * 13)])), { vocabulario }) } as Paragrafo)).toBe(certo);
  });

  it("no sumário, o nome de duas linhas é um item só", () => {
    const linhas = [escrita("1.1", 72, 100), escrita("O que se mede no canteiro e como se anota o crescimento de", 120, 100), escrita(`cada folha ${".".repeat(50)} 2`, 120, 114, { ate: 520 }), escrita("1.2", 72, 128), escrita(`A água ${".".repeat(54)} 3`, 120, 128, { ate: 520 })];
    expect(paragrafosDe(entendidas([pagina(1, { textos: linhas })])).map((p) => p.trechos.map((t) => (t.tipo === "texto" ? t.texto : `<${t.tipo}>`)).join(""))).toEqual(["1.1<tab>O que se mede no canteiro e como se anota o crescimento de cada folha<tab>2", "1.2<tab>A água<tab>3"]);
  });
});

describe("títulos", () => {
  it("dá os níveis pelo tamanho e pelo negrito", () => {
    const d = entendidas([
      pagina(1, { textos: [escrita("A horta", 72, 80, { tamanho: 20, negrito: true }), ...corrido([L1, L2, L3], 110), escrita("O sol", 72, 170, { tamanho: 14, negrito: true }), ...corrido([L1, L2, L3], 195), escrita("De manhã", 72, 250, { negrito: true }), ...corrido([L1, L2, L3], 270)] }),
    ]);
    expect(paragrafosDe(d).filter((p) => p.papel === "titulo").map((p) => [textoDo(p), p.nivel])).toEqual([["A horta", 1], ["O sol", 2], ["De manhã", 3]]);
  });

  it("uma palavra em negrito no meio do texto não é título", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2], 100), escrita("Atenção", 72, 126, { negrito: true }), escrita(" ao vaso, que não pode ficar sem furo.", 107, 126)] })]);
    expect(paragrafosDe(d).some((p) => p.papel === "titulo")).toBe(false);
  });
});

describe("listas", () => {
  const item = (marca: string, texto: string, y: number, x = 90): Pedaco[] => [escrita(marca, x, y), escrita(texto, x + 18, y)];

  it("reconhece marcadores e níveis", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 60), ...item("•", "Alface", 120), ...item("•", "Rúcula", 133), ...item("○", "de folha larga", 146, 120), ...item("•", "Hortelã", 159)] })]);
    const itens = paragrafosDe(d).filter((p) => p.papel === "lista");
    expect(itens.map((p) => [textoDo(p), p.nivel])).toEqual([["Alface", 0], ["Rúcula", 0], ["de folha larga", 1], ["Hortelã", 0]]);
    expect(d.listas[itens[0]!.lista!]!.map((n) => n.sinal)).toEqual(["•", "o"]);
  });

  it("o marcador desenhado, que não é letra, também conta", () => {
    const bolinha = (y: number) => ({ x1: 92, y1: y - 5, x2: 95, y2: y - 2, op: 5000 + y, marca: null });
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 60), escrita("Alface", 108, 120), escrita("Rúcula", 108, 133)], desenhos: [bolinha(120), bolinha(133)] })]);
    expect(paragrafosDe(d).filter((p) => p.papel === "lista").map(textoDo)).toEqual(["Alface", "Rúcula"]);
  });

  it("a numeração começa e recomeça como no PDF", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 60), ...item("4.", "Regue", 120), ...item("5.", "Espere", 133), ...corrido([L1, L2, L3], 170), ...item("1.", "Plante", 230), ...item("2.", "Adube", 243)] })]);
    const itens = paragrafosDe(d).filter((p) => p.papel === "lista");
    expect(itens.map((p) => [textoDo(p), d.listas[p.lista!]![0]!.inicio])).toEqual([["Regue", 4], ["Espere", 4], ["Plante", 1], ["Adube", 1]]);
  });
});

describe("colunas", () => {
  const coluna = (x: number, nome: string, y: number, vezes: number) => Array.from({ length: vezes }, (_, i) => corrido([`${nome} ${i} começa aqui e segue adiante`, "por mais uma linha inteira de texto,", "e acaba."], y + i * 50, { x, ate: x + 210 })).flat();

  it("lê a primeira inteira antes da segunda, com o título por cima", () => {
    const d = entendidas([pagina(1, { textos: [escrita("Boletim", 72, 70, { tamanho: 20, negrito: true }), ...coluna(72, "Esquerda", 110, 4), ...coluna(310, "Direita", 110, 4)] })]);
    expect(textosDe(d).map((t) => t.split(" ").slice(0, 2).join(" "))).toEqual(["Boletim", ...[0, 1, 2, 3].map((i) => `Esquerda ${i}`), ...[0, 1, 2, 3].map((i) => `Direita ${i}`)]);
    expect(d.secoes.map((s) => s.colunas.quantas)).toEqual([1, 2]);
    expect(d.conferir).toEqual([]);
  });

  it("com o vão da largura de uma letra, como nos artigos do LaTeX, as linhas de uma não emendam nas da outra", () => {
    const estreita = (x: number, nome: string) => [0, 1, 2, 3].flatMap((i) => corrido([`${nome} ${i} começa aqui e segue adiante`, "por mais uma linha inteira de texto,", "e acaba."], 110 + i * 50, { x, ate: x + 226 }));
    const d = entendidas([pagina(1, { textos: [...estreita(72, "Esquerda"), ...estreita(311, "Direita")] })]);
    expect(textosDe(d).map((t) => t.split(" ").slice(0, 2).join(" "))).toEqual([0, 1, 2, 3].map((i) => `Esquerda ${i}`).concat([0, 1, 2, 3].map((i) => `Direita ${i}`)));
  });

  it("o que desce mais por uma coluna, com título no meio, continua sendo dela", () => {
    const d = entendidas([pagina(1, { textos: [...coluna(72, "Esquerda", 110, 4), escrita("Mais", 72, 325, { tamanho: 13, negrito: true }), ...coluna(72, "Abaixo", 345, 2), ...coluna(310, "Direita", 110, 3)] })]);
    expect(textosDe(d).map((t) => t.split(" ")[0])).toEqual(["Esquerda", "Esquerda", "Esquerda", "Esquerda", "Mais", "Abaixo", "Abaixo", "Direita", "Direita", "Direita"]);
    expect(paragrafosDe(d)[7]!.novaColuna).toBe(true);
  });
});

describe("cabeçalho, rodapé e número de página", () => {
  const folha = (n: number, escrito: number) => pagina(n, { textos: [escrita("Guia do síndico", 440, 40, { tamanho: 8 }), ...cheia(90, 720), escrita(`Página ${escrito}`, 270, 810, { tamanho: 8 })] });

  it("saem do texto, e a numeração começa onde o PDF começa", () => {
    const d = entendidas([5, 6, 7].map((n, i) => folha(i + 1, n)));
    expect(textosDe(d).join(" ")).not.toMatch(/Guia|Página/);
    expect(d.secoes[0]!.numeracao).toEqual({ inicio: 5, formato: "decimal" });
    expect(d.secoes[0]!.cabecalho!.todas[0]!.direita).toMatchObject([{ tipo: "texto", texto: "Guia do síndico" }]);
    expect(d.secoes[0]!.rodape!.todas[0]!.centro).toMatchObject([{ tipo: "texto", texto: "Página " }, { tipo: "pagina" }]);
  });

  it("a capa sem número não atrasa a conta", () => {
    const d = entendidas([pagina(1, { textos: [escrita("Capa", 72, 300, { tamanho: 30 })] }), folha(2, 1), folha(3, 2)]);
    const comNumero = d.secoes.find((s) => s.numeracao)!;
    // Ou a capa é a página zero, ou fica numa seção só dela: nos dois casos, a segunda folha é a número 1.
    expect(comNumero.numeracao!.inicio).toBe(d.secoes.indexOf(comNumero) === 0 ? 0 : 1);
    expect(d.secoes[0]!.rodape?.primeira ?? []).toEqual([]);
  });

  it("frases iguais no começo de duas páginas continuam no texto", () => {
    const igual = (n: number) => pagina(n, { textos: [escrita("Guia", 480, 40, { tamanho: 8 }), ...corrido([L1, L2, L3], 90), ...cheia(140, 760)] });
    const d = entendidas([igual(1), igual(2), igual(3)]);
    expect(textosDe(d).join(" ").split(L1).length - 1).toBe(3 * 14);
    expect(d.secoes[0]!.cabecalho!.todas).toHaveLength(1);
  });
});

describe("tabelas", () => {
  const xs = [72, 200, 300, 400];
  const ys = [100, 120, 140, 160, 180];

  it("pelas linhas desenhadas, com células juntas, linha vazia e fundo", () => {
    const tracos = grade(xs, ys).filter((t) => !(t.x1 === 300 && t.x2 === 300));
    tracos.push(emPe(300, 120, 180)); // Em cima, a segunda e a terceira célula são uma só.
    const textos = [escrita("Gasto", 78, 113, { negrito: true }), escrita("Semestre", 206, 113, { negrito: true }), escrita("Água", 78, 133), escrita("10,00", 206, 133), escrita("12,00", 306, 133), escrita("Luz", 78, 173), escrita("8,00", 206, 173), escrita("9,00", 306, 173)];
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 40), ...textos], tracos, fundos: [fundo(72, 100, 400, 120, "d9d9d9")] })]);
    const [t] = tabelasDe(d);
    expect(celulasDe(t!)).toEqual([["Gasto", "Semestre"], ["Água", "10,00", "12,00"], ["", "", ""], ["Luz", "8,00", "9,00"]]);
    expect(t!.linhas[0]!.celulas.map((c) => [c.colunas, c.fundo])).toEqual([[1, "d9d9d9"], [2, "d9d9d9"]]);
    expect(t!.linhas[0]!.cabecalho).toBe(true);
    expect(t!.linhas[1]!.celulas[0]!.fundo).toBeUndefined();
    expect(d.conferir).toEqual([]);
  });

  it("só com linhas deitadas, o cabeçalho sem traço por cima não se perde", () => {
    // Cada traço é desenhado célula por célula, como fazem os navegadores.
    const tracos = [120, 140, 160, 180].flatMap((y) => [deitado(72, 200, y), deitado(200, 300, y), deitado(300, 400, y)]);
    const linha = (y: number, ...t: string[]) => t.map((s, i) => escrita(s, xs[i]!, y));
    const d = entendidas([pagina(1, { textos: [...linha(113, "Planta", "Vaso", "Sol"), ...linha(133, "Alface", "20 cm", "4 horas"), ...linha(153, "Rúcula", "15 cm", "4 horas"), ...linha(173, "Tomate", "35 cm", "6 horas")], tracos })]);
    expect(celulasDe(tabelasDe(d)[0]!)).toEqual([["Planta", "Vaso", "Sol"], ["Alface", "20 cm", "4 horas"], ["Rúcula", "15 cm", "4 horas"], ["Tomate", "35 cm", "6 horas"]]);
  });

  it("sem linha nem estrutura, só com muita certeza, e com aviso", () => {
    const linha = (y: number, ...t: string[]) => t.map((s, i) => escrita(s, [72, 220, 320][i]!, y));
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 60), ...linha(130, "Fruta", "Quilo", "Dúzia"), ...linha(144, "Banana", "5,00", "6,00"), ...linha(158, "Laranja", "4,00", "7,00"), ...linha(172, "Pera", "11,00", "15,00")] })]);
    expect(celulasDe(tabelasDe(d)[0]!)[3]).toEqual(["Pera", "11,00", "15,00"]);
    expect(d.conferir).toEqual([{ pagina: 1, motivo: "tabela-incerta" }]);
  });

  describe("só com listras de cor, como as que os sites imprimem", () => {
    /** Uma linha a cada 20 pontos, a partir de `y`. As de `cor` têm a listra. */
    const listrada = (y: number, linhas: string[][], cor: (i: number) => boolean, x = [78, 206, 306]) => ({
      textos: linhas.flatMap((l, i) => l.map((t, c) => escrita(t, x[c]!, y + i * 20 + 13, { negrito: i === 0 }))),
      fundos: linhas.flatMap((_, i) => (cor(i) ? [fundo(72, y + i * 20, 520, y + (i + 1) * 20, "eef3ef")] : [])),
    });
    const meses = [["Mês", "Visitas", "Pedidos"], ["Janeiro", "12.840", "312"], ["Fevereiro", "11.902", "287"], ["Março", "14.377", "356"], ["Abril", "15.010", "401"]];
    const tarefas = [["Quem", "Tarefa", "Prazo"], ["Bia", "Comprar vasos", "12/06"], ["Caio", "Pintar a placa", "20/06"], ["Davi", "Contar o estoque", "30/06"], ["Eva", "Ligar para a loja", "01/07"]];

    it("duas da mesma largura, uma embaixo da outra, são duas, e o texto do meio não entra em nenhuma", () => {
      const [a, b] = [listrada(100, meses, (i) => i % 2 === 0), listrada(260, tarefas, (i) => i % 2 === 0)];
      const d = entendidas([pagina(1, { textos: [...a.textos, escrita("Próximos passos", 72, 226, { negrito: true }), escrita(L1, 72, 246), ...b.textos], fundos: [...a.fundos, ...b.fundos] })]);
      expect(tabelasDe(d).map(celulasDe)).toEqual([meses, tarefas]);
      expect(textosDe(d)).toEqual(["Próximos passos", L1]);
    });

    it("o cabeçalho em cima de uma primeira linha sem cor não se perde", () => {
      const a = listrada(100, meses, (i) => i > 0 && i % 2 === 0);
      expect(celulasDe(tabelasDe(entendidas([pagina(1, a)]))[0]!)).toEqual(meses);
    });

    it("a divisa das colunas não corta o nome comprido de uma delas", () => {
      const pesos = [["Dia", "Peso medido (kg)", "Hora"], ...["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"].map((d, i) => [d, `${60 + i},3`, "07:30"])];
      const a = listrada(100, pesos, (i) => i % 2 === 0, [78, 206, 300]);
      expect(celulasDe(tabelasDe(entendidas([pagina(1, a)]))[0]!)[0]).toEqual(pesos[0]);
    });
  });

  it("a que atravessa a página é uma só, e o cabeçalho repetido sai", () => {
    const parte = (n: number, de: string[], y0: number) => {
      const nomes = ["Peça", ...de];
      const linhas = nomes.map((_, i) => y0 + i * 20).concat(y0 + nomes.length * 20);
      return pagina(n, { textos: [...(n === 1 ? cheia(80, 600) : []), ...nomes.flatMap((t, i) => [escrita(t, 78, linhas[i]! + 13, { negrito: i === 0 }), escrita(i ? "1" : "Conta", 206, linhas[i]! + 13, { negrito: i === 0 })])], tracos: grade([72, 200, 300], linhas) });
    };
    const d = entendidas([parte(1, ["Freio", "Pneu", "Aro"], 690), parte(2, ["Banco", "Pedal"], 80)]);
    expect(tabelasDe(d)).toHaveLength(1);
    expect(celulasDe(tabelasDe(d)[0]!).map((l) => l[0])).toEqual(["Peça", "Freio", "Pneu", "Aro", "Banco", "Pedal"]);
  });
});

describe("a estrutura do PDF", () => {
  const no = (papel: string, ...filhos: No["filhos"]): No => ({ papel, filhos });
  const m = (marca: string) => ({ marca });

  it("manda nos papéis e na ordem", () => {
    const textos = [escrita("Segundo na folha", 72, 100, { marca: "2" }), escrita("Primeiro título", 72, 60, { marca: "1" }), escrita("1. Não é lista", 72, 130, { marca: "3" })];
    const d = entendidas([pagina(1, { textos, estrutura: no("Document", no("H2", m("1")), no("P", m("2")), no("P", m("3"))) })]);
    expect(paragrafosDe(d).map((p) => [p.papel, textoDo(p)])).toEqual([["titulo", "Primeiro título"], ["texto", "Segundo na folha"], ["texto", "1. Não é lista"]]);
  });

  it("a lista dentro da lista fica um nível para dentro, mesmo quando a estrutura as põe lado a lado", () => {
    const item = (n: string, texto: string, x: number, y: number) => [escrita("•", x, y, { marca: `${n}a` }), escrita(texto, x + 18, y, { marca: `${n}b` })];
    const li = (n: string) => no("LI", no("Lbl", m(`${n}a`)), no("LBody", m(`${n}b`)));
    const textos = [...item("1", "Ferramentas", 72, 100), ...item("2", "Pá", 100, 114), ...item("3", "Vasos", 72, 128)];
    const d = entendidas([pagina(1, { textos, estrutura: no("Document", no("L", li("1"), li("2"), li("3"))) })]);
    expect(paragrafosDe(d).map((p) => [p.papel, p.nivel, textoDo(p)])).toEqual([["lista", 0, "Ferramentas"], ["lista", 1, "Pá"], ["lista", 0, "Vasos"]]);
  });

  it("os quadros que ela só agrupa, sem dizer o papel, não viram um parágrafo só", () => {
    const textos = [escrita("Dica do mês", 90, 100, { marca: "1" }), escrita("Regue cedo.", 90, 140, { marca: "2" })];
    const d = entendidas([pagina(1, { textos, estrutura: no("Document", no("NonStruct", no("NonStruct", m("1"))), no("NonStruct", no("NonStruct", m("2")))) })]);
    expect(textosDe(d)).toEqual(["Dica do mês", "Regue cedo."]);
  });

  it("o que ela esqueceu não se perde", () => {
    const textos = [escrita("Um parágrafo dito pelo PDF, com um bom tamanho", 72, 60, { marca: "1" }), escrita("esquecido", 72, 100), escrita("Outro parágrafo dito pelo PDF, também comprido", 72, 140, { marca: "2" })];
    const d = entendidas([pagina(1, { textos, estrutura: no("Document", no("P", m("1")), no("P", m("2"))) })]);
    expect(textosDe(d)[1]).toBe("esquecido");
  });
});

describe("figuras, notas e comentários", () => {
  it("o gráfico de linhas vira uma imagem só, com os rótulos, e avisa", () => {
    const barra = (x: number, alto: number) => fundo(x, 300 - alto, x + 30, 300, "cc6600");
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 60), ...["jan", "fev", "mar"].map((t, i) => escrita(t, 100 + i * 60, 308, { tamanho: 7 })), escrita("Figura 1. Visitas", 72, 330, { tamanho: 9 })], fundos: [barra(100, 80), barra(160, 40), barra(220, 100)] })]);
    const figuras = blocosDe(d).filter((b) => b.tipo === "figura");
    expect(figuras).toHaveLength(1);
    expect(figuras[0]).toMatchObject({ alt: "jan fev mar" });
    expect(textosDe(d).at(-1)).toBe("Figura 1. Visitas");
    expect(d.conferir).toEqual([{ pagina: 1, motivo: "desenho-virou-imagem" }]);
  });

  it("a nota de rodapé vira nota, e o espaço depois da chamada fica", () => {
    const d = entendidas([
      pagina(1, { textos: [...corrido([L1, L2, L3], 60), escrita("Existe desde 1980", 72, 120), escrita("1", 157, 116, { tamanho: 6 }), escrita("e nunca parou.", 164, 120), escrita("1", 72, 757, { tamanho: 6 }), escrita("Segundo o arquivo.", 77, 760, { tamanho: 8 })] }),
    ]);
    const p = paragrafosDe(d).at(-1)!;
    expect(p.trechos.map((t) => (t.tipo === "texto" ? t.texto : `<${t.tipo}>`)).join("")).toBe("Existe desde 1980<nota> e nunca parou.");
    expect(d.notas.map((n) => n.blocos.map(textoDo))).toEqual([["Segundo o arquivo."]]);
  });

  it("o comentário solto se prende ao texto mais perto", () => {
    const d = entendidas([pagina(1, { textos: [escrita("Longe dali", 72, 100), escrita("Bem ao lado", 72, 300)] })], {}, [{ pagina: 1, numero: 0, texto: "oi", autor: "Ana", data: null, ponto: { x: 400, y: 298 } }]);
    expect(paragrafosDe(d)[1]!.trechos[0]).toMatchObject({ texto: "Bem ao lado", estilo: { comentarios: [0] } });
  });
});

describe("fórmulas", () => {
  const conta = (nome: string) => ({ letra: { nome, negrito: false, italico: true, serifa: true, mono: false } });
  const formulasDe = (d: ReturnType<typeof entendidas>) => paragrafosDe(d).flatMap((p) => p.trechos.filter((t) => t.tipo === "formula"));
  const barra = (x1: number, x2: number, y: number): Traco => deitado(x1, x2, y, 0.4);

  it("a fração no meio da frase vira imagem, com as palavras dela, e a frase continua", () => {
    const d = entendidas([pagina(1, { textos: [escrita("A terra ocupa", 72, 100), escrita("a", 141.5, 96, { tamanho: 7, ...conta("CMMI7") }), escrita("b", 141.5, 105, { tamanho: 7, ...conta("CMMI7") }), escrita("do vaso de barro.", 150, 100)], tracos: [barra(141, 145.5, 97.5)] })]);
    expect(textosDe(d)).toEqual(["A terra ocupa a b do vaso de barro."]);
    expect(formulasDe(d)).toMatchObject([{ alt: "a b" }]);
    expect(d.conferir).toContainEqual({ pagina: 1, motivo: "formula-virou-imagem" });
  });

  it("preço, data, H₂O, m² e uma palavra sublinhada continuam texto", () => {
    const d = entendidas([pagina(1, { textos: [
      escrita("Custa R$ 10,50 por m", 72, 100), escrita("2", 172, 96, { tamanho: 6 }), escrita(" desde 25/12/2025.", 175, 100),
      escrita("A água é H", 72, 130), escrita("2", 122, 132, { tamanho: 6 }), escrita("O, e 3/4 dela é do vaso de barro.", 125, 130),
    ], tracos: [barra(72, 97, 102)] })]);
    expect(textosDe(d)).toEqual(["Custa R$ 10,50 por m2 desde 25/12/2025.", "A água é H2O, e 3/4 dela é do vaso de barro."]);
    expect(formulasDe(d)).toEqual([]);
    expect(d.conferir).toEqual([]);
  });

  it("o que só parece fração continua texto: um preço, uma data e um sublinhado com números embaixo, e uma soma numa tabela", () => {
    const d = entendidas([pagina(1, { textos: [
      escrita("A muda custa R$ 12,50 na feira e", 72, 100), escrita("o vaso de barro R$ 38,00 na loja.", 72, 113),
      escrita("A rega de 25/12/2025 foi curta e", 72, 150), escrita("a outra de 26/12/2025 foi longa.", 72, 163),
      escrita("Conta 24 vasos e", 72, 200), escrita("sobra 18 deles.", 72, 213),
      ...[["Terra", "12,50"], ["Vaso", "38,00"], ["Total", "50,50"]].flatMap(([nome, valor], i) => [escrita(nome!, 72, 300 + i * 14), escrita(valor!, 300, 300 + i * 14)]),
      ...[["Alface", "20", "4"], ["Rúcula", "15", "4"]].flatMap(([nome, a, b], i) => [escrita(nome!, 72, 400 + i * 14), escrita(a!, 200, 400 + i * 14), escrita(b!, 300, 400 + i * 14)]),
    ], tracos: [barra(137, 177, 102), barra(122, 172, 152), barra(102, 112, 202), barra(298, 327, 317.5), barra(198, 212, 404), barra(298, 307, 404)] })]);
    expect(formulasDe(d)).toEqual([]);
    expect(blocosDe(d).some((b) => b.tipo === "figura")).toBe(false);
    expect(d.conferir.filter((c) => c.motivo === "formula-virou-imagem")).toEqual([]);
    const tudo = [...textosDe(d), ...tabelasDe(d).flatMap((t) => celulasDe(t).flat())].join(" ");
    for (const t of ["R$ 12,50", "R$ 38,00", "25/12/2025", "26/12/2025", "24 vasos", "18 deles", "50,50"]) expect(tudo).toContain(t);
  });

  it("“½” no meio de uma conta, sem “=” ao lado, é uma fração", () => {
    const d = entendidas([pagina(1, { textos: [escrita("A planta segue", 72, 100), escrita("f", 146, 100, conta("CMMI10")), escrita("1", 154, 93, conta("CMR10")), escrita("2", 154, 107, conta("CMR10")), escrita("g", 161, 100, conta("CMMI10")), escrita("durante o ano inteiro.", 171, 100)], tracos: [barra(153.5, 159.5, 97.5)] })]);
    expect(textosDe(d)).toHaveLength(1);
    expect(formulasDe(d).map((t) => t.alt.replace(/\s/g, ""))).toEqual(["f12g"]);
  });

  it("o expoente não rouba a chamada da nota", () => {
    const d = entendidas([pagina(1, { textos: [
      escrita("O lado h", 72, 100, conta("CMMI10")), escrita("1", 112, 96, { tamanho: 6, ...conta("CMR6") }), escrita(" cresce 10", 115, 100), escrita("1", 165, 96, { tamanho: 6 }), escrita(" vezes na chuva", 168, 100), escrita("1", 243, 96, { tamanho: 6 }), escrita(" de verão.", 246, 100),
      ...cheia(130, 640),
      escrita("1", 72, 756, { tamanho: 5 }), escrita(" Medido pela vizinha com um balde.", 75, 760, { tamanho: 8 }),
    ], tracos: [deitado(72, 200, 745)] })]);
    const notas = [...d.notas.values()];
    expect(notas).toHaveLength(1);
    const primeiro = paragrafosDe(d)[0]!.trechos;
    const i = primeiro.findIndex((t) => t.tipo === "nota");
    expect(primeiro.slice(0, i).map((t) => (t.tipo === "texto" ? t.texto : "")).join("")).toBe("O lado h1 cresce 101 vezes na chuva");
  });
});

describe("o espaço que a virada da página esconde", () => {
  const conta = (nome: string) => ({ letra: { nome, negrito: false, italico: true, serifa: true, mono: false } });
  /** Uma conta em linha própria, de 22 pontos de altura. */
  const daConta = (base: number): Pedaco[] => [escrita("f =", 250, base, conta("CMMI10")), escrita("1", 270, base - 7, conta("CMR10")), escrita("2", 270, base + 7, conta("CMR10"))];
  const traco = (base: number) => deitado(269, 276, base - 2.5, 0.4);
  const foto = (y: number, alto = 60) => ({ x1: 150, y1: y, x2: 450, y2: y + alto, op: 9200, marca: null, densidade: 2 });
  const NOVO = "Quando chove, a conta";
  const novo = (base: number) => corrido([`${NOVO} é outra e a pessoa não precisa regar nada naquele dia nem no seguinte, mas`, L2, L3], base);

  it("a fórmula no pé e a frase no alto da outra: o mesmo espaço que as outras fórmulas têm", () => {
    const d = entendidas([
      pagina(1, { textos: [...cheia(60, 330), ...daConta(355), ...corrido([L1, L2, L3], 390), ...cheia(445, 720), ...daConta(740)], tracos: [traco(355), traco(740)] }),
      pagina(2, { textos: [...novo(60), ...cheia(115, 740)] }),
    ]);
    const blocos = blocosDe(d);
    const [meio, pe] = blocos.flatMap((b, i) => (b.tipo === "figura" ? [blocos[i + 1]!] : []));
    expect(pe).toMatchObject({ tipo: "paragrafo" });
    expect(textoDo(pe as never)).toContain(NOVO);
    expect(pe!.novaPagina).toBeUndefined();
    expect(meio!.antes).toBeGreaterThan(5);
    expect(pe!.antes).toBeCloseTo(meio!.antes!, 1);
  });

  it("a frase no pé e a fórmula no alto da outra: o espaço de baixo dela, ou quase uma linha se não houver outro", () => {
    const pe = pagina(1, { textos: [...cheia(60, 735), ...corrido([L1, L2, L3], 735)] });
    const com = blocosDe(entendidas([pe, pagina(2, { textos: [...daConta(70), ...cheia(105, 740)], tracos: [traco(70)] })]));
    const i = com.findIndex((b) => b.tipo === "figura");
    expect(com[i]!.novaPagina).toBeUndefined();
    expect(com[i]!.antes).toBeGreaterThan(5);
    expect(com[i]!.antes).toBeCloseTo(com[i + 1]!.antes!);
    const so = blocosDe(entendidas([pe, pagina(2, { textos: daConta(70), tracos: [traco(70)] })])).at(-1)!;
    expect(so).toMatchObject({ tipo: "figura", antes: 8 });
  });

  it("o título no alto da outra página continua com o espaço dele, e não o da fórmula", () => {
    const titulo = (t: string, base: number) => escrita(t, 72, base, { tamanho: 16, negrito: true });
    const d = entendidas([
      pagina(1, { textos: [titulo("A luz", 60), ...cheia(90, 330), ...daConta(355), ...corrido([L1, L2, L3], 390), titulo("A terra", 460), ...cheia(490, 720), ...daConta(740)], tracos: [traco(355), traco(740)] }),
      pagina(2, { textos: [titulo("A rega", 70), ...cheia(100, 740)] }),
    ]);
    const rega = paragrafosDe(d).find((p) => textoDo(p) === "A rega")!;
    expect(rega).toMatchObject({ papel: "titulo", antes: null });
    expect(rega.novaPagina).toBeUndefined();
    expect(d.titulos[rega.nivel - 1]!.antes).toBeGreaterThan(20);
  });

  it("depois do fim de uma frase que veio da outra página, vale a distância que está na página", () => {
    const d = entendidas([pagina(1, { textos: [...cheia(60, 690), ...corrido([L1, L2, L1, L2, L1], 700).slice(0, 4)] }), pagina(2, { textos: [...corrido(["sem sol nenhuma muda cresce direito, e a pessoa desiste antes de colher a primeira", L3], 60), ...cheia(200, 740)], imagens: [foto(100)] })]);
    const f = blocosDe(d).find((b) => b.tipo === "figura")!;
    // Da última linha, em 73, até a foto, em 100.
    expect(f.antes).toBeGreaterThan(18);
    expect(f.antes).toBeLessThan(27);
  });

  it("a frase que passa pela figura do alto da página não deixa um buraco debaixo dela", () => {
    const d = entendidas([
      pagina(1, { textos: [...cheia(60, 690), ...corrido([L1, L2, L1, L2, L1], 700).slice(0, 4)] }),
      pagina(2, { textos: [...corrido([L2, L1, L2, L1, L3], 140), ...novo(220), ...cheia(290, 740)], imagens: [foto(50)] }),
    ]);
    const blocos = blocosDe(d);
    const i = blocos.findIndex((b) => b.tipo === "figura");
    expect(textoDo(blocos[i + 1] as never)).toContain(NOVO);
    expect(blocos[i + 1]!.antes).toBeLessThan(21);
  });

  it("o título que vem depois de duas colunas, na outra página, guarda o espaço de cima", () => {
    const coluna = (x: number, ate: number) => Array.from({ length: 53 }, (_, i) => escrita("Uma linha da coluna que vai até o fim", x, 60 + i * 13, { ate }));
    const titulo = (t: string, base: number) => escrita(t, 72, base, { tamanho: 16, negrito: true });
    const d = entendidas([
      pagina(1, { textos: [...coluna(72, 280), ...coluna(312, 520)] }),
      pagina(2, { textos: [titulo("A rega", 72), ...corrido([L1, L2, L3], 100), titulo("O vaso", 170), ...corrido([L1, L2, L3], 198), ...cheia(250, 740)] }),
    ]);
    const [rega, vaso] = paragrafosDe(d).filter((p) => p.papel === "titulo");
    expect(textoDo(rega!)).toBe("A rega");
    expect(d.secoes.map((s) => [s.colunas.quantas, s.continua])).toEqual([[2, false], [1, true]]);
    expect([rega!.novaPagina, rega!.antes]).toEqual([undefined, vaso!.antes]);
  });
});

describe("as folhas de antes do texto", () => {
  const noMeio = (t: string, y: number, como: Parameters<typeof escrita>[3] = {}) => escrita(t, 296 - (t.length * (como.tamanho ?? 10)) / 4, y, como);
  const logotipo = (x1: number, y1: number, lado: number) => ({ x1, y1, x2: x1 + lado, y2: y1 + lado, densidade: 2, op: 1, marca: null });
  const nome = noMeio("Marina da Horta", 97, { tamanho: 14 });
  const pe = [noMeio("Serra Clara", 760), noMeio("2026", 774)];
  const capa = (mais: Partial<Parameters<typeof pagina>[1]> = {}) => pagina(1, { textos: [nome, noMeio("Quanto cresce um canteiro", 380, { tamanho: 20, negrito: true }), noMeio("de lado grande", 404, { tamanho: 20, negrito: true }), ...pe], ...mais });
  const rosto = pagina(2, { textos: [nome, noMeio("Quanto cresce um canteiro", 300, { tamanho: 14, negrito: true }), noMeio("Orientador: Rui Campos", 420), ...pe] });
  const texto = (n: number, mais: Pedaco[] = []) => pagina(n, { textos: [...cheia(80, 760), ...mais] });
  /** As páginas do Word: quebra na folha ou na seção. */
  const folhas = (d: ReturnType<typeof entendidas>) => {
    const saida: string[][] = [];
    for (const s of d.secoes) s.blocos.forEach((b, i) => {
      if (i === 0 || b.novaPagina) saida.push([]);
      if (b.tipo === "paragrafo") saida.at(-1)!.push(textoDo(b).trim());
    });
    return saida;
  };

  it("o logotipo que passa da margem não empurra a página: fica preso no lugar dele, no tamanho dele", () => {
    const com = entendidas([capa({ imagens: [logotipo(20, 20, 110), logotipo(480, 30, 90)] }), rosto, texto(3), texto(4)]);
    const sem = entendidas([capa(), rosto, texto(3), texto(4)]);
    expect(blocosDe(com).flatMap((b) => (b.tipo === "figura" ? [{ ...b.solta, largura: b.largura }] : []))).toEqual([{ x: 19, y: 19, atras: false, largura: 112 }, { x: 479, y: 29, atras: false, largura: 92 }]);
    expect(com.secoes.map((s) => s.margens)).toEqual(sem.secoes.map((s) => s.margens));
    expect(com.secoes[0]!.margens.esquerda).toBeCloseTo(72, 0);
  });

  it("numa página de poucas linhas do meio do texto, a figura passa da margem como no PDF", () => {
    const d = entendidas([texto(1), pagina(2, { textos: corrido([L1, L2, L3], 80), imagens: [logotipo(40, 200, 500)] }), texto(3)]);
    expect(blocosDe(d).filter((b) => b.tipo === "figura")).toMatchObject([{ largura: 502, recuo: expect.closeTo(-33, 0) }]);
    expect(d.secoes[0]!.margens.esquerda).toBeCloseTo(72, 0);
  });

  it("o nome que se repete na capa e na folha de rosto é delas, e não um cabeçalho", () => {
    const d = entendidas([capa(), rosto, texto(3), texto(4)]);
    expect(d.secoes.every((s) => s.cabecalho === null)).toBe(true);
    expect(textosDe(d).filter((t) => t === "Marina da Horta")).toHaveLength(2);
  });

  it("cada uma continua sendo uma página, mesmo com a cidade e o ano no pé da folha", () => {
    const d = entendidas([capa(), rosto, texto(3), texto(4)]);
    expect(folhas(d).slice(0, 2)).toEqual([["Marina da Horta", "Quanto cresce um canteiro de lado grande", "Serra Clara", "2026"], ["Marina da Horta", "Quanto cresce um canteiro", "Orientador: Rui Campos", "Serra Clara", "2026"]]);
  });

  it("a que começa acima do texto das outras tem a margem dela, e as outras não sobem", () => {
    const numero = (n: number) => escrita(String(n), 500, 60);
    const alta = capa({ textos: [noMeio("UNIVERSIDADE INVENTADA", 40), ...capa().textos] });
    const d = entendidas([alta, texto(2, [numero(2)]), texto(3, [numero(3)]), texto(4, [numero(4)])]);
    expect(d.secoes.map((s) => Math.round(s.margens.cima))).toEqual([31, 71]);
    expect(d.secoes[1]!.numeracao).toEqual({ inicio: 2, formato: "decimal" });
  });

  it("o que está no pé de uma delas, como uma dedicatória, continua no pé: é a margem que o põe lá, e não um espaço que o Word ignora", () => {
    const d = entendidas([capa(), pagina(2, { textos: [escrita("Para quem rega a horta.", 400, 720)] }), texto(3), texto(4)]);
    expect(d.secoes[1]!.margens.cima).toBeCloseTo(711, 0);
    expect(folhas(d)[1]).toEqual(["Para quem rega a horta."]);
  });

  it("o título centrado em várias linhas continua centrado e com a mesma quebra", () => {
    const p = paragrafosDe(entendidas([capa({ imagens: [logotipo(20, 20, 110)] }), rosto, texto(3), texto(4)])).find((o) => textoDo(o).startsWith("Quanto cresce"))!;
    expect(p.alinhamento).toBe("centro");
    expect(p.trechos.map((t) => (t.tipo === "texto" ? t.texto : `<${t.tipo}>`)).join("")).toBe("Quanto cresce um canteiro<quebra>de lado grande");
  });
});

describe("as linhas de assinar", () => {
  const riscadas = (d: ReturnType<typeof entendidas>) => paragrafosDe(d).filter((p) => p.paradas?.some((t) => t.riscada)).map((p) => p.paradas!.map((t) => [Math.round(t.x), !!t.riscada]));

  it("um traço sozinho, com um nome logo embaixo, fica, e o nome não vira título", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 100), escrita("Rui Campos Leal", 260, 235, { negrito: true }), escrita("Orientador", 272, 248)], tracos: [deitado(200, 395, 220)] })]);
    expect(riscadas(d)).toEqual([[[128, false], [323, true]]]);
    expect(textosDe(d).slice(-3)).toEqual(["  ", "Rui Campos Leal", "Orientador"]);
    expect(paragrafosDe(d).every((p) => p.papel === "texto")).toBe(true);
  });

  it("dois lado a lado são uma linha só, com os dois traços", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 100), escrita("Rui Campos Leal", 110, 235), escrita("Joana Dias Melo", 360, 235)], tracos: [deitado(72, 222, 220), deitado(322, 472, 220)] })]);
    expect(riscadas(d)).toEqual([[[150, true], [250, false], [400, true]]]);
  });

  it("um traço de lado a lado, o de uma nota de rodapé e o que está colado no texto de cima não são para assinar", () => {
    const d = entendidas([pagina(1, { textos: [...corrido([L1, L2, L3], 100), ...corrido([L1, L2, L3], 180), escrita("Um assunto", 72, 260), escrita("Outra coisa logo embaixo", 72, 290), ...cheia(330, 680), escrita("1 Medido pela vizinha com um balde.", 72, 760, { tamanho: 8 })], tracos: [deitado(72, 520, 160), deitado(72, 160, 266), deitado(72, 200, 745)] })]);
    expect(riscadas(d)).toEqual([]);
  });
});

describe("o documento", () => {
  it("é português quando o PDF não diz, e completa o país", () => {
    const uma = [pagina(1, { textos: [escrita("Oi", 72, 100)] })];
    expect(entendidas(uma).idioma).toBe("pt-BR");
    expect(entendidas(uma, { idioma: "en" }).idioma).toBe("en-US");
    expect(entendidas(uma, { idioma: "pt-pt" }).idioma).toBe("pt-PT");
  });

  it("não inventa título nem autor", () => {
    expect(entendidas([pagina(1, {})], { titulo: "untitled", autor: "Ana" })).toMatchObject({ titulo: null, autor: "Ana" });
  });
});

describe("o que se via nos PDFs do dia a dia", () => {
  it("um telefone ou um número com três casas no começo da linha não é item de lista", () => {
    const d = entendidas([pagina(1, { textos: [escrita("(00) 5555-0102 é da portaria", 72, 100), escrita("(00) 5555-0103 é da garagem", 72, 113), escrita("001. Parafuso", 72, 160), escrita("002. Porca", 72, 173)] })]);
    expect(paragrafosDe(d).map((p) => p.papel)).not.toContain("lista");
    expect(textosDe(d).join(" ")).toBe("(00) 5555-0102 é da portaria (00) 5555-0103 é da garagem 001. Parafuso 002. Porca");
  });

  it("a lista que conta 09., 10. continua com o zero", () => {
    const d = entendidas([pagina(1, { textos: [escrita("08. Alface", 72, 100), escrita("09. Rúcula", 72, 120), escrita("10. Couve", 72, 140)] })]);
    expect(textosDe(d)).toEqual(["Alface", "Rúcula", "Couve"]);
    expect(d.listas.map((l) => [l[0]!.formato, l[0]!.inicio])).toEqual([["decimal0", 8]]);
  });

  it("a faixa colorida em pé divide a página em lados, e o desenho dentro dela não engole o texto", () => {
    const d = entendidas([pagina(1, {
      fundos: [fundo(0, 0, 190, 842, "223344")],
      desenhos: [{ x1: 50, y1: 40, x2: 140, y2: 130, op: 9100, marca: null }],
      textos: [escrita("Contato", 30, 180, { cor: "ffffff" }), escrita("Serra Clara", 30, 200, { cor: "ffffff" }), ...corrido(["Uma linha inteira de texto do lado direito,", "outra linha inteira que segue a primeira", "e acaba."], 100, { x: 220, ate: 540 })],
    })]);
    const [t] = tabelasDe(d);
    expect(t!.soLugar).toBe(true);
    expect(t!.linhas[0]!.celulas.map((c) => c.fundo)).toEqual(["223344", undefined]);
    expect(celulasDe(t!)[0]).toEqual(["\nContato\nSerra Clara", "Uma linha inteira de texto do lado direito, outra linha inteira que segue a primeira e acaba."]);
    expect(d.conferir).toEqual([]);
  });
});
