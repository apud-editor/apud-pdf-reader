import { describe, expect, it } from "vitest";
import type { Trecho } from "../contratos/pdf.ts";
import { IDIOMAS, type Idioma } from "../contratos/reconhecer.ts";
import { acharIdioma, idiomaDo, idiomaDoPdf } from "./idiomas.ts";

const TEXTOS: Record<Idioma, string> = {
  por: "A prefeitura avisa os moradores de que as obras da rua do Moinho começam na segunda-feira e duram três semanas. Nesse tempo não será possível estacionar em frente às lojas, e o ônibus vai parar na praça do mercado. O comércio continua aberto.",
  spa: "El ayuntamiento informa a los vecinos de que las obras de la calle Mayor empezarán el lunes y durarán tres semanas. Durante ese tiempo no se podrá aparcar en la acera de los pares, y el autobús parará en la plaza del mercado. Los comercios seguirán abiertos.",
  eng: "The council informs residents that the work on Mill Street will begin on Monday and last for three weeks. During this time it will not be possible to park in front of the shops, and the bus will stop at the market square. The shops are open.",
  fra: "La mairie informe les habitants que les travaux de la rue du Moulin commenceront lundi et dureront trois semaines. Pendant cette période, il ne sera pas possible de se garer devant les commerces, et le bus s'arrêtera sur la place du marché.",
};
const POR_EXTENSO: Record<Idioma, string> = { por: "pt-BR", spa: "es-ES", eng: "en-US", fra: "fr-FR" };
const DE_OUTRO: Record<Idioma, string> = { por: "en-US", spa: "pt-BR", eng: "fr-FR", fra: "es-ES" };

it("o idioma que o PDF diz ter; sem dizer, português", () => {
  expect(["pt-BR", "en", "ES_ar", " fr-CA ", "de", "", null, undefined].map(idiomaDo)).toEqual(["por", "eng", "spa", "fra", "por", "por", "por", "por"]);
});

describe.each(IDIOMAS)("um texto em %s", (idioma) => {
  it("o PDF diz o idioma certo", () => {
    expect(acharIdioma(TEXTOS[idioma], POR_EXTENSO[idioma])).toBe(POR_EXTENSO[idioma]);
  });
  it("o PDF diz outro: vale o texto", () => {
    expect(acharIdioma(TEXTOS[idioma], DE_OUTRO[idioma])).toBe(POR_EXTENSO[idioma]);
  });
  it("o PDF não diz: vale o texto", () => {
    expect(acharIdioma(TEXTOS[idioma])).toBe(POR_EXTENSO[idioma]);
  });
  it("com pouco texto, vale o que o PDF diz; se ele não diz, português", () => {
    const pouco = TEXTOS[idioma].slice(0, 40);
    expect(acharIdioma(pouco, DE_OUTRO[idioma])).toBe(DE_OUTRO[idioma]);
    expect(acharIdioma(pouco, null)).toBe("pt-BR");
  });
});

it("o país que o PDF diz continua: Portugal não vira Brasil", () => {
  expect(acharIdioma(TEXTOS.por, "pt-PT")).toBe("pt-PT");
  expect(acharIdioma(TEXTOS.eng, "en-GB")).toBe("en-GB");
});

it("na dúvida, vale o que o PDF diz: dois idiomas meio a meio, uma lista de nomes, um idioma que o leitor não sabe", () => {
  expect(acharIdioma(`${TEXTOS.por} ${TEXTOS.eng}`, "fr-FR")).toBe("fr-FR");
  expect(acharIdioma("Parafuso M4, porca, arruela lisa, broca 6 mm, bucha 8, prego 17x21. ".repeat(20), "en-US")).toBe("en-US");
  const italiano = "Il comune informa gli abitanti che i lavori di via del Mulino cominceranno lunedì e dureranno tre settimane. Durante questo periodo non sarà possibile parcheggiare davanti ai negozi e l'autobus si fermerà in piazza del mercato. ";
  expect(acharIdioma(italiano.repeat(3), "it-IT")).toBe("it-IT");
  // Quem fez o texto em catalão ou galego e disse isso no PDF não o vê virar espanhol nem português.
  const catala = "L'ajuntament informa els veïns que les obres del carrer del Molí començaran dilluns i duraran tres setmanes. Durant aquest temps no es podrà aparcar davant de les botigues, i l'autobús s'aturarà a la plaça del mercat. ";
  expect(acharIdioma(catala.repeat(3), "ca")).toBe("ca");
  const galego = "O concello informa os veciños de que as obras da rúa do Muíño comezarán o luns e durarán tres semanas. Nese tempo non se poderá aparcar diante das tendas, e o autobús parará na praza do mercado. ";
  expect(acharIdioma(galego.repeat(3), "gl-ES")).toBe("gl-ES");
});

describe("o PDF aberto", () => {
  /** Cada página é um texto; vazia, é uma imagem. */
  function pdf(paginas: string[], idioma: string | null = null) {
    const pedidas: number[] = [];
    return {
      pedidas,
      paginas: paginas.length,
      informacoes: async () => ({ titulo: null, autor: null, criado: null, mudado: null, idioma }) as never,
      texto: async (n: number): Promise<Trecho[]> => {
        pedidas.push(n);
        return paginas[n - 1] ? [{ texto: paginas[n - 1]!, quadro: { x1: 0, y1: 0, x2: 500, y2: 12 }, fimDaLinha: true }] : [];
      },
    };
  }

  it("olha páginas espalhadas: a capa em outro idioma não decide", async () => {
    const paginas = [TEXTOS.eng, ...Array.from({ length: 99 }, () => TEXTOS.por.repeat(2))];
    const p = pdf(paginas, "en-US");
    expect(await idiomaDoPdf(p)).toBe("pt-BR");
    expect(p.pedidas).toHaveLength(8);
  });

  it("num PDF misturado, procura as páginas que têm texto", async () => {
    const paginas = Array.from({ length: 40 }, (_, i) => (i === 17 ? TEXTOS.spa : ""));
    expect(await idiomaDoPdf(pdf(paginas, "en-US"))).toBe("es-ES");
  });

  it("todo escaneado, ou ilegível: vale o que ele diz, e sem nada, português", async () => {
    expect(await idiomaDoPdf(pdf(["", "", ""], "fr"))).toBe("fr");
    expect(await idiomaDoPdf(pdf(["", ""]))).toBe("pt-BR");
    expect(await idiomaDoPdf({ paginas: 2, texto: () => Promise.reject(new Error("estragada")), informacoes: () => Promise.reject(new Error("estragado")) })).toBe("pt-BR");
  });

  it("para quando mandam", async () => {
    const parar = new AbortController();
    const p = pdf(["", "", ""]);
    const pedido = idiomaDoPdf(p, parar.signal);
    parar.abort(new Error("saiu"));
    await expect(pedido).rejects.toThrow("saiu");
  });
});
