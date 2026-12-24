import type { MotorDeTela, PdfAberto } from "../contratos/pdf.ts";
import type { LojaDeAnotacoes } from "../contratos/anotacoes.ts";
import type { Leitura } from "../encaixes/index.ts";
import { comTextoLido } from "./escaneado/texto-lido.ts";

export interface ParaAbrir {
  caminho: string;
  nome: string;
  dados: ArrayBuffer;
  senha?: string;
  anotacoes: LojaDeAnotacoes;
}

/** Abre um PDF e monta o que as folhas e os encaixes recebem. Rejeita com ErroAoAbrir. */
export async function abrirLeitura(motor: MotorDeTela, { caminho, nome, dados, senha, anotacoes }: ParaAbrir): Promise<Leitura> {
  const pdf = comTextoLido(await motor.abrir(dados, senha));
  return { caminho, nome, pdf, anotacoes, escaneado: await eEscaneado(pdf) };
}

const AMOSTRA = 8;

/** Nenhuma página da amostra, espalhada pelo PDF, tem texto. */
export async function eEscaneado(pdf: Pick<PdfAberto, "paginas" | "texto">): Promise<boolean> {
  const quantas = Math.min(AMOSTRA, pdf.paginas);
  let abriu = false;
  for (let i = 0; i < quantas; i++) {
    const numero = 1 + Math.floor((i * pdf.paginas) / quantas);
    try {
      const trechos = await pdf.texto(numero);
      abriu = true;
      if (trechos.some((t) => t.texto.trim())) return false;
    } catch {
      // Uma página estragada não diz nada sobre as outras.
    }
  }
  return abriu;
}
