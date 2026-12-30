// ABRIR UM PDF, mesmo estragado. Se o PDF.js não o abre, ou acha menos páginas do que ele tem, a oficina o remonta na
// memória, e abrem-se as páginas que restam. O arquivo do disco não muda.
import { LojaDaAba } from "../anotacoes/pagina/loja-da-aba.ts";
import { ErroAoAbrir, type MotorDeTela, type PdfAberto } from "../contratos/pdf.ts";
import type { Leitura } from "../encaixes/index.ts";
import { abrirLeitura, type ParaAbrir } from "../leitura/abrir.ts";
import { lerDaMemoria } from "../ponte/copia.ts";
import { abrirLoja } from "../ponte/loja-no-pdf.ts";
import { ErroDaOficina, oficina } from "../ponte/oficina.ts";
import { marcarRemontado } from "./remontado.ts";

export interface Aberta {
  leitura: Leitura;
  anotacoes: LojaDaAba;
}

/** Num PDF bom, a primeira página abre, e a conta acaba aí. */
async function algumaAbre(pdf: PdfAberto): Promise<boolean> {
  for (let n = 1; n <= pdf.paginas; n++) {
    if (await pdf.pagina(n).then(() => true, () => false)) return true;
  }
  return false;
}

/** Rejeita com ErroAoAbrir. `semPressa`: espera as anotações, demorem o que demorarem. */
export async function abrirOQueDa(motor: MotorDeTela, para: Omit<ParaAbrir, "anotacoes">, semPressa = false): Promise<Aberta> {
  const { caminho, senha } = para;
  const anotacoes = new LojaDaAba(caminho, senha);
  let leitura: Leitura | null = null;
  let erro: unknown = new ErroAoAbrir("estragado");
  try {
    leitura = await abrirLeitura(motor, { ...para, anotacoes });
    await anotacoes.pronta(semPressa ? Infinity : undefined);
    if (!(await algumaAbre(leitura.pdf))) {
      await leitura.pdf.fechar();
      leitura = null;
    } else if (anotacoes.paginas() <= leitura.pdf.paginas) return { leitura, anotacoes };
  } catch (e) {
    erro = e;
    if (e instanceof ErroAoAbrir && (e.motivo === "pede-senha" || e.motivo === "senha-errada")) {
      anotacoes.encerrar();
      throw e;
    }
  }
  try {
    const remontada = await abrirRemontado(motor, para);
    anotacoes.encerrar();
    await leitura?.pdf.fechar();
    return remontada;
  } catch (e) {
    // Não melhorou: ficam as páginas que já tinham aberto.
    if (leitura) {
      anotacoes.reassumir();
      return { leitura, anotacoes };
    }
    anotacoes.encerrar();
    if (e instanceof ErroDaOficina && (e.motivo === "pede-senha" || e.motivo === "senha-errada")) throw new ErroAoAbrir(e.motivo);
    throw erro;
  }
}

async function abrirRemontado(motor: MotorDeTela, para: Omit<ParaAbrir, "anotacoes">): Promise<Aberta> {
  const { caminho, senha = "" } = para;
  const { pdf, perdidas } = await oficina.remontar(caminho, senha);
  // O programa manda o PDF depois dos números, no mesmo pedaço da memória.
  const dados = pdf.slice().buffer;
  const ler = async () => ({ ...(await lerDaMemoria(pdf, senha)), recusa: "estragado" as const });
  const anotacoes = new LojaDaAba(caminho, senha || undefined, (c, s) => abrirLoja(c, s, oficina, ler));
  try {
    const leitura = await abrirLeitura(motor, { ...para, dados, anotacoes });
    if (perdidas.length >= leitura.pdf.paginas) {
      await leitura.pdf.fechar();
      throw new ErroAoAbrir("estragado");
    }
    marcarRemontado(leitura.pdf, perdidas);
    await anotacoes.pronta();
    return { leitura, anotacoes };
  } catch (e) {
    anotacoes.encerrar();
    throw e;
  }
}
