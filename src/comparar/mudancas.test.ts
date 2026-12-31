// @vitest-environment node
import { describe, expect, it } from "vitest";
import { escrita, pagina } from "../conversor/para-testes.ts";
import { documentoDe, osDois } from "./documento.ts";
import { compararDocumentos } from "./mudancas.ts";
import { curta, documento, folha, mudancas, texto, todas } from "./para-testes.ts";

const BASE = ["O barco sai do porto às sete da manhã e volta antes do almoço.", "Leve água, chapéu e um casaco leve, porque venta no mar.", "Crianças pequenas ficam sentadas e usam colete durante a viagem inteira."];
const com = (i: number, p: string) => BASE.map((b, k) => (k === i ? p : b));

describe("o que não é mudança", () => {
  it.each([
    ["aspas de outro tipo", 'Ele disse "já vou" e foi.', "Ele disse “já vou” e foi."],
    ["apóstrofo de outro tipo", "O copo d'água caiu no chão.", "O copo d’água caiu no chão."],
    ["travessão, meia-risca e hífen", "O horário - das sete às nove - mudou.", "O horário — das sete às nove – mudou."],
    ["espaço que não quebra", "Custa R$ 10 na feira de lá.", "Custa R$\u00a010 na feira de lá."],
    ["espaço junto da pontuação", "Custa R$ 10 , na feira de lá.", "Custa R$10, na feira de lá."],
    ["letras juntas numa só", "O oficial afirmou que afinal ficou.", "O oﬁcial aﬁrmou que aﬁnal ﬁcou."],
    ["reticências", "Ele pensou... e foi embora.", "Ele pensou… e foi embora."],
    ["bolinha de lista", "• Leve água e chapéu para todos.", "◦ Leve água e chapéu para todos."],
    ["linha de preencher de outro tamanho", "Nome: __________ e a idade dele.", "Nome: _______________________ e a idade dele."],
    ["acento em duas partes", "Amanhã é sábado.", "Amanhã é sábado.".normalize("NFD")],
    ["título espaçado", "CONTRATO DE LOCAÇÃO", "C O N T R A T O   D E   L O C A Ç Ã O"],
    ["número pequeno no alto", "A área tem 80 m² no total medido.", "A área tem 80 m² no total medido."],
  ])("%s", (_nome, a, b) => {
    // `escrita` põe uma letra em cada lugar: a que ocupa dois não serve para ela.
    expect(mudancas(texto([...BASE, a.normalize("NFC")]), texto([...BASE, b.normalize("NFKC") === a.normalize("NFKC") && b.includes("ﬁ") ? b.replace(/ﬁ/g, "fi") : b]))).toEqual([]);
  });

  it("a palavra partida no fim da linha", () => {
    const a = texto([...BASE, "O passeio dura a manhã inteira e quem quiser pode ficar para conversar depois."]);
    const b = texto([...BASE, "O passeio dura a manhã inteira e quem quiser pode ficar para conver-\nsar depois."]);
    expect(mudancas(a, b)).toEqual([]);
    // E a que já tinha hífen, partida nele.
    expect(mudancas(texto([...BASE, "Leve o guarda-chuva grande, que o tempo vira de repente por lá."]), texto([...BASE, "Leve o guarda-\nchuva grande, que o tempo vira de repente por lá."]))).toEqual([]);
  });

  it("quebras de linha e de página em outro lugar", () => {
    const longo = "O passeio dura a manhã inteira e quem quiser pode ficar\npara conversar depois com o dono do barco e a família dele\nno restaurante da praia.";
    expect(mudancas(texto([...BASE, longo]), texto(BASE, [longo.replaceAll("\n", " ").replace("ficar para", "ficar\npara")]))).toEqual([]);
  });
});

describe("o que é mudança", () => {
  it.each([
    ["maiúscula", "O locador paga a taxa.", "O Locador paga a taxa.", ["trocou", "locador", "Locador"]],
    ["um algarismo", "Custa R$ 1.500,00 por mês.", "Custa R$ 1.600,00 por mês.", ["trocou", "1.500,00", "1.600,00"]],
    ["a vírgula do número", "Custa R$ 10,50 cada um.", "Custa R$ 105,0 cada um.", ["trocou", "10,50", "105,0"]],
    ["ponto que virou vírgula", "Mede 1.500 metros de frente.", "Mede 1,500 metros de frente.", ["trocou", "1.500", "1,500"]],
    ["um não a mais", "Quem perder a chave paga.", "Quem não perder a chave paga.", ["entrou", "", "não"]],
    ["se não e senão", "Avise, se não puder vir.", "Avise, senão puder vir.", ["trocou", "se não", "senão"]],
    ["um acento", "Ele é a favor da obra.", "Ele e a favor da obra.", ["trocou", "é", "e"]],
    ["um sinal", "Pague em dia, e com juros.", "Pague em dia; e com juros.", ["trocou", "dia,", "dia;"]],
    ["o sinal de menos", "O saldo é de -5,00 hoje.", "O saldo é de 5,00 hoje.", ["saiu", "-", ""]],
    ["quadrado marcado", "☐ Aceito receber avisos por carta.", "☒ Aceito receber avisos por carta.", ["trocou", "☐", "☒"]],
    ["uma data", "Vale até 12/05/2026 e só.", "Vale até 12/06/2026 e só.", ["trocou", "12/05/2026", "12/06/2026"]],
    ["um elevado", "A área é de 10² metros.", "A área é de 10³ metros.", ["trocou", "10²", "10³"]],
  ] as const)("%s", (_nome, a, b, esperada) => {
    expect(mudancas(texto([...BASE, a]), texto([...BASE, b]))).toEqual([esperada]);
  });

  it("vizinhas viram uma só; longe uma da outra, são duas", () => {
    expect(mudancas(texto(BASE), texto(com(0, "O navio parte do porto às sete da manhã e volta antes do jantar.")))).toEqual([
      ["trocou", "barco sai", "navio parte"],
      ["trocou", "almoço", "jantar"],
    ]);
  });

  it("um parágrafo novo entra inteiro, e não pela metade", () => {
    // Os dois começam com a mesma palavra: a conta podia dizer que entrou "barco … O".
    const novo = "O barco leva coletes para todos os passageiros, sem exceção.";
    expect(mudancas(texto(BASE), texto([novo, ...BASE]))).toEqual([["entrou", "", novo]]);
    expect(mudancas(texto([novo, ...BASE]), texto(BASE))).toEqual([["saiu", novo, ""]]);
  });

  it("um parágrafo que mudou de lugar é uma mudança", () => {
    expect(mudancas(texto(BASE), texto([BASE[1]!, BASE[2]!, BASE[0]!]))).toEqual([["mudou-de-lugar", BASE[0], BASE[0]]]);
  });

  it("um pedaço curto igual em outro lugar não é certeza: saiu daqui e entrou ali", () => {
    const [a, b] = [["Item um: 180,00", ...BASE, "Item dois: 640,00"], ["Item um: 640,00", ...BASE, "Item dois: 180,00"]];
    expect(mudancas(texto(a), texto(b))).toEqual([
      ["trocou", "180,00", "640,00"],
      ["trocou", "640,00", "180,00"],
    ]);
  });
});

describe("a numeração que andou", () => {
  const nomes = ["Do objeto", "Do prazo", "Do preço", "Da entrega", "Da garantia", "Do foro"];
  const clausulas = (ns: string[], cita = "") => ns.flatMap((n, i) => [`Cláusula ${i + 1}. ${n}`, `${i + 1}.1. O texto que fala ${n.toLowerCase()} fica igual nos dois papéis.${n === "Do foro" ? cita : ""}`]);

  it("uma cláusula nova conta como duas mudanças: ela, e a numeração a partir dali", () => {
    const nova = [...nomes.slice(0, 2), "Da multa", ...nomes.slice(2)];
    expect(mudancas(texto(clausulas(nomes)), texto(clausulas(nova)))).toEqual([
      ["entrou", "", "Cláusula 3. Da multa 3.1. O texto que fala da multa fica igual nos dois papéis."],
      ["numeracao", "3", "4"],
    ]);
  });

  it("a frase que cita a cláusula que andou não é mudança; a que passou a citar outra, é", () => {
    const nova = [...nomes.slice(0, 2), "Da multa", ...nomes.slice(2)];
    const [a, certa, errada] = [clausulas(nomes, " Vale o que diz a cláusula 4."), clausulas(nova, " Vale o que diz a cláusula 5."), clausulas(nova, " Vale o que diz a cláusula 6.")];
    expect(mudancas(texto(a), texto(certa)).map(([t]) => t)).toEqual(["entrou", "numeracao"]);
    expect(mudancas(texto(a), texto(errada)).at(-1)).toEqual(["trocou", "4", "6"]);
    // A numeração andou e a frase ficou como estava: agora ela aponta para outra cláusula.
    expect(mudancas(texto(a), texto(clausulas(nova, " Vale o que diz a cláusula 4."))).map(([t]) => t)).toEqual(["entrou", "numeracao"]);
  });

  it("um número trocado, sem que a contagem ande, é mudança", () => {
    const b = clausulas(nomes).map((l) => l.replace("Cláusula 4.", "Cláusula 9."));
    expect(mudancas(texto(clausulas(nomes)), texto(b))).toEqual([["trocou", "4", "9"]]);
  });

  it("entrou uma e saiu outra: a contagem anda uma vez, e volta sozinha", () => {
    const falas = ["A casa fica na beira do rio.", "Dura um ano e pode ser renovado por outro.", "Paga-se no quinto dia de cada mês.", "As chaves são entregues na portaria.", "Três aluguéis ficam guardados no banco.", "Qualquer briga se resolve em Serra Clara."];
    const numeradas = (fs: string[]) => fs.map((f, i) => `${i + 1}. ${f}`);
    expect(mudancas(texto(numeradas(falas)), texto(numeradas(["Quem atrasar paga multa de dez por cento.", ...falas.slice(0, 4), ...falas.slice(5)])))).toEqual([
      ["entrou", "", "1. Quem atrasar paga multa de dez por cento."],
      ["numeracao", "1", "2"],
      ["saiu", "5. Três aluguéis ficam guardados no banco.", ""],
    ]);
  });
});

describe("o alto e o pé das páginas", () => {
  const comPe = (ps: string[][], pe: (n: number) => string) => documentoDe(ps.map((linhas, i) => folha(pagina(i + 1, { textos: [escrita("Caderno de passeios", 72, 40), ...linhas.map((l, k) => escrita(l, 72, 90 + k * 27)), escrita(pe(i + 1), 280, 800)] }))));
  const MAIS = ["O dono do barco se chama Raimundo e conhece cada pedra da baía.", "O café é servido no trapiche, com bolo de fubá e queijo da serra.", "Quem enjoa deve sentar no meio e olhar para a linha do horizonte."];

  it("não caem no meio do texto quando a quebra muda", () => {
    const a = comPe([[...BASE, MAIS[0]!], MAIS.slice(1)], (n) => `Página ${n} de 2`);
    const b = comPe([BASE.slice(0, 2), [BASE[2]!, MAIS[0]!], MAIS.slice(1)], (n) => `Página ${n} de 3`);
    expect(mudancas(a, b)).toEqual([]);
  });

  it("uma mudança neles aparece uma vez, e não em cada página", () => {
    const [a, b] = [comPe([BASE, MAIS], (n) => `Edição de março ${n}`), comPe([BASE, MAIS], (n) => `Edição de abril ${n}`)];
    expect(mudancas(a, b)).toEqual([["trocou", "março", "abril"]]);
  });

  it("o número do contrato que mudou só na segunda página, e por acaso parece contar as páginas, é mudança", () => {
    const [a, b] = [comPe([BASE, MAIS], () => "Contrato nº 12/2026"), comPe([BASE, MAIS], (n) => `Contrato nº ${n + 11}/2026`)];
    expect(mudancas(a, b)).toEqual([["trocou", "12", "13"]]);
    expect(mudancas(b, a)).toEqual([["trocou", "13", "12"]]);
    // O que conta as páginas nos dois não é mudança, tenha o novo quantas tiver.
    expect(mudancas(comPe([BASE, MAIS], (n) => `Caderno 7, ${n + 4}`), comPe([[...BASE, ...MAIS]], (n) => `Caderno 7, ${n + 4}`))).toEqual([]);
  });

  it("uma lista que continua de uma página à outra não tem cabeçalho, quebre onde quebrar", () => {
    const linhas = Array.from({ length: 120 }, (_, i) => `${String((i % 28) + 1).padStart(2, "0")}/0${1 + Math.floor(i / 28)} Compra ${10 + ((i * 37) % 90)},00`);
    const em = (n: number, ls = linhas) => documentoDe(Array.from({ length: Math.ceil(ls.length / n) }, (_, p) => folha(pagina(p + 1, { textos: ls.slice(p * n, p * n + n).map((l, k) => escrita(l, 72, 60 + k * 21)) }))));
    expect(mudancas(em(28), em(33))).toEqual([]);
    // A primeira linha de uma página, que passaria por cabeçalho, mudou: aparece.
    expect(mudancas(em(28), em(33, linhas.with(28, linhas[28]!.replace(/\d+,00/, "7,00"))))).toEqual([["trocou", linhas[28]!.split(" ")[2], "7,00"]]);
  });

  it("a frase que abre duas páginas, e passa por cabeçalho, não saiu quando no outro as páginas quebram em outro ponto", () => {
    const FRASE = "A caixa de água foi lavada em março, e a próxima lavagem fica para setembro.";
    const ata = (...ps: string[][]) => documentoDe(ps.map((ls, i) => folha(pagina(i + 1, { textos: [escrita("Condomínio Vale Verde", 72, 40), ...ls.map((l, k) => escrita(l, 72, 80 + k * 13))] }))));
    const a = ata([FRASE, ...BASE, FRASE], [FRASE, ...MAIS]);
    expect(mudancas(a, ata([FRASE, ...BASE], [FRASE, FRASE, ...MAIS]))).toEqual([]);
    // Uma a menos é mudança, e o cabeçalho que saiu de uma folha também, mesmo com o título igual a ele logo embaixo.
    expect(mudancas(a, ata([FRASE, ...BASE], [FRASE, ...MAIS]))).toEqual([["saiu", FRASE, ""]]);
    const comTitulo = (daSegunda: string[]) => ata([FRASE, ...BASE], [...daSegunda, FRASE, ...MAIS], [FRASE, ...BASE]);
    expect(mudancas(comTitulo([FRASE]), comTitulo([]))).not.toEqual([]);
  });

  it("o número impresso numa página que não anda com ela é mudança; contar de outro número, uma só", () => {
    const paginas = [BASE.slice(0, 1), BASE.slice(1), MAIS.slice(0, 2), MAIS.slice(2)];
    const a = comPe(paginas, (n) => `Página ${n}`);
    expect(mudancas(a, comPe(paginas, (n) => `Página ${n === 3 ? 8 : n}`))).toEqual([["trocou", "Página 3", "Página 8"]]);
    expect(mudancas(a, comPe(paginas, (n) => `Página ${n + 4}`))).toHaveLength(1);
  });
});

describe("o sumário", () => {
  const titulos = ["Do barco", "Da comida", "Do tempo"];
  const doc = (paginas: number[], linha = (t: string, n: number) => `${t} ........................ ${n}`) => {
    const ps: string[][] = [titulos.map((t, i) => linha(t, paginas[i]!))];
    paginas.forEach((n, i) => (ps[n - 1] = [titulos[i]!, BASE[i]!]));
    return texto(...Array.from(ps, (p) => p ?? ["Página deixada em branco de propósito."]));
  };
  it("o número da página muda quando o texto anda, e não é mudança", () => {
    expect(mudancas(doc([2, 3, 4]), doc([2, 3, 4], (t, n) => `${t} .... ${n}`))).toEqual([]);
    expect(mudancas(doc([2, 3, 4]), doc([2, 4, 5])).filter(([, a, b]) => /\d/.test(a + b))).toEqual([]);
  });
  it("um preço no fim da linha é", () => {
    const precos = (cafe: number) => texto([`Café ............ ${cafe}`, "Bolo ............ 7", "Suco ............ 9", ...BASE]);
    expect(mudancas(precos(5), precos(6))).toEqual([["trocou", "5", "6"]]);
  });
});

describe("o que não se leu", () => {
  const FORA = { fora: "imagem" as const };
  it("a página de fora é dita, e o texto dela no outro não vira mudança", () => {
    const a = documentoDe([folha(pagina(1, { textos: BASE.map((l, k) => escrita(l, 72, 90 + k * 27)) })), folha(pagina(2, {}), FORA)]);
    const b = texto(BASE, ["Um texto que só se lê no novo, e que talvez esteja na imagem do antigo."]);
    const r = compararDocumentos(a, b);
    expect(r.fora).toEqual([{ qual: "antigo", pagina: 2, motivo: "imagem" }]);
    expect(r.mudancas).toEqual([]);
  });

  it("o que mudou ao lado dela não se cala", () => {
    const a = documentoDe([folha(pagina(1, { textos: [...BASE, "Esta frase do fim da página some."].map((l, k) => escrita(l, 72, 90 + k * 27)) })), folha(pagina(2, {}), FORA)]);
    const r = compararDocumentos(a, texto(BASE, ["Um texto que só se lê no novo."]));
    expect([...r.mudancas, ...r.conferir].map((m) => m.antigo.texto)).toEqual([expect.stringContaining("Esta frase do fim da página some")]);
  });

  it("letras que o PDF não diz quais são põem a página na lista das de fora", () => {
    const a = documento([...BASE.map((l, k) => escrita(l, 72, 90 + k * 27)), escrita("\ufffd\ufffd\ufffd", 72, 200)]);
    expect(compararDocumentos(a, a).fora.map((f) => f.motivo)).toEqual(["letras", "letras"]);
  });

  it("numa página reconhecida, uma letra de diferença é para conferir; outra palavra é mudança", () => {
    const lida = (ps: string[]) => {
      const f = folha(pagina(1, { textos: ps.map((l, k) => escrita(l, 72, 90 + k * 27)) }));
      return documentoDe([{ ...f, separada: { ...f.separada, reconhecida: true } }]);
    };
    const r = compararDocumentos(texto(BASE), lida(com(1, "Leve água, chapéu e um casaoo leve, porque chove no mar.")));
    expect(r.conferir.map(curta)).toEqual([["trocou", "casaco", "casaoo"]]);
    expect(r.mudancas.map(curta)).toEqual([["trocou", "venta", "chove"]]);
  });
});

it("a linha que virou subitem aparece, também sozinha entre as duas páginas de baixo", () => {
  // A página 2 do antigo só tem esta linha: medida por ela mesma, ela não teria andado.
  const [ultima, novas] = ["Quem se atrasar espera o barco das dez no mesmo lugar.", ["Um aviso novo abre o papel.", "Ele tem duas linhas."]];
  const linhas = (ls: readonly string[], recuo = 0) => ls.map((l, k) => escrita(l, 72 + (l === ultima ? recuo : 0), 90 + k * 27));
  const antigo = documento(linhas(["O passeio é no sábado.", ...BASE]), linhas([ultima]));
  const novo = (recuo: number) => documento(linhas([...novas, "O passeio é no sábado.", BASE[0]!]), linhas([...BASE.slice(1), ultima], recuo));
  expect(todas(compararDocumentos(antigo, novo(0)))).toEqual([["entrou", "", novas.join(" ")]]);
  expect(todas(compararDocumentos(antigo, novo(20)))).toEqual([["entrou", "", novas.join(" ")], ["mudou-de-lugar", ultima, ultima]]);
});

it("as mesmas linhas, quebradas em páginas de outro tamanho: a que abre a última página não é cabeçalho, nem saiu", () => {
  // "A casa … 27 reais." abre a página 2, e "A casa … 47 reais." abre a última: só o número muda, como num cabeçalho com a página.
  const linhas = Array.from({ length: 21 }, (_, i) => `${["A casa", "O muro", "A rua", "O jardim", "A praça"][i % 5]} precisa de conserto, e isso custa ${i * 2 + 7} reais.`);
  const em = (n: number) => ({ folhas: Array.from({ length: Math.ceil(linhas.length / n) }, (_, k) => folha(pagina(k + 1, { textos: linhas.slice(k * n, k * n + n).map((l, j) => escrita(l, 72, 80 + j * 24)) }))) });
  for (const [x, y] of [[10, 11], [11, 10]] as const) expect(todas(compararDocumentos(...osDois(em(x), em(y))))).toEqual([]);
});

it("dois papéis sem nada em comum: diz logo, sem marcas", () => {
  const outro = ["Lave o arroz até a água sair limpa e deixe escorrer numa peneira.", "Doure a cebola picada em fogo baixo e junte o alho amassado.", "Quando secar, desligue, tampe e espere dez minutos para servir."];
  expect(compararDocumentos(texto(BASE), texto(outro))).toMatchObject({ nadaEmComum: true, mudancas: [], conferir: [] });
  expect(compararDocumentos(texto(BASE), texto(BASE))).toMatchObject({ nadaEmComum: false, mudancas: [], conferir: [] });
});

it("os pontos por onde os dois rolam juntos descem nos dois", () => {
  const { pares } = compararDocumentos(texto(BASE), texto(["Um aviso novo abre o papel, com letras grandes e muito espaço."], BASE));
  expect(pares.length).toBeGreaterThan(1);
  for (const [a, b] of pares) expect([Math.floor(a), Math.floor(b)]).toEqual([0, 1]);
});
