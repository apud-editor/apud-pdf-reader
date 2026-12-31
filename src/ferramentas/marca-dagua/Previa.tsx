// AS PÁGINAS COM A MARCA JÁ POSTA. A marca é a mesma imagem que vai para o PDF, no lugar que a mesma conta diz.
import { memo } from "react";
import type { ArquivoDaLista, DasOpcoes, DoPapel } from "../molde/tipos.ts";
import { Adicionar } from "../molde/Arquivos.tsx";
import { GradeDePaginas } from "../molde/EscolherPaginas.tsx";
import { PaginaDoArquivo, Papel } from "../molde/Pagina.tsx";
import { todasAsPaginas } from "../molde/paginas.ts";
import { naFolha, type Posicao, type Tipo } from "./conta.ts";
import { usarFigura, type Escolhas } from "./escolhas.ts";
import { enderecoDe, FORCAS, razaoDe, type Figura } from "./figura.ts";
import css from "./MarcaDagua.module.css";

interface DaMarca {
  figura: Figura | null;
  posicao: Posicao;
  tipo: Tipo;
  forca: number;
}

const marcaDas = (figura: Figura | null, { posicao, tipo, forca }: Escolhas): DaMarca => ({ figura, posicao, tipo, forca: FORCAS[forca] });

function Marca({ figura, posicao, tipo, forca, folha }: DaMarca & { folha: { largura: number; altura: number } }) {
  if (!figura) return null;
  const { largura, altura, angulo } = naFolha(folha, razaoDe(figura), posicao, tipo);
  const [l, a] = [(100 * largura) / folha.largura, (100 * altura) / folha.altura];
  return (
    <img
      data-marca=""
      className={css.marca}
      src={enderecoDe(figura)}
      alt=""
      style={{ left: `${50 - l / 2}%`, top: `${50 - a / 2}%`, width: `${l}%`, height: `${a}%`, opacity: forca, transform: `rotate(${-angulo}rad)` }}
    />
  );
}

/** Um PDF só: todas as páginas dele, e as que não vão ter a marca, sem ela. */
export function Paginas({ arquivos, opcoes, paginas, adicionar }: DasOpcoes<Escolhas>) {
  const marca = marcaDas(usarFigura(opcoes), opcoes);
  const arquivo = arquivos[0]!;
  if (paginas) return <GradeDePaginas arquivo={arquivo} naMarcada={(folha) => <Marca {...marca} folha={folha} />} />;
  return (
    <div role="group" aria-label="Páginas do PDF" className={css.grade}>
      {todasAsPaginas(arquivo.paginas).map((n) => (
        <Folha key={n} arquivo={arquivo} numero={n} {...marca} />
      ))}
      {adicionar && <Adicionar aoClicar={adicionar} />}
    </div>
  );
}

const Folha = memo(function Folha({ arquivo, numero, ...marca }: DaMarca & { arquivo: ArquivoDaLista; numero: number }) {
  return (
    <PaginaDoArquivo arquivo={arquivo} numero={numero} largura={230}>
      {(folha) => <Marca {...marca} folha={folha} />}
    </PaginaDoArquivo>
  );
});

/** Vários PDFs: a primeira página de cada um. */
export function Capa({ capa, largura, opcoes }: DoPapel<Escolhas>) {
  const marca = marcaDas(usarFigura(opcoes), opcoes);
  return (
    <Papel imagem={capa} largura={largura}>
      {capa && <Marca {...marca} folha={{ largura: capa.width, altura: capa.height }} />}
    </Papel>
  );
}
