// OS ARQUIVOS ABERTOS PARA MOSTRAR. Desenhar as páginas pede o arquivo aberto, e cem arquivos abertos não cabem na
// memória: ficam os últimos usados. Quem está sendo usado não fecha.
import type { MotorDeTela, Pagina, PdfAberto } from "../../contratos/pdf.ts";
import type { TipoDeArquivo } from "../../ponte/escolher.ts";
import { conversorDoWord } from "../../ponte/word-em-pdf.ts";
import { ErroDeFoto, lerCabecalho, type Foto } from "./foto.ts";
import type { ArquivoDaLista } from "./tipos.ts";
import { abrirWord } from "./word.ts";

/** O que a tela precisa de um arquivo aberto. Uma imagem é um arquivo de uma página. */
export type Aberto = Pick<PdfAberto, "paginas" | "pagina" | "desenhar" | "texto" | "fotos" | "fechar"> & Partial<Pick<PdfAberto, "informacoes">> & {
  /** Só numa imagem. */
  foto?: Foto;
  /** Só num Word. */
  word?: ArquivoDaLista["word"];
};

interface Guardado {
  aberto: Promise<Aberto>;
  emUso: number;
}

const ABERTOS = 3;

export class Prateleira {
  #guardados = new Map<string, Guardado>();
  #ficam = ABERTOS;

  constructor(private readonly abrir: (caminho: string, senha?: string) => Promise<Aberto>) {}

  /** O arquivo só está garantido até `faz` terminar. */
  async com<T>(caminho: string, senha: string | undefined, faz: (aberto: Aberto) => Promise<T>): Promise<T> {
    const chave = JSON.stringify([caminho, senha]);
    const guardado = this.#guardados.get(chave) ?? { aberto: this.abrir(caminho, senha), emUso: 0 };
    // Volta para o fim da fila: é o mais recente.
    this.#guardados.delete(chave);
    this.#guardados.set(chave, guardado);
    guardado.emUso++;
    try {
      return await faz(await guardado.aberto);
    } catch (erro) {
      // Um que não abriu não fica: da próxima vez, tenta de novo.
      if (await guardado.aberto.then(() => false, () => true)) this.#guardados.delete(chave);
      throw erro;
    } finally {
      guardado.emUso--;
      this.#arrumar();
    }
  }

  /** Fecha todos, assim que ninguém os estiver usando. */
  fechar() {
    this.#ficam = 0;
    this.#arrumar();
  }

  #arrumar() {
    for (const [chave, guardado] of this.#guardados) {
      if (this.#guardados.size <= this.#ficam) return;
      if (guardado.emUso) continue;
      this.#guardados.delete(chave);
      void guardado.aberto.then((a) => a.fechar()).catch(() => {});
    }
  }
}

/** O maior lado da imagem guardada para mostrar. A foto inteira de um celular ocuparia 200 MB. */
const MAIOR_LADO = 1400;

export async function abrirImagem(dados: ArrayBuffer): Promise<Aberto> {
  const { tipo, dpi } = lerCabecalho(new Uint8Array(dados));
  if (tipo === "heic") throw new ErroDeFoto("heic");
  const inteira = await createImageBitmap(new Blob([dados]));
  const { width, height } = inteira;
  const menor = Math.min(1, MAIOR_LADO / Math.max(width, height));
  const imagem = await createImageBitmap(inteira, { resizeWidth: Math.max(1, Math.round(width * menor)), resizeHeight: Math.max(1, Math.round(height * menor)), resizeQuality: "high" });
  inteira.close();
  const pagina: Pagina = { numero: 1, largura: width, altura: height, giro: 0 };
  return {
    paginas: 1,
    foto: { largura: width, altura: height, dpi },
    pagina: async () => pagina,
    async desenhar(_numero, tela, escala, parar) {
      if (parar?.aborted) return;
      tela.width = Math.max(1, Math.round(width * escala));
      tela.height = Math.max(1, Math.round(height * escala));
      const pincel = tela.getContext("2d")!;
      pincel.imageSmoothingQuality = "high";
      pincel.drawImage(imagem, 0, 0, tela.width, tela.height);
    },
    texto: async () => [],
    fechar: async () => imagem.close(),
  };
}

export const abrirCom =
  (tipo: TipoDeArquivo, motor: MotorDeTela, ler: (caminho: string) => Promise<ArrayBuffer>) =>
  async (caminho: string, senha?: string): Promise<Aberto> => {
    const dados = await ler(caminho);
    if (tipo === "word") return abrirWord(dados, conversorDoWord.temWord);
    return tipo === "imagem" ? abrirImagem(dados) : motor.abrir(dados, senha);
  };
