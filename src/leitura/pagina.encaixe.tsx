// O meio da barra: a página (anterior, o número que se escreve, próxima) e o tamanho.
import { useRef, useState, type KeyboardEvent } from "react";
import type { Encaixe, Leitura } from "../encaixes/index.ts";
import { BotaoDeIcone, Grupo } from "../pecas/Botao.tsx";
import { usarDica } from "../pecas/Dica.tsx";
import { QuandoParar } from "../pecas/Falado.tsx";
import { usarAtalhos } from "../pecas/teclado.ts";
import { comandosDe, useVista, type Vista } from "./comandos.ts";
import { focarAsFolhas, folhasPertoDe } from "./navegar/folhas.ts";
import { saltar } from "./saltar.ts";
import css from "./pagina.module.css";

function PaginaETamanho({ leitura }: { leitura: Leitura }) {
  const comandos = comandosDe(leitura);
  const zoom = useVista(leitura, (v) => Math.round(v.zoom * 100));
  /** No "Só o texto" o que cresce é a letra. */
  const letra = useVista(leitura, (v) => v.letra);
  const nome = letra ? "Voltar à letra de sempre" : "Ajustar à largura";
  const escrito = letra ? `Letra ${letra}` : `${zoom}%`;
  const { dono, dica } = usarDica({ nome });
  return (
    <>
      <APagina leitura={leitura} />
      <Grupo nome="Tamanho">
        <BotaoDeIcone nome="Diminuir" atalho="Ctrl+-" icone="menos" tamanho={30} onClick={comandos.diminuir} />
        <button type="button" className={css.zoom} aria-label={`${escrito}. ${nome}`} onClick={comandos.ajustarLargura} {...dono}>
          {escrito}
        </button>
        {dica}
        <BotaoDeIcone nome="Aumentar" atalho="Ctrl++" icone="adicionar" tamanho={30} onClick={comandos.aumentar} />
        <QuandoParar texto={escrito} />
      </Grupo>
    </>
  );
}

function APagina({ leitura }: { leitura: Leitura }) {
  const { paginas } = leitura.pdf;
  const comandos = comandosDe(leitura);
  const pagina = useVista(leitura, (v) => v.pagina);
  /** Com duas lado a lado, a última das que se leem. */
  const ate = useVista(leitura, (v) => v.ate);
  /** O que a pessoa está escrevendo. Nulo: o campo mostra a página em que ela está. */
  const [escrito, setEscrito] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  /** Para onde se virou por último, e a vista que ficou. */
  const virou = useRef<{ para: number; vista: Vista } | null>(null);

  const noPdf = (n: number) => Math.min(paginas, Math.max(1, n));

  const virar = (passo: 1 | -1) => {
    // Nada se mexeu desde a última virada: a página ainda não chegou, ou várias cabem juntas na janela. Conta dela.
    const agora = comandos.vista();
    const de = virou.current?.vista === agora ? virou.current.para : agora.pagina;
    const para = comandos.virar(passo, de);
    virou.current = { para, vista: comandos.vista() };
  };

  /** As setas de lado viram a página quando a pessoa está nas folhas ou nestes botões, e a folha cabe na largura. */
  const pelaSeta = (passo: 1 | -1) => (e: globalThis.KeyboardEvent) => {
    const alvo = e.target as Element;
    const folhas = folhasPertoDe(campo.current!);
    const daqui = alvo === document.body || alvo.matches("[role=tabpanel]") || folhas?.contains(alvo) || campo.current!.closest("[role=group]")!.contains(alvo);
    if (!daqui || !folhas || folhas.scrollWidth > folhas.clientWidth + 1) return false;
    virar(passo);
  };
  usarAtalhos({ "←": pelaSeta(-1), "→": pelaSeta(1) });

  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Enter" && /^\s*\d+\s*$/.test(escrito ?? "")) {
      const para = noPdf(Number(escrito));
      // A página do lado, ou a dupla do lado, é virar a folha; mais longe que isso é um salto, com volta.
      const quantas = ate - pagina + 1;
      if (para < pagina - quantas || para > ate + quantas) saltar(leitura, { pagina: para });
      else comandos.irPara({ pagina: para });
    }
    setEscrito(null);
    focarAsFolhas(e.currentTarget);
  };

  return (
    <Grupo nome="Página">
      <BotaoDeIcone nome="Página anterior" atalho="←" icone="seta-esquerda" tamanho={30} disabled={pagina <= 1} onClick={() => virar(-1)} />
      <input
        ref={campo}
        className={css.numero}
        aria-label={`Página, de ${paginas}`}
        inputMode="numeric"
        autoComplete="off"
        value={escrito ?? pagina}
        onChange={(e) => setEscrito(e.target.value)}
        onKeyDown={tecla}
        onFocus={(e) => e.currentTarget.select()}
        onClick={(e) => escrito === null && e.currentTarget.select()}
        onBlur={() => setEscrito(null)}
      />
      <span className={css.de}>de {paginas}</span>
      <BotaoDeIcone nome="Próxima página" atalho="→" icone="seta-direita" tamanho={30} disabled={ate >= paginas} onClick={() => virar(1)} />
      <QuandoParar texto={ate > pagina ? `Páginas ${pagina} e ${ate} de ${paginas}` : `Página ${pagina} de ${paginas}`} />
    </Grupo>
  );
}

export default { onde: "barra", id: "pagina-e-tamanho", ordem: 10, zona: "pagina", Componente: PaginaETamanho } satisfies Encaixe;
