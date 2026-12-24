// O PDF NOVO SE CONFERE ANTES DE SAIR. A oficina já o abriu no motor dela; aqui ele se abre no da tela, que é outro
// programa: o que os dois leem, os outros leitores leem.
import type { MotorDeTela, PdfAberto } from "../../contratos/pdf.ts";
import { ErroDaFerramenta } from "./tipos.ts";

/** `paginas`: quantas tem de ter, ou nulo para não contar. `usar`: o que mais se quer dele, enquanto está aberto. Rejeita se ele não abre ou se faltam páginas. */
export async function conferirPdf<T = void>(
  motor: MotorDeTela,
  pdf: Uint8Array,
  paginas: number | null,
  { senha, parar, usar }: { senha?: string; parar?: AbortSignal; usar?: (aberto: PdfAberto) => Promise<T> } = {},
): Promise<T | undefined> {
  const inteiro = pdf.byteLength === pdf.buffer.byteLength && pdf.buffer instanceof ArrayBuffer;
  const aberto = await motor.abrir(inteiro ? (pdf.buffer as ArrayBuffer) : pdf.slice().buffer, senha, parar).catch((erro: unknown) => {
    parar?.throwIfAborted();
    console.error("conferir o PDF novo:", erro);
    throw new ErroDaFerramenta(SAIU_RUIM);
  });
  try {
    if (paginas !== null && aberto.paginas !== paginas) throw new ErroDaFerramenta(SAIU_RUIM);
    return await usar?.(aberto);
  } finally {
    void aberto.fechar();
  }
}

const SAIU_RUIM = "O PDF novo saiu com defeito. Nada foi salvo, e o original continua como estava.";
