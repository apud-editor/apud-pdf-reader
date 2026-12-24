// AS PALAVRAS que acompanham cada PDF.
import type { PdfNoInicio } from "./estante.ts";

export const quantasPaginas = (n: number) => (n === 1 ? "1 página" : `${n} páginas`);

/** De 0 a 1, a mesma conta da barra de leitura. */
export const andou = ({ pagina, paginas }: { pagina: number; paginas: number }) => (paginas > 1 ? (pagina - 1) / (paginas - 1) : 1);

/** "Parou na p. 2 de 6", "48 páginas" ou nada, enquanto não se sabe. `porExtenso` é para o leitor de tela. */
export function ondeParou({ parada }: PdfNoInicio, paginas?: number, porExtenso = false): string {
  if (parada) return `Parou na ${porExtenso ? "página" : "p."} ${parada.pagina} de ${parada.paginas}`;
  return paginas ? quantasPaginas(paginas) : "";
}

const diaDe = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const MESES = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

/** "Hoje", "Ontem", "18 de dez." e, de outro ano, "18 de dez. de 2025". */
export function emDia(quando: number, agora = new Date()): string {
  if (!quando) return "";
  const d = new Date(quando);
  const dias = Math.round((diaDe(agora) - diaDe(d)) / 86_400_000);
  if (dias === 0) return "Hoje";
  if (dias === 1) return "Ontem";
  const dia = `${d.getDate() === 1 ? "1º" : d.getDate()} de ${MESES[d.getMonth()]}`;
  return d.getFullYear() === agora.getFullYear() ? dia : `${dia} de ${d.getFullYear()}`;
}
