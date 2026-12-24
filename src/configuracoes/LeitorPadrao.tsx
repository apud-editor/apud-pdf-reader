import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { avisar } from "../pecas/Aviso.tsx";
import { Botao } from "../pecas/Botao.tsx";
import { Icone } from "../pecas/icones.tsx";
import { leitorPadrao, type Situacao } from "../ponte/leitor-padrao.ts";
import { pastas } from "../ponte/pastas.ts";
import css from "./LeitorPadrao.module.css";

/** Quem escolhe é a pessoa, na tela do Windows. Quando ela volta para esta janela, pergunta-se de novo. */
export function LeitorPadrao() {
  const [situacao, setSituacao] = useState<Situacao | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const ja = useRef<HTMLSpanElement>(null);
  const focoNoBotao = useRef(false);

  useEffect(() => {
    let vale = true;
    const perguntar = () =>
      leitorPadrao
        .situacao()
        .catch((erro): Situacao => {
          console.error("leitor padrão:", erro);
          // Sem saber, oferece: a tela do Windows diz quem é.
          return "nao";
        })
        .then((nova) => {
          if (!vale) return;
          focoNoBotao.current = !!botao.current && document.activeElement === botao.current;
          setSituacao(nova);
        });
    void perguntar();
    const parar = pastas.aoVoltar(() => void perguntar());
    return () => {
      vale = false;
      parar();
    };
  }, []);

  // O botão dá lugar à resposta: quem estava nele pelo teclado continua ali.
  useLayoutEffect(() => {
    if (situacao === "sim" && focoNoBotao.current) ja.current?.focus();
  }, [situacao]);

  const escolher = () =>
    leitorPadrao.escolher().catch((erro) => {
      console.error("leitor padrão:", erro);
      avisar({ id: "leitor-padrao", texto: "Não deu para abrir a tela do Windows" });
    });

  return (
    <div>
      <span>Abrir os PDFs do computador com este programa</span>
      {situacao === "sim" ? (
        <span ref={ja} tabIndex={-1} className={css.ja}>
          <Icone nome="certo" tamanho={18} />É o leitor padrão
        </span>
      ) : (
        situacao && (
          <Botao ref={botao} disabled={situacao === "sem-instalador"} onClick={() => void escolher()}>
            Tornar o leitor padrão…
          </Botao>
        )
      )}
    </div>
  );
}
