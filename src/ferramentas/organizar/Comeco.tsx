// ORGANIZAR PÁGINAS SEM UM PDF ABERTO, vindo da página Ferramentas. O PDF escolhido abre na aba dele, já com a tela.
import { useCallback, useEffect, useRef, useState } from "react";
import { Flor } from "../../marca/Flor.tsx";
import { abas, INICIO, irPara } from "../../moldura/abas.ts";
import { receberArrastados } from "../../moldura/abrir.ts";
import { Botao, BotaoDeBarra, FioEmPe } from "../../pecas/Botao.tsx";
import { nomeDo } from "../../ponte/do-tauri.ts";
import { aoPassarArquivos } from "../../ponte/arrastar.ts";
import { eDoTipo, escolherArquivos } from "../../ponte/escolher.ts";
import type { ArquivoEscolhido } from "../../ponte/index.ts";
import { DesenhoDaFerramenta } from "../desenhos.tsx";
import molde from "../molde/Molde.module.css";
import { abrirEOrganizar } from "./abertas.ts";
import css from "./Organizar.module.css";

export function Comeco({ arquivo }: { arquivo?: string }) {
  const [porCima, setPorCima] = useState(false);
  const comecar = useCallback((escolhidos: readonly ArquivoEscolhido[]) => {
    const pdf = escolhidos.find((a) => eDoTipo("pdf", a.nome));
    if (pdf) abrirEOrganizar(pdf.caminho, pdf.nome);
    return !!pdf;
  }, []);
  useEffect(() => {
    if (arquivo) comecar([{ caminho: arquivo, nome: nomeDo(arquivo) }]);
  }, [arquivo, comecar]);
  useEffect(() => receberArrastados((soltos) => abas().ativa === INICIO && comecar(soltos)), [comecar]);
  useEffect(() => aoPassarArquivos(setPorCima), []);

  const escolhendo = useRef(false);
  const escolher = async () => {
    if (escolhendo.current) return;
    escolhendo.current = true;
    try {
      comecar(await escolherArquivos("pdf", false));
    } catch (erro) {
      console.error("escolher:", erro);
    } finally {
      escolhendo.current = false;
    }
  };

  return (
    <div className={css.comeco}>
      <header className={css.barra}>
        <BotaoDeBarra nome="Ferramentas" icone="seta-esquerda" importante onClick={() => irPara("ferramentas")} />
        <FioEmPe />
        <DesenhoDaFerramenta id="organizar" tamanho={32} />
        <h1>Organizar páginas</h1>
      </header>
      <main className={css.vazia}>
        <div data-area-da-flor="" className={`${molde.vazia} ${porCima ? molde.porCima : ""}`}>
          <Flor estado="sem-arquivo" altura={149} apontada={porCima} />
          <h2>Arraste o PDF para cá</h2>
          <Botao tipo="principal" tamanho="medio" data-foco="" onClick={() => void escolher()}>
            Escolher PDF…
          </Botao>
        </div>
      </main>
    </div>
  );
}
