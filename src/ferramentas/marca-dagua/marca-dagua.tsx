// PÔR MARCA-D'ÁGUA: uma cópia com um texto ou uma imagem por cima das páginas, claro o bastante para se ler o que está
// embaixo. Quem escreve no PDF é a oficina (src-tauri/caixas/oficina/src/montar/marca.rs).
import { ErroDaPagina } from "../../contratos/pdf.ts";
import { abrirMontador, type LugarDaMarca } from "../../ponte/montar.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { ErroDaFerramenta, semFinal, type Conferir, type Molde } from "../index.ts";
import { fraseDaOficina } from "../molde/motivos.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import type { ArquivoDoTrabalho } from "../molde/tipos.ts";
import { aConferir, fonteDe } from "../montagem.ts";
import { noArquivo } from "./conta.ts";
import { COMECO, figuraDe, temMarca, type Escolhas } from "./escolhas.ts";
import { FORCAS, naMontagem, razaoDe } from "./figura.ts";
import { PainelDaMarca } from "./Painel.tsx";
import { Capa, Paginas } from "./Previa.tsx";

export const marcaDagua: Molde<Escolhas> = {
  aceita: { tipo: "pdf", varios: true },
  inteiro: true,
  paginas: "depois",
  opcoes: COMECO,
  Opcoes: PainelDaMarca,
  Centro: Paginas,
  centroDeUm: true,
  Papel: Capa,
  podeIr: ({ opcoes }) => temMarca(opcoes),
  frases: { botao: "Pôr marca-d'água", espera: "Pondo a marca-d'água…", falha: "Não deu para pôr a marca-d'água", abrir: "Abrir o PDF" },
  selo: "certo",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (marca-d'água).pdf`), resumo: `${arquivos.length} PDFs` }),

  async trabalho({ arquivos, opcoes, andar, parar }) {
    const figura = await figuraDe(opcoes);
    if (!figura) throw new ErroDaFerramenta("Não dá para usar este texto como marca. Escreva outro.", true);
    const imagem = naMontagem(figura);
    const varios = arquivos.length > 1;
    const prontos: Uint8Array[] = [];
    const conferir: Conferir[] = [];
    let feitas = 0;
    if (varios) andar(0);
    for (const arquivo of arquivos) {
      // Um montador para cada um: assim a memória do anterior volta logo.
      const montador = abrirMontador(parar);
      try {
        const lugares = await ondeVai(arquivo, opcoes, razaoDe(figura), parar);
        const { pdf, avisos } = await montador.montar({
          fontes: [fonteDe(arquivo, { anexos: true })],
          paginas: todasAsPaginas(arquivo.total).map((numero) => ({ fonte: 0, numero, giro: 0 })),
          marca: { imagem, forca: FORCAS[opcoes.forca], lugares },
        });
        prontos.push(pdf);
        conferir.push(...aConferir(avisos).map((c) => (varios ? { ...c, arquivo: semFinal(arquivo.nome) } : c)));
      } catch (erro) {
        // Com vários na lista, é preciso saber qual deles não deixou.
        const frase = varios && erro instanceof ErroDaOficina && fraseDaOficina(erro.motivo);
        throw frase ? new ErroDaFerramenta(`Foi por causa de ${semFinal(arquivo.nome)}. ${frase}`) : erro;
      } finally {
        montador.fechar();
      }
      feitas += arquivo.paginas.length;
      if (varios) andar(feitas);
    }
    return { arquivos: prontos, conferir, mostrar: varios ? 1 : arquivos[0]!.paginas[0] };
  },
};

async function ondeVai(arquivo: ArquivoDoTrabalho, { posicao, tipo }: Escolhas, razao: number, parar: AbortSignal): Promise<LugarDaMarca[]> {
  const lugares: LugarDaMarca[] = [];
  for (const n of arquivo.paginas) {
    parar.throwIfAborted();
    try {
      lugares.push(noArquivo(await arquivo.medidas(n), razao, posicao, tipo));
    } catch (erro) {
      // Uma página estragada sai em branco, e sem marca.
      if (!(erro instanceof ErroDaPagina)) throw erro;
    }
  }
  return lugares;
}
