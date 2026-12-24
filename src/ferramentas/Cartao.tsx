import type { EncaixeDe } from "../encaixes/index.ts";
import { abrirFerramenta } from "../moldura/abas.ts";
import { DesenhoDaFerramenta } from "./desenhos.tsx";
import css from "./Cartao.module.css";

interface Props {
  ferramenta: EncaixeDe<"ferramenta">;
  /** A versão do Início: mais baixa, com o desenho menor. */
  baixo?: boolean;
  /** O primeiro a receber o foco quando a tela chega. */
  foco?: boolean;
}

/** Uma ferramenta: um clique a abre, sem arquivo escolhido. */
export const CartaoDaFerramenta = ({ ferramenta: { id, nome }, baixo, foco }: Props) => (
  <button type="button" className={`${css.cartao} ${baixo ? css.baixo : css.alto}`} data-foco={foco ? "" : undefined} onClick={() => abrirFerramenta(id)}>
    <DesenhoDaFerramenta id={id} />
    {nome}
  </button>
);
