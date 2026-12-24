import { useLayoutEffect, useRef } from "react";
import type { OQueFalta } from "../../ponte/loja-no-pdf.ts";
import type { Motivo } from "../../ponte/oficina.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import { naoAdianta, porqueNaoCabe, porqueNaoGravou, seFechar } from "./gravacao.ts";
import css from "./FecharSemGravar.module.css";

interface Props {
  nome: string;
  motivo: Motivo | null;
  oQueFalta: OQueFalta;
  /** O que outro programa tirou do PDF, e que faz falta ao que a pessoa fez. */
  tirou?: "páginas" | "campos" | null;
  aoFicar: () => void;
  aoTentar: () => void;
  aoCopiar: () => void;
  aoFechar: () => void;
}

/** Fechar a aba perderia o que não foi gravado: a pessoa decide. */
export function FecharSemGravar({ nome, motivo, oQueFalta, tirou, aoFicar, aoTentar, aoCopiar, aoFechar }: Props) {
  // Tentar outra vez daria no mesmo: o PDF não aceita, ou outro programa o mudou.
  const semTentar = naoAdianta(motivo) || motivo === "mudou-no-disco";
  const seguro = useRef<HTMLButtonElement>(null);
  // A janela põe o foco no primeiro botão. Aqui ele joga fora o que a pessoa escreveu: um Enter distraído não pode bastar.
  useLayoutEffect(() => seguro.current?.focus({ preventScroll: true }), []);
  return (
    <Janela
      titulo={`Fechar “${nome}”?`}
      aoFechar={aoFicar}
      aoConfirmar={semTentar ? aoCopiar : aoTentar}
      pe={
        <>
          <Botao tamanho="medio" onClick={aoFechar}>Fechar sem gravar</Botao>
          {!semTentar && <Botao tamanho="medio" onClick={aoCopiar}>Salvar uma cópia…</Botao>}
          <Botao ref={seguro} tipo="principal" tamanho="medio" type="submit">
            {semTentar ? "Salvar uma cópia…" : "Tentar de novo"}
          </Botao>
        </>
      }
    >
      <p className={semTentar ? css.texto : `${css.texto} ${css.largo}`}>{tirou ? porqueNaoCabe(tirou, oQueFalta) : porqueNaoGravou(motivo, oQueFalta)} {seFechar(oQueFalta)}</p>
    </Janela>
  );
}
