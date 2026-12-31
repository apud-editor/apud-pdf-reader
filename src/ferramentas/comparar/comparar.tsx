// COMPARAR DOIS PDFS: o que mudou do antigo para o novo. Não faz arquivo nenhum: o que se achou aparece nos dois, lado a
// lado. Quem compara é src/comparar; quem mostra, src/leitura/ao-lado.
import type { comparar as compararOsDois, ParaLer, Resultado } from "../../comparar/index.ts";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { Idioma, LeitorDePaginas } from "../../contratos/reconhecer.ts";
import { eEscaneado } from "../../leitura/abrir.ts";
import { chave } from "../../moldura/abas.ts";
import { Lista } from "../../pecas/Campo.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { idiomaDo, idiomaDoPdf, LISTA_DE_IDIOMAS } from "../../reconhecer/idiomas.ts";
import { lerImagens, type LeitorDeImagens } from "../../reconhecer/ler-imagens.ts";
import { Bloco, ErroDaFerramenta, type ArquivoDaLista, type DasOpcoes, type Molde } from "../index.ts";
import type { ArquivoDoTrabalho } from "../molde/tipos.ts";
import { quaisSaoImagem } from "../pdf-em-word/Opcoes.tsx";
import css from "./Comparar.module.css";

export interface DosDois {
  antigo: Pick<ArquivoDoTrabalho, "caminho" | "nome" | "senha" | "total">;
  novo: Pick<ArquivoDoTrabalho, "caminho" | "nome" | "senha" | "total">;
}

/** O que ela usa do programa. Os testes dão as versões de mentira. */
export interface Pecas {
  comparar: typeof compararOsDois;
  motor: MotorDeTela;
  criarLeitor(): Promise<LeitorDePaginas>;
  /** Abre os dois lado a lado, com as mudanças marcadas. */
  mostrar(dois: DosDois, resultado: Resultado): void;
}

interface Opcoes {
  imagens: "reconhecer" | "fora";
  /** Enquanto a pessoa não escolhe, o do texto que houver num dos dois. */
  idioma: Idioma | null;
}

const LUGARES = ["O antigo", "O novo"] as const;
/** O escaneado não tem texto que diga em que idioma está: vale o do outro. */
const idiomaDosDois = (arquivos: readonly Partial<Pick<ArquivoDaLista, "idioma" | "escaneado">>[]) => idiomaDo((arquivos.find((a) => a.idioma && !a.escaneado) ?? arquivos.find((a) => a.idioma))?.idioma);
const oMesmo = (arquivos: readonly ArquivoDaLista[]) => arquivos.length === 2 && chave(arquivos[0]!.caminho) === chave(arquivos[1]!.caminho);

export const moldeDeComparar = ({ comparar, motor, criarLeitor, mostrar }: Pecas): Molde<Opcoes> => ({
  aceita: { tipo: "pdf", lugares: LUGARES },
  inteiro: true,
  acharImagens: true,
  opcoes: { imagens: "reconhecer", idioma: null },
  Opcoes: DasImagens,
  podeIr: ({ arquivos }) => arquivos.length === 2 && !oMesmo(arquivos),
  saida: () => ({ nomes: [] }),
  frases: { botao: "Comparar", espera: "Comparando os dois…", falha: "Não deu para comparar" },

  async trabalho({ arquivos, opcoes, andar, parar }) {
    const [antigo, novo] = arquivos as readonly [ArquivoDoTrabalho, ArquivoDoTrabalho];
    // Um leitor para os dois, e só se aparecer uma página para ler.
    let leitor: Promise<LeitorDePaginas> | null = null;
    const imagens: LeitorDeImagens[] = [];
    // Quem aperta "Comparar" logo não espera a lista saber o idioma: ele se procura aqui, no texto.
    let idioma: Promise<Idioma> | null = null;
    const acharIdioma = async () => {
      for (const a of arquivos) {
        const aberto = await motor.abrir(await a.ler(), a.senha);
        try {
          if (!(await eEscaneado(aberto))) return idiomaDo(await idiomaDoPdf(aberto, parar));
        } finally {
          await aberto.fechar();
        }
      }
      return idiomaDosDois(arquivos);
    };
    const paraLer = async (a: ArquivoDoTrabalho): Promise<ParaLer> => {
      const pdf = await a.ler();
      const dele: ParaLer = { pdf, senha: a.senha, perdidas: a.perdidas };
      if (opcoes.imagens === "fora") return dele;
      const lidas = lerImagens({
        abrir: () => motor.abrir(pdf, a.senha),
        leitor: () => (leitor ??= criarLeitor()),
        idioma: opcoes.idioma ?? (() => (idioma ??= acharIdioma().catch(() => idiomaDosDois(arquivos)))),
        imagens: () => a.imagens ?? [],
        parar,
      });
      imagens.push(lidas);
      return { ...dele, reconhecido: lidas.ler };
    };
    andar(0);
    try {
      const [doAntigo, doNovo] = [await paraLer(antigo), await paraLer(novo)];
      const resultado = await comparar({ antigo: doAntigo, novo: doNovo, parar, aoAndar: (feitas) => andar(feitas) });
      return { arquivos: [], mostrarAqui: () => mostrar({ antigo, novo }, resultado) };
    } catch (erro) {
      parar.throwIfAborted();
      throw comFrase(erro);
    } finally {
      await Promise.all(imagens.map((i) => i.fechar()));
      await (await (leitor as Promise<LeitorDePaginas> | null)?.catch(() => null))?.fechar();
    }
  },
});

/** Os dois abriram quando entraram na lista. Se agora um não abre, alguém o mudou enquanto isso. */
function comFrase(erro: unknown): unknown {
  const nome = erro instanceof Error ? erro.name : "";
  if (nome === "PasswordException") return new ErroDaFerramenta("Um dos dois tem senha.");
  if (nome === "InvalidPDFException") return new ErroDaFerramenta("Um dos dois está estragado.");
  if (erro === "sumiu") return new ErroDaFerramenta("Um dos dois não está mais na pasta.");
  console.error("comparar:", erro);
  return new ErroDaFerramenta("Os dois PDFs continuam como estavam.");
}

/** De qual dos dois são as páginas que são imagem. */
function quais(arquivos: readonly ArquivoDaLista[]): string | null {
  const dosDois = quaisSaoImagem({ arquivos, paginas: null });
  const com = arquivos.filter((a) => quaisSaoImagem({ arquivos: [a], paginas: null }));
  if (!dosDois || com.length !== 1) return dosDois;
  const deste = quaisSaoImagem({ arquivos: com, paginas: null })!;
  return `${LUGARES[com[0]!.lugar!]}: ${deste[0]!.toLowerCase()}${deste.slice(1)}`;
}

function DasImagens({ arquivos, opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  if (oMesmo(arquivos)) return <p className={css.recado}>É o mesmo PDF nos dois lugares.</p>;
  const nome = quais(arquivos);
  if (!nome) return null;
  return (
    <Bloco nome={nome}>
      <Escolha
        nome={nome}
        opcoes={[
          { valor: "reconhecer", nome: "Reconhecer o texto" },
          { valor: "fora", nome: "Deixar de fora" },
        ]}
        valor={opcoes.imagens}
        aoMudar={(imagens) => mudar({ imagens })}
        desligada={desligada}
      />
      {opcoes.imagens === "reconhecer" && (
        <Lista className={css.idioma} rotulo="Idioma do texto" opcoes={LISTA_DE_IDIOMAS} valor={opcoes.idioma ?? idiomaDosDois(arquivos)} aoMudar={(idioma) => mudar({ idioma })} disabled={desligada} />
      )}
    </Bloco>
  );
}
