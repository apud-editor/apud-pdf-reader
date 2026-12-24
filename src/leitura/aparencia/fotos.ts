// AS FOTOS NA PÁGINA ESCURA. A tela inverte a página inteira de uma vez (as `--imagem-…` de tema.css); aqui se decide o
// que fazer com as fotos dela, que não se invertem:
//  - uma foto no meio do texto volta como é, por cima;
//  - uma foto que é a página toda fica como é, e a folha não escurece;
//  - uma página escaneada também é uma foto, mas de papel com letras: essa se inverte. O papel nunca sai bem
//    branco do escâner, nem a tinta bem preta: antes, os dois são acertados, e o fundo e a letra ficam como nas outras.
import type { PdfAberto, Quadro } from "../../contratos/pdf.ts";
import { folhaInteira, tamanhoNaTela } from "../medidas.ts";
import type { Pixels } from "./margens.ts";

export type Fotos =
  | { tipo: "nenhuma" }
  | { tipo: "no-meio"; quadros: readonly Quadro[] }
  | { tipo: "pagina-toda" }
  /** `luz` e `contraste` (os do CSS, nesta ordem) levam o papel ao branco e a tinta ao preto. */
  | { tipo: "escaneada"; luz: number; contraste: number };

const NENHUMA: Fotos = { tipo: "nenhuma" };
/** A parte da folha que as fotos precisam cobrir para serem a página, e não uma figura dela. */
const QUASE_TODA = 0.6;
const GRADE = 40;

/** A parte da folha coberta pelas fotos. Muitos escâneres cortam a página em tiras: contam juntas. */
export function cobertas(folha: Quadro, quadros: readonly Quadro[]): number {
  let dentro = 0;
  for (let i = 0; i < GRADE * GRADE; i++) {
    const x = folha.x1 + (((i % GRADE) + 0.5) / GRADE) * (folha.x2 - folha.x1);
    const y = folha.y1 + ((Math.floor(i / GRADE) + 0.5) / GRADE) * (folha.y2 - folha.y1);
    if (quadros.some((q) => x >= q.x1 && x <= q.x2 && y >= q.y1 && y <= q.y2)) dentro++;
  }
  return dentro / (GRADE * GRADE);
}

/** A luz do papel e a da tinta (de 0 a 1), se isto é uma folha escrita: quase tudo da mesma cor clara, com pouca coisa em cima. */
export function papelETinta({ data, width, height }: Pixels): { papel: number; tinta: number } | null {
  const [FAIXAS, total] = [32, width * height];
  const conta = new Array<number>(FAIXAS).fill(0);
  const luzes = new Float32Array(total);
  for (let i = 0; i < total * 4; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    luzes[i / 4] = (r + g + b) / 3 / 256;
    // Papel é cinza-claro ou amarelado. Céu e parede de cor não entram na conta.
    if (Math.max(r, g, b) - Math.min(r, g, b) > 60) continue;
    conta[Math.min(FAIXAS - 1, Math.floor(luzes[i / 4]! * FAIXAS))]!++;
  }
  // Três faixas vizinhas: a sombra e o grão do escâner espalham um pouco a cor do papel.
  const perto = conta.map((_, i) => (conta[i - 1] ?? 0) + conta[i]! + (conta[i + 1] ?? 0));
  const cheia = perto.indexOf(Math.max(...perto));
  const papel = (cheia + 0.5) / FAIXAS;
  if (papel < 0.6 || perto[cheia]! < total * 0.5) return null;
  // A tinta é o meio por cento mais escuro. Num carimbo ou num lápis claros não se força mais que isto.
  const tinta = Math.min(0.35, luzes.sort()[Math.floor(total * 0.005)]!);
  return { papel, tinta };
}

const LADO = 320;
const vistas = new WeakMap<HTMLCanvasElement, Fotos>();

/** `tela` é a página inteira já desenhada. A resposta fica guardada com ela. */
export function fotosDe(tela: HTMLCanvasElement, folha: Quadro, quadros: readonly Quadro[] | null): Fotos {
  if (!quadros?.length) return NENHUMA;
  let achadas = vistas.get(tela);
  if (!achadas) vistas.set(tela, (achadas = cobertas(folha, quadros) < QUASE_TODA ? { tipo: "no-meio", quadros } : olha(tela)));
  return achadas;
}

/** O mesmo, para quem só vai desenhar um pedaço da página: se ela ainda não se desenhou inteira, desenha-a pequena. */
export async function fotosDaPagina(pdf: PdfAberto, numero: number): Promise<Fotos> {
  if (!pdf.fotos) return NENHUMA;
  const folha = await pdf.pagina(numero);
  const { largura, altura } = tamanhoNaTela(folha, 1);
  const tela = document.createElement("canvas");
  try {
    if (!pdf.fotos(numero) || cobertas(folhaInteira(folha), pdf.fotos(numero)!) >= QUASE_TODA) await pdf.desenhar(numero, tela, (2 * LADO) / Math.max(largura, altura));
    return fotosDe(tela, folhaInteira(folha), pdf.fotos(numero));
  } finally {
    tela.width = tela.height = 0;
  }
}

function olha(tela: HTMLCanvasElement): Fotos {
  const pequena = document.createElement("canvas");
  const vezes = LADO / Math.max(tela.width, tela.height);
  pequena.width = Math.max(1, Math.round(tela.width * vezes));
  pequena.height = Math.max(1, Math.round(tela.height * vezes));
  const c = pequena.getContext("2d", { willReadFrequently: true })!;
  // Sem juntar os pontos vizinhos: a letra fina, misturada com o papel, pareceria cinza.
  c.imageSmoothingEnabled = false;
  c.drawImage(tela, 0, 0, pequena.width, pequena.height);
  const folha = papelETinta(c.getImageData(0, 0, pequena.width, pequena.height));
  return folha ? { tipo: "escaneada", ...acerto(folha) } : { tipo: "pagina-toda" };
}

/** O papel tem grão: o que é só um pouco mais escuro que ele também vira branco. */
const GRAO = 0.05;

export function acerto({ papel, tinta }: { papel: number; tinta: number }) {
  const claro = papel - GRAO;
  const contraste = (claro + tinta) / (claro - tinta);
  return { luz: (0.5 + 0.5 / contraste) / claro, contraste };
}
