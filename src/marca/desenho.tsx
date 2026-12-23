import type { CSSProperties } from "react";

/**
 * Põe na tela um desenho de `desenhos/` sem redesenhar: o arquivo entra como é, e só as cores viram as de tema.css, para
 * mudarem com o tema. `cores` segue a ordem em que elas aparecem no arquivo.
 */
export function vestir(arquivo: string, cores: readonly string[]): { moldura: string; dentro: string } {
  const moldura = /viewBox="([^"]+)"/.exec(arquivo)?.[1];
  const dentro = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(arquivo)?.[1];
  if (!moldura || !dentro) throw new Error("O desenho não é um SVG como os da marca");
  let i = 0;
  const vestido = dentro.replace(/(fill|stroke)="#[0-9a-f]{6}"/gi, (_, onde: string) => {
    const cor = cores[i++];
    if (!cor) throw new Error("O desenho tem mais cores do que o combinado");
    return `${onde}="${cor}"`;
  });
  if (i !== cores.length) throw new Error(`O desenho tem ${i} cores, e o combinado são ${cores.length}`);
  return { moldura, dentro: vestido };
}

interface Props {
  desenho: ReturnType<typeof vestir>;
  altura: number;
  /** Sem título, é enfeite, e o leitor de tela pula. */
  titulo?: string;
  className?: string;
  style?: CSSProperties;
}

export function Desenho({ desenho, altura, titulo, ...resto }: Props) {
  const [, , l, a] = desenho.moldura.split(" ").map(Number) as [number, number, number, number];
  return (
    <svg
      {...resto}
      viewBox={desenho.moldura}
      height={altura}
      width={Math.round((altura * l * 10) / a) / 10}
      overflow="visible"
      {...(titulo ? { role: "img", "aria-label": titulo } : { "aria-hidden": true })}
      dangerouslySetInnerHTML={{ __html: desenho.dentro }}
    />
  );
}

export const cor = (nome: string) => `var(--${nome})`;
