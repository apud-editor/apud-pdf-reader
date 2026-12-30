// WORD EM PDF (Ferramentas 17). Dois caminhos, e o programa escolhe sozinho: o Word da pessoa, que é o único jeito de sair
// igual, e o leitor, quando ela não tem o Word ou ele falhou (src/conversor/word). O PDF se confere antes de sair, e o texto
// dele se compara com o do arquivo: nenhuma palavra some calada.
import type { Folhas } from "../../conversor/word/index.ts";
import type { MotorDeTela, PdfAberto } from "../../contratos/pdf.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { semFinal } from "../../ponte/salvar.ts";
import type { ConversorDoWord, TrabalhoDoWord } from "../../ponte/word-em-pdf.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { ErroDaFerramenta, type Conferir, type Molde } from "../molde/tipos.ts";
import { BUSCAVA_FORA, dasFaltas, dasLetras, dasPalavras, PODE_SAIR_DIFERENTE, PODEM_SAIR_DIFERENTES } from "./conferir.ts";

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas {
  motor: MotorDeTela;
  conversor: ConversorDoWord;
  /** O caminho do leitor. */
  emFolhas(bytes: Uint8Array, como: { parar: AbortSignal }): Promise<Folhas>;
  /** As palavras do Word que não estão no texto das páginas. `cadaVez`: também conta quantas vezes cada uma aparece. */
  palavrasQueFaltam(bytes: Uint8Array, paginas: string[], cadaVez: boolean): Promise<string[]>;
}

interface Pronto {
  pdf: Uint8Array;
  paginas: number;
  conferir: Conferir[];
  peloLeitor: boolean;
}

const antigo = (nome: string) => /\.doc$/i.test(nome);

export const molde = (pecas: Pecas): Molde<object> => ({
  aceita: { tipo: "word", varios: true },
  opcoes: {},
  selo: "certo",
  frases: { botao: "Converter em PDF", espera: "Convertendo em PDF…", falha: "Não deu para converter", abrir: "Abrir o PDF" },
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)}.pdf`), resumo: `${arquivos.length} PDFs` }),

  async trabalho({ arquivos, andar, parar }) {
    const varios = arquivos.length > 1;
    let temWord = await pecas.conversor.temWord().catch(() => false);
    const trabalho = await pecas.conversor.abrir(parar);
    const prontos: Pronto[] = [];
    try {
      for (const [i, arquivo] of arquivos.entries()) {
        parar.throwIfAborted();
        if (varios) andar(i);
        const bytes = new Uint8Array(await arquivo.ler());
        let pronto: Pronto | null = null;
        if (temWord) {
          pronto = await peloWord(pecas, trabalho, arquivo.caminho, bytes, parar).catch((erro: unknown) => {
            parar.throwIfAborted();
            const motivo = erro instanceof ErroDaOficina ? erro.motivo : null;
            if (motivo === "pede-senha") throw new ErroDaFerramenta("Este arquivo do Word tem senha. Tire a senha no Word e tente de novo.");
            if (motivo === "sumiu") throw new ErroDaFerramenta(`“${semFinal(arquivo.nome)}” não está mais na pasta.`);
            console.warn("o Word não converteu:", erro);
            // Um Word que travou uma vez trava de novo: os outros arquivos não esperam por ele.
            if (motivo === "demorou") temWord = false;
            if (antigo(arquivo.nome)) throw new ErroDaFerramenta(`O Word não conseguiu converter “${semFinal(arquivo.nome)}”.`);
            return null;
          });
        } else if (antigo(arquivo.nome)) {
          throw new ErroDaFerramenta(`O Word não conseguiu converter “${semFinal(arquivo.nome)}”.`);
        }
        pronto ??= await peloLeitor(pecas, trabalho, bytes, parar);
        prontos.push(pronto);
        if (varios) andar(i + 1);
      }
    } finally {
      trabalho.fechar();
    }

    const todosPeloLeitor = prontos.every((p) => p.peloLeitor);
    const conferir = prontos.flatMap((p, i) => {
      const frases = p.peloLeitor && !todosPeloLeitor ? [...p.conferir, { texto: PODE_SAIR_DIFERENTE }] : p.conferir;
      return varios ? frases.map((c) => ({ ...c, arquivo: semFinal(arquivos[i]!.nome) })) : frases;
    });
    // Quando vale para todos, diz uma vez só: em cima, para não parecer que é do último.
    if (todosPeloLeitor && varios) conferir.unshift({ texto: PODEM_SAIR_DIFERENTES });
    else if (todosPeloLeitor) conferir.push({ texto: PODE_SAIR_DIFERENTE });
    const [{ paginas }] = prontos as [Pronto];
    return {
      arquivos: prontos.map((p) => p.pdf),
      conferir,
      ...(!varios && { legenda: (pasta: string) => `${paginas} ${paginas === 1 ? "página" : "páginas"}, em ${pasta}` }),
    };
  },
});

async function peloWord({ motor, palavrasQueFaltam }: Pecas, trabalho: TrabalhoDoWord, caminho: string, bytes: Uint8Array, parar: AbortSignal): Promise<Pronto> {
  const { pdf, cortou } = await trabalho.peloWord(caminho);
  const lido = await conferirPdf(motor, pdf, null, { parar, usar: textoDe(parar) });
  // O Word pode escrever uma data, um número ou uma palavra repetida de outro jeito: só conta a que não está em lugar nenhum.
  const faltam = antigo(caminho) ? [] : await palavrasQueFaltam(bytes, lido!.textos, false);
  return { pdf, paginas: lido!.paginas, conferir: [...dasPalavras(faltam), ...(cortou ? [{ texto: BUSCAVA_FORA }] : [])], peloLeitor: false };
}

async function peloLeitor({ motor, emFolhas, palavrasQueFaltam }: Pecas, trabalho: TrabalhoDoWord, bytes: Uint8Array, parar: AbortSignal): Promise<Pronto> {
  const folhas = await emFolhas(bytes, { parar });
  const pdf = await trabalho.imprimir(folhas);
  const lido = await conferirPdf(motor, pdf, folhas.tamanhos.length, { parar, usar: textoDe(parar) });
  const faltam = await palavrasQueFaltam(bytes, lido!.textos, true);
  return { pdf, paginas: folhas.tamanhos.length, conferir: [...dasPalavras(faltam), ...dasFaltas(folhas.faltas), ...dasLetras(folhas.letras)], peloLeitor: true };
}

const textoDe = (parar: AbortSignal) => async (aberto: PdfAberto) => {
  const textos: string[] = [];
  for (let n = 1; n <= aberto.paginas; n++) {
    parar.throwIfAborted();
    textos.push((await aberto.texto(n)).map((t) => t.texto + (t.fimDaLinha ? "\n" : "")).join(""));
  }
  return { paginas: aberto.paginas, textos };
};
