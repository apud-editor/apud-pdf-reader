// O QUE ACONTECEU, DITO UMA VEZ, para quem ouve a tela: o grifo que se fez, a palavra que a seta selecionou. Só para o que
// quem enxerga vê sozinho. O que se escreve na tela é do `avisar`, que o leitor de tela já lê.
import { Falado } from "./Falado.tsx";
import { criarLoja, usarLoja } from "./loja.ts";

const loja = criarLoja({ texto: "", vez: 0 });

export const falar = (texto: string) => loja.mudar(({ vez }) => ({ texto, vez: vez + 1 }));

/** De onde sai a voz. A moldura já põe uma. */
export function Voz() {
  const { texto, vez } = usarLoja(loja);
  // Uma peça nova a cada vez: a mesma frase, duas vezes seguidas, é dita duas vezes.
  return (
    <Falado como="div" role="status">
      <p key={vez}>{texto}</p>
    </Falado>
  );
}
