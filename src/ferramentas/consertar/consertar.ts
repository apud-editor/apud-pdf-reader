// CONSERTAR PDF: do arquivo que não abre, ou que abre faltando páginas, um PDF são com tudo o que deu para recuperar.
import type { MotorDeTela } from "../../contratos/pdf.ts";
import type { Consertador } from "../../ponte/consertar.ts";
import { ErroDaFerramenta, semFinal, type Molde } from "../index.ts";
import { conferirPdf } from "../molde/conferir.ts";
import { aMostrar, EM_ORDEM, NADA_SE_SALVOU, oQueE, resumo, valeConferir, veioTudo } from "./frases.ts";

export const consertar = ({ consertar }: Consertador, motor: MotorDeTela): Molde<object> => ({
  aceita: { tipo: "pdf", estragado: true },
  opcoes: {},
  frases: { botao: "Consertar", espera: "Consertando…", falha: "Não deu para consertar", abrir: "Abrir o PDF" },
  selo: "certo",
  saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (consertado).pdf`) }),

  async trabalho({ arquivos: [arquivo], parar }) {
    const { caminho, senha = "", total } = arquivo!;
    const { conserto, pdf, comAnotacoes } = await consertar(caminho, senha, total, parar);
    switch (conserto.deu) {
      case "em-ordem":
        return { arquivos: [], semArquivo: EM_ORDEM };
      case "nao-e-pdf":
        throw new ErroDaFerramenta(oQueE(conserto.o_que), "outro-arquivo");
      case "nada":
        throw new ErroDaFerramenta(NADA_SE_SALVOU, "outro-arquivo");
      case "consertado":
        await conferirPdf(motor, pdf, conserto.paginas, { senha, parar });
        return {
          arquivos: [pdf],
          titulo: resumo(conserto),
          varias: conserto.paginas > 1,
          selo: veioTudo(conserto, comAnotacoes) ? undefined : "consertado",
          conferir: valeConferir(conserto, comAnotacoes),
          mostrar: aMostrar(conserto),
        };
    }
  },
});
