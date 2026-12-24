// NUMERAR AS PÁGINAS. Na prévia o número vem destacado em mel, para achá-lo; no PDF ele sai em preto.
import { memo, type CSSProperties } from "react";
import { ErroDaPagina } from "../../contratos/pdf.ts";
import { abrirMontador, type NumeroNaPagina } from "../../ponte/montar.ts";
import { Escolha } from "../../pecas/Escolher.tsx";
import { Contador } from "../Contador.tsx";
import { Bloco, PaginaDoArquivo, semFinal, type ArquivoDaLista, type DasOpcoes, type Molde } from "../index.ts";
import { todasAsPaginas } from "../molde/paginas.ts";
import { aConferir, fonteDe } from "../montagem.ts";
import { naFolha, noArquivo, queValem, textoDa, type Lugar, type Opcoes } from "./conta.ts";
import css from "./Numerar.module.css";

export const numerar: Molde<Opcoes> = {
  aceita: { tipo: "pdf" },
  inteiro: true,
  // A capa costuma ficar sem número.
  opcoes: { lugar: "embaixo-direita", como: "numero", comecar: 2, primeiro: 2 },
  Opcoes: ComoNumerar,
  Centro: Previa,
  frases: { botao: "Numerar páginas", espera: "Numerando…", falha: "Não deu para numerar", abrir: "Abrir o PDF" },
  selo: "certo",
  saida: ({ arquivos }) => ({ nomes: [`${semFinal(arquivos[0]!.nome)} (numerado).pdf`] }),

  async trabalho({ arquivos, opcoes, parar }) {
    const arquivo = arquivos[0]!;
    const paginas = todasAsPaginas(arquivo.total);
    const valem = queValem(opcoes, arquivo.total);
    const numeros: NumeroNaPagina[] = [];
    for (const n of paginas) {
      parar.throwIfAborted();
      const texto = textoDa(n, arquivo.total, valem);
      if (texto === null) continue;
      try {
        numeros.push(noArquivo(await arquivo.medidas(n), texto, valem.lugar));
      } catch (erro) {
        // Uma página estragada sai em branco, e sem número.
        if (!(erro instanceof ErroDaPagina)) throw erro;
      }
    }
    const montador = abrirMontador(parar);
    try {
      const { pdf, avisos } = await montador.montar({
        fontes: [fonteDe(arquivo, { anexos: true })],
        paginas: paginas.map((numero) => ({ fonte: 0, numero, giro: 0 })),
        numeros,
      });
      return { arquivos: [pdf], conferir: aConferir(avisos) };
    } finally {
      montador.fechar();
    }
  },
};

const LUGARES: { lugar: Lugar; nome: string }[] = [
  { lugar: "em-cima-esquerda", nome: "Em cima, à esquerda" },
  { lugar: "em-cima-meio", nome: "Em cima, no meio" },
  { lugar: "em-cima-direita", nome: "Em cima, à direita" },
  { lugar: "embaixo-esquerda", nome: "Embaixo, à esquerda" },
  { lugar: "embaixo-meio", nome: "Embaixo, no meio" },
  { lugar: "embaixo-direita", nome: "Embaixo, à direita" },
];

function ComoNumerar({ arquivos, opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  const total = arquivos[0]?.paginas ?? 1;
  const { lugar, como, comecar, primeiro } = queValem(opcoes, total);
  return (
    <>
      <Bloco nome="Lugar">
        <div role="radiogroup" aria-label="Lugar" className={css.folhinha}>
          {LUGARES.map((l) => (
            <input
              key={l.lugar}
              type="radio"
              name="lugar-do-numero"
              aria-label={l.nome}
              title={l.nome}
              checked={lugar === l.lugar}
              disabled={desligada}
              onChange={() => mudar({ lugar: l.lugar })}
            />
          ))}
        </div>
      </Bloco>
      <Bloco nome="Como aparece">
        <Escolha
          nome="Como aparece"
          opcoes={[
            { valor: "numero", nome: "2" },
            { valor: "de-tantas", nome: "2 de 6" },
            { valor: "pagina", nome: "Página 2" },
          ]}
          valor={como}
          aoMudar={(v) => mudar({ como: v })}
          desligada={desligada}
        />
      </Bloco>
      <div className={css.contas}>
        <Contador nome="Começar na página" valor={comecar} de={1} ate={total} aoMudar={(n) => mudar({ comecar: n })} desligada={desligada} />
        <Contador nome="Primeiro número" valor={primeiro} de={1} ate={99999} aoMudar={(n) => mudar({ primeiro: n })} desligada={desligada} />
      </div>
    </>
  );
}

function Previa({ arquivos, opcoes }: DasOpcoes<Opcoes>) {
  const arquivo = arquivos[0]!;
  const valem = queValem(opcoes, arquivo.paginas);
  return (
    <div role="group" aria-label="Páginas do PDF" className={css.grade}>
      {todasAsPaginas(arquivo.paginas).map((n) => (
        <Folha key={n} arquivo={arquivo} numero={n} texto={textoDa(n, arquivo.paginas, valem)} lugar={valem.lugar} />
      ))}
    </div>
  );
}

const Folha = memo(function Folha({ arquivo, numero, texto, lugar }: { arquivo: ArquivoDaLista; numero: number; texto: string | null; lugar: Lugar }) {
  return (
    <PaginaDoArquivo arquivo={arquivo} numero={numero} largura={230}>
      {(tamanho) => {
        if (texto === null) return null;
        const { x, largura, meio } = naFolha(tamanho, texto, lugar);
        const por = (pontos: number) => `${(100 * pontos) / tamanho.largura}%`;
        // A pílula é maior do que o número: ela se apoia no lado em que ele está.
        const deLado: CSSProperties = lugar.endsWith("esquerda")
          ? { left: por(x) }
          : lugar.endsWith("direita")
            ? { right: por(tamanho.largura - x - largura) }
            : { left: por(x + largura / 2), translate: "-50% 0" };
        return (
          <span className={css.numero} style={{ ...deLado, top: `${(100 * meio) / tamanho.altura}%` }}>
            {texto}
          </span>
        );
      }}
    </PaginaDoArquivo>
  );
});
