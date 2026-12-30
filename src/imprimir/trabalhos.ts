// OS TRABALHOS QUE ESTÃO INDO PARA A IMPRESSORA. Moram fora da tela: a pessoa pode voltar a ler enquanto ele vai.
import type { Leitura } from "../encaixes/index.ts";
import { avisar } from "../pecas/Aviso.tsx";
import { criarLoja, usarLoja } from "../pecas/loja.ts";
import { impressao as doPrograma, type Impressao, type QualPdf, type Trabalho } from "../ponte/imprimir.ts";
import { ponte } from "../ponte/index.ts";
import { ErroDaOficina } from "../ponte/oficina.ts";
import { abrirImprimir, estaImprimindo, fecharImprimir } from "./abertas.ts";
import { enviado, porque } from "./dizer.ts";

export type NaFila =
  | { fase: "indo"; folha: number; folhas: number; parando: boolean; parar: () => void }
  /** Fica à vista até a pessoa tentar de novo ou fechar a tela. */
  | { fase: "falhou"; porque: string; papelMudou: boolean };

/** Um aviso novo da impressão toma o lugar do anterior. */
export const AVISO = "impressao";

const fila = criarLoja<ReadonlyMap<Leitura, NaFila>>(new Map());

const por = (leitura: Leitura, estado: NaFila | null) =>
  fila.mudar((antes) => {
    const agora = new Map(antes);
    if (estado) agora.set(leitura, estado);
    else agora.delete(leitura);
    return agora;
  });

export const usarNaFila = (leitura: Leitura) => usarLoja(fila).get(leitura) ?? null;

/** Quem fecha a tela já leu por que falhou. */
export const esquecerFalha = (leitura: Leitura) => fila.ler().get(leitura)?.fase === "falhou" && por(leitura, null);

/** `qual`: o arquivo que vai para o papel, que não é sempre o que está aberto. Nunca rejeita. */
export async function mandarImprimir(leitura: Leitura, qual: QualPdf, trabalho: Trabalho, impressao: Impressao = doPrograma): Promise<void> {
  if (fila.ler().get(leitura)?.fase === "indo") return;
  const porFolha = trabalho.frenteEVerso ? 2 : 1;
  const folhas = Math.ceil(trabalho.lados.length / porFolha);
  const parar = new AbortController();
  const anda = (feitos: number) =>
    por(leitura, {
      fase: "indo",
      folha: Math.min(folhas, Math.floor(feitos / porFolha) + 1),
      folhas,
      parando: parar.signal.aborted,
      parar: () => {
        parar.abort();
        anda(feitos);
      },
    });
  anda(0);
  try {
    const situacao = await impressao.imprimir(qual, trabalho, (feitos) => anda(feitos), parar.signal);
    por(leitura, null);
    fecharImprimir(leitura);
    const { arquivo } = trabalho;
    avisar({
      id: AVISO,
      texto: enviado(trabalho.impressora, situacao),
      // Deu certo: o aviso fica onde apareceu. Com um problema na impressora, espera a pessoa fechar.
      passa: !situacao,
      fica: !!situacao,
      acoes: arquivo ? [{ nome: "Mostrar na pasta", icone: "pasta", aoClicar: () => void ponte.mostrarNaPasta(arquivo).catch(console.error) }] : undefined,
    });
  } catch (erro) {
    if (erro instanceof ErroDaOficina && erro.motivo === "cancelou") return por(leitura, null);
    console.error(erro);
    const papelMudou = erro instanceof ErroDaOficina && erro.motivo === "impressora-mudou";
    por(leitura, { fase: "falhou", porque: porque(erro), papelMudou });
    if (!estaImprimindo(leitura)) avisar({ id: AVISO, texto: porque(erro), acoes: [{ nome: "Imprimir", icone: "imprimir", aoClicar: () => abrirImprimir(leitura) }] });
  }
}
