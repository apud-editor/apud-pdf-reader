import type { Motivo } from "../../ponte/oficina.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import { naoAdianta, porqueNaoGravou } from "./gravacao.ts";
import css from "./FecharSemGravar.module.css";

interface Props {
  nome: string;
  motivo: Motivo | null;
  aoFicar: () => void;
  aoTentar: () => void;
  aoFechar: () => void;
}

/** Fechar a aba perderia o que não foi gravado: a pessoa decide. */
export function FecharSemGravar({ nome, motivo, aoFicar, aoTentar, aoFechar }: Props) {
  // Tentar outra vez daria no mesmo: o PDF não aceita, ou outro programa o mudou (e quem resolve é o aviso).
  const semTentar = naoAdianta(motivo) || motivo === "mudou-no-disco";
  return (
    <Janela
      titulo={`Fechar “${nome}”?`}
      aoFechar={aoFicar}
      aoConfirmar={semTentar ? aoFicar : aoTentar}
      pe={
        <>
          <Botao onClick={aoFechar}>Fechar sem gravar</Botao>
          <Botao tipo="principal" type="submit">
            {semTentar ? "Voltar ao PDF" : "Tentar de novo"}
          </Botao>
        </>
      }
    >
      <p className={css.texto}>{porqueNaoGravou(motivo)} Se fechar agora, elas se perdem.</p>
    </Janela>
  );
}
