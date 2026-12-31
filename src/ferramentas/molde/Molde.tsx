// A TELA DE TODAS AS FERRAMENTAS: à esquerda, os arquivos (ou a espera, ou o que ficou pronto); à direita, o painel.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Flor } from "../../marca/Flor.tsx";
import { abas, INICIO, irPara, usarAbas } from "../../moldura/abas.ts";
import { receberArrastados } from "../../moldura/abrir.ts";
import { Botao } from "../../pecas/Botao.tsx";
import { Cartao } from "../../pecas/Cartao.tsx";
import { DeVezEmQuando, Falado } from "../../pecas/Falado.tsx";
import { falar } from "../../pecas/falar.tsx";
import { usarLoja } from "../../pecas/loja.ts";
import { aoPassarArquivos } from "../../ponte/arrastar.ts";
import { escolherArquivos } from "../../ponte/escolher.ts";
import { DesenhoDaFerramenta } from "../desenhos.tsx";
import type { Ficha } from "../fichas.ts";
import { Arquivos } from "./Arquivos.tsx";
import { DaSessao, type QualquerSessao } from "./contexto.ts";
import { GradeDePaginas } from "./EscolherPaginas.tsx";
import { contaDe, Espera } from "./Espera.tsx";
import { lugarEm, Lugares } from "./Lugares.tsx";
import { Opcoes, Rodape, ValeConferir } from "./Painel.tsx";
import { Pronto } from "./Pronto.tsx";
import { dizer, type Qual } from "./tipos.ts";
import css from "./Molde.module.css";

const PALAVRAS = {
  pdf: { arraste: "Arraste o PDF para cá", escolher: "Escolher PDF…", outro: "Fazer com outro PDF…" },
  pdfs: { arraste: "Arraste os PDFs para cá", escolher: "Escolher PDFs…", outro: "Fazer com outro PDF…" },
  imagem: { arraste: "Arraste a imagem para cá", escolher: "Escolher imagem…", outro: "Fazer com outra imagem…" },
  word: { arraste: "Arraste o arquivo do Word para cá", escolher: "Escolher arquivo…", outro: "Fazer com outro arquivo…" },
  imagens: { arraste: "Arraste as imagens para cá", escolher: "Escolher imagens…", outro: "Fazer com outras imagens…" },
};
/** "Arraste os PDFs" só quando é preciso mais de um (Juntar); converter vários é possível, mas o comum é um. */
const palavras = ({ molde }: QualquerSessao) => {
  const { tipo, varios, ordem, lugares } = molde.aceita;
  if (tipo === "pdf") return ordem || lugares ? PALAVRAS.pdfs : PALAVRAS.pdf;
  if (tipo === "word") return PALAVRAS.word;
  return varios ? PALAVRAS.imagens : PALAVRAS.imagem;
};

export function TelaDaFerramenta({ ficha, sessao }: { ficha: Ficha; sessao: QualquerSessao }) {
  const estado = usarLoja(sessao.loja);
  const { fase, arquivos } = estado;
  const [porCima, setPorCima] = useState(false);
  const tela = useRef<HTMLElement>(null);
  const { lugares } = sessao.molde.aceita;
  const vazia = fase === "escolher" && !arquivos.length && !lugares;

  useEffect(() => receberArrastados((soltos, onde) => abas().ativa === INICIO && sessao.receber(soltos, onde && lugarEm(onde))), [sessao]);
  useEffect(() => aoPassarArquivos(setPorCima), []);

  // O que se achou aparece quando a pessoa está aqui: quem foi ler outro PDF não é tirado dele.
  const naFrente = usarAbas().ativa === INICIO;
  const mostrarAqui = estado.feito?.mostrarAqui;
  useEffect(() => {
    if (!naFrente || !mostrarAqui) return;
    sessao.jaMostrou();
    mostrarAqui();
  }, [naFrente, mostrarAqui, sessao]);

  // Uma janela do Windows de cada vez.
  const escolhendo = useRef(false);
  const escolher = useCallback(async (lugar?: Qual) => {
    if (escolhendo.current) return;
    escolhendo.current = true;
    try {
      const { tipo, varios } = sessao.molde.aceita;
      sessao.receber(await escolherArquivos(tipo, !!varios || (!!sessao.molde.aceita.lugares && lugar === undefined)), lugar);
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
    const perdido = !agora || agora === document.body || agora.contains(tela.current);
    // Se o principal ainda está desligado, a tela o segura: sem isso o leitor de tela não teria de onde seguir.
    if (perdido && !tela.current!.closest("[inert]")) (tela.current!.querySelector<HTMLElement>("[data-foco]:not(:disabled)") ?? tela.current!).focus({ preventScroll: true });
  }, [fase, vazia, podeIr, lugares && arquivos.length]);

  const { Centro } = sessao.molde;
  const desligada = fase !== "escolher";
  const passar = { ...sessao.preparo(), mudar: (parte: object) => sessao.mudarOpcoes(parte), desligada };
  const espera = fase === "esperar" ? sessao.molde.espera?.(passar) : null;
  const um = arquivos.length === 1 ? arquivos[0]! : null;

  return (
    <DaSessao.Provider value={sessao}>
      <main ref={tela} className={css.tela} tabIndex={-1} aria-label={ficha.nome} data-espera-propria={espera ? "" : undefined}>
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
              espera ? (
                <espera.Centro {...passar} />
              ) : (
                <Espera />
              )
            ) : fase === "pronto" ? (
              !mostrarAqui && <Pronto feito={estado.feito!} />
            ) : fase === "erro" ? (
              <div role="alert" className={css.erro}>
                <Flor estado="nao-deu-certo" />
                <h2>{dizer(sessao.molde.frases.falha, passar)}</h2>
                <p>{estado.falha!.frase}</p>
              </div>
            ) : lugares ? (
              <Lugares nomes={lugares} porCima={porCima} aoEscolher={(lugar) => void escolher(lugar)} aoDizer={falar} />
            ) : Centro && passar.arquivos.length > 0 && !(sessao.molde.centroDeUm && arquivos.length > 1) ? (
              <Centro {...passar} adicionar={sessao.molde.aceita.varios ? () => void escolher() : undefined} />
            ) : estado.quais === "algumas" && um?.estado === "pronto" ? (
              <GradeDePaginas arquivo={um} />
            ) : (
              <Arquivos arquivos={arquivos} aoAdicionar={sessao.molde.aceita.varios ? () => void escolher() : null} aoDizer={falar} />
            )}
          </div>
        </div>
        <Cartao aria-label={ficha.nome} className={css.painel}>
          <div className={css.alto}>
            <DesenhoDaFerramenta id={ficha.id} tamanho={52} />
            <h1>{ficha.nome}</h1>
          </div>
          <div className={css.meio}>
            {fase === "pronto" ? <ValeConferir conferir={estado.feito!.conferir} /> : arquivos.length > 0 && <Opcoes passar={passar} />}
          </div>
          <Rodape escolher={escolher} palavras={palavras(sessao)} />
        </Cartao>
        {/* O que mudou, dito uma vez: a troca de fase é notícia, e o foco já vai para o botão da fase nova. */}
        <Falado role="status">
          {fase === "esperar" ? dizer(sessao.molde.frases.espera, sessao.preparo()) : fase === "pronto" && !mostrarAqui ? [estado.feito!.resumo.replace(/\.$/, ""), estado.feito!.nome, estado.feito!.legenda].filter(Boolean).join(". ") : ""}
        </Falado>
        <DeVezEmQuando texto={fase === "esperar" ? contaDe(sessao) : ""} />
      </main>
    </DaSessao.Provider>
  );
}
