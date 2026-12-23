import grande from "./desenhos/abelha-grande-fundo-claro.svg?raw";
import media from "./desenhos/abelha-media-fundo-claro.svg?raw";
import pequena from "./desenhos/abelha-pequena-fundo-claro.svg?raw";
import procurando from "./desenhos/abelha-procurando.svg?raw";
import { cor, Desenho, vestir } from "./desenho.tsx";

/** O olho é um furo: tem a cor do que está atrás. Quem não é `--superficie` diz a sua em `--fundo-da-marca`. */
export const OLHO = "var(--fundo-da-marca, var(--superficie))";
/** As asas, o corpo, a cabeça e o olho, na ordem dos arquivos. */
export const CORES_DA_ABELHA = [cor("marca"), cor("marca"), cor("mel"), cor("mel"), cor("marca"), OLHO];
const UMA_COR = [...Array<string>(5).fill("currentColor"), OLHO];

/** Cada tamanho tem o seu desenho: o pequeno tem o olho maior e as folgas mais largas. */
export const qualAbelha = (tamanho: number) => (tamanho >= 48 ? "grande" : tamanho >= 25 ? "media" : "pequena");

const ARQUIVOS = { grande, media, pequena };
const vestidas = {
  grande: vestir(grande, CORES_DA_ABELHA),
  media: vestir(media, CORES_DA_ABELHA),
  pequena: vestir(pequena, CORES_DA_ABELHA),
};

interface Props {
  /** Em pixels. O desenho e as cores do tema se escolhem sozinhos. */
  tamanho: number;
  /** Tudo da cor da letra em volta, para um fundo colorido. */
  umaCor?: boolean;
  titulo?: string;
  className?: string;
}

export function Abelha({ tamanho, umaCor, ...resto }: Props) {
  const qual = qualAbelha(tamanho);
  return <Desenho {...resto} altura={tamanho} desenho={umaCor ? vestir(ARQUIVOS[qual], UMA_COR) : vestidas[qual]} />;
}

const voando = vestir(procurando, [cor("voo"), ...CORES_DA_ABELHA]);

/** A busca que não achou nada: a abelha e o voo pontilhado. Sempre com uma frase ao lado. */
export const AbelhaProcurando = ({ altura = 136 }: { altura?: number }) => <Desenho desenho={voando} altura={altura} />;
