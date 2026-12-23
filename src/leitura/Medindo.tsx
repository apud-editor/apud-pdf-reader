// A medida em andamento, no lugar das folhas, e a janela com o resultado.
import { useEffect, useRef, useState } from "react";
import { Botao } from "../pecas/Botao.tsx";
import { Janela } from "../pecas/Janela.tsx";
import { medir } from "./medidor.ts";
import { motorDeTela } from "./motor/index.ts";
import css from "./Medindo.module.css";

export type Resultado = { texto: string } | { erro: string };

interface Props {
  nome: string;
  ler: () => Promise<ArrayBuffer>;
  senha?: string;
  aoTerminar: (resultado: Resultado) => void;
  aoParar: () => void;
}

export function Medindo({ nome, ler, senha, aoTerminar, aoParar }: Props) {
  const lugar = useRef<HTMLDivElement>(null);
  const [anda, setAnda] = useState("Abrindo");
  const agora = useRef({ nome, ler, senha, aoTerminar });
  useEffect(() => void (agora.current = { nome, ler, senha, aoTerminar }));

  useEffect(() => {
    const parar = new AbortController();
    // As folhas do medidor moram numa raiz própria do React: saem daqui junto com este lugar.
    const caixa = lugar.current!.appendChild(document.createElement("div"));
    caixa.className = css.folhas!;
    const { nome, ler, senha } = agora.current;
    // Um quadro depois: a tela já mostra "Medindo", e o que estava aqui já soltou a memória.
    const comeco = requestAnimationFrame(() => {
      void (async () => {
        try {
          const dados = await ler();
          const { texto } = await medir({ motor: motorDeTela, nome, dados, senha, lugar: caixa, parar: parar.signal, aoAndar: setAnda });
          if (!parar.signal.aborted) agora.current.aoTerminar({ texto });
        } catch (erro) {
          if (parar.signal.aborted) return;
          console.error(erro);
          agora.current.aoTerminar({ erro: erro instanceof Error ? erro.message : String(erro) });
        }
      })();
    });
    return () => {
      cancelAnimationFrame(comeco);
      parar.abort();
      // O medidor desmonta a raiz dele sozinho, um instante depois.
      setTimeout(() => caixa.remove(), 1000);
    };
  }, []);

  return (
    <div className={css.medindo}>
      <div ref={lugar} className={css.lugar} />
      <div className={css.pe}>
        <span role="status">{anda}…</span>
        <Botao onClick={aoParar}>Parar</Botao>
      </div>
    </div>
  );
}

export function JanelaDeMedida({ resultado, aoFechar }: { resultado: Resultado; aoFechar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const texto = "texto" in resultado ? resultado.texto : `Não deu para medir: ${resultado.erro}`;
  const copiar = async () => {
    await navigator.clipboard.writeText(texto);
    setCopiado(true);
  };
  return (
    <Janela
      titulo="Medir este PDF"
      aoFechar={aoFechar}
      pe={
        <Botao tipo="principal" tamanho="medio" onClick={() => void copiar()}>
          {copiado ? "Copiado" : "Copiar o resultado"}
        </Botao>
      }
    >
      <pre className={css.resultado} tabIndex={0}>
        {texto}
      </pre>
    </Janela>
  );
}
