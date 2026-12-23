// A mensagem de quando um PDF não abre. As telas completas do estragado, com o que dá para salvar, são da parte 3d.
import { useEffect, useRef } from "react";
import { Flor } from "../marca/Flor.tsx";
import { semPdf, type AbaDePdf } from "../moldura/abas.ts";
import { escolherEAbrir } from "../moldura/abrir.ts";
import { Botao } from "../pecas/Botao.tsx";
import type { MotivoDoErro } from "../contratos/pdf.ts";
import { ponte } from "../ponte/index.ts";
import css from "./NaoDeuParaAbrir.module.css";

export type Motivo = MotivoDoErro | "sumiu" | "nao-e-pdf";

function dizer(motivo: Motivo, nome: string): { titulo: string; texto?: string } {
  if (motivo === "estragado")
    return { titulo: `${semPdf(nome)} está estragado`, texto: "Nenhuma página abre. Se ele veio da internet ou por e-mail, baixe de novo." };
  if (motivo === "sumiu") return { titulo: `Não encontrei ${nome}`, texto: "Se foi para um pen drive, conecte e tente de novo." };
  if (motivo === "nao-e-pdf") return { titulo: `${nome} não é um PDF` };
  return { titulo: `Não deu para abrir ${semPdf(nome)}` };
}

export function NaoDeuParaAbrir({ aba, motivo, aoTentar }: { aba: AbaDePdf; motivo: Motivo; aoTentar: () => void }) {
  const { titulo, texto } = dizer(motivo, aba.nome);
  const botoes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement?.contains(botoes.current)) botoes.current!.querySelector("button")!.focus({ preventScroll: true });
  }, []);
  return (
    <main className={css.mesa}>
      <div className={css.meio}>
        <div role="alert" className={css.recado}>
          <Flor estado="nao-deu-certo" altura={227} />
          <h2 className={css.titulo}>{titulo}</h2>
          {texto && <p className={css.texto}>{texto}</p>}
        </div>
        <div ref={botoes} className={css.botoes}>
          <Botao tipo="principal" tamanho="grande" data-foco="" onClick={() => void escolherEAbrir()}>
            Abrir outro PDF…
          </Botao>
          {(motivo === "sumiu" || motivo === "outro") && (
            <Botao tipo="mesa" tamanho="grande" onClick={aoTentar}>
              Tentar de novo
            </Botao>
          )}
          {motivo !== "sumiu" && (
            <Botao tipo="mesa" tamanho="grande" onClick={() => void ponte.mostrarNaPasta(aba.caminho).catch(console.error)}>
              Mostrar na pasta
            </Botao>
          )}
        </div>
      </div>
    </main>
  );
}
