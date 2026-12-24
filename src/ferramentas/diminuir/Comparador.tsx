// O ANTES E O DEPOIS, um em cima do outro, com um fio que se arrasta entre os dois.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Quadro } from "../../contratos/pdf.ts";
import { Icone } from "../../pecas/icones.tsx";
import type { ArquivoDaLista } from "../index.ts";
import { usarSessao } from "../molde/contexto.ts";
import { LARGURA } from "./medida.ts";
import css from "./Comparador.module.css";

interface Props {
  arquivo: ArquivoDaLista;
  pagina: number;
  parte: Quadro;
  /** Nulo enquanto não se sabe como fica. */
  depois: HTMLCanvasElement | null;
}

export function Comparador({ arquivo: { caminho, senha }, pagina, parte, depois }: Props) {
  const sessao = usarSessao();
  const [antes, setAntes] = useState<HTMLCanvasElement | null>(null);
  const [onde, setOnde] = useState(50);
  const { x1, y1, x2, y2 } = parte;

  useEffect(() => {
    const parar = new AbortController();
    sessao
      .desenhar({ caminho, senha }, pagina, LARGURA, parar.signal, { x1, y1, x2, y2 })
      .then((feita) => feita && setAntes(feita))
      // Uma página estragada fica em branco.
      .catch(() => {});
    return () => parar.abort();
  }, [sessao, caminho, senha, pagina, x1, y1, x2, y2]);

  return (
    <div className={css.quadro} style={{ "--onde": `${onde}%` } as CSSProperties}>
      <Imagem de={antes} />
      <span className={`${css.nome} ${css.antes}`}>Antes</span>
      {depois && (
        <>
          <div className={css.depois}>
            <Imagem de={depois} />
            <span className={css.nome}>Depois</span>
          </div>
          <span className={css.fio} aria-hidden="true">
            <span>
              <Icone nome="comparar" tamanho={18} />
            </span>
          </span>
          <input type="range" className={css.regua} aria-label="Comparar antes e depois" min={0} max={100} value={onde} onChange={(e) => setOnde(Number(e.target.value))} />
        </>
      )}
    </div>
  );
}

function Imagem({ de }: { de: HTMLCanvasElement | null }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!de?.width || !tela.current) return;
    tela.current.width = de.width;
    tela.current.height = de.height;
    tela.current.getContext("2d")?.drawImage(de, 0, 0);
  }, [de]);
  return <canvas ref={tela} className={css.imagem} />;
}
