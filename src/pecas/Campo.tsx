import { useId, type ComponentProps, type ReactNode } from "react";
import { Icone } from "./icones.tsx";
import css from "./Campo.module.css";

interface DoCampo extends Omit<ComponentProps<"input">, "onChange" | "value"> {
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  /** O final que não se apaga: ".pdf". */
  final?: ReactNode;
  /** Diz o que conferir: "Senha errada. Confira as maiúsculas." */
  erro?: string;
}

/** Onde a pessoa escreve uma linha. O rótulo fica em cima. */
export function Campo({ rotulo, valor, aoMudar, final, erro, id, className = "", ...resto }: DoCampo) {
  const seu = useId();
  const campo = id ?? seu;
  return (
    <div className={className}>
      <label htmlFor={campo} className={css.rotulo}>
        {rotulo}
      </label>
      <div className={css.campo} data-erro={erro ? "" : undefined}>
        <input
          type="text"
          spellCheck={false}
          autoComplete="off"
          {...resto}
          id={campo}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${campo}-erro` : undefined}
        />
        {final}
      </div>
      {erro && (
        <p id={`${campo}-erro`} role="alert" className={css.erro}>
          {erro}
        </p>
      )}
    </div>
  );
}

interface DaBusca extends Omit<ComponentProps<"input">, "onChange" | "value"> {
  nome: string;
  valor: string;
  aoMudar: (valor: string) => void;
}

/** A busca: uma faixa cinza com a lupa, sem contorno. Ela procura, não preenche nada. */
export function Busca({ nome, valor, aoMudar, className = "", ...resto }: DaBusca) {
  return (
    <label className={`${css.busca} ${className}`}>
      <Icone nome="procurar" />
      <input type="text" spellCheck={false} autoComplete="off" {...resto} aria-label={nome} value={valor} onChange={(e) => aoMudar(e.target.value)} />
    </label>
  );
}

interface DaLista<V extends string> extends Omit<ComponentProps<"select">, "onChange" | "value" | "children"> {
  rotulo: string;
  opcoes: readonly { valor: V; nome: string }[];
  valor: V;
  aoMudar: (valor: V) => void;
}

/** A lista de escolha: uma opção entre muitas. É a do próprio Chrome, vestida: o teclado e o leitor de tela já vêm certos. */
export function Lista<V extends string>({ rotulo, opcoes, valor, aoMudar, id, className = "", ...resto }: DaLista<V>) {
  const seu = useId();
  const campo = id ?? seu;
  return (
    <div className={className}>
      <label htmlFor={campo} className={css.rotulo}>
        {rotulo}
      </label>
      <div className={css.lista}>
        <select {...resto} id={campo} value={valor} onChange={(e) => aoMudar(e.target.value as V)}>
          {opcoes.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.nome}
            </option>
          ))}
        </select>
        <Icone nome="seta-baixo" tamanho={18} />
      </div>
    </div>
  );
}
