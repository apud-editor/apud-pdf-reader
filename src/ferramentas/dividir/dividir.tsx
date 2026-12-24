// DIVIDIR UM PDF EM VÁRIOS: a pessoa passa a tesoura entre as páginas, ou divide de tantas em tantas.
import { memo, useState, type KeyboardEvent } from "react";
import { abrirMontador, type AvisoDaMontagem } from "../../ponte/montar.ts";
import { Escolha } from "../../pecas/Escolher.tsx";
import { Icone } from "../../pecas/icones.tsx";
import { Contador } from "../Contador.tsx";
import { Bloco, PaginaDoArquivo, semFinal, type ArquivoDaLista, type DasOpcoes, type Molde } from "../index.ts";
import { aConferir, fonteDe } from "../montagem.ts";
import { cortar, cortesDe, partesDe, type Opcoes } from "./partes.ts";
import css from "./Dividir.module.css";

export const dividir: Molde<Opcoes> = {
  aceita: { tipo: "pdf" },
  inteiro: true,
  opcoes: { modo: "escolho", cortes: null, cada: 2 },
  Opcoes: OndeCortar,
  Centro: Paginas,
  Saem: VaoSair,
  podeIr: ({ arquivos, opcoes }) => partesDe(arquivos[0]!, opcoes).length > 1,
  frases: {
    botao: ({ arquivos, opcoes }) => {
      const n = arquivos[0] ? partesDe(arquivos[0], opcoes).length : 0;
      return n > 1 ? `Dividir em ${n} PDFs` : "Dividir";
    },
    espera: "Dividindo…",
    falha: "Não deu para dividir",
    abrir: "Abrir o PDF",
  },
  selo: "certo",
  saida({ arquivos, opcoes }) {
    const partes = partesDe(arquivos[0]!, opcoes);
    return { nomes: partes.map((_, i) => `${semFinal(arquivos[0]!.nome)} ${i + 1}.pdf`), resumo: `${partes.length} PDFs` };
  },

  async trabalho({ arquivos, opcoes, andar, parar }) {
    const arquivo = arquivos[0]!;
    const montador = abrirMontador(parar);
    const pdfs: Uint8Array[] = [];
    const avisos: AvisoDaMontagem[] = [];
    andar(0);
    try {
      for (const { de, ate } of partesDe({ caminho: arquivo.caminho, paginas: arquivo.total }, opcoes)) {
        const paginas = Array.from({ length: ate - de + 1 }, (_, i) => ({ fonte: 0, numero: de + i, giro: 0 as const }));
        // Os anexos não são de página nenhuma: vão uma vez só, no primeiro.
        const montado = await montador.montar({ fontes: [fonteDe(arquivo, { anexos: de === 1 })], paginas });
        pdfs.push(montado.pdf);
        // A pessoa conhece a página pelo número que ela tem no original.
        avisos.push(...montado.avisos.map((a) => ("pagina" in a ? { ...a, pagina: a.pagina + de - 1 } : a)));
        andar(ate);
      }
    } finally {
      montador.fechar();
    }
    return { arquivos: pdfs, conferir: aConferir(avisos, pdfs.length) };
  },
};

function OndeCortar({ opcoes, arquivos, mudar, desligada }: DasOpcoes<Opcoes>) {
  return (
    <Bloco nome="Onde cortar">
      <Escolha
        nome="Onde cortar"
        opcoes={[
          { valor: "escolho", nome: "Eu escolho" },
          { valor: "tantas", nome: "De tantas em tantas" },
        ]}
        valor={opcoes.modo}
        aoMudar={(modo) => mudar({ modo })}
        desligada={desligada}
      />
      {opcoes.modo === "tantas" && (
        <div className={css.cada}>
          <Contador nome="Páginas em cada PDF" valor={opcoes.cada} de={1} ate={Math.max(1, (arquivos[0]?.paginas ?? 2) - 1)} aoMudar={(cada) => mudar({ cada })} desligada={desligada} />
        </div>
      )}
    </Bloco>
  );
}

function VaoSair({ nomes, arquivos, opcoes }: DasOpcoes<Opcoes> & { nomes: readonly string[] }) {
  return (
    <Bloco nome="Vão sair">
      <ul className={css.saem}>
        {partesDe(arquivos[0]!, opcoes).map(({ de, ate }, i) => (
          <li key={i}>
            {/* O nome certo, que não repete o de outro arquivo da pasta, chega um instante depois. */}
            <strong>{nomes[i] ?? `${semFinal(arquivos[0]!.nome)} ${i + 1}.pdf`}</strong> <span>{de === ate ? `p. ${de}` : `p. ${de} a ${ate}`}</span>
          </li>
        ))}
      </ul>
    </Bloco>
  );
}

function Paginas({ arquivos, opcoes, mudar, desligada }: DasOpcoes<Opcoes>) {
  const arquivo = arquivos[0]!;
  const cortes = new Set(cortesDe(arquivo, opcoes));
  /** O Tab entra numa tesoura só; daí, as setas. São centenas num PDF comprido. */
  const [naVez, setNaVez] = useState(0);
  const parada = naVez || [...cortes][0] || 1;
  let parte = 1;

  const tecla = (e: KeyboardEvent<HTMLElement>) => {
    const agora = Number((e.target as HTMLElement).dataset.corte);
    const para = { ArrowLeft: agora - 1, ArrowUp: agora - 1, ArrowRight: agora + 1, ArrowDown: agora + 1, Home: 1, End: arquivo.paginas - 1 }[e.key];
    if (!agora || para === undefined) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-corte="${para}"]`)?.focus();
  };

  return (
    <div role="group" aria-label="Páginas do PDF" className={css.grade} onKeyDown={tecla}>
      {Array.from({ length: arquivo.paginas }, (_, i) => {
        const n = i + 1;
        const comeca = n === 1 || cortes.has(i);
        if (comeca && n > 1) parte++;
        const acaba = n === arquivo.paginas || cortes.has(n);
        return (
          <div key={n} className={css.pagina}>
            <Folha arquivo={arquivo} numero={n} />
            {n < arquivo.paginas && (
              <button
                type="button"
                data-corte={n}
                className={css.corte}
                aria-label={`Cortar depois da página ${n}`}
                aria-pressed={cortes.has(n)}
                tabIndex={n === parada ? 0 : -1}
                disabled={desligada}
                onFocus={() => setNaVez(n)}
                onClick={() => mudar(cortar(arquivo, opcoes, n))}
              >
                <span>
                  <Icone nome="cortar" tamanho={17} />
                </span>
              </button>
            )}
            <span className={[css.fio, parte % 2 === 0 && css.par, comeca && css.comeca, acaba && css.acaba].filter(Boolean).join(" ")} />
            <span className={css.pe}>
              <strong>{comeca && `PDF ${parte}`}</strong>
              <span>{n}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Passar a tesoura não desenha a página de novo. */
const Folha = memo(function Folha({ arquivo, numero }: { arquivo: ArquivoDaLista; numero: number }) {
  return (
    <span className={css.folha}>
      <PaginaDoArquivo arquivo={arquivo} numero={numero} largura={174} />
    </span>
  );
});
