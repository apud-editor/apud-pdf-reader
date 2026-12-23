import inteira from "./desenhos/flor.svg?raw";
import caindo from "./desenhos/flor-petala-caindo.svg?raw";
import talo from "./desenhos/flor-talo.svg?raw";
import { cor, Desenho, vestir } from "./desenho.tsx";
import css from "./Flor.module.css";

const petalas = (quantas: number, petala: string, linhas: string) =>
  Array.from({ length: quantas }, () => [cor(petala), cor(linhas), cor(linhas), cor(linhas)]).flat();

const deMel = vestir(inteira, [...petalas(5, "mel-claro", "linhas-da-petala"), cor("mel")]);
const naCena = vestir(inteira, [...petalas(5, "petala", "petala-linhas"), cor("mel")]);
const oTalo = vestir(talo, [cor("talo"), cor("talo"), cor("talo")]);
const caiu = vestir(caindo, [
  ...petalas(4, "mel-claro", "linhas-da-petala"),
  cor("mel"),
  ...Array<string>(15).fill(cor("voo")),
  ...petalas(1, "mel-claro", "linhas-da-petala"),
]);
const florComTalo = { moldura: oTalo.moldura, dentro: oTalo.dentro + naCena.dentro };

interface Props {
  /**
   * `inteira`: cor de mel.
   * `sem-arquivo`: em cera. As pétalas ficam cor de mel, uma depois da outra, quando a pessoa aponta para a área: ponha
   * `data-area-da-flor` no elemento em volta (e `apontada` enquanto um arquivo é arrastado por cima).
   * `cena`: branca, com o talo e as folhas, sobre `--cena`.
   * `nao-deu-certo`: uma pétala se solta, balança e deixa um rastro. Uma vez só.
   */
  estado?: "inteira" | "sem-arquivo" | "cena" | "nao-deu-certo";
  apontada?: boolean;
  altura?: number;
}

/** A flor de páginas: só quando não há documento na tela, e nunca sozinha, sem a frase que diz o que houve. */
export function Flor({ estado = "inteira", apontada, altura }: Props) {
  if (estado === "cena") return <Desenho desenho={florComTalo} altura={altura ?? 190} />;
  if (estado === "nao-deu-certo") return <Desenho desenho={caiu} altura={altura ?? 241} className={css.caindo} />;
  const className = estado === "sem-arquivo" ? `${css.esperando} ${apontada ? css.apontada : ""}` : undefined;
  return <Desenho desenho={deMel} altura={altura ?? 145} className={className} />;
}
