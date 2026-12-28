// RECONHECER O TEXTO: uma cópia do PDF escaneado em que dá para selecionar, procurar e copiar. O texto entra invisível,
// por trás da imagem. Quem lê é src/reconhecer; quem escreve no PDF, a oficina.
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { Idioma, LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { Lista } from "../../pecas/Campo.tsx";
import type { PaginaComTexto, TextoNoPdf } from "../../ponte/reconhecido.ts";
import { idiomaDo, idiomaDoPdf, LISTA_DE_IDIOMAS } from "../../reconhecer/idiomas.ts";
import { daParaLer } from "../../reconhecer/imagens.ts";
import { lerImagens, linhasDaPagina } from "../../reconhecer/ler-imagens.ts";
import { ErroDaFerramenta, semFinal, type ArquivoDaLista, type DasOpcoes, type Molde } from "../index.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import { aConferir } from "../montagem.ts";
import { quaisSaoImagem } from "../pdf-em-word/Opcoes.tsx";
import css from "./reconhecer.module.css";

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas {
  textoNoPdf: TextoNoPdf;
  motor: MotorDeTela;
  criarLeitor(): Promise<LeitorDePaginas>;
  /** Se o PDF que se leu deste caminho tem tudo o que a pessoa anotou. */
  temTudo(caminho: string, pdf: ArrayBuffer): boolean;
}

interface Opcoes {
  /** Enquanto a pessoa não escolhe, o das páginas que já têm texto ou, sem elas, o que o PDF diz. */
  idioma: Idioma | null;
}

export const reconhecer = ({ textoNoPdf, motor, criarLeitor, temTudo }: Pecas): Molde<Opcoes> => ({
  aceita: { tipo: "pdf" },
  inteiro: true,
  acharImagens: true,
  opcoes: { idioma: null },
  esquecer: { idioma: null },
  Opcoes: OIdioma,
  podeIr: ({ arquivos: [a] }) => !jaTemTexto(a!),
  frases: { botao: "Reconhecer o texto", espera: "Reconhecendo o texto…", falha: "Não deu para reconhecer", abrir: "Abrir o PDF" },
  selo: "certo",
  saida: ({ arquivos }) => ({ nomes: [`${semFinal(arquivos[0]!.nome)} (com texto).pdf`] }),

  async trabalho({ arquivos, opcoes, andar, parar }) {
    const arquivo = arquivos[0]!;
    const { caminho, senha = "", total } = arquivo;
    andar(0);
    await textoNoPdf.preparar(caminho, senha);
    const pdf = await arquivo.ler();
    const comAnotacoes = temTudo(caminho, pdf);
    parar.throwIfAborted();
    const aberto = await motor.abrir(pdf, arquivo.senha, parar);
    let leitor: Promise<LeitorDePaginas> | null = null;
    const paraLer: number[] = [];
    const imagens = lerImagens({
      abrir: async () => ({ pagina: (n) => aberto.pagina(n), desenhar: (...a) => aberto.desenhar(...a), fechar: async () => {} }),
      leitor: () => (leitor ??= criarLeitor()),
      idioma: opcoes.idioma ?? idiomaDo(await idiomaDoPdf(aberto, parar)),
      imagens: () => paraLer,
      parar,
    });
    const paginas: PaginaComTexto[] = [];
    /** As que tinham alguma coisa escrita que não deu para ler. */
    const semLer: number[] = [];
    try {
      const doMolde = arquivo.imagens;
      for (const n of todasAsPaginas(total)) {
        parar.throwIfAborted();
        if (!arquivo.perdidas.includes(n) && (doMolde?.includes(n) || (await daParaLer(aberto, n, parar)))) paraLer.push(n);
      }
      if (!paraLer.length) throw new ErroDaFerramenta("As páginas já têm texto.");
      for (const n of todasAsPaginas(total)) {
        if (paraLer.includes(n)) {
          const lida = await imagens.ler(n);
          const linhas = lida ? linhasDaPagina(lida, (await aberto.texto(n)).map((t) => t.quadro)) : [];
          if (linhas.length) paginas.push({ pagina: n, linhas });
          else if (!lida || lida.blocos.length) semLer.push(n);
        }
        andar(n);
      }
      if (!paginas.length) throw new ErroDaFerramenta("Nenhuma palavra foi encontrada nas páginas.");
    } finally {
      await imagens.fechar();
      await aberto.fechar();
      await (await (leitor as Promise<LeitorDePaginas> | null)?.catch(() => null))?.fechar();
    }
    const novo = await textoNoPdf.por(new Uint8Array(pdf), senha, paginas, parar);
    await conferirPdf(motor, novo, total, { senha: arquivo.senha, parar });
    return {
      arquivos: [novo],
      conferir: [
        ...(semLer.length ? [{ texto: semLer.length > 1 ? "As páginas ficaram sem texto" : "A página ficou sem texto", paginas: semLer }] : []),
        ...aConferir([
          ...(comAnotacoes ? [] : [{ aviso: "sem-anotacoes" as const, fonte: 0 }]),
          ...arquivo.perdidas.map((pagina) => ({ aviso: "pagina-em-branco" as const, fonte: 0, pagina })),
        ]),
      ],
    };
  },
});

/** Só depois de procurar em todas as páginas. Enquanto isso, a pessoa pode pedir. */
const jaTemTexto = ({ escaneado, imagens }: ArquivoDaLista) => !escaneado && imagens?.length === 0;

function OIdioma({ arquivos, opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  const [arquivo] = arquivos;
  if (arquivo && jaTemTexto(arquivo)) return <p className={`${css.opcoes} ${css.quais}`}>As páginas já têm texto.</p>;
  // Num PDF misturado, quais são. No escaneado inteiro, o cartão já diz.
  const quais = arquivo && !arquivo.escaneado ? quaisSaoImagem({ arquivos, paginas: null }) : null;
  return (
    <div className={css.opcoes}>
      {quais && <p className={css.quais}>{quais}</p>}
      <Lista rotulo="Idioma do texto" opcoes={LISTA_DE_IDIOMAS} valor={opcoes.idioma ?? idiomaDo(arquivo?.idioma)} aoMudar={(v) => mudar({ idioma: v })} disabled={desligada} />
    </div>
  );
}
