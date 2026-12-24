import { useEffect, useRef, useState, type HTMLAttributes, type JSX, type ReactNode } from "react";
import css from "./Falado.module.css";

interface Props extends HTMLAttributes<HTMLElement> {
  como?: "span" | "h1" | "h2" | "p" | "div";
  children?: ReactNode;
}

/** O que só o leitor de tela diz: um título que se vê pelo lugar, a notícia de algo que mudou (`role="status"`). */
export function Falado({ como = "span", ...resto }: Props) {
  const Peca = como as keyof JSX.IntrinsicElements & "span";
  return <Peca {...resto} className={css.falado} />;
}

/** Quanto tempo quem ouve fica sem notícia do que está andando. */
const INTERVALO = 10_000;

/**
 * O andamento de algo demorado, para o leitor de tela: a conta muda a cada página, e dita sempre não deixaria ouvir mais
 * nada. O que acaba antes do primeiro intervalo não diz nada. Fica sempre na tela, com o texto vazio quando nada anda.
 */
export function DeVezEmQuando({ texto }: { texto: string }) {
  const agora = useRef(texto);
  useEffect(() => void (agora.current = texto), [texto]);
  const [dito, setDito] = useState("");
  const anda = texto !== "";
  useEffect(() => {
    if (!anda) return;
    const relogio = setInterval(() => setDito(agora.current), INTERVALO);
    return () => {
      clearInterval(relogio);
      setDito("");
    };
  }, [anda]);
  return <Falado role="status">{dito}</Falado>;
}

/** Quanto a pessoa precisa parar para o lugar novo ser dito. */
const PAUSA = 600;

/** O lugar em que a pessoa está (a página, o tamanho), dito quando ele muda e para de mudar. O do começo não é novidade. */
export function QuandoParar({ texto }: { texto: string }) {
  const [dito, setDito] = useState("");
  const ultimo = useRef(texto);
  useEffect(() => {
    if (ultimo.current === texto) return;
    const relogio = setTimeout(() => setDito((ultimo.current = texto)), PAUSA);
    return () => clearTimeout(relogio);
  }, [texto]);
  return <Falado role="status">{dito}</Falado>;
}
