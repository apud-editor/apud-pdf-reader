import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { usarCamada } from "./Camada.tsx";
import { Icone } from "./icones.tsx";
import { Janelinha } from "./Janelinha.tsx";
import css from "./Menu.module.css";

export interface AcaoDoMenu {
  rotulo: string;
  icone?: ReactNode;
  /** À direita, em cinza: o atalho ou a contagem. */
  atalho?: string;
  conta?: number;
  /** Dito `true` ou `false`, a linha vira uma escolha: só uma da lista fica marcada. */
  marcado?: boolean;
  desligado?: boolean;
  aoClicar?: () => void;
  /** Abre outro menu ao lado, em vez de fazer algo. */
  itens?: ItemDeMenu[];
}
/** `"fio"` é a linha que separa assuntos. */
export type ItemDeMenu = AcaoDoMenu | "fio";

export interface LigacaoDoMenu {
  ref: Ref<HTMLButtonElement>;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

interface Props {
  /** Para o leitor de tela. */
  nome: string;
  itens: ItemDeMenu[];
  /** O botão que abre: espalhe nele o que recebe. */
  botao: (ligacao: LigacaoDoMenu) => ReactNode;
  alinhar?: "inicio" | "fim";
  largura?: number;
  /** Uma linha em cinza no alto, que não se clica: sobre o que as ações valem. */
  topo?: string;
}

/** Uma lista de ações que abre de um botão. Setas, Início, Fim, a primeira letra, Enter e Esc. */
export function Menu({ nome, itens, botao, alinhar = "inicio", largura = 252, topo }: Props) {
  const dono = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState<false | "mouse" | "teclado">(false);
  const fecha = () => setAberto(false);
  return (
    <>
      {botao({
        ref: dono,
        "aria-haspopup": "menu",
        "aria-expanded": !!aberto,
        onClick: () => setAberto((a) => (a ? false : "mouse")),
        onKeyDown: (e) => {
          if (!["ArrowDown", "Enter", " "].includes(e.key) || aberto) return;
          e.preventDefault();
          setAberto("teclado");
        },
      })}
      {aberto && (
        <Nivel
          nome={nome}
          itens={itens}
          ancora={dono.current!}
          alinhar={alinhar}
          largura={largura}
          topo={topo}
          focarNoPrimeiro={aberto === "teclado"}
          fecha={fecha}
          fechaTudo={() => {
            // O foco volta para o botão antes da ação: se ela abrir uma janela, é para lá que ele volta depois.
            dono.current?.focus({ preventScroll: true });
            fecha();
          }}
        />
      )}
    </>
  );
}

interface DeContexto {
  nome: string;
  itens: ItemDeMenu[];
  /** O ponto da janela em que a pessoa apertou o botão direito. */
  onde: { x: number; y: number };
  /** Quem recebe o foco de volta. */
  dono: HTMLElement;
  /** Veio da tecla de menu, e não do mouse. */
  teclado?: boolean;
  aoFechar: () => void;
  largura?: number;
}

/** O mesmo menu, aberto pelo botão direito do mouse ou pela tecla de menu do teclado (`onContextMenu`). */
export function MenuDeContexto({ nome, itens, onde, dono, teclado = false, aoFechar, largura = 232 }: DeContexto) {
  const camada = usarCamada();
  const [ancora, setAncora] = useState<HTMLElement | null>(null);
  const fecha = () => {
    dono.focus({ preventScroll: true });
    aoFechar();
  };
  return (
    <>
      {createPortal(<span ref={setAncora} aria-hidden="true" className={css.ponto} style={{ left: onde.x, top: onde.y }} />, camada)}
      {ancora && (
        <Nivel key={`${onde.x} ${onde.y}`} nome={nome} itens={itens} ancora={ancora} largura={largura} focarNoPrimeiro={teclado} fecha={fecha} fechaTudo={fecha} />
      )}
    </>
  );
}

interface DoNivel {
  nome: string;
  itens: ItemDeMenu[];
  ancora: HTMLElement;
  alinhar?: "inicio" | "fim";
  largura: number;
  focarNoPrimeiro: boolean;
  fecha: () => void;
  fechaTudo: () => void;
  submenu?: boolean;
  topo?: string;
}

function Nivel({ nome, itens, ancora, alinhar, largura, focarNoPrimeiro, fecha, fechaTudo, submenu = false, topo }: DoNivel) {
  const lista = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState<{ indice: number; teclado: boolean } | null>(null);
  const [paraEsquerda, setParaEsquerda] = useState(false);
  const relogio = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(relogio.current), []);

  const linhas = () => [...lista.current!.querySelectorAll<HTMLButtonElement>(":scope > * > [data-linha]:not([disabled])")];

  useEffect(() => {
    if (focarNoPrimeiro) (linhas().find((l) => l.ariaChecked === "true") ?? linhas()[0])?.focus();
    else lista.current!.focus();
  }, [focarNoPrimeiro]);

  const tecla = (e: KeyboardEvent) => {
    const todas = linhas();
    const agora = todas.indexOf(document.activeElement as HTMLButtonElement);
    const vai = (i: number) => todas.at(i % todas.length)?.focus();
    const abreOutro = document.activeElement?.getAttribute("aria-haspopup") === "menu";

    if (e.key === "ArrowDown") vai(agora + 1);
    else if (e.key === "ArrowUp") vai(agora < 0 ? -1 : agora - 1);
    else if (e.key === "Home") vai(0);
    else if (e.key === "End") vai(-1);
    else if (abreOutro && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      setAberto({ indice: Number((document.activeElement as HTMLElement).dataset.linha), teclado: true });
    } else if (submenu && (e.key === "ArrowLeft" || e.key === "ArrowRight")) fecha();
    else if (e.key === "Tab") fechaTudo();
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey) {
      const letra = e.key.toLocaleLowerCase();
      const ordem = [...todas.slice(agora + 1), ...todas.slice(0, agora + 1)];
      ordem.find((l) => l.textContent?.trim().toLocaleLowerCase().startsWith(letra))?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // O submenu espera um instante para abrir e para fechar: o mouse pode ir até ele em diagonal, por cima das outras.
  const aponta = (indice: number, temItens: boolean) => {
    clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => setAberto((a) => (!temItens ? null : a?.indice === indice ? a : { indice, teclado: false })), 150);
  };

  return (
    <Janelinha
      ancora={ancora}
      aoFechar={submenu ? fecha : fechaTudo}
      lado={submenu ? "direita" : "baixo"}
      alinhar={alinhar}
      dentro={submenu}
      aoPosicionar={() => setParaEsquerda(window.innerWidth - (lista.current?.getBoundingClientRect().right ?? 0) < largura + 24)}
      onKeyDown={tecla}
      style={{ width: largura }}
    >
      {topo && (
        <span aria-hidden="true" className={css.topo}>
          {topo}
        </span>
      )}
      <div ref={lista} role="menu" aria-label={topo ? `${nome}: ${topo}` : nome} tabIndex={-1} className={css.lista}>
        {itens.map((item, i) => {
          if (item === "fio") return <hr key={i} className={css.fio} />;
          const escolha = item.marcado !== undefined;
          const esteAberto = aberto?.indice === i;
          return (
            <div key={i} role="none" onPointerEnter={(e) => e.pointerType !== "touch" && aponta(i, !!item.itens)}>
              <button
                type="button"
                data-linha={i}
                role={escolha ? "menuitemradio" : "menuitem"}
                aria-checked={escolha ? item.marcado : undefined}
                aria-haspopup={item.itens ? "menu" : undefined}
                aria-expanded={item.itens ? esteAberto : undefined}
                aria-keyshortcuts={item.atalho?.replace("Ctrl", "Control")}
                disabled={item.desligado}
                tabIndex={-1}
                className={css.linha}
                onPointerMove={(e) => e.currentTarget !== document.activeElement && e.currentTarget.focus({ preventScroll: true })}
                onClick={(e) => {
                  if (item.itens) {
                    clearTimeout(relogio.current);
                    // `detail` é 0 quando o clique veio do Enter.
                    setAberto({ indice: i, teclado: e.detail === 0 });
                    return;
                  }
                  fechaTudo();
                  item.aoClicar?.();
                }}
              >
                {item.icone && <span className={css.icone}>{item.icone}</span>}
                <span>{item.rotulo}</span>
                {(item.atalho ?? item.conta) !== undefined && <span className={css.fim}>{item.atalho ?? item.conta}</span>}
                {item.itens && (
                  <span className={css.fim}>
                    <Icone nome={paraEsquerda ? "seta-esquerda" : "seta-direita"} tamanho={16} />
                  </span>
                )}
              </button>
              {item.itens && esteAberto && (
                <Nivel
                  nome={item.rotulo}
                  itens={item.itens}
                  ancora={lista.current!.querySelector<HTMLElement>(`:scope > * > [data-linha="${i}"]`)!}
                  largura={largura}
                  focarNoPrimeiro={aberto.teclado}
                  fecha={() => setAberto(null)}
                  fechaTudo={fechaTudo}
                  submenu
                />
              )}
            </div>
          );
        })}
      </div>
    </Janelinha>
  );
}
