// MONTAR UM PDF NOVO com páginas de outros: é o que junta, organiza, divide, numera, assina e põe marca-d'água. O trabalho é da oficina, num
// processo só para ele (src-tauri/src/montar.rs). Devolve os bytes: quem salva é o molde das ferramentas.
import { Channel } from "@tauri-apps/api/core";
import { conferirPdf } from "../ferramentas/molde/conferir.ts";
import { noDiscoComoNaTela, type NaTela } from "./como-na-tela.ts";
import { ponte } from "./index.ts";
import { chamar, ErroDaOficina } from "./oficina.ts";

/** Os mesmos campos de src-tauri/caixas/oficina/src/montar.rs. */
export interface Montagem {
  fontes: readonly Fonte[];
  /** As páginas do PDF novo, na ordem. */
  paginas: readonly PaginaEscolhida[];
  numeros?: readonly NumeroNaPagina[];
  /** As imagens que `desenhos` põe nas páginas. Cada uma vai uma vez só para dentro do arquivo. */
  imagens?: readonly ImagemNaMontagem[];
  desenhos?: readonly DesenhoNaPagina[];
  marca?: MarcaNaMontagem;
}

export interface Fonte {
  caminho: string;
  senha: string;
  /** Quantas páginas a pessoa viu nele. Se o arquivo mudou de tamanho, não se monta nada. */
  total: number;
  /** Com título, o PDF vira um item no sumário. Sem título, o PDF novo é uma versão deste. */
  titulo?: string;
  /** Leva os arquivos que vão anexados a ele. */
  anexos: boolean;
}

export interface PaginaEscolhida {
  /** A posição em `fontes`. A mesma página não entra duas vezes pela mesma fonte: ponha o PDF duas vezes. */
  fonte: number;
  /** A partir de 1. */
  numero: number;
  /** Quanto girar além do que ela já é girada, no sentido do relógio. */
  giro: 0 | 90 | 180 | 270;
}

export interface NumeroNaPagina {
  /** O lugar dela no PDF novo, a partir de 1. */
  pagina: number;
  texto: string;
  /** Onde começa a linha do texto, em pontos do PDF. */
  x: number;
  y: number;
  tamanho: number;
  /** Para onde o texto corre, em graus, no sentido contrário ao do relógio. */
  giro: number;
}

/** Uma cor só, e quanto ela cobre em cada ponto. */
export interface ImagemNaMontagem {
  cor: readonly [vermelho: number, verde: number, azul: number];
  largura: number;
  altura: number;
  /** Um byte por ponto, do alto para baixo, em base64. */
  alfa: string;
  /** Quando ela tem mais de uma cor: três bytes por ponto (vermelho, verde e azul), em base64. Aí `cor` não vale. */
  cores?: string;
}

/** A marca-d'água: a mesma imagem em todos os `lugares`, deixando ver o que está embaixo. */
export interface MarcaNaMontagem {
  imagem: ImagemNaMontagem;
  /** De 0, que não se vê, a 1, que não deixa ver nada embaixo. */
  forca: number;
  lugares: readonly LugarDaMarca[];
}

export interface LugarDaMarca {
  /** O lugar da página no PDF novo, a partir de 1. */
  pagina: number;
  /** Leva o quadrado de 0 a 1, com o zero embaixo, à esquerda, ao lugar da imagem na página: [a, b, c, d, e, f], em pontos do PDF. */
  conta: readonly [number, number, number, number, number, number];
}

export interface DesenhoNaPagina {
  /** O lugar da página no PDF novo, a partir de 1. */
  pagina: number;
  /** A posição em `imagens`. */
  imagem: number;
  /** O canto de baixo, à esquerda de quem vê a página, em pontos do PDF. */
  x: number;
  y: number;
  largura: number;
  altura: number;
  /** Para onde a imagem corre, em graus, no sentido contrário ao do relógio. */
  giro: number;
}

/** O que ficou para trás e a pessoa precisa saber. */
export type AvisoDaMontagem =
  | { aviso: "sem-senha" | "sem-assinatura"; fonte: number }
  /** Um dos PDFs dizia ser PDF/A, e com o que entrou o novo não é. */
  | { aviso: "sem-pdf-a"; fonte: number }
  /** O que a pessoa anotou, não está no arquivo do PDF e não pôde vir. Este é daqui, e não da oficina. */
  | { aviso: "sem-anotacoes"; fonte: number }
  | { aviso: "pagina-em-branco"; fonte: number; pagina: number };

export interface Montado {
  pdf: Uint8Array;
  avisos: AvisoDaMontagem[];
}

export interface Montador {
  /** `aoAndar`: quantos dos PDFs de `fontes` já entraram. Rejeita com ErroDaOficina, e com "cancelou" se a pessoa parou. */
  montar(montagem: Montagem, aoAndar?: (fontes: number) => void): Promise<Montado>;
  /** Chame sempre no fim: devolve a memória. */
  fechar(): void;
}

/** O programa manda o tamanho dos avisos (4 bytes), os avisos em JSON e, daí em diante, o PDF. */
export function abrirMontado(bytes: ArrayBuffer): Montado {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const avisos = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as AvisoDaMontagem[];
  return { pdf: new Uint8Array(bytes, 4 + tamanho), avisos };
}

/** Um por trabalho. Montar vários PDFs com o mesmo é mais rápido: ele não lê o original de novo. */
function doPrograma(parar?: AbortSignal): Montador {
  const id = crypto.randomUUID();
  /** Os originais com o que a pessoa anotou: cada um se faz uma vez, e serve a todos os PDFs deste trabalho. */
  const naTela = new Map<string, Promise<NaTela>>();
  const comoEsta = (caminho: string) => {
    if (!naTela.has(caminho)) naTela.set(caminho, noDiscoComoNaTela(caminho, parar));
    return naTela.get(caminho)!;
  };
  const largar = async () => {
    await chamar("largar_montagem", { id }).catch(console.error);
    for (const copia of naTela.values()) void copia.then((c) => c.largar(), () => {});
    naTela.clear();
  };
  parar?.addEventListener("abort", largar, { once: true });
  return {
    async montar(montagem, aoAndar = () => {}) {
      if (parar?.aborted) throw new ErroDaOficina("cancelou");
      // O PDF pode estar aberto numa aba, com um grifo feito agora mesmo.
      const copias = await Promise.all(montagem.fontes.map((f) => comoEsta(f.caminho)));
      const fontes = montagem.fontes.map((f, i) => ({ ...f, caminho: copias[i]!.caminho }));
      const montado = abrirMontado(await chamar<ArrayBuffer>("montar_pdf", { id, montagem: { ...montagem, fontes }, aoAndar: new Channel<number>(aoAndar) }));
      const { motorDeTela } = await import("../leitura/motor/index.ts");
      await conferirPdf(motorDeTela, montado.pdf, montagem.paginas.length, { parar });
      const semAnotacoes = [...copias.keys()].filter((i) => !copias[i]!.completo).map((fonte) => ({ aviso: "sem-anotacoes" as const, fonte }));
      return { ...montado, avisos: [...montado.avisos, ...semAnotacoes] };
    },
    fechar() {
      parar?.removeEventListener("abort", largar);
      void largar();
    },
  };
}

/** No navegador não há oficina: sai o primeiro PDF como está. */
const deMentira = (parar?: AbortSignal): Montador => ({
  async montar({ fontes, paginas }, aoAndar = () => {}) {
    for (const i of fontes.keys()) {
      await new Promise((r) => setTimeout(r, 400));
      if (parar?.aborted) throw new ErroDaOficina("cancelou");
      aoAndar(i + 1);
    }
    return { pdf: new Uint8Array(await ponte.lerArquivo(fontes[paginas[0]!.fonte]!.caminho)), avisos: [] };
  },
  fechar() {},
});

export const abrirMontador = ponte.noPrograma ? doPrograma : deMentira;
