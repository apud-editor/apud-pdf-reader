// AS PÁGINAS DA PESSOA NA TELA DA FERRAMENTA: a de verdade, nunca um desenho no lugar dela.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ArquivoDaLista } from "./tipos.ts";
import { usarSessao } from "./contexto.ts";
import css from "./Pagina.module.css";

const A4 = 210 / 297;

/** Uma imagem já desenhada, posta na largura dada. A mesma imagem pode aparecer em dois lugares. */
export function Papel({ imagem, largura, proporcao, children }: { imagem: HTMLCanvasElement | null; largura: number; /** Largura por altura, enquanto a imagem não chega. */ proporcao?: number; children?: ReactNode }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!imagem || !tela.current) return;
    tela.current.width = imagem.width;
    tela.current.height = imagem.height;
    if (imagem.width && imagem.height) tela.current.getContext("2d")?.drawImage(imagem, 0, 0);
  }, [imagem]);
  const razao = imagem?.width && imagem.height ? imagem.width / imagem.height : (proporcao ?? A4);
  return (
    <span className={css.papel} style={{ width: largura, aspectRatio: razao } as CSSProperties}>
      {imagem && <canvas ref={tela} />}
      {children}
    </span>
  );
}

/** O papel com outras folhas embaixo: um arquivo de várias páginas. Com uma só, é só a folha. */
export function Pilha({ varias, children, className = "" }: { varias: boolean; children: ReactNode; className?: string }) {
  return <span className={`${css.pilha} ${varias ? css.varias : ""} ${className}`}>{children}</span>;
}

interface DaPagina {
  arquivo: Pick<ArquivoDaLista, "caminho" | "senha">;
  /** Começa em 1. */
  numero: number;
  /** Em pontos da tela. A altura sai da página. */
  largura: number;
  /** O que vai por cima dela: a tarja, o número, o corte. */
  children?: ReactNode;
}

/** Uma página de um arquivo da lista. Só se desenha quando chega perto de aparecer, e solta a memória quando sai. */
export function PaginaDoArquivo({ arquivo: { caminho, senha }, numero, largura, children }: DaPagina) {
  const sessao = usarSessao();
  const lugar = useRef<HTMLSpanElement>(null);
  const [perto, setPerto] = useState(false);
  const [proporcao, setProporcao] = useState<number>();
  const [imagem, setImagem] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return setPerto(true);
    const olho = new IntersectionObserver(([e]) => setPerto(e!.isIntersecting), { rootMargin: "400px" });
    olho.observe(lugar.current!);
    return () => olho.disconnect();
  }, []);

  useEffect(() => {
    if (!perto) return;
    const parar = new AbortController();
    const arquivo = { caminho, senha };
    // Uma página estragada fica em branco: as outras não têm culpa.
    sessao
      .medir(arquivo, numero)
      .then((t) => !parar.signal.aborted && setProporcao(t.largura / t.altura))
      .then(() => sessao.desenhar(arquivo, numero, largura, parar.signal))
      .then((feita) => feita && !parar.signal.aborted && setImagem(feita))
      .catch(() => {});
    return () => {
      parar.abort();
      setImagem(null);
    };
  }, [sessao, caminho, senha, numero, largura, perto]);

  return (
    <span ref={lugar} className={css.lugar}>
      <Papel imagem={imagem} largura={largura} proporcao={proporcao}>
        {children}
      </Papel>
    </span>
  );
}
