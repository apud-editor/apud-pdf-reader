// AS OPÇÕES DO PDF EM EXCEL: onde fica cada tabela e, se alguma página é imagem, em que língua ela está.
import type { Idioma } from "../../contratos/reconhecer.ts";
import { Lista } from "../../pecas/Campo.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { LISTA_DE_IDIOMAS } from "../../reconhecer/idiomas.ts";
import { Bloco, type DasOpcoes } from "../index.ts";
import { quaisSaoImagem } from "../pdf-em-word/Opcoes.tsx";

export interface OpcoesDoExcel {
  tabelas: "separadas" | "juntas";
  idioma: Idioma;
}

export function OpcoesDasTabelas({ arquivos, paginas, opcoes, mudar, desligada }: DasOpcoes<OpcoesDoExcel>) {
  const imagens = quaisSaoImagem({ arquivos, paginas });
  return (
    <>
      <Bloco nome="Tabelas">
        <Escolha
          nome="Tabelas"
          opcoes={[
            { valor: "separadas", nome: "Uma em cada aba" },
            { valor: "juntas", nome: "Todas juntas" },
          ]}
          valor={opcoes.tabelas}
          aoMudar={(tabelas) => mudar({ tabelas })}
          desligada={desligada}
        />
      </Bloco>
      {imagens && (
        <Bloco nome={imagens}>
          <Lista rotulo="Idioma do texto" opcoes={LISTA_DE_IDIOMAS} valor={opcoes.idioma} aoMudar={(idioma) => mudar({ idioma })} disabled={desligada} />
        </Bloco>
      )}
    </>
  );
}
