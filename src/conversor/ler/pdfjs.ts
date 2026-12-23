// O PDF.js que o conversor usa. O módulo vem de quem chama: no programa é o da janela; nos testes, o do Node.
import type * as PdfJs from "pdfjs-dist";

export type ModuloPdfJs = typeof PdfJs;
export type DocumentoPdf = PdfJs.PDFDocumentProxy;
export type FolhaPdf = PdfJs.PDFPageProxy;

export interface MotorDoPdf {
  pdfjs: ModuloPdfJs;
  /** O que o PDF.js precisa para achar as peças dele (letras, tabelas, decodificadores) dentro do programa. */
  opcoes: () => Record<string, unknown>;
  /** Depois de cada PDF, fecha o que `opcoes` abriu. */
  fechar?: (opcoes: Record<string, unknown>) => void;
}

export interface PdfAbertoParaLer {
  doc: DocumentoPdf;
  fechar: () => Promise<void>;
}

export async function abrir(motor: MotorDoPdf, pdf: ArrayBuffer, senha?: string): Promise<PdfAbertoParaLer> {
  const opcoes = motor.opcoes();
  const tarefa = motor.pdfjs.getDocument({
    // O PDF.js toma posse dos dados: vai uma cópia, para o de quem chamou continuar inteiro.
    data: new Uint8Array(pdf.slice(0)),
    password: senha,
    fontExtraProperties: true,
    enableXfa: false,
    stopAtErrors: false,
    disableWorkerRendering: true,
    verbosity: 0,
    ...opcoes,
  } as Parameters<ModuloPdfJs["getDocument"]>[0]);
  const fechar = async () => {
    await tarefa.destroy().catch(() => undefined);
    motor.fechar?.(opcoes);
  };
  try {
    return { doc: await tarefa.promise, fechar };
  } catch (e) {
    await fechar();
    throw e;
  }
}
