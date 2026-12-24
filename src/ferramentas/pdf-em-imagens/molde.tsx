// PDF EM IMAGENS (Ferramentas 12). As páginas são desenhadas pelo mesmo motor da leitura, sobre branco, com os grifos e
// os campos preenchidos, uma de cada vez.
import { ErroDaPagina, type MotorDeTela, type PdfAberto } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import { Escolha } from "../../pecas/Escolher.tsx";
import { semFinal } from "../../ponte/salvar.ts";
import { Bloco } from "../molde/Bloco.tsx";
import type { DasOpcoes, Molde, Preparo } from "../molde/tipos.ts";
import { DO_JPG, DPI, dpiDaPagina, nomeDaImagem, type Formato, type Qualidade } from "./conta.ts";
import { comResolucao } from "./resolucao.ts";

export interface Opcoes {
  formato: Formato;
  qualidade: Qualidade;
}

/** Faz o arquivo a partir do desenho. No programa é o navegador; nos testes, outra peça. */
export type Codificar = (tela: HTMLCanvasElement, formato: Formato, qualidade: number) => Promise<Blob>;

export const codificarNoNavegador: Codificar = (tela, formato, qualidade) =>
  new Promise((certo, errado) =>
    tela.toBlob((b) => (b ? certo(b) : errado(new Error("O navegador não fez a imagem"))), formato === "jpg" ? "image/jpeg" : "image/png", qualidade),
  );

/** Uma folha A4 em pontos: o tamanho da página em branco que entra no lugar de uma que não abre. */
const A4 = { largura: 595, altura: 842 };

const EM_BRANCO = "A página não abre: saiu em branco";

/** Cada imagem que vai sair: de que arquivo, que página. */
function imagens({ arquivos, paginas }: Preparo<Opcoes>) {
  return arquivos.flatMap((arquivo) => (paginas ?? Array.from({ length: arquivo.paginas }, (_, i) => i + 1)).map((pagina) => ({ arquivo, pagina })));
}

const emMaiusculas = ({ opcoes }: Preparo<Opcoes>) => opcoes.formato.toUpperCase();

export function molde(motor: MotorDeTela, codificar: Codificar = codificarNoNavegador, novaTela = () => document.createElement("canvas")): Molde<Opcoes> {
  return {
    aceita: { tipo: "pdf", varios: true },
    paginas: "depois",
    opcoes: { formato: "jpg", qualidade: "boa" },
    Opcoes: DeImagens,
    aosPoucos: true,
    // De um PDF estragado saem todas as páginas que se conseguem salvar.
    inteiro: true,
    leque: "prontos",
    selo: "imagem",
    frases: {
      botao: (p) => `Converter em ${emMaiusculas(p)}`,
      espera: (p) => `Convertendo em ${emMaiusculas(p)}…`,
      falha: "Não deu para converter",
      abrir: "Ver a imagem",
      abrirVarios: "Ver as imagens",
    },
    saida: (preparo) => {
      const nomes = imagens(preparo).map(({ arquivo, pagina }) => nomeDaImagem(semFinal(arquivo.nome), pagina, arquivo.paginas, preparo.opcoes.formato));
      return { nomes, resumo: `${nomes.length} imagens` };
    },

    async trabalho({ arquivos, opcoes, andar, parar, entregar }) {
      const conferir: { texto: string; pagina: number }[] = [];
      const varios = arquivos.length > 1;
      let feitas = 0;
      andar(0);
      for (const arquivo of arquivos) {
        const avisar = (texto: string, pagina: number) => conferir.push({ texto: varios ? `${semFinal(arquivo.nome)}: ${texto}` : texto, pagina });
        const pdf = await motor.abrir(await arquivo.ler(), arquivo.senha, parar);
        try {
          for (const numero of arquivo.paginas) {
            parar.throwIfAborted();
            const tela = novaTela();
            const dpi = await desenhar(pdf, numero, tela, DPI[opcoes.qualidade], parar, avisar);
            // As que nem a oficina salvou estão em branco no PDF remontado.
            if (arquivo.perdidas.includes(numero)) avisar(EM_BRANCO, numero);
            parar.throwIfAborted();
            const imagem = await codificar(tela, opcoes.formato, DO_JPG[opcoes.qualidade]);
            // Solta a memória do desenho já, sem esperar o navegador.
            tela.width = tela.height = 0;
            await entregar(await comResolucao(imagem, dpi));
            andar(++feitas);
          }
        } finally {
          await pdf.fechar();
        }
      }
      return { arquivos: [], conferir };
    },
  };
}

/** Desenha a página e devolve os pontos por polegada que ela levou. A que não abre sai em branco, e isso é dito. */
async function desenhar(pdf: PdfAberto, numero: number, tela: HTMLCanvasElement, pedido: number, parar: AbortSignal, avisar: (texto: string, pagina: number) => void) {
  let dpi = pedido;
  let tamanho = A4;
  try {
    tamanho = tamanhoNaTela(await pdf.pagina(numero), 1);
    dpi = dpiDaPagina(tamanho, pedido);
    await pdf.desenhar(numero, tela, dpi / 72, parar);
    if (dpi < pedido) avisar("Página enorme: a imagem saiu menor", numero);
  } catch (erro) {
    if (!(erro instanceof ErroDaPagina)) throw erro;
    dpi = dpiDaPagina(tamanho, pedido);
    tela.width = Math.round((tamanho.largura * dpi) / 72);
    tela.height = Math.round((tamanho.altura * dpi) / 72);
    // Branco é o papel, não uma cor da tela: todos os pontos no máximo.
    const pincel = tela.getContext("2d")!;
    const folha = pincel.createImageData(tela.width, tela.height);
    folha.data.fill(255);
    pincel.putImageData(folha, 0, 0);
    avisar(EM_BRANCO, numero);
  }
  return dpi;
}

function DeImagens({ opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  return (
    <>
      <Bloco nome="Formato">
        <Escolha
          nome="Formato"
          opcoes={[
            { valor: "jpg", nome: "JPG" },
            { valor: "png", nome: "PNG" },
          ]}
          valor={opcoes.formato}
          aoMudar={(formato) => mudar({ formato })}
          desligada={desligada}
        />
      </Bloco>
      <Bloco nome="Qualidade">
        <Escolha
          nome="Qualidade"
          opcoes={[
            { valor: "boa", nome: "Boa" },
            { valor: "alta", nome: "Alta" },
          ]}
          valor={opcoes.qualidade}
          aoMudar={(qualidade) => mudar({ qualidade })}
          desligada={desligada}
        />
      </Bloco>
    </>
  );
}
