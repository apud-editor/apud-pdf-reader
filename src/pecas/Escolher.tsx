import { useId, type ReactNode } from "react";
import css from "./Escolher.module.css";

interface SimOuNao {
  /** Diz o que acontece quando está ligado, nunca o contrário ("Não mostrar…"). */
  nome: ReactNode;
  marcada: boolean;
  aoMudar: (marcada: boolean) => void;
  desligada?: boolean;
}

/** Sim ou não que só vale quando a pessoa apertar o botão da tela ("Levar minhas anotações"). */
export function CaixaDeMarcar({ nome, marcada, aoMudar, desligada }: SimOuNao) {
  return (
    <label className={css.linha}>
      <input type="checkbox" className={css.caixa} checked={marcada} disabled={desligada} onChange={(e) => aoMudar(e.target.checked)} />
      <span>{nome}</span>
      <svg className={css.certo} width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 13L9 17L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}

/** Sim ou não que vale na hora. Mora nas Configurações, numa linha de `<Cartao tipo="linhas">`: a linha inteira é clicável. */
export function Chave({ nome, marcada, aoMudar, desligada }: SimOuNao) {
  return (
    <label className={css.linhaDaChave}>
      <span>{nome}</span>
      <input
        type="checkbox"
        role="switch"
        className={css.chave}
        checked={marcada}
        disabled={desligada}
        onChange={(e) => aoMudar(e.target.checked)}
      />
    </label>
  );
}

interface DasOpcoes<V extends string> {
  /** O assunto, para o leitor de tela. */
  nome: string;
  /** `desligada`: a opção existe, mas não serve agora. */
  opcoes: readonly { valor: V; nome: ReactNode; desligada?: boolean }[];
  valor: V;
  aoMudar: (valor: V) => void;
  desligada?: boolean;
}

/** De duas a quatro opções curtas, todas à vista, numa faixa. Vale na hora. Se um nome não cabe, use Lista. */
export function Escolha<V extends string>(props: DasOpcoes<V>) {
  return <Grupo {...props} className={css.escolha} />;
}

/** Uma opção por linha, com a bolinha: para nomes compridos. */
export function Opcoes<V extends string>(props: DasOpcoes<V>) {
  return <Grupo {...props} className={css.opcoes} />;
}

function Grupo<V extends string>({ nome, opcoes, valor, aoMudar, desligada, className }: DasOpcoes<V> & { className?: string }) {
  const grupo = useId();
  return (
    <div role="radiogroup" aria-label={nome} className={className}>
      {opcoes.map((o) => (
        <label key={o.valor}>
          <input type="radio" name={grupo} value={o.valor} checked={o.valor === valor} disabled={desligada || o.desligada} onChange={() => aoMudar(o.valor)} />
          <span>{o.nome}</span>
        </label>
      ))}
    </div>
  );
}
