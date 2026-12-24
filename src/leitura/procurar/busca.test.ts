// @vitest-environment node
// A busca de verdade, com o motor e os PDFs de prova.
import { describe, expect, it } from "vitest";
import type { PdfAberto } from "../../contratos/pdf.ts";
import { motorDosTestes, pdfDeProva } from "../motor/para-testes.ts";
import { pdfGrande } from "../pdf-grande.ts";
import { Busca, type Escolhido } from "./busca.ts";

const motor = await motorDosTestes();
const abre = (nome: string) => motor.abrir(pdfDeProva(nome));

async function busca(pdf: PdfAberto, consulta: string, de = 1) {
  const b = new Busca(pdf);
  const escolhidos: Escolhido[] = [];
  b.aoEscolher = (a) => escolhidos.push(a);
  await b.procurar(consulta, de);
  return { b, escolhidos };
}

describe("nos PDFs de prova", () => {
  it("horta: conta no documento inteiro e começa da página em que a pessoa está", async () => {
    const pdf = await abre("horta.pdf");
    const desde1 = await busca(pdf, "agua");
    const total = desde1.b.estado().total;
    expect(total).toBeGreaterThan(2);
    expect(desde1.b.estado()).toMatchObject({ atual: 1, procurando: false });

    const desde3 = await busca(pdf, "ÁGUA", 3);
    expect(desde3.b.estado().total).toBe(total);
    expect(desde3.escolhidos).toHaveLength(1);
    expect(desde3.escolhidos[0]!.pagina).toBe(3);
    // Os achados das páginas de antes contam antes.
    expect(desde3.b.estado().atual).toBeGreaterThan(1);
  });

  it("colunas: acha a palavra cortada no fim da linha", async () => {
    const pdf = await abre("colunas.pdf");
    const { b } = await busca(pdf, "manhã");
    expect(b.estado().total).toBe(14);
    expect((await busca(pdf, "moradores")).b.estado().total).toBe(14);
    expect((await busca(pdf, "garagem e do elevador")).b.estado().total).toBe(14);
  });

  it("giradas: acha nas páginas giradas", async () => {
    const { b } = await busca(await abre("giradas.pdf"), "vaso", 2);
    expect(b.naPagina(2).achados.length).toBeGreaterThan(0);
    expect(b.naPagina(3).achados.length).toBeGreaterThan(0);
  });

  it("escaneado: diz que as páginas são imagens, e não 'Nada'", async () => {
    const { b } = await busca(await abre("escaneado.pdf"), "horta");
    expect(b.estado()).toMatchObject({ total: 0, procurando: false, semTexto: true });
    const { b: comTexto } = await busca(await abre("horta.pdf"), "jacaré");
    expect(comTexto.estado()).toMatchObject({ total: 0, procurando: false, semTexto: false });
  });
});

describe("andar, cancelar e a memória", () => {
  it("anda para a frente e para trás, dando a volta", async () => {
    const { b, escolhidos } = await busca(await abre("horta.pdf"), "vaso", 3);
    const { total, atual } = b.estado();
    b.andar(-1);
    expect(b.estado().atual).toBe(atual === 1 ? total : atual - 1);
    b.andar(1);
    expect(b.estado().atual).toBe(atual);
    for (let i = 0; i < total; i++) b.andar(1);
    expect(b.estado().atual).toBe(atual);
    expect(escolhidos).toHaveLength(3 + total);
  });

  it("começa com duas letras", async () => {
    const { b, escolhidos } = await busca(await abre("horta.pdf"), "v");
    expect(b.estado()).toMatchObject({ pedido: "", total: 0 });
    expect(escolhidos).toEqual([]);
  });

  it("trocar a palavra cancela a busca anterior, e limpar para tudo", async () => {
    const pdf = await motor.abrir(pdfGrande({ paginas: 40 }));
    let lidas = 0;
    const b = new Busca({ paginas: pdf.paginas, texto: (n: number) => (lidas++, pdf.texto(n)) } as PdfAberto);
    const primeira = b.procurar("água", 1);
    const segunda = b.procurar("vaso", 1);
    await Promise.all([primeira, segunda]);
    expect(b.estado().pedido).toBe("vaso");
    // A primeira parou na primeira página.
    expect(lidas).toBeLessThanOrEqual(41);

    lidas = 0;
    const terceira = new Busca({ paginas: pdf.paginas, texto: (n: number) => (lidas++, pdf.texto(n)) } as PdfAberto);
    const andando = terceira.procurar("vaso", 1);
    terceira.fechar();
    await andando;
    expect(lidas).toBe(1);
    expect(terceira.estado()).toMatchObject({ total: 0, pedido: "" });
  });

  it("o texto lido fica guardado, até o limite", async () => {
    const pdf = await motor.abrir(pdfGrande({ paginas: 20 }));
    let lidas = 0;
    const conta = { paginas: pdf.paginas, texto: (n: number) => (lidas++, pdf.texto(n)) } as PdfAberto;
    const folgada = new Busca(conta);
    await folgada.procurar("vaso", 1);
    await folgada.procurar("água", 1);
    expect(lidas).toBe(20);

    lidas = 0;
    const apertada = new Busca(conta, 5000);
    await apertada.procurar("vaso", 1);
    await apertada.procurar("água", 1);
    expect(apertada.letrasGuardadas).toBeLessThanOrEqual(5000);
    expect(lidas).toBeGreaterThan(20);
    expect(lidas).toBeLessThan(40);
  });

  it("uma página que não abre é pulada", async () => {
    const { b } = await busca(await abre("pagina-estragada.pdf"), "vaso");
    expect(b.estado().procurando).toBe(false);
  });
});
