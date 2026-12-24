// Um trabalhador do reconhecimento: quem arruma a imagem e o Tesseract que a lê. Tudo sai de public/reconhecer,
// que vai dentro do programa: os três caminhos abaixo têm de ser dados, senão o tesseract.js busca na internet.
import { createWorker, OEM, PSM, type Worker as Tesseract } from "tesseract.js";
import type { Idioma, Linha, PaginaLida } from "../contratos/reconhecer.ts";
import type { Giro } from "../contratos/pdf.ts";
import type { Motor } from "./fila.ts";
import { anguloDaArrumacao, caixaNaOriginal } from "./imagem.ts";
import { emOrdemDeLeitura } from "./ordem.ts";
import type { Arrumada, RespostaDoPreparo } from "./preparo.worker.ts";

export interface PedidoDeLeitura {
  imagem: ImageBitmap | Blob;
  idioma: Idioma;
}

/** Abaixo desta certeza média, a página pode estar de cabeça para baixo sem o exame ter visto. */
const CERTEZA_DUVIDOSA = 55;

function pecas() {
  const pasta = new URL(`${import.meta.env.BASE_URL}reconhecer/`, location.href).href;
  return { workerPath: `${pasta}worker.min.js`, corePath: pasta, langPath: pasta };
}

async function abrirTesseract(idioma: Idioma): Promise<Tesseract> {
  return new Promise((resolver, rejeitar) => {
    createWorker(idioma, OEM.LSTM_ONLY, {
      ...pecas(),
      gzip: true,
      // Os idiomas já estão no programa: não se guarda outra cópia no navegador.
      cacheMethod: "none",
      // Sem isto o tesseract.js joga o erro solto na página. Ele também não avisa quem abriu se o idioma faltar.
      errorHandler: (erro: unknown) => rejeitar(new Error(String(erro))),
    }).then(resolver, rejeitar);
  });
}

interface Lida {
  paragrafos: Linha[][];
  certeza: number;
}

async function reconhecer(tesseract: Tesseract, pgm: Uint8Array): Promise<Lida> {
  // O tipo do tesseract.js não lista os bytes crus, que ele aceita.
  const { data } = await tesseract.recognize(pgm as unknown as Blob, {}, { blocks: true, text: false });
  let soma = 0;
  let quantas = 0;
  const paragrafos = (data.blocks ?? []).flatMap((bloco) =>
    bloco.paragraphs.map((paragrafo) =>
      paragrafo.lines.map((linha) => ({
        palavras: linha.words
          // Um sinal solto e sem certeza nenhuma é sujeira do papel.
          .filter((p) => p.text.trim() && (p.confidence >= 30 || /[\p{L}\p{N}]/u.test(p.text)))
          .map((p) => {
            soma += p.confidence;
            quantas++;
            return { texto: p.text, x1: p.bbox.x0, y1: p.bbox.y0, x2: p.bbox.x1, y2: p.bbox.y1, certeza: Math.round(p.confidence) };
          }),
      })),
    ),
  );
  return { paragrafos, certeza: quantas ? soma / quantas : 100 };
}

/** A mesma imagem de cabeça para baixo: os pontos na ordem contrária. */
function virar(pgm: Uint8Array): Uint8Array {
  let linhas = 0;
  let comeco = 0;
  while (linhas < 3) if (pgm[comeco++] === 10) linhas++;
  const saida = pgm.slice();
  saida.subarray(comeco).reverse();
  return saida;
}

export class MotorDoNavegador implements Motor<PedidoDeLeitura, PaginaLida> {
  private readonly preparo = new Worker(new URL("./preparo.worker.ts", import.meta.url), { type: "module" });
  private tesseract: Promise<Tesseract> | null = null;
  private idioma: Idioma | null = null;
  private morto = false;

  async rodar({ imagem, idioma }: PedidoDeLeitura): Promise<PaginaLida> {
    const [arrumada, tesseract] = await Promise.all([this.arrumar(imagem), this.preparar(idioma)]);
    let { giro } = arrumada.exame;
    let lida = await reconhecer(tesseract, arrumada.pgm);
    if (lida.certeza < CERTEZA_DUVIDOSA) {
      const outra = await reconhecer(tesseract, virar(arrumada.pgm));
      if (outra.certeza > lida.certeza + 10) {
        lida = outra;
        giro = ((giro + 180) % 360) as Giro;
      }
    }
    const exame = { giro, inclinacao: arrumada.exame.inclinacao };
    const angulo = anguloDaArrumacao(exame);
    // A ordem se decide com as linhas deitadas; só depois cada palavra volta para o lugar dela na original.
    const blocos = emOrdemDeLeitura(lida.paragrafos).map((b) => ({
      linhas: b.linhas.map((l) => ({
        palavras: l.palavras.map((p) => ({ ...p, ...caixaNaOriginal(p, arrumada.original, angulo) })),
      })),
    }));
    return { blocos, ...exame };
  }

  matar(): void {
    this.morto = true;
    this.preparo.terminate();
    // Se ainda está abrindo, fecha assim que abrir.
    void this.tesseract?.then(
      (t) => t.terminate(),
      () => {},
    );
  }

  private async arrumar(imagem: ImageBitmap | Blob): Promise<Arrumada> {
    // Entregar os pontos de uma página ao trabalhador ocupa a tela por um instante. Uma cópia transferida custa a
    // metade de mandar a original (que é de quem chamou), e a pausa deixa a tela responder entre uma página e outra.
    const copia = imagem instanceof Blob ? imagem : await createImageBitmap(imagem);
    await new Promise((seguir) => setTimeout(seguir));
    return new Promise((resolver, rejeitar) => {
      this.preparo.onmessage = ({ data }: MessageEvent<RespostaDoPreparo>) => {
        if ("erro" in data) rejeitar(new Error(data.erro));
        else resolver(data.arrumada);
      };
      this.preparo.onerror = (e) => rejeitar(new Error(e.message || "Não deu para arrumar a imagem"));
      this.preparo.postMessage(copia, copia instanceof Blob ? [] : [copia]);
    });
  }

  private async preparar(idioma: Idioma): Promise<Tesseract> {
    const antigo = this.idioma;
    this.idioma = idioma;
    if (!this.tesseract) {
      this.tesseract = abrirTesseract(idioma);
    } else if (antigo !== idioma) {
      const aberto = this.tesseract;
      this.tesseract = aberto.then(async (t) => {
        await t.reinitialize(idioma, OEM.LSTM_ONLY);
        return t;
      });
    } else {
      return this.tesseract;
    }
    const pronto = this.tesseract.then(async (t) => {
      // O padrão do tesseract.js é "um bloco só", que mistura as colunas.
      // Numa página manchada ele conta quantos acentos achou, e isso sairia no console como se fosse um erro.
      if (!this.morto) await t.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: "300", debug_file: "/dev/null" });
      return t;
    });
    this.tesseract = pronto;
    return pronto;
  }
}
