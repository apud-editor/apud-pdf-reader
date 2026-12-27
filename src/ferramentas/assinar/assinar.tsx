// ASSINAR: uma cópia com a assinatura da pessoa desenhada nas páginas. É uma imagem, e não uma assinatura digital, e a tela
// diz isso. Quem escreve no PDF é a oficina (src-tauri/caixas/oficina/src/montar/imagens.rs).
import { ErroDaPagina, type Pagina } from "../../contratos/pdf.ts";
import { tamanhoNaTela } from "../../leitura/medidas.ts";
import { abrirMontador, type DesenhoNaPagina, type ImagemNaMontagem } from "../../ponte/montar.ts";
import { semFinal, type Molde } from "../index.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import { aConferir, fonteDe } from "../montagem.ts";
import { noArquivo } from "./conta.ts";
import { COMECO, daPagina, temAlguma, type Escolhas, type NasPaginas } from "./escolhas.ts";
import { emBase64, type Imagem } from "./imagem.ts";
import { Mesa } from "./Mesa.tsx";
import { SuaAssinatura } from "./Painel.tsx";

const E_UMA_IMAGEM = "Esta assinatura é uma imagem, não uma assinatura digital. Se pedirem a digital, assine pelo gov.br.";

export const assinar: Molde<Escolhas> = {
  aceita: { tipo: "pdf" },
  inteiro: true,
  opcoes: COMECO,
  esquecer: COMECO,
  Opcoes: SuaAssinatura,
  Centro: Mesa,
  podeIr: ({ arquivos: [arquivo], opcoes }) => !!arquivo && temAlguma(opcoes.nasPaginas, todasAsPaginas(arquivo.paginas)),
  frases: { botao: "Assinar o PDF", espera: "Assinando…", falha: "Não deu para assinar", abrir: "Abrir" },
  selo: "certo",
  saida: ({ arquivos }) => ({ nomes: [`${semFinal(arquivos[0]!.nome)} (assinado).pdf`] }),

  async trabalho({ arquivos, opcoes: { nasPaginas }, parar }) {
    const arquivo = arquivos[0]!;
    const paginas = todasAsPaginas(arquivo.total);
    const { imagens, desenhos } = await oQueVai(nasPaginas, paginas, (n) => (parar.throwIfAborted(), arquivo.medidas(n)));
    if (!desenhos.length) throw new Error("As páginas escolhidas estão estragadas");
    const montador = abrirMontador(parar);
    try {
      const { pdf, avisos } = await montador.montar({
        fontes: [fonteDe(arquivo, { anexos: true })],
        paginas: paginas.map((numero) => ({ fonte: 0, numero, giro: 0 })),
        numeros: [],
        imagens,
        desenhos,
      });
      return { arquivos: [pdf], conferir: [{ texto: E_UMA_IMAGEM }, ...aConferir(avisos)], mostrar: aAssinada(nasPaginas, desenhos) };
    } finally {
      montador.fechar();
    }
  },
};

/** A primeira página com a assinatura. Só com rubricas, a primeira que tem uma. */
function aAssinada({ postas }: NasPaginas, desenhos: readonly DesenhoNaPagina[]): number {
  const assinadas = new Set(postas.filter((p) => p.qual === "assinatura").map((p) => p.pagina));
  return (desenhos.find((d) => assinadas.has(d.pagina)) ?? desenhos[0]!).pagina;
}

/** Cada imagem vai uma vez, ainda que esteja em todas as páginas. */
export async function oQueVai(nasPaginas: NasPaginas, paginas: readonly number[], medidas: (numero: number) => Promise<Pagina>): Promise<{ imagens: ImagemNaMontagem[]; desenhos: DesenhoNaPagina[] }> {
  const lugares = new Map<Imagem, number>();
  const desenhos: DesenhoNaPagina[] = [];
  for (const numero of paginas) {
    if (!temAlguma(nasPaginas, [numero])) continue;
    let pagina: Pagina;
    try {
      pagina = await medidas(numero);
    } catch (erro) {
      // Uma página estragada sai em branco, e sem assinatura.
      if (!(erro instanceof ErroDaPagina)) throw erro;
      continue;
    }
    for (const { imagem, caixa } of daPagina(nasPaginas, numero, tamanhoNaTela(pagina, 1))) {
      if (!lugares.has(imagem)) lugares.set(imagem, lugares.size);
      desenhos.push({ imagem: lugares.get(imagem)!, ...noArquivo(pagina, caixa) });
    }
  }
  return { imagens: [...lugares.keys()].map(({ cor, largura, altura, alfa }) => ({ cor, largura, altura, alfa: emBase64(alfa) })), desenhos };
}
