import { useLayoutEffect, useRef, useState } from "react";
import { mudarEscolhas } from "../../configuracoes/escolhas.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { CaixaDeMarcar } from "../../pecas/Escolher.tsx";
import { Janela } from "../../pecas/Janela.tsx";
import css from "./SalvarAoFechar.module.css";

interface Props {
  /** Os PDFs por salvar, sem o ".pdf". Com mais de um, cada um tem a sua caixa. */
  nomes: readonly string[];
  /** Quais dos `nomes` a pessoa quer salvar. */
  aoSalvar: (quais: readonly number[]) => void;
  aoNaoSalvar: () => void;
  /** Só quando é um. */
  aoCopiar?: () => void;
  /** O ✕ e Esc: volta à leitura, sem mudar nada. */
  aoVoltar: () => void;
}

/** O PDF só muda quando a pessoa manda. Ao fechar com algo por salvar, pergunta-se. */
export function SalvarAoFechar({ nomes, aoSalvar, aoNaoSalvar, aoCopiar, aoVoltar }: Props) {
  const varios = nomes.length > 1;
  const [marcados, setMarcados] = useState<readonly boolean[]>(() => nomes.map(() => true));
  const [sempre, setSempre] = useState(false);
  const salvar = useRef<HTMLButtonElement>(null);
  // A janela daria o foco à primeira caixa. Quem aperta Enter sem ler salva: é o que não perde nada.
  useLayoutEffect(() => salvar.current?.focus({ preventScroll: true }), []);
  // Quem escolhe salvar sempre não pode estar jogando fora: aí todos vão.
  const quais = nomes.flatMap((_, i) => (sempre || marcados[i] ? [i] : []));

  return (
    <Janela
      titulo={varios ? `Salvar as alterações em ${nomes.length} PDFs?` : `Salvar as alterações em “${nomes[0]}”?`}
      aoFechar={aoVoltar}
      aoConfirmar={() => {
        if (!quais.length) return;
        if (sempre) mudarEscolhas({ salvar: "sempre" });
        aoSalvar(quais);
      }}
      pe={
        <>
          <Botao tamanho="medio" disabled={sempre} onClick={aoNaoSalvar}>
            Não salvar
          </Botao>
          {aoCopiar && (
            <Botao tamanho="medio" onClick={aoCopiar}>
              Salvar uma cópia…
            </Botao>
          )}
          <Botao ref={salvar} tipo="principal" tamanho="medio" type="submit" disabled={!quais.length}>
            Salvar
          </Botao>
        </>
      }
    >
      <div className={css.dentro}>
        {varios && (
          <ul className={css.lista} aria-label="PDFs para salvar">
            {nomes.map((nome, i) => (
              <li key={i} title={nome}>
                <CaixaDeMarcar nome={nome} marcada={sempre || marcados[i]!} desligada={sempre} aoMudar={(v) => setMarcados((m) => m.with(i, v))} />
              </li>
            ))}
          </ul>
        )}
        <CaixaDeMarcar nome="Não perguntar novamente e salvar sempre" marcada={sempre} aoMudar={setSempre} />
      </div>
    </Janela>
  );
}
