// JUNTAR PDFS num só, na ordem em que estão na lista. O sumário do novo ganha um item para cada um.
import { abrirMontador } from "../../ponte/montar.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { ErroDaFerramenta, semFinal, type DasOpcoes, type Molde, type Preparo } from "../index.ts";
import { fraseDaOficina } from "../molde/motivos.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import { aConferir, fonteDe, paginas } from "../montagem.ts";
import css from "./Juntar.module.css";

const quantas = (arquivos: Preparo<object>["arquivos"]) => arquivos.reduce((soma, a) => soma + a.paginas, 0);

export const juntar: Molde<object> = {
  aceita: { tipo: "pdf", varios: true, ordem: true },
  inteiro: true,
  opcoes: {},
  Depois: VaiTer,
  podeIr: ({ arquivos }) => arquivos.length > 1,
  frases: { botao: "Juntar num PDF só", espera: "Juntando…", falha: "Não deu para juntar", abrir: "Abrir o PDF", outro: "Juntar outros PDFs…" },
  selo: "certo",
  leque: true,
  saida: ({ arquivos }) => ({ nomes: [`${semFinal(arquivos[0]!.nome)}${arquivos.length > 1 ? ` e mais ${arquivos.length - 1}` : ""}.pdf`] }),

  async trabalho({ arquivos, andar, parar }) {
    const montador = abrirMontador(parar);
    let feitos = 0;
    andar(0);
    try {
      const { pdf, avisos } = await montador.montar(
        {
          fontes: arquivos.map((a) => fonteDe(a, { titulo: semFinal(a.nome), anexos: true })),
          paginas: arquivos.flatMap((a, fonte) => todasAsPaginas(a.total).map((numero) => ({ fonte, numero, giro: 0 as const }))),
        },
        (n) => {
          feitos = n;
          andar(arquivos.slice(0, n).reduce((soma, a) => soma + a.total, 0));
        },
      );
      const total = arquivos.reduce((soma, a) => soma + a.total, 0);
      return { arquivos: [pdf], conferir: aConferir(avisos), legenda: (pasta) => `${paginas(total)}, em ${pasta}` };
    } catch (erro) {
      // Com vários na lista, é preciso saber qual deles não deixou.
      const frase = erro instanceof ErroDaOficina && fraseDaOficina(erro.motivo);
      if (frase && feitos < arquivos.length) throw new ErroDaFerramenta(`Foi por causa de ${semFinal(arquivos[feitos]!.nome)}. ${frase}`);
      throw erro;
    } finally {
      montador.fechar();
    }
  },
};

function VaiTer({ arquivos }: DasOpcoes<object>) {
  return (
    <p className={css.vaiTer}>
      <span>Vai ter</span> <strong>{paginas(quantas(arquivos))}</strong>
    </p>
  );
}
