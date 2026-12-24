// A folha de papel da prévia, com as páginas onde vão sair.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Imagem, Jeito } from "../ponte/imprimir.ts";
import { folhaLida, type Lado, type NaFolha, type Papel, type Tamanho } from "./conta.ts";
import type { Previas } from "./previas.ts";
import css from "./Imprimir.module.css";

/** Enquanto a janela muda de tamanho, a imagem que já existe serve, esticada. */
const PAUSA = 140;

function usarTamanho(peca: RefObject<HTMLElement | null>): Tamanho {
  const [tamanho, setTamanho] = useState<Tamanho>({ largura: 0, altura: 0 });
  useLayoutEffect(() => {
    const el = peca.current!;
    const medir = () => setTamanho({ largura: el.clientWidth, altura: el.clientHeight });
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    medir();
    return () => observador.disconnect();
  }, [peca]);
  return tamanho;
}

interface Props {
  lado: Lado;
  papel: Papel;
  nome: string;
  previas: Previas;
  jeito: Jeito;
  /** Depois deste lado, as imagens destes já ficam prontas. */
  vizinhos: readonly Lado[];
  aoFalhar: (erro: unknown) => void;
}

export function Folha({ lado, papel, nome, previas, jeito, vizinhos, aoFalhar }: Props) {
  const lugar = useRef<HTMLDivElement>(null);
  const cabe = usarTamanho(lugar);
  const lida = folhaLida(papel, lado.deitada);
  const escala = Math.max(0, Math.min(cabe.largura / lida.largura, cabe.altura / lida.altura));
  const nitida = usarParado(escala) * (globalThis.devicePixelRatio || 1);
  const { grifos, cor } = jeito;

  useEffect(() => {
    if (!nitida) return;
    let vale = true;
    const pedir = (l: Lado) => l.paginas.map((p) => previas.pedir(p, nitida, { grifos, cor }).promessa);
    // Um lado de cada vez: a pessoa espera primeiro pelo que está vendo.
    void (async () => {
      for (const l of [lado, ...vizinhos]) if (vale) await Promise.allSettled(pedir(l));
    })();
    return () => void (vale = false);
  }, [lado, vizinhos, previas, nitida, grifos, cor]);

  return (
    <div ref={lugar} className={css.lugar}>
      <div role="img" aria-label={nome} data-pagina="branca" className={css.folha} style={{ width: lida.largura * escala, height: lida.altura * escala }}>
        {lado.paginas.map((p) => (
          <PaginaNaFolha key={p.numero} pagina={p} folha={lida} escala={nitida} previas={previas} grifos={grifos} cor={cor} aoFalhar={aoFalhar} />
        ))}
      </div>
    </div>
  );
}

/** O número, depois que ele para de mudar. O primeiro vale na hora. */
function usarParado(agora: number): number {
  const [parado, setParado] = useState(agora);
  if (!parado && agora) setParado(agora);
  useEffect(() => {
    const relogio = setTimeout(() => setParado(agora), PAUSA);
    return () => clearTimeout(relogio);
  }, [agora]);
  return parado;
}

interface DaPagina extends Jeito {
  pagina: NaFolha;
  folha: Tamanho;
  escala: number;
  previas: Previas;
  aoFalhar: (erro: unknown) => void;
}

function PaginaNaFolha({ pagina, folha, escala, previas, grifos, cor, aoFalhar }: DaPagina) {
  const tela = useRef<HTMLCanvasElement>(null);
  const falhou = useRef(aoFalhar);
  useEffect(() => void (falhou.current = aoFalhar));
  const { numero, x, y, largura, altura } = pagina;

  useLayoutEffect(() => {
    if (!escala) return;
    let vale = true;
    const pintar = (imagem: Imagem | null) => {
      const t = tela.current;
      if (!vale || !t) return;
      t.width = imagem?.largura ?? 1;
      t.height = imagem?.altura ?? 1;
      if (imagem) t.getContext("2d")!.putImageData(new ImageData(imagem.pontos, imagem.largura, imagem.altura), 0, 0);
    };
    const g = previas.pedir({ numero, x, y, largura, altura }, escala, { grifos, cor });
    if (g.pronta !== undefined) pintar(g.pronta);
    else g.promessa.then(pintar, (erro: unknown) => vale && falhou.current(erro));
    return () => void (vale = false);
  }, [previas, numero, x, y, largura, altura, escala, grifos, cor]);

  const em = (v: number, de: number) => `${(v / de) * 100}%`;
  return (
    <canvas
      ref={tela}
      width={1}
      height={1}
      className={css.pagina}
      style={{ left: em(x, folha.largura), top: em(y, folha.altura), width: em(largura, folha.largura), height: em(altura, folha.altura) }}
    />
  );
}
