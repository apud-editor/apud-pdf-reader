// DIMINUIR O TAMANHO: uma cópia que cabe no tamanho escolhido. O que a tela mostra é medido (`medida.ts`), nunca estimado.
import { useEffect } from "react";
import { tamanhoDoArquivo } from "../../informacoes/dizer.ts";
import { Icone } from "../../pecas/icones.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { ErroDaOficina } from "../../ponte/oficina.ts";
import { Bloco, ErroDaFerramenta, semFinal, type ArquivoDaLista, type DasOpcoes, type Molde } from "../index.ts";
import { Arquivos } from "../molde/Arquivos.tsx";
import { fraseDe } from "../molde/motivos.ts";
import { seFaltouAnotacao } from "../montagem.ts";
import { comoFica, emMegas, valeAPena } from "./como-fica.ts";
import { Comparador } from "./Comparador.tsx";
import { TAMANHOS, type Medidas, type Tamanho } from "./medida.ts";
import css from "./diminuir.module.css";

interface Opcoes {
  tamanho: Tamanho;
}

const PARA: Record<Tamanho, string> = { 2_000_000: "e-mail", 5_000_000: "na tela", 10_000_000: "impressão" };

/** Tentar outra vez pode dar certo. Os outros motivos são do próprio PDF. */
const passageiro = (erro: unknown) => !(erro instanceof ErroDaOficina) || ["caiu", "demorou", "sumiu", "outro"].includes(erro.motivo);

export function diminuir(medidas: Medidas): Molde<Opcoes> {
  /** O que se sabe deste arquivo até agora. */
  const daMedida = (arquivo: Pick<ArquivoDaLista, "caminho"> | undefined) => {
    const medida = medidas.loja.ler();
    return medida && medida.arquivo.caminho === arquivo?.caminho ? medida : null;
  };

  function OpcoesDoTamanho({ arquivos: [arquivo], opcoes: { tamanho }, mudar, desligada }: DasOpcoes<Opcoes>) {
    usarLoja(medidas.loja);
    const { caminho, senha, paginas, escaneado } = arquivo ?? {};
    useEffect(() => medidas.preferir(tamanho), [tamanho]);
    useEffect(() => (caminho && paginas ? medidas.querer({ caminho, senha, paginas }) : undefined), [caminho, senha, paginas]);

    const medida = daMedida(arquivo);
    const medido = medida?.medidos.get(tamanho);
    return (
      <>
        <Bloco nome="Tem de caber em">
          <div className={css.tamanhos}>
            {TAMANHOS.map((t) => (
              <button key={t} type="button" className={css.tamanho} aria-pressed={t === tamanho} disabled={desligada} onClick={() => mudar({ tamanho: t })}>
                <strong>{emMegas(t)}</strong>
                <small>{PARA[t]}</small>
              </button>
            ))}
          </div>
        </Bloco>
        {arquivo && (
          <Bloco nome="Como fica">
            <div role="status">
              {medido ? (
                <>
                  <p className={css.fica}>
                    {valeAPena(medido) && (
                      <>
                        <span>{tamanhoDoArquivo(medido.resumo.antes)}</span>
                        <Icone nome="ir" tamanho={18} />
                      </>
                    )}
                    <strong>{tamanhoDoArquivo(valeAPena(medido) ? medido.resumo.depois : medido.resumo.antes)}</strong>
                  </p>
                  <p className={css.frase}>{comoFica(medido, tamanho, !!escaneado)}</p>
                </>
              ) : (
                <p className={css.frase}>{medida?.erro ? fraseDe(medida.erro, "") : "Medindo…"}</p>
              )}
            </div>
          </Bloco>
        )}
      </>
    );
  }

  function Centro({ arquivos: [arquivo], opcoes: { tamanho } }: DasOpcoes<Opcoes>) {
    usarLoja(medidas.loja);
    const medidos = daMedida(arquivo)?.medidos;
    // O primeiro que ficou pronto diz onde está a foto; o "depois" espera o tamanho escolhido.
    const algum = medidos?.get(tamanho) ?? medidos?.values().next().value;
    if (!algum) return <Arquivos arquivos={[arquivo!]} aoAdicionar={null} aoDizer={() => {}} />;
    return <Comparador arquivo={arquivo!} pagina={algum.pagina} parte={algum.parte} depois={medidos?.get(tamanho)?.depois ?? null} />;
  }

  return {
    aceita: { tipo: "pdf" },
    inteiro: true,
    opcoes: { tamanho: 5_000_000 },
    Opcoes: OpcoesDoTamanho,
    Centro,
    podeIr({ arquivos: [arquivo], opcoes: { tamanho } }) {
      const medida = daMedida(arquivo);
      const medido = medida?.medidos.get(tamanho);
      return medido ? valeAPena(medido) : !medida?.erro || passageiro(medida.erro);
    },
    quandoMudar: (aviso) => medidas.loja.ouvir(aviso),
    frases: { botao: "Diminuir o tamanho", espera: "Diminuindo…", falha: "Não deu para diminuir", abrir: "Abrir o PDF" },
    selo: "certo",
    saida: ({ arquivos }) => ({ nomes: arquivos.map((a) => `${semFinal(a.nome)} (menor).pdf`) }),

    async trabalho({ arquivos: [arquivo], opcoes: { tamanho }, andar, parar }) {
      const { caminho, senha, total } = arquivo!;
      const largar = medidas.querer({ caminho, senha, paginas: total });
      try {
        const esperar = () => medidas.esperar(tamanho, parar, (foi) => foi > 0 && andar(Math.floor(foi * total)));
        let medido = await esperar();
        // Um grifo novo, por exemplo, muda o arquivo depois da medida.
        const { mudou, comAnotacoes } = await medidas.olhar(caminho, medido);
        if (mudou) {
          medidas.deNovo();
          medido = await esperar();
        }
        const { pdf, resumo } = medido;
        if (!valeAPena(medido)) throw new ErroDaFerramenta("O PDF já está no menor tamanho.");
        return { arquivos: [pdf], conferir: seFaltouAnotacao(comAnotacoes), legenda: () => `De ${tamanhoDoArquivo(resumo.antes)} para ${tamanhoDoArquivo(resumo.depois)}` };
      } finally {
        largar();
      }
    },
  };
}
