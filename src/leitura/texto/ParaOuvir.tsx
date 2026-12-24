// A PÁGINA PARA QUEM OUVE A TELA. As letras são as da camada de texto; aqui está o que falta a elas: a ordem de leitura, o
// que é título, lista, tabela ou figura, e onde começa e acaba cada grifo. Não se vê, e a camada não muda: cada grupo só
// diz quais dos pedaços dela são seus (`aria-owns`), e o navegador os conta como filhos dele.
import { memo, type AriaRole, type ReactNode } from "react";
import { Falado } from "../../pecas/Falado.tsx";
import type { Parte } from "./linhas.ts";
import type { Trechinho } from "./marcados.ts";
import { ehGrupo, type Filho, type Grupo } from "./ordem.ts";

const PAPEIS: Record<Grupo["papel"], AriaRole> = {
  titulo: "heading",
  paragrafo: "paragraph",
  lista: "list",
  item: "listitem",
  tabela: "table",
  linha: "row",
  celula: "cell",
  "titulo-da-coluna": "columnheader",
  "titulo-da-linha": "rowheader",
  figura: "img",
};

interface Props {
  grupos: readonly Grupo[];
  marcados: readonly Trechinho[];
  /** Os pedaços em que cada trecho se partiu. */
  partir: (p: Parte) => readonly Parte[];
  id: (desvio: number) => string;
}

export const ParaOuvir = memo(function ParaOuvir({ grupos, ...resto }: Props) {
  return (
    <Falado como="div">
      <Filhos filhos={grupos} {...resto} />
    </Falado>
  );
});

function Filhos({ filhos, marcados, partir, id }: { filhos: readonly Filho[] } & Omit<Props, "grupos">) {
  const saida: ReactNode[] = [];
  let seguidos: string[] = [];
  const fecha = () => {
    if (seguidos.length) saida.push(<span key={saida.length} aria-owns={seguidos.join(" ")} />);
    seguidos = [];
  };
  const diz = (texto: string) => {
    fecha();
    saida.push(<span key={saida.length}>{texto}</span>);
  };
  for (const f of filhos) {
    if (ehGrupo(f)) {
      fecha();
      saida.push(
        <div
          key={saida.length}
          role={PAPEIS[f.papel]}
          // O nível 1 é o do nome do PDF, que a tela da leitura já diz.
          aria-level={f.papel === "titulo" ? Math.min(6, (f.nivel ?? 1) + 1) : undefined}
          aria-label={f.nome}
        >
          <Filhos filhos={f.filhos} marcados={marcados} partir={partir} id={id} />
        </div>,
      );
      continue;
    }
    for (const p of partir(f)) {
      for (const m of marcados) if (m.de === p.desvio) diz(m.comeca);
      seguidos.push(id(p.desvio));
      for (const m of marcados) if (m.ate === p.desvio + p.texto.length) diz(m.acaba);
    }
  }
  fecha();
  return saida;
}
