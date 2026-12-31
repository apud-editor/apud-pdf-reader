// CONVERTER EM PDF/A: uma cópia para guardar por muitos anos, com tudo o que precisa dentro. Quem converte e confere é a
// oficina; se a cópia não passa na conferência dela, não há cópia.
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { ConverterEmPdfA } from "../../ponte/pdf-a.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { ErroDaFerramenta, semFinal, type Conferir, type Molde } from "../index.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { conferido, jaE, naoVira, valeConferir } from "./frases.ts";

export const pdfA = (converter: ConverterEmPdfA, motor: MotorDeTela): Molde<object> => ({
  aceita: { tipo: "pdf", varios: true },
  opcoes: {},
  frases: { botao: "Converter em PDF/A", espera: "Convertendo em PDF/A…", falha: "Não deu para converter em PDF/A", abrir: "Abrir o PDF" },
  selo: "certo",
  // No nome de um arquivo não cabe a barra.
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (PDF-A).pdf`), resumo: `${arquivos.length} PDFs` }),

  async trabalho({ arquivos, andar, parar }) {
    const varios = arquivos.length > 1;
    const prontos: Uint8Array[] = [];
    const conferir: Conferir[] = [];
    let feitas = 0;
    let jaEram = 0;
    andar(0);
    for (const arquivo of arquivos) {
      parar.throwIfAborted();
      const { caminho, senha = "", total, nome } = arquivo;
      const feito = await converter(caminho, senha, (foi) => andar(feitas + Math.floor(foi * total)), parar).catch((erro: unknown) => {
        const folhaEnorme = erro instanceof ErroDaOficina && erro.motivo === "folha-enorme";
        if (!varios || !(erro instanceof ErroDaOficina) || !(folhaEnorme || erro.motivo === "nao-vira-pdf-a")) throw erro;
        console.error("PDF/A:", erro);
        throw new ErroDaFerramenta(naoVira(semFinal(nome), folhaEnorme), true);
      });
      if (feito.convertido.jaEra) {
        jaEram++;
        prontos.push(new Uint8Array(await arquivo.ler()));
      } else {
        await conferirPdf(motor, feito.pdf, total, { parar });
        prontos.push(feito.pdf);
      }
      conferir.push(...valeConferir(feito, varios ? semFinal(nome) : undefined));
      feitas += total;
      andar(feitas);
    }
    if (jaEram === arquivos.length) return { arquivos: [], semArquivo: jaE(arquivos.length) };
    return { arquivos: prontos, titulo: conferido(arquivos.length), conferir };
  },
});
