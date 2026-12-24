import jardim from "./desenhos/jardim-deitado.svg?raw";
import { CORES_DA_ABELHA } from "./Abelha.tsx";
import { cor, vestir } from "./desenho.tsx";
import css from "./Jardim.module.css";

const PETALA = [cor("petala"), cor("petala-linhas"), cor("petala-linhas"), cor("petala-linhas")];
const FLOR = [...Array.from({ length: 5 }, () => PETALA).flat(), cor("mel")];
/** O fundo, os três talos, as duas folhas, as três flores, o voo e a abelha, na ordem do arquivo. */
const vestido = vestir(jardim, [cor("cena"), ...Array<string>(5).fill(cor("talo")), ...FLOR, ...FLOR, ...FLOR, cor("voo"), ...CORES_DA_ABELHA]);
const dentro = { __html: vestido.dentro };

interface Props {
  /** As pétalas ficam cor de mel, uma depois da outra: há um PDF por cima da janela. */
  aceso?: boolean;
  className?: string;
}

/**
 * O jardim deitado, encostado na direita do espaço que lhe derem. Faltando largura, o voo é cortado pela esquerda; depois,
 * a abelha e cada flor somem inteiras, nunca pela metade. É enfeite: o leitor de tela pula.
 */
export const JardimDeitado = ({ aceso, className = "" }: Props) => (
  <div className={`${css.espaco} ${className}`} aria-hidden="true">
    <svg className={css.jardim} viewBox={vestido.moldura} data-aceso={aceso || undefined} dangerouslySetInnerHTML={dentro} />
  </div>
);
