// A CÓPIA SE CONFERE TAMBÉM NO PDF.JS. A oficina já a conferiu com o PDFium e olhou dentro de cada pedaço do arquivo; aqui
// se procura o que foi coberto no texto que este outro programa lê, que é o que a pessoa selecionaria e procuraria.
import type { PdfAberto } from "../../contratos/pdf.ts";
import { semAcento, type Folha } from "./folha.ts";
import { textosDe, type Tarjas } from "./tarjas.ts";

/** Só letras e números, para a ordem dos espaços e da pontuação não importar. */
const miolo = (texto: string) => semAcento(texto.normalize("NFKC")).replace(/[^\p{L}\p{N}]/gu, "");

/** Um pedaço curto aparece por acaso dentro de outra palavra. */
const serve = (dado: string) => dado.length >= (/^\d+$/.test(dado) ? 4 : 5);

/** O que se cobriu em cada página e não resta em nenhum outro lugar dela. */
export function oQueSaiu(tarjas: Tarjas, folhas: readonly Folha[]): Map<number, Set<string>> {
  const saiu = new Map<number, Set<string>>();
  for (const { pagina, texto } of textosDe(tarjas)) {
    const dados = saiu.get(pagina) ?? new Set();
    for (const dado of [texto, ...texto.split(/\s+/)].map(miolo)) if (serve(dado)) dados.add(dado);
    saiu.set(pagina, dados);
  }
  for (const [pagina, dados] of saiu) {
    const { letras, palavras } = folhas[pagina]!;
    const cobertas = tarjas.palavras.get(pagina)!.quais;
    let resto = "";
    let palavra = 0;
    letras.sinais.forEach((sinal, i) => {
      while (palavra < palavras.length && palavras[palavra]!.ate <= i) palavra++;
      const coberta = cobertas.has(palavra) && palavras[palavra]!.de <= i;
      resto += coberta ? "\n" : String.fromCodePoint(sinal);
    });
    // Uma marca separa os dois lados do que saiu.
    const partes = resto.split(/\n+/).map(miolo);
    for (const dado of dados) if (partes.some((p) => p.includes(dado)) || partes.join("").includes(dado)) dados.delete(dado);
  }
  return saiu;
}

/** As páginas (a partir de 1) em que o PDF.js ainda lê algo que devia ter saído. */
export async function paginasComSobra(aberto: PdfAberto, saiu: ReadonlyMap<number, ReadonlySet<string>>): Promise<number[]> {
  const paginas: number[] = [];
  for (const [pagina, dados] of saiu) {
    if (!dados.size) continue;
    const texto = miolo((await aberto.texto(pagina + 1)).map((t) => t.texto).join(""));
    if ([...dados].some((d) => texto.includes(d))) paginas.push(pagina + 1);
  }
  return paginas;
}
