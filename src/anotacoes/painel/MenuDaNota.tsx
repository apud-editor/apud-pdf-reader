import type { KeyboardEvent, ReactNode } from "react";
import { CORES, type Anotacao } from "../../contratos/anotacoes.ts";
import type { Leitura } from "../../encaixes/index.ts";
import { usarDica } from "../../pecas/Dica.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { Janelinha } from "../../pecas/Janelinha.tsx";
import { conversasDe } from "../conversas.ts";
import { apagar, comCor, copiar, escreverEm, escritoEm, pintar, podeMudar, sublinhada } from "./acoes.ts";
import { Bolinha } from "./cores.tsx";
import { NOME_DO_FILTRO } from "./filtro.ts";
import menu from "../../pecas/Menu.module.css";
import css from "./Painel.module.css";

interface Props {
  leitura: Leitura;
  a: Anotacao;
  trecho: string;
  ancora: HTMLElement;
  aoFechar: () => void;
  /** O que está escrito na página se muda nela mesma. */
  aoEscreverNaPagina: () => void;
  /** Antes de apagar: o foco vai para a anotação vizinha. */
  aoApagar: () => void;
}

/** Os três pontos: as cores numa fileira e, embaixo, o que mais se faz com a anotação. */
export function MenuDaNota({ leitura, a, trecho, ancora, aoFechar, aoEscreverNaPagina, aoApagar }: Props) {
  const conversas = conversasDe(leitura.anotacoes.lista());
  const resposta = conversas.comeco(a.id) !== null;
  const muda = podeMudar(a) && !resposta;
  const pinta = muda && (a.tipo === "grifo" || a.tipo === "sublinhado" || a.tipo === "area");
  const faz = (oque: () => void) => () => {
    ancora.focus({ preventScroll: true });
    aoFechar();
    oque();
  };

  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    const aqui = document.activeElement as HTMLElement;
    const naFileira = !!aqui.closest("[data-fileira]");
    const cores = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-fileira] button")];
    const linhas = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-linha]")];
    // De cima para baixo, a fileira das cores conta como uma linha só.
    const deCima = [...(cores.length ? [cores.find((c) => c.ariaChecked === "true") ?? cores[0]!] : []), ...linhas];
    const onde = naFileira ? 0 : deCima.indexOf(aqui);
    const vai = (lista: HTMLElement[], i: number) => lista.at(i % lista.length)?.focus();
    if (e.key === "ArrowDown") vai(deCima, onde + 1);
    else if (e.key === "ArrowUp") vai(deCima, onde < 0 ? -1 : onde - 1);
    else if (e.key === "ArrowRight" && naFileira) vai(cores, cores.indexOf(aqui) + 1);
    else if (e.key === "ArrowLeft" && naFileira) vai(cores, cores.indexOf(aqui) - 1);
    else if (e.key === "Home") vai(deCima, 0);
    else if (e.key === "End") vai(deCima, -1);
    else if (e.key === "Tab") aoFechar();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const linha = (nome: string, oque: () => void) => (
    <button type="button" role="menuitem" data-linha="" tabIndex={-1} className={menu.linha} onPointerMove={focar} onClick={faz(oque)}>
      {nome}
    </button>
  );
  const cor = (nome: string, marcada: boolean, desenho: ReactNode, como: Parameters<typeof pintar>[2]) => (
    <DaFileira key={nome} nome={nome} marcada={marcada} aoClicar={faz(() => pintar(leitura, a.id, como))}>
      {desenho}
    </DaFileira>
  );
  const escrito = a.tipo === "nota" || a.tipo === "texto" ? "Mudar o texto" : escritoEm(a).trim() ? "Mudar o comentário" : "Comentar";

  return (
    <Janelinha ancora={ancora} aoFechar={aoFechar} alinhar="fim" onKeyDown={tecla} className={css.menuDaNota}>
      <div role="menu" aria-label={resposta ? "Opções da resposta" : "Opções da anotação"} tabIndex={0} className={menu.lista}>
        {pinta && (
          <>
            <div role="group" aria-label="Cor" data-fileira="" className={css.fileira}>
              {CORES.map((c) => cor(NOME_DO_FILTRO[c], "cor" in a && a.cor === c, <Bolinha cor={c} />, (x) => comCor(x, c, conversas.doTrecho(a).length > 0)))}
              {a.tipo !== "area" && cor("Sublinhar", a.tipo === "sublinhado", <Icone nome="sublinhar" tamanho={18} />, sublinhada)}
            </div>
            <hr className={menu.fio} />
          </>
        )}
        {muda && linha(escrito, a.tipo === "texto" ? aoEscreverNaPagina : () => escreverEm(leitura, a.id))}
        {linha("Copiar", () => void copiar(leitura, a, trecho))}
        {linha("Apagar", () => {
          aoApagar();
          apagar(leitura, a);
        })}
      </div>
    </Janelinha>
  );
}

const focar = (e: { currentTarget: HTMLElement }) => e.currentTarget !== document.activeElement && e.currentTarget.focus({ preventScroll: true });

function DaFileira({ nome, marcada, aoClicar, children }: { nome: string; marcada: boolean; aoClicar: () => void; children: ReactNode }) {
  const { dono, dica } = usarDica({ nome });
  return (
    <>
      <button type="button" role="menuitemradio" aria-checked={marcada} aria-label={nome} tabIndex={-1} className={css.cor} {...dono} onClick={aoClicar}>
        {children}
      </button>
      {dica}
    </>
  );
}
