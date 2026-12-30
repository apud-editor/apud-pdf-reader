// O PAINEL DA MARCA-D'ÁGUA: o que ela é, e como ela fica nas páginas.
import { useEffect, useRef } from "react";
import coresCss from "../../anotacoes/pagina/Cores.module.css";
import { abas, INICIO } from "../../moldura/abas.ts";
import { receberArrastados } from "../../moldura/abrir.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Campo } from "../../pecas/Campo.tsx";
import { Escolha } from "../../pecas/Escolher.tsx";
import { eDoTipo, escolherArquivos, lerArquivoDoTipo } from "../../ponte/escolher.ts";
import type { ArquivoEscolhido } from "../../ponte/index.ts";
import { emCss } from "../assinar/imagem.ts";
import { Bloco, type DasOpcoes } from "../index.ts";
import { noCartao, problemaDe } from "../molde/motivos.ts";
import type { Escolhas, Escolhida } from "./escolhas.ts";
import { abrirFigura, CORES, enderecoDe, type NomeDaCor } from "./figura.ts";
import css from "./MarcaDagua.module.css";

const NOMES_DAS_CORES: Record<NomeDaCor, string> = { cinza: "Cinza", vermelho: "Vermelho", azul: "Azul" };

export function PainelDaMarca({ opcoes: { tipo, texto, imagem, posicao, cor, forca }, mudar, desligada }: DasOpcoes<Escolhas>) {
  const escolher = usarImagem(mudar);
  return (
    <>
      <Bloco nome="Marca">
        <Escolha
          nome="Marca"
          opcoes={[
            { valor: "texto", nome: "Texto" },
            { valor: "imagem", nome: "Imagem" },
          ]}
          valor={tipo}
          aoMudar={(v) => mudar({ tipo: v })}
          desligada={desligada}
        />
        {tipo === "texto" ? (
          <Campo rotulo="Texto da marca" valor={texto} aoMudar={(v) => mudar({ texto: v })} maxLength={60} disabled={desligada} className={css.texto} />
        ) : (
          <DaImagem imagem={imagem} aoEscolher={() => void escolher()} desligada={desligada} />
        )}
      </Bloco>
      <Bloco nome="Posição">
        <Escolha
          nome="Posição"
          opcoes={[
            { valor: "atravessada", nome: "Atravessada" },
            { valor: "reta", nome: "Reta" },
          ]}
          valor={posicao}
          aoMudar={(v) => mudar({ posicao: v })}
          desligada={desligada}
        />
      </Bloco>
      {tipo === "texto" && (
        <div className={css.numaLinha}>
          <Bloco nome="Cor">
            <div role="group" aria-label="Cor" className={css.cores}>
              {(Object.keys(CORES) as NomeDaCor[]).map((c) => (
                <button key={c} type="button" aria-label={NOMES_DAS_CORES[c]} title={NOMES_DAS_CORES[c]} aria-pressed={c === cor} disabled={desligada} className={`${coresCss.cor} ${coresCss.grande}`} onClick={() => mudar({ cor: c })}>
                  <span className={css.cor} style={{ background: emCss(CORES[c]) }} />
                </button>
              ))}
            </div>
          </Bloco>
        </div>
      )}
      <Bloco nome="Força">
        <Escolha
          nome="Força"
          opcoes={[
            { valor: "clara", nome: "Clara" },
            { valor: "media", nome: "Média" },
            { valor: "forte", nome: "Forte" },
          ]}
          valor={forca}
          aoMudar={(v) => mudar({ forca: v })}
          desligada={desligada}
        />
      </Bloco>
    </>
  );
}

function DaImagem({ imagem, aoEscolher, desligada }: { imagem: Escolhida; aoEscolher: () => void; desligada: boolean }) {
  const olhada = "nome" in imagem;
  return (
    <div className={css.imagem}>
      {imagem.estado === "pronta" && <img src={enderecoDe(imagem.figura)} alt="" />}
      <p role="status">
        {olhada && <span title={imagem.nome}>{imagem.nome}</span>}
        {imagem.estado === "nao-deu" && imagem.frase}
      </p>
      <Botao disabled={desligada || imagem.estado === "olhando"} onClick={aoEscolher}>
        {olhada ? "Escolher outra…" : "Escolher imagem…"}
      </Botao>
    </div>
  );
}

/** Escolher a imagem na janela do Windows, ou soltá-la em cima da tela. */
function usarImagem(mudar: DasOpcoes<Escolhas>["mudar"]) {
  const vez = useRef(0);
  const olhar = async ({ caminho, nome }: ArquivoEscolhido) => {
    const esta = ++vez.current;
    mudar({ tipo: "imagem", imagem: { estado: "olhando" } });
    const naoDeu = (erro: unknown): Escolhida => ({ estado: "nao-deu", nome, frase: noCartao(problemaDe(erro), "imagem") });
    const lida = await lerArquivoDoTipo("imagem", caminho)
      .then(abrirFigura)
      .then((figura): Escolhida => (figura ? { estado: "pronta", nome, figura } : { estado: "nao-deu", nome, frase: "É toda transparente" }), naoDeu);
    // A pessoa já escolheu outra.
    if (esta === vez.current) mudar({ imagem: lida });
  };
  const receber = useRef(olhar);
  receber.current = olhar;
  useEffect(
    () =>
      receberArrastados((soltos) => {
        const imagem = soltos.find((a) => eDoTipo("imagem", a.nome));
        if (!imagem || soltos.some((a) => eDoTipo("pdf", a.nome)) || abas().ativa !== INICIO) return false;
        void receber.current(imagem);
        return true;
      }),
    [],
  );
  // Uma janela do Windows de cada vez.
  const escolhendo = useRef(false);
  return async () => {
    if (escolhendo.current) return;
    escolhendo.current = true;
    try {
      const [arquivo] = await escolherArquivos("imagem", false);
      if (arquivo) await receber.current(arquivo);
    } catch (erro) {
      console.error("escolher a imagem da marca:", erro);
    } finally {
      escolhendo.current = false;
    }
  };
}
