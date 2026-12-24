// O motor pronto para a janela: o PDF.js com os trabalhadores dele (um lê o PDF, o outro desenha), fora da tela.
import * as pdfjs from "pdfjs-dist";
import desenhista from "pdfjs-dist/build/pdf.renderer.min.mjs?url";
import type { MotorDeTela } from "../../contratos/pdf.ts";
import { eAviso } from "./avisos.ts";
import { criarMotor, type Trabalhador } from "./motor.ts";
import { ENDERECO_DAS_PASTAS } from "./enderecos.ts";
import NovoTrabalhador from "./trabalhador.ts?worker";

pdfjs.GlobalWorkerOptions.rendererSrc = desenhista;

function novoTrabalhador(verbosity: number): Trabalhador {
  const porta = new NovoTrabalhador();
  const quebrou = new Promise<never>((_, rejeita) => porta.addEventListener("error", (e) => rejeita(new Error(e.message || "O leitor não começou"))));
  quebrou.catch(() => {});
  return {
    // O tipo que vem com o PDF.js diz que `port` é nulo; a documentação dele, que é um Worker.
    worker: new pdfjs.PDFWorker({ port: porta as unknown as null, verbosity }),
    ouvir: (aviso) => porta.addEventListener("message", (e) => eAviso(e.data) && aviso(e.data.texto)),
    quebrou,
    fechar: () => porta.terminate(),
  };
}

export const motorDeTela: MotorDeTela = criarMotor({
  pdfjs,
  pastas: new URL(`${import.meta.env.BASE_URL}${ENDERECO_DAS_PASTAS}`, document.baseURI).href,
  novoTrabalhador,
});
