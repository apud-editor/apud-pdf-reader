import { useEffect, useRef, useState } from "react";
import { entregar } from "../entregar.ts";

/** Quem escreve sem parar também tem o que escreveu guardado, se o programa fechar de repente. */
const PAUSA = 1500;

interface Props {
  nome: string;
  convite?: string;
  valor: string;
  className?: string;
  aoGuardar: (texto: string) => void;
  /** `teclado`: terminou com Enter ou Esc, e o foco deve voltar para a anotação. */
  aoSair: (teclado: boolean) => void;
}

/** O comentário ou a nota, ali mesmo na lista. Enter confirma, Shift+Enter pula linha; sair de qualquer jeito guarda. */
export function Escrever({ nome, convite, valor, className, aoGuardar, aoSair }: Props) {
  const [texto, setTexto] = useState(valor);
  const agora = useRef({ texto, guardado: valor, aoGuardar });
  useEffect(() => {
    agora.current.texto = texto;
    agora.current.aoGuardar = aoGuardar;
  });

  const guarda = () => {
    const a = agora.current;
    const limpo = a.texto.trim();
    if (limpo === a.guardado.trim()) return;
    a.guardado = limpo;
    a.aoGuardar(limpo);
  };

  useEffect(() => {
    // Vazio só vale quando a pessoa termina: no meio do caminho, apagaria a anotação que ela está reescrevendo.
    if (!texto.trim()) return;
    const relogio = setTimeout(guarda, PAUSA);
    return () => clearTimeout(relogio);
  }, [texto]);
  useEffect(() => guarda, []);
  useEffect(() => entregar((terminou) => (terminou || agora.current.texto.trim()) && guarda()), []);

  return (
    <textarea
      ref={(el) => {
        if (!el || el.dataset.pronto) return;
        el.dataset.pronto = "";
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      }}
      className={className}
      aria-label={nome}
      placeholder={convite}
      rows={1}
      value={texto}
      onChange={(e) => {
        agora.current.texto = e.target.value;
        setTexto(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (!((e.key === "Enter" && !e.shiftKey) || e.key === "Escape")) return;
        e.preventDefault();
        e.stopPropagation();
        guarda();
        aoSair(true);
      }}
      onBlur={() => {
        guarda();
        // Trocar de programa no Windows tira o foco, mas a pessoa volta para continuar.
        if (document.hasFocus()) aoSair(false);
      }}
    />
  );
}
