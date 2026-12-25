// A mensagem de quando um PDF não abre (telas Ler 20 e 21 do protótipo). Antes dela, a parte 3d já procurou o arquivo em
// outras pastas e tentou abrir as páginas que restam (src/nada-se-perde).
import { useEffect, useRef } from "react";
import { ondeEsta } from "../informacoes/dizer.ts";
import { tirarDoInicio } from "../inicio/escolhas.ts";
import { Flor } from "../marca/Flor.tsx";
import { fecharAba, semPdf, type AbaDePdf } from "../moldura/abas.ts";
import { escolherEAbrir } from "../moldura/abrir.ts";
import { Botao } from "../pecas/Botao.tsx";
import type { MotivoDoErro } from "../contratos/pdf.ts";
import { ponte, type ArquivoEscolhido } from "../ponte/index.ts";
import css from "./NaoDeuParaAbrir.module.css";

export type Motivo = MotivoDoErro | "sumiu" | "nao-e-pdf";

function dizer(motivo: Motivo, { nome, caminho }: AbaDePdf): { titulo: string; texto?: string } {
  if (motivo === "estragado")
    return { titulo: `${semPdf(nome)} está estragado`, texto: "Nenhuma página abre. Se ele veio da internet ou por e-mail, baixe de novo." };
  if (motivo === "sumiu") return { titulo: `Não encontrei ${nome}`, texto: `Ele estava em ${ondeEsta(caminho)}. Se foi para um pen drive, conecte e tente de novo.` };
  if (motivo === "nao-e-pdf") return { titulo: `${nome} não é um PDF` };
  return { titulo: `Não deu para abrir ${semPdf(nome)}` };
}

interface Props {
  aba: AbaDePdf;
  motivo: Motivo;
  aoTentar: () => void;
  /** O arquivo que a pessoa apontou no lugar do que sumiu. */
  aoProcurar: (escolhido: ArquivoEscolhido) => void;
}

export function NaoDeuParaAbrir({ aba, motivo, aoTentar, aoProcurar }: Props) {
  const { titulo, texto } = dizer(motivo, aba);
  const botoes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement?.contains(botoes.current)) botoes.current!.querySelector("button")!.focus({ preventScroll: true });
  }, []);
  const sumiu = motivo === "sumiu";
  const procurar = async () => {
    const escolhido = await ponte.escolherPdf();
    if (escolhido) aoProcurar(escolhido);
  };
  const tirar = () => {
    // Fechar a aba antes: o aviso some quando a pessoa muda de lugar, e este tem de aparecer no lugar novo.
    fecharAba(aba.id);
    tirarDoInicio(aba.caminho, semPdf(aba.nome));
  };
  return (
    <main className={css.mesa}>
      <div className={css.meio}>
        <div role="alert" className={css.recado}>
          <Flor estado="nao-deu-certo" altura={227} />
          <h1 className={css.titulo}>{titulo}</h1>
          {texto && <p className={css.texto}>{texto}</p>}
        </div>
        <div ref={botoes} className={css.botoes}>
          <Botao tipo="principal" tamanho="grande" data-foco="" onClick={() => void (sumiu ? procurar() : escolherEAbrir()).catch(console.error)}>
            {sumiu ? "Procurar no computador…" : "Abrir outro PDF…"}
          </Botao>
          {(sumiu || motivo === "outro") && (
            <Botao tipo="mesa" tamanho="grande" onClick={aoTentar}>
              Tentar de novo
            </Botao>
          )}
          {!sumiu && (
            <Botao tipo="mesa" tamanho="grande" onClick={() => void ponte.mostrarNaPasta(aba.caminho).catch(console.error)}>
              Mostrar na pasta
            </Botao>
          )}
          {(sumiu || motivo === "estragado") && (
            <Botao tipo="quieto" tamanho="grande" onClick={tirar}>
              Tirar do Início
            </Botao>
          )}
        </div>
      </div>
    </main>
  );
}
