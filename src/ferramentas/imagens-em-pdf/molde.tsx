// IMAGENS EM PDF (Ferramentas 18). Quem monta o PDF é a oficina (src-tauri/caixas/oficina/src/imagens_em_pdf.rs); aqui
// se decide o tamanho de cada folha (conta.ts) e se confere o que voltou.
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { CaixaDeMarcar, Escolha } from "../../pecas/Escolher.tsx";
import type { Montador } from "../../ponte/imagens-em-pdf.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { semFinal } from "../../ponte/salvar.ts";
import { Bloco } from "../molde/Bloco.tsx";
import { Papel } from "../molde/Pagina.tsx";
import { ErroDaFerramenta, type DasOpcoes, type DoPapel, type Molde, type Preparo } from "../molde/tipos.ts";
import { folhaDaFoto, type Opcoes } from "./conta.ts";
import css from "./imagens-em-pdf.module.css";

export type { Opcoes };

/** Uma foto só, ou todas juntas: um PDF, "Fotos.pdf". */
const umSo = ({ opcoes, arquivos }: Preparo<Opcoes>) => opcoes.juntar || arquivos.length === 1;

export function molde(motor: MotorDeTela, montador: Montador): Molde<Opcoes> {
  return {
    aceita: { tipo: "imagem", varios: true, ordem: true },
    opcoes: { folha: "a4", posicao: "pe", margem: "pequena", juntar: true },
    Opcoes: DeFolha,
    Papel: FolhaNaLista,
    // Um PDF por foto pode ser muita coisa: sai um de cada vez. Um só fica pronto para "Tentar de novo".
    aosPoucos: (preparo) => !umSo(preparo),
    leque: (preparo) => preparo.opcoes.juntar,
    selo: "certo",
    frases: { botao: "Converter em PDF", espera: "Convertendo em PDF…", falha: "Não deu para converter", abrir: "Abrir o PDF" },
    saida: (preparo) => {
      if (umSo(preparo)) return { nomes: ["Fotos.pdf"] };
      const nomes = preparo.arquivos.map((a) => `${semFinal(a.nome)}.pdf`);
      return { nomes, resumo: `${nomes.length} PDFs` };
    },

    async trabalho(trabalho) {
      const { arquivos, opcoes, andar, parar, entregar } = trabalho;
      const juntas = opcoes.juntar || arquivos.length === 1;
      const grupos = juntas ? [arquivos] : arquivos.map((a) => [a]);
      const prontos: Uint8Array[] = [];
      let feitas = 0;
      andar(0);
      for (const grupo of grupos) {
        parar.throwIfAborted();
        const folhas = grupo.map((a) => ({ caminho: a.caminho, ...folhaDaFoto(a.foto!, opcoes) }));
        let desta = 0;
        const pdf = await montador
          .montar(folhas, (n) => andar(feitas + (desta = n)), parar)
          .catch((erro: unknown) => {
            throw comONome(erro, semFinal(grupo[Math.min(desta, grupo.length - 1)]!.nome));
          });
        await conferir(motor, pdf, folhas.length, parar);
        feitas += grupo.length;
        andar(feitas);
        if (juntas) prontos.push(pdf);
        else await entregar(pdf);
      }
      const paginas = arquivos.length;
      return {
        arquivos: prontos,
        legenda: (pasta) => (juntas ? `${paginas} ${paginas === 1 ? "página" : "páginas"}, em ${pasta}` : `Um por foto, em ${pasta}`),
      };
    },
  };
}

/** O PDF novo tem de abrir no motor da leitura, com uma página por foto. */
async function conferir(motor: MotorDeTela, pdf: Uint8Array, paginas: number, parar: AbortSignal) {
  const aberto = await motor.abrir(pdf.buffer as ArrayBuffer, undefined, parar);
  try {
    if (aberto.paginas !== paginas) throw new Error(`O PDF saiu com ${aberto.paginas} páginas, e eram ${paginas}`);
  } finally {
    await aberto.fechar();
  }
}

/** A frase diz qual imagem foi. */
function comONome(erro: unknown, nome: string) {
  if (!(erro instanceof ErroDaOficina)) return erro;
  const frases: Partial<Record<ErroDaOficina["motivo"], string>> = {
    estragado: `A imagem “${nome}” está estragada.`,
    sumiu: `A imagem “${nome}” não está mais na pasta.`,
    "grande-demais": `A imagem “${nome}” é grande demais.`,
  };
  const frase = frases[erro.motivo];
  return frase ? new ErroDaFerramenta(frase) : erro;
}

function DeFolha({ opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  return (
    <>
      <Bloco nome="Folha">
        <Escolha
          nome="Folha"
          opcoes={[
            { valor: "a4", nome: "A4" },
            { valor: "foto", nome: "Do tamanho da foto" },
          ]}
          valor={opcoes.folha}
          aoMudar={(folha) => mudar({ folha })}
          desligada={desligada}
        />
      </Bloco>
      {opcoes.folha === "a4" && (
        <>
          <Bloco nome="Posição">
            <Escolha
              nome="Posição"
              opcoes={[
                { valor: "pe", nome: "Em pé" },
                { valor: "deitada", nome: "Deitada" },
              ]}
              valor={opcoes.posicao}
              aoMudar={(posicao) => mudar({ posicao })}
              desligada={desligada}
            />
          </Bloco>
          <Bloco nome="Margem">
            <Escolha
              nome="Margem"
              opcoes={[
                { valor: "sem", nome: "Sem" },
                { valor: "pequena", nome: "Pequena" },
                { valor: "grande", nome: "Grande" },
              ]}
              valor={opcoes.margem}
              aoMudar={(margem) => mudar({ margem })}
              desligada={desligada}
            />
          </Bloco>
        </>
      )}
      <div className={css.juntar}>
        <CaixaDeMarcar nome="Juntar todas num PDF só" marcada={opcoes.juntar} aoMudar={(juntar) => mudar({ juntar })} desligada={desligada} />
      </div>
    </>
  );
}

const pct = (parte: number, todo: number) => `${(100 * parte) / todo}%`;
/** A altura de uma A4 em pé na largura da lista: uma imagem muito comprida (um recibo) não passa disto. */
const ALTURA_DA_A4 = 297 / 210;

/** A folha como vai sair, pela mesma conta do PDF. */
function FolhaNaLista({ arquivo, opcoes, capa, largura }: DoPapel<Opcoes>) {
  const f = folhaDaFoto(arquivo.foto!, opcoes);
  const cabe = Math.min(largura, (largura * ALTURA_DA_A4 * f.largura) / f.altura);
  return (
    <span className={css.folha} style={{ width: cabe, aspectRatio: `${f.largura} / ${f.altura}` }}>
      <span
        className={css.foto}
        style={{ left: pct(f.imagem.x, f.largura), top: pct(f.imagem.y, f.altura), width: pct(f.imagem.largura, f.largura), height: pct(f.imagem.altura, f.altura) }}
      >
        <Papel imagem={capa} largura={(cabe * f.imagem.largura) / f.largura} />
      </span>
    </span>
  );
}
