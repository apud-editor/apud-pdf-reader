// A TELA DE TODAS AS FERRAMENTAS: à esquerda, os arquivos (ou a espera, ou o que ficou pronto); à direita, o painel.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Flor } from "../../marca/Flor.tsx";
import { abas, INICIO, irPara } from "../../moldura/abas.ts";
import { receberArrastados } from "../../moldura/abrir.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Cartao } from "../../pecas/Cartao.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { aoPassarArquivos } from "../../ponte/arrastar.ts";
import { escolherArquivos } from "../../ponte/escolher.ts";
import { DesenhoDaFerramenta } from "../desenhos.tsx";
import type { Ficha } from "../fichas.ts";
import { Arquivos } from "./Arquivos.tsx";
import { DaSessao, type QualquerSessao } from "./contexto.ts";
import { GradeDePaginas } from "./EscolherPaginas.tsx";
import { Espera } from "./Espera.tsx";
import { Opcoes, Rodape, ValeConferir } from "./Painel.tsx";
import { Pronto } from "./Pronto.tsx";
import css from "./Molde.module.css";

const PALAVRAS = {
  pdf: { arraste: "Arraste o PDF para cá", escolher: "Escolher PDF…", outro: "Fazer com outro PDF…" },
  pdfs: { arraste: "Arraste os PDFs para cá", escolher: "Escolher PDFs…", outro: "Fazer com outro PDF…" },
  imagem: { arraste: "Arraste a imagem para cá", escolher: "Escolher imagem…", outro: "Fazer com outra imagem…" },
  imagens: { arraste: "Arraste as imagens para cá", escolher: "Escolher imagens…", outro: "Fazer com outras imagens…" },
};
/** "Arraste os PDFs" só quando é preciso mais de um (Juntar); converter vários é possível, mas o comum é um. */
const palavras = ({ molde }: QualquerSessao) => {
  const { tipo, varios, ordem } = molde.aceita;
  if (tipo === "pdf") return ordem ? PALAVRAS.pdfs : PALAVRAS.pdf;
  return varios ? PALAVRAS.imagens : PALAVRAS.imagem;
};

export function TelaDaFerramenta({ ficha, sessao }: { ficha: Ficha; sessao: QualquerSessao }) {
  const estado = usarLoja(sessao.loja);
  const { fase, arquivos } = estado;
  const [porCima, setPorCima] = useState(false);
  const [dito, setDito] = useState("");
  const tela = useRef<HTMLElement>(null);
  const vazia = fase === "escolher" && !arquivos.length;

  useEffect(() => receberArrastados((soltos) => abas().ativa === INICIO && sessao.receber(soltos)), [sessao]);
  useEffect(() => aoPassarArquivos(setPorCima), []);

  // Uma janela do Windows de cada vez.
  const escolhendo = useRef(false);
  const escolher = useCallback(async () => {
    if (escolhendo.current) return;
    escolhendo.current = true;
    try {
      const { tipo, varios } = sessao.molde.aceita;
      sessao.receber(await escolherArquivos(tipo, !!varios));
    } catch (erro) {
      console.error("escolher:", erro);
    } finally {
      escolhendo.current = false;
    }
  }, [sessao]);

  // Ao mudar de fase o botão que tinha o foco some: ele passa para o principal da fase nova.
  const podeIr = sessao.podeIr();
  useLayoutEffect(() => {
    const agora = document.activeElement;
    const perdido = !agora || agora === document.body || (agora !== tela.current && agora.contains(tela.current));
    if (perdido && !tela.current!.closest("[inert]")) tela.current!.querySelector<HTMLElement>("[data-foco]:not(:disabled)")?.focus({ preventScroll: true });
  }, [fase, vazia, podeIr]);

  const { Centro } = sessao.molde;
  const desligada = fase !== "escolher";
  const passar = { ...sessao.preparo(), mudar: (parte: object) => sessao.mudarOpcoes(parte), desligada };
  const um = arquivos.length === 1 ? arquivos[0]! : null;

  return (
    <DaSessao.Provider value={sessao}>
      <main ref={tela} className={css.tela}>
        <Botao tipo="mesa" icone="seta-esquerda" className={css.sair} onClick={() => irPara("ferramentas")}>
          Ferramentas
        </Botao>
        <div className={css.rola} data-rola="">
          <div className={css.centro}>
            {vazia ? (
              <div data-area-da-flor="" className={`${css.vazia} ${porCima ? css.porCima : ""}`}>
                <Flor estado="sem-arquivo" altura={149} apontada={porCima} />
                <h2>{palavras(sessao).arraste}</h2>
                <Botao tipo="principal" tamanho="medio" data-foco="" onClick={() => void escolher()}>
                  {palavras(sessao).escolher}
                </Botao>
              </div>
            ) : fase === "esperar" ? (
              <Espera />
            ) : fase === "pronto" ? (
              <Pronto feito={estado.feito!} />
            ) : fase === "erro" ? (
              <div role="alert" className={css.erro}>
                <Flor estado="nao-deu-certo" />
                <h2>{sessao.molde.frases.falha}</h2>
                <p>{estado.falha!.frase}</p>
              </div>
            ) : Centro && passar.arquivos.length > 0 ? (
              <Centro {...passar} />
            ) : estado.quais === "algumas" && um?.estado === "pronto" ? (
              <GradeDePaginas arquivo={um} />
            ) : (
              <Arquivos arquivos={arquivos} aoAdicionar={sessao.molde.aceita.varios ? () => void escolher() : null} aoDizer={setDito} />
            )}
          </div>
        </div>
        <Cartao aria-label={ficha.nome} className={css.painel}>
          <header className={css.alto}>
            <DesenhoDaFerramenta id={ficha.id} tamanho={52} />
            <h1>{ficha.nome}</h1>
          </header>
          <div className={css.meio}>
            {fase === "pronto" ? <ValeConferir conferir={estado.feito!.conferir} /> : arquivos.length > 0 && <Opcoes passar={passar} />}
          </div>
          <Rodape escolher={escolher} palavras={palavras(sessao)} />
        </Cartao>
        <span role="status" className={css.soParaOuvir}>
          {dito}
        </span>
      </main>
    </DaSessao.Provider>
  );
}
