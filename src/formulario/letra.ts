// O TAMANHO DA LETRA DE UM CAMPO. É a mesma conta da oficina, que põe no arquivo o desenho pronto dele
// (src-tauri/caixas/oficina/src/formulario/desenho.rs). Tudo em pontos.
import { larguraDe, partir } from "../anotacoes/pagina/linhas-do-texto.ts";

/** Quando o PDF não diz nenhum. */
const LETRA = 12;
const MENOR = 4;
export const ENTRELINHA = 1.2;
/** Quanto da altura do campo uma letra pode tomar: quando o tamanho é livre, e quando o PDF o disse. */
const FOLGA_LIVRE = 1.35;
const FOLGA = 1.1;

export interface Dentro {
  largo: number;
  alto: number;
}

export const semTexto = ({ alto }: Pick<Dentro, "alto">, pedido: number) => (pedido > 0 ? Math.min(pedido, alto / FOLGA) : Math.min(LETRA, alto / FOLGA_LIVRE));

/** Uma linha só: a letra diminui até o texto caber. O que ficasse cortado se perderia no papel. */
export function numaLinha(texto: string, dentro: Dentro, margem: number, pedido: number): number {
  const letra = semTexto(dentro, pedido);
  const [cabe, larga] = [dentro.largo - 2 * margem, larguraDe(texto, letra)];
  return larga > cabe ? Math.max((letra * cabe) / larga, Math.min(MENOR, letra)) : letra;
}

export function emVariasLinhas(texto: string, { largo, alto }: Dentro, margem: { dosLados: number; doAlto: number }, pedido: number): number {
  let letra = pedido > 0 ? pedido : LETRA;
  while (letra > MENOR && partir(texto, largo - 2 * margem.dosLados, letra).length * letra * ENTRELINHA > alto - 2 * margem.doAlto) letra = Math.max(MENOR, letra - 0.5);
  return letra;
}

export const nasCasas = (dentro: Dentro, casas: number, pedido: number) => Math.min(semTexto(dentro, pedido), (dentro.largo / casas) * 1.5);
export const naLista = (pedido: number) => (pedido > 0 ? pedido : LETRA);
