import { useState, type ComponentProps, type ReactNode } from "react";
import { usarDica } from "./Dica.tsx";
import { Icone, type NomeDoIcone } from "./icones.tsx";
import css from "./Botao.module.css";

const juntar = (...nomes: (string | false | undefined)[]) => nomes.filter(Boolean).join(" ");

/** Os dois querem saber do mesmo aviso: a dica e quem usa o botão. */
const ambos =
  <E,>(a: ((e: E) => void) | undefined, b: (e: E) => void) =>
  (e: E) => {
    a?.(e);
    b(e);
  };

/**
 * Um botão que se desliga com o foco nele ("Próxima página", na última) continua com o foco, dito como desligado, até a
 * pessoa sair: um `disabled` ali deixaria o teclado e o leitor de tela sem lugar.
 */
function usarDesligado<P extends ComponentProps<"button">>(props: P): P {
  const [focado, setFocado] = useState(false);
  const espera = !!props.disabled && focado;
  return {
    ...props,
    disabled: props.disabled && !espera,
    "aria-disabled": espera || props["aria-disabled"],
    onClick: espera ? (e: { preventDefault: () => void }) => e.preventDefault() : props.onClick,
    onFocus: ambos(props.onFocus, () => setFocado(true)),
    onBlur: ambos(props.onBlur, () => setFocado(false)),
  };
}

function comDica<P extends ComponentProps<"button">>(props: P, dono: ReturnType<typeof usarDica>["dono"]): P {
  return {
    ...props,
    onPointerEnter: ambos(props.onPointerEnter, dono.onPointerEnter),
    onPointerLeave: ambos(props.onPointerLeave, dono.onPointerLeave),
    onPointerDown: ambos(props.onPointerDown, dono.onPointerDown),
    onFocus: ambos(props.onFocus, dono.onFocus),
    onBlur: ambos(props.onBlur, dono.onBlur),
  };
}

interface DoBotao extends ComponentProps<"button"> {
  /** `principal`: a ação da tela, uma só. `neutro`: as outras. `quieto`: a saída menos usada. `mesa`: solto em cima da mesa. */
  tipo?: "principal" | "neutro" | "quieto" | "mesa";
  /** `comum` 36 px; `medio` 40, nas janelas e no alto do Início; `grande` 46, na largura toda do cartão. */
  tamanho?: "comum" | "medio" | "grande";
  icone?: NomeDoIcone;
}

/** Um botão com nome. O nome diz o que faz, com "…" quando abre uma janela antes. */
export function Botao({ tipo = "neutro", tamanho = "comum", icone, className, children, ...resto }: DoBotao) {
  return (
    <button type="button" {...usarDesligado(resto)} className={juntar(css.botao, css[tipo], css[tamanho], icone && css.comIcone, className)}>
      {icone && <Icone nome={icone} tamanho={18} />}
      {children}
    </button>
  );
}

interface DeIcone extends Omit<ComponentProps<"button">, "children"> {
  /** O que o leitor de tela lê e a dica mostra. */
  nome: string;
  atalho?: string;
  icone: NomeDoIcone | ReactNode;
  /** 32 na barra, 30 dentro de um grupo, 28 dentro de um aviso ou de uma anotação. */
  tamanho?: 32 | 30 | 28;
  /** Só para o que liga e desliga. */
  ligado?: boolean;
}

/** Um botão só com o desenho, para o que todo mundo reconhece. A dica já vem junto. */
export function BotaoDeIcone({ nome, atalho, icone, tamanho = 32, ligado, className, ...resto }: DeIcone) {
  const { dono, dica } = usarDica({ nome, atalho });
  const props = usarDesligado(resto);
  return (
    <>
      <button
        type="button"
        {...comDica(props, dono)}
        aria-label={nome}
        aria-pressed={ligado}
        className={juntar(css.soIcone, tamanho !== 32 && css[`t${tamanho}`], className)}
      >
        {typeof icone === "string" ? <Icone nome={icone as NomeDoIcone} tamanho={tamanho === 28 ? 18 : 20} /> : icone}
      </button>
      {dica}
    </>
  );
}

interface DeBarra extends Omit<ComponentProps<"button">, "children"> {
  nome: string;
  atalho?: string;
  icone?: NomeDoIcone | ReactNode;
  ligado?: boolean;
  /** O número na pílula ("Anotações 3"). */
  conta?: number;
  /** Quando a janela estreita, os nomes somem. Este é dos últimos a sumir (Grifar, Anotações). */
  importante?: boolean;
  /** A ação mais provável de um aviso ou de uma linha. */
  forte?: boolean;
}

/** O botão das barras: o desenho e o nome. Quando o nome some por falta de espaço, a dica passa a mostrá-lo. */
export function BotaoDeBarra({ nome, atalho, icone, ligado, conta, importante, forte, className, ...resto }: DeBarra) {
  const { dono, dica } = usarDica({
    nome,
    atalho,
    quando: (b) => !!atalho || b.querySelector<HTMLElement>("[data-nome]")?.offsetWidth === 0,
  });
  const props = usarDesligado(resto);
  return (
    <>
      <button
        type="button"
        {...comDica(props, dono)}
        aria-label={conta === undefined ? nome : `${nome}, ${conta}`}
        aria-pressed={ligado}
        className={juntar(css.deBarra, !!icone && css.barraComIcone, importante && css.importante, forte && css.forte, className)}
      >
        {typeof icone === "string" ? <Icone nome={icone as NomeDoIcone} /> : icone}
        <span data-nome className={css.nome}>
          {nome}
        </span>
        {/* O espaço não se vê, e separa o nome do número para quem ouve. */}
        {conta !== undefined && conta > 0 && <> <span className={css.conta}>{conta}</span></>}
      </button>
      {dica}
    </>
  );
}

/** O traço em pé que separa dois assuntos na barra. */
export const FioEmPe = () => <span className={css.fioEmPe} aria-hidden="true" />;

/** A faixa cinza que junta botões que andam juntos (a página, o tamanho). Dentro dela, use `tamanho={30}`. */
export function Grupo({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={nome} className={css.grupo}>
      {children}
    </div>
  );
}
