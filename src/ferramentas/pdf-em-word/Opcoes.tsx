// AS OPÇÕES DO PDF ESCANEADO. Só aparecem quando alguma das páginas escolhidas é imagem.
import type { Idioma } from "../../contratos/reconhecer.ts";
import { Lista } from "../../pecas/Campo.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { Bloco, type ArquivoDaLista, type DasOpcoes, type Preparo } from "../index.ts";
import css from "./Opcoes.module.css";

export interface OpcoesDoWord {
  imagens: "reconhecer" | "imagem";
  idioma: Idioma;
}

const IDIOMAS: { valor: Idioma; nome: string }[] = [
  { valor: "por", nome: "Português" },
  { valor: "spa", nome: "Espanhol" },
  { valor: "eng", nome: "Inglês" },
  { valor: "fra", nome: "Francês" },
];

/** Mais páginas que isto não se dizem uma a uma. */
const DITAS = 3;

export function OpcoesDoEscaneado({ arquivos, paginas, opcoes, mudar, desligada }: DasOpcoes<OpcoesDoWord>) {
  const nome = quaisSaoImagem({ arquivos, paginas });
  if (!nome) return null;
  return (
    <Bloco nome={nome}>
      <Escolha
        nome={nome}
        opcoes={[
          { valor: "reconhecer", nome: "Reconhecer o texto" },
          { valor: "imagem", nome: "Deixar como imagem" },
        ]}
        valor={opcoes.imagens}
        aoMudar={(imagens) => mudar({ imagens })}
        desligada={desligada}
      />
      {opcoes.imagens === "reconhecer" && <Lista className={css.idioma} rotulo="Idioma do texto" opcoes={IDIOMAS} valor={opcoes.idioma} aoMudar={(idioma) => mudar({ idioma })} disabled={desligada} />}
    </Bloco>
  );
}

/** "As páginas são imagens" ou, num PDF misturado, quais são. `null` quando nenhuma é. */
export function quaisSaoImagem({ arquivos, paginas }: Pick<Preparo<object>, "arquivos" | "paginas">): string | null {
  const escolhidas = (a: ArquivoDaLista) => paginas?.length ?? a.paginas;
  /** Enquanto se procura, `escaneado` já diz que nenhuma das páginas olhadas tinha texto. */
  const deste = (a: ArquivoDaLista) => a.imagens?.filter((n) => !paginas || paginas.includes(n)) ?? null;
  const quantas = arquivos.reduce((soma, a) => soma + (deste(a)?.length ?? (a.escaneado ? escolhidas(a) : 0)), 0);
  const todas = arquivos.reduce((soma, a) => soma + escolhidas(a), 0);
  if (!quantas) return null;
  if (quantas === todas) return todas === 1 ? "A página é uma imagem" : "As páginas são imagens";
  const numeros = arquivos.length === 1 ? deste(arquivos[0]!) : null;
  if (!numeros || numeros.length > DITAS) return quantas === 1 ? "1 página é uma imagem" : `${quantas} páginas são imagens`;
  if (numeros.length === 1) return `A página ${numeros[0]} é uma imagem`;
  return `As páginas ${numeros.slice(0, -1).join(", ")} e ${numeros.at(-1)} são imagens`;
}
