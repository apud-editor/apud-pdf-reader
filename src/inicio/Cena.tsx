import { memo } from "react";
import abelha from "../marca/desenhos/abelha-grande-fundo-claro.svg?raw";
import flor from "../marca/desenhos/flor.svg?raw";
import { CORES_DA_ABELHA } from "../marca/Abelha.tsx";
import { cor, vestir } from "../marca/desenho.tsx";
import css from "./Cena.module.css";

const PETALA = [cor("petala"), cor("petala-linhas"), cor("petala-linhas"), cor("petala-linhas")];
const branca = { __html: vestir(flor, [...PETALA, ...PETALA, ...PETALA, ...PETALA, ...PETALA, cor("mel")]).dentro };
const voando = { __html: vestir(abelha, CORES_DA_ABELHA).dentro };
const FOLHA = "M0 0C-46 -26 -62 -92 -26 -150C-14 -168 14 -168 26 -150C62 -92 46 -26 0 0Z";

/** As três flores e a abelha chegando, na primeira vez. É enfeite: o leitor de tela pula. */
export const Cena = memo(() => (
  <svg className={css.cena} viewBox="0 0 640 800" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <g className={css.talos}>
      <path d="M540 694C544 744 540 784 536 830" strokeWidth="9" />
      <path d="M132 636C140 700 136 770 128 830" strokeWidth="11" />
      <path d="M402 410C410 540 392 690 366 830" strokeWidth="15" />
    </g>
    <g className={css.folhas}>
      <path transform="translate(390 676) rotate(52) scale(0.58)" d={FOLHA} />
      <path transform="translate(376 768) rotate(-60) scale(0.8)" d={FOLHA} />
    </g>
    <g transform="translate(540 692) scale(0.23) rotate(14)" dangerouslySetInnerHTML={branca} />
    <g transform="translate(132 634) scale(0.33) rotate(-10)" dangerouslySetInnerHTML={branca} />
    <g transform="translate(402 406) scale(0.57) rotate(6)" dangerouslySetInnerHTML={branca} />
    <path className={css.voo} d="M-20 330C60 330 128 300 172 232C222 156 178 92 128 110C78 130 90 212 178 212C230 212 262 194 288 164" />
    <g className={css.abelha}>
      <g transform="translate(300 18) scale(0.168)" dangerouslySetInnerHTML={voando} />
    </g>
  </svg>
));
