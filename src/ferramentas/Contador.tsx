import { useState } from "react";
import { BotaoDeIcone } from "../pecas/Botao.tsx";
import css from "./Contador.module.css";

interface Props {
  nome: string;
  valor: number;
  de: number;
  ate: number;
  aoMudar: (valor: number) => void;
  desligada?: boolean;
}

/** Um número com "−" e "+", numa linha do painel. Também se escreve em cima dele, e as setas o mudam. */
export function Contador({ nome, valor, de, ate, aoMudar, desligada }: Props) {
  /** O que está sendo escrito, que pode ainda não ser um número. */
  const [escrito, setEscrito] = useState<string | null>(null);
  const ir = (n: number) => {
    const certo = Math.min(ate, Math.max(de, n));
    if (certo !== valor) aoMudar(certo);
  };
  const acabar = () => {
    if (escrito) ir(Number(escrito));
    setEscrito(null);
  };
  return (
    <div role="group" aria-label={nome} className={css.linha}>
      <span aria-hidden="true">{nome}</span>
      <BotaoDeIcone nome="Diminuir" icone="menos" tamanho={30} disabled={desligada || valor <= de} onClick={() => ir(valor - 1)} />
      <input
        role="spinbutton"
        aria-label={nome}
        aria-valuemin={de}
        aria-valuemax={ate}
        aria-valuenow={valor}
        inputMode="numeric"
        autoComplete="off"
        style={{ width: `${Math.max(3, String(escrito ?? valor).length + 1)}ch` }}
        disabled={desligada}
        value={escrito ?? valor}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setEscrito(e.target.value.replace(/\D/g, "").slice(0, 6))}
        onBlur={acabar}
        onKeyDown={(e) => {
          const passo = { ArrowUp: 1, ArrowDown: -1 }[e.key];
          if (e.key === "Enter") acabar();
          else if (passo) {
            e.preventDefault();
            ir((escrito ? Number(escrito) : valor) + passo);
            setEscrito(null);
          }
        }}
      />
      <BotaoDeIcone nome="Aumentar" icone="adicionar" tamanho={30} disabled={desligada || valor >= ate} onClick={() => ir(valor + 1)} />
    </div>
  );
}
